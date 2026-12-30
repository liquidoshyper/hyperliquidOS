// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {ElysiumTokenLib} from "elysium-lib/libraries/ElysiumTokenLib.sol";
import {HylqCoreDesk} from "./HylqCoreDesk.sol";

/// @title HylqAutoHedgedLP (TESTNET EXPERIMENT)
/// @notice Keeps a short perp against the HYPE held by liquidity positions, and sizes each hedge order from the
///         live HyperCore order book: it sells only as much as the bids within the price limit can absorb.
/// @dev Experimental and unaudited. On testnet there is no Uniswap v4 PositionManager, so each user's exposure
///      is a figure the owner records; on mainnet it would be read from the user's position.
contract HylqAutoHedgedLP is HylqCoreDesk {
    uint32 public immutable perp;
    uint64 public constant MAX_BOOK_PAGES = 4;

    mapping(address => uint64) public exposureOf; // HYPE at 1e8, per user
    uint256 public totalExposure1e8;
    /// @notice Share of the exposure to keep short, in basis points (10_000 = fully hedged).
    uint16 public hedgeRatioBps = 10_000;

    struct DepthQuote {
        uint256 wanted1e8;    // size asked for
        uint256 fillable1e8;  // size the book can take inside the price limit
        uint64 worstPx1e8;    // price of the last level used
        uint64 avgPx1e8;      // size-weighted price over the levels used
        uint64 bestPx1e8;
        uint32 levelsUsed;
    }

    event ExposureSet(address indexed user, uint64 exposure1e8, uint256 total1e8);
    error BadRatio();
    error NoDepth();

    constructor(address owner_, uint32 perp_, uint32 epoch_, address accountFactory_) HylqCoreDesk(owner_, epoch_, accountFactory_) {
        perp = perp_;
    }

    function setExposure(address user, uint64 exposure1e8) external onlyOwner {
        totalExposure1e8 = totalExposure1e8 - exposureOf[user] + exposure1e8;
        exposureOf[user] = exposure1e8;
        emit ExposureSet(user, exposure1e8, totalExposure1e8);
    }

    function setHedgeRatio(uint16 bps) external onlyOwner {
        if (bps > 10_000) revert BadRatio();
        hedgeRatioBps = bps;
    }

    function targetShort1e8() public view returns (uint256) {
        return (totalExposure1e8 * hedgeRatioBps) / 10_000;
    }

    /// @notice How much of `size1e8` the book can take without moving more than `maxSlippageBps` from the best
    ///         price. Selling walks the bids, buying walks the asks. Reads 0x8F0 pages and 0x8F1.
    function depthQuote(uint256 size1e8, bool isBuy, uint16 maxSlippageBps) public view returns (DepthQuote memory q) {
        Walk memory w;
        w.asset = ElysiumTokenLib.perpAsset(perp);
        (uint8 pxDecimals, uint8 szDecimals,,) = EL1Read.l2BookInfo(w.asset);
        w.pxUp = 10 ** (8 - uint256(pxDecimals));
        w.szUp = 10 ** (8 - uint256(szDecimals));
        w.isBuy = isBuy;
        w.slipBps = maxSlippageBps;
        q.wanted1e8 = size1e8;
        for (uint64 page = 0; page < MAX_BOOK_PAGES && !w.done && q.fillable1e8 < size1e8; page++) {
            (bool ok, EL1Read.Level[] memory levels) = EL1Read.tryL2Book(w.asset, isBuy ? EL1Read.BOOK_SIDE_ASK : EL1Read.BOOK_SIDE_BID, page);
            if (!ok || levels.length == 0) break;
            _walk(q, w, levels);
        }
        if (q.fillable1e8 != 0) q.avgPx1e8 = uint64(w.notional / q.fillable1e8);
    }

    struct Walk {
        uint32 asset;
        uint256 pxUp;
        uint256 szUp;
        uint256 notional;
        uint16 slipBps;
        bool isBuy;
        bool done;
    }

    function _walk(DepthQuote memory q, Walk memory w, EL1Read.Level[] memory levels) private pure {
        for (uint256 i = 0; i < levels.length && q.fillable1e8 < q.wanted1e8; i++) {
            uint256 px = uint256(levels[i].px) * w.pxUp;
            if (q.bestPx1e8 == 0) q.bestPx1e8 = uint64(px);
            uint256 limit = (uint256(q.bestPx1e8) * (w.isBuy ? 10_000 + uint256(w.slipBps) : 10_000 - uint256(w.slipBps))) / 10_000;
            if (w.isBuy ? px > limit : px < limit) {
                w.done = true;
                return;
            }
            uint256 take = uint256(levels[i].sz) * w.szUp;
            if (take > q.wanted1e8 - q.fillable1e8) take = q.wanted1e8 - q.fillable1e8;
            q.fillable1e8 += take;
            w.notional += take * px;
            q.worstPx1e8 = uint64(px);
            q.levelsUsed++;
        }
    }

    /// @notice The order the next `rebalance` would send, without sending it.
    function previewRebalance(uint16 maxSlippageBps) external view returns (int256 short1e8, uint256 target1e8, bool isBuy, DepthQuote memory q) {
        short1e8 = shortOf(perp);
        target1e8 = targetShort1e8();
        int256 diff = int256(target1e8) - short1e8;
        isBuy = diff < 0;
        q = depthQuote(uint256(isBuy ? -diff : diff), isBuy, maxSlippageBps);
    }

    /// @notice One hedge order, sized by book depth and priced at the last level it uses. Anyone the owner trusts
    ///         as keeper can be given this call later; here it is the owner's.
    function rebalance(uint16 maxSlippageBps, uint64 callbackGasPrice) external payable onlyOwner returns (bytes32, bool, uint64, uint64) {
        int256 diff = int256(targetShort1e8()) - shortOf(perp);
        if (diff == 0) revert AlreadyHedged();
        bool isBuy = diff < 0;
        DepthQuote memory q = depthQuote(uint256(isBuy ? -diff : diff), isBuy, maxSlippageBps);
        if (q.fillable1e8 == 0) revert NoDepth();
        return _moveShortTo(perp, targetShort1e8(), q.fillable1e8, q.worstPx1e8, maxSlippageBps, callbackGasPrice);
    }
}
