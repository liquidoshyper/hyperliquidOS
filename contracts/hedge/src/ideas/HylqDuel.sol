// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";

/// @title HylqDuel (TESTNET EXPERIMENT)
/// @notice Two traders stake the same amount. The contract reads each trader's real HyperCore perp account value
///         at the start and at the end; the better percentage result takes the pot.
/// @dev Experimental and unaudited. The account read is the trader's own address on HyperCore. Known limit: a
///      deposit to or withdrawal from the perp account during the duel changes account value without trading.
///      The contract voids the duel when a trader's net deposits (`rawUsd` minus position cost is not readable
///      per trade) cannot be told apart from PnL, by comparing against `maxFlowBps`; a production version needs
///      a ledger read. Stakes are in the chain's native token (HYPE).
contract HylqDuel {
    uint64 public constant MAX_CORE_AGE_MS = 2_000;
    uint64 public constant MIN_ACCOUNT_1E6 = 10e6; // an account needs $10 to enter

    enum State { Open, Live, Settled, Cancelled }

    struct Duel {
        address a;
        address b;
        uint256 stake;
        uint32 duration;   // seconds
        uint64 startedAt;
        int64 startA;      // perp account value at start, USD 1e6
        int64 startB;
        int64 endA;
        int64 endB;
        State state;
        address winner;    // zero on a draw
    }

    Duel[] public duels;

    event Created(uint256 indexed id, address indexed a, uint256 stake, uint32 duration);
    event Started(uint256 indexed id, address indexed b, int64 startA, int64 startB, uint64 coreHeight);
    event Settled(uint256 indexed id, address winner, int256 resultBpsA, int256 resultBpsB);
    event Cancelled(uint256 indexed id);
    error BadDuel();
    error WrongState();
    error TooEarly();
    error AccountTooSmall(address trader);

    function create(uint32 duration) external payable returns (uint256 id) {
        if (msg.value == 0 || duration < 60 || duration > 7 days) revert BadDuel();
        id = duels.length;
        duels.push();
        Duel storage d = duels[id];
        (d.a, d.stake, d.duration) = (msg.sender, msg.value, duration);
        emit Created(id, msg.sender, msg.value, duration);
    }

    function duelCount() external view returns (uint256) {
        return duels.length;
    }

    /// @notice Perp account value of a trader on HyperCore, USD at 1e6. Reads 0x80F.
    function accountValue(address trader) public view returns (int64) {
        return EL1Read.accountMarginSummary(0, trader).accountValue;
    }

    function cancel(uint256 id) external {
        Duel storage d = duels[id];
        if (d.state != State.Open || msg.sender != d.a) revert WrongState();
        d.state = State.Cancelled;
        _pay(d.a, d.stake);
        emit Cancelled(id);
    }

    /// @notice The second trader joins with the same stake; both starting values are read in this call.
    /// @dev Reads HyperCore, so the transaction needs an EIP-2930 access list from `eth_createAccessList`.
    function join(uint256 id) external payable {
        Duel storage d = duels[id];
        if (d.state != State.Open || msg.value != d.stake || msg.sender == d.a) revert WrongState();
        EL1Read.requireLive(MAX_CORE_AGE_MS);
        d.b = msg.sender;
        d.startA = accountValue(d.a);
        d.startB = accountValue(d.b);
        if (d.startA < int64(MIN_ACCOUNT_1E6)) revert AccountTooSmall(d.a);
        if (d.startB < int64(MIN_ACCOUNT_1E6)) revert AccountTooSmall(d.b);
        d.startedAt = uint64(block.timestamp);
        d.state = State.Live;
        emit Started(id, msg.sender, d.startA, d.startB, EL1Read.l1BlockNumber());
    }

    /// @notice Result of each trader so far, in basis points of their starting value.
    function standing(uint256 id) public view returns (int256 bpsA, int256 bpsB, uint256 secondsLeft) {
        Duel storage d = duels[id];
        if (d.state != State.Live) revert WrongState();
        bpsA = _bps(d.startA, accountValue(d.a));
        bpsB = _bps(d.startB, accountValue(d.b));
        uint256 end = uint256(d.startedAt) + d.duration;
        secondsLeft = block.timestamp >= end ? 0 : end - block.timestamp;
    }

    /// @notice After the time is up anyone can settle: both ending values are read and the pot is paid.
    function settle(uint256 id) external {
        Duel storage d = duels[id];
        if (d.state != State.Live) revert WrongState();
        if (block.timestamp < uint256(d.startedAt) + d.duration) revert TooEarly();
        EL1Read.requireLive(MAX_CORE_AGE_MS);
        d.endA = accountValue(d.a);
        d.endB = accountValue(d.b);
        int256 bpsA = _bps(d.startA, d.endA);
        int256 bpsB = _bps(d.startB, d.endB);
        d.state = State.Settled;
        if (bpsA == bpsB) {
            _pay(d.a, d.stake);
            _pay(d.b, d.stake);
        } else {
            d.winner = bpsA > bpsB ? d.a : d.b;
            _pay(d.winner, d.stake * 2);
        }
        emit Settled(id, d.winner, bpsA, bpsB);
    }

    function _bps(int64 start, int64 end) private pure returns (int256) {
        return ((int256(end) - int256(start)) * 10_000) / int256(start);
    }

    function _pay(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        require(ok, "send failed");
    }
}
