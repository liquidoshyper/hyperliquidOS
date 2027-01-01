// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";

/// @title HylqProofOfLiquidity (TESTNET EXPERIMENT)
/// @notice Pays market makers for quotes that are really resting near the mid price on HyperCore. A sponsor
///         funds a program for one market; anyone can sample a maker, and the contract reads that maker's open
///         orders and the best bid and offer in the same call, then credits the reward for the time covered.
/// @dev Experimental and unaudited. A sample credits at most `maxGapSeconds`, so a maker is paid only for time
///      that was actually sampled. Rewards are paid in the chain's native token (HYPE).
contract HylqProofOfLiquidity {
    uint64 public constant MAX_CORE_AGE_MS = 2_000;
    uint16 public constant MAX_ORDERS = 50;

    struct Program {
        address sponsor;
        uint32 asset;            // unified HyperCore asset id (perp index for the first perp dex)
        uint16 bandBps;          // quotes must rest within this distance of mid
        uint32 maxGapSeconds;    // longest time one sample can cover
        uint64 capNotional1e8;   // quoted value per maker that earns the full rate
        uint128 ratePerSecond;   // wei per second paid for a maker at the cap, quoting both sides
        uint256 budget;          // wei left to pay
    }

    struct Quote {
        uint64 mid1e8;
        uint256 bidNotional1e8;  // resting bids inside the band
        uint256 askNotional1e8;  // resting asks inside the band
        uint256 scored1e8;       // twice the smaller side, capped: two-sided quoting is what is paid
        uint32 ordersSeen;
        uint32 ordersInBand;
        bool truncated;
        uint64 coreHeight;
    }

    Program[] public programs;
    mapping(uint256 => mapping(address => uint64)) public lastSample;
    mapping(address => uint256) public owed;

    event ProgramCreated(uint256 indexed id, address indexed sponsor, uint32 asset, uint16 bandBps, uint128 ratePerSecond, uint256 budget);
    event Sampled(uint256 indexed id, address indexed maker, uint256 scored1e8, uint256 secondsCredited, uint256 reward);
    event Claimed(address indexed maker, uint256 amount);
    error BadProgram();
    error NothingToClaim();

    function createProgram(uint32 asset, uint16 bandBps, uint32 maxGapSeconds, uint64 capNotional1e8, uint128 ratePerSecond) external payable returns (uint256 id) {
        if (bandBps == 0 || bandBps > 1_000 || maxGapSeconds == 0 || capNotional1e8 == 0 || msg.value == 0) revert BadProgram();
        id = programs.length;
        programs.push(Program(msg.sender, asset, bandBps, maxGapSeconds, capNotional1e8, ratePerSecond, msg.value));
        emit ProgramCreated(id, msg.sender, asset, bandBps, ratePerSecond, msg.value);
    }

    function programCount() external view returns (uint256) {
        return programs.length;
    }

    /// @notice What `maker` is quoting in a program's market right now. Reads 0x80E, 0x8F1 and 0x8F8.
    function quoteOf(uint256 id, address maker) public view returns (Quote memory q) {
        Program storage p = programs[id];
        (uint8 pxDecimals, uint8 szDecimals,,) = EL1Read.l2BookInfo(p.asset);
        uint256 pxUp = 10 ** (8 - uint256(pxDecimals));
        uint256 szUp = 10 ** (8 - uint256(szDecimals));
        EL1Read.Bbo memory b = EL1Read.bbo(p.asset);
        if (b.bid == 0 || b.ask == 0) return q; // a one-sided book has no mid
        q.mid1e8 = uint64(((uint256(b.bid) + uint256(b.ask)) * pxUp) / 2);
        uint256 band = (uint256(q.mid1e8) * p.bandBps) / 10_000;
        EL1Read.Order[] memory orders;
        (orders, q.coreHeight, q.truncated) = EL1Read.openOrders(maker, p.asset, MAX_ORDERS);
        q.ordersSeen = uint32(orders.length);
        for (uint256 i = 0; i < orders.length; i++) {
            if (orders[i].state != 1) continue; // 1 = open
            uint256 px = uint256(orders[i].limitPx) * pxUp;
            uint256 gap = px > q.mid1e8 ? px - q.mid1e8 : q.mid1e8 - px;
            if (gap > band) continue;
            uint256 notional = (uint256(orders[i].sz) * szUp * px) / 1e8;
            if (orders[i].isBuy) q.bidNotional1e8 += notional; else q.askNotional1e8 += notional;
            q.ordersInBand++;
        }
        uint256 twoSided = 2 * (q.bidNotional1e8 < q.askNotional1e8 ? q.bidNotional1e8 : q.askNotional1e8);
        q.scored1e8 = twoSided > p.capNotional1e8 ? p.capNotional1e8 : twoSided;
    }

    /// @notice Samples a maker and credits the reward for the time since the last sample. Anyone can call it.
    /// @dev Reads HyperCore, so the transaction needs an EIP-2930 access list from `eth_createAccessList`.
    function sample(uint256 id, address maker) external returns (uint256 reward) {
        EL1Read.requireLive(MAX_CORE_AGE_MS);
        Program storage p = programs[id];
        uint64 last = lastSample[id][maker];
        lastSample[id][maker] = uint64(block.timestamp);
        if (last == 0) return 0; // the first sample only starts the clock
        uint256 elapsed = block.timestamp - last;
        if (elapsed > p.maxGapSeconds) elapsed = p.maxGapSeconds;
        Quote memory q = quoteOf(id, maker);
        reward = (uint256(p.ratePerSecond) * elapsed * q.scored1e8) / p.capNotional1e8;
        if (reward > p.budget) reward = p.budget;
        p.budget -= reward;
        owed[maker] += reward;
        emit Sampled(id, maker, q.scored1e8, elapsed, reward);
    }

    function claim() external {
        uint256 amount = owed[msg.sender];
        if (amount == 0) revert NothingToClaim();
        owed[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
        emit Claimed(msg.sender, amount);
    }
}
