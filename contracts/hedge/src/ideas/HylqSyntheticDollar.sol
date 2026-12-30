// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {ElysiumTokenLib} from "elysium-lib/libraries/ElysiumTokenLib.sol";
import {HylqCoreDesk, HylqToken, IERC20Min} from "./HylqCoreDesk.sol";

/// @title HylqSyntheticDollar (TESTNET EXPERIMENT)
/// @notice A dollar token backed by staked HYPE (kHYPE) held in this contract plus a short HYPE perp held by the
///         contract's HyperCore account. Both legs are read on chain in the same call, every block: `backing()`.
/// @dev Experimental and unaudited. Collateral is valued at the HYPE oracle price times `collateralRate1e18`
///      (the kHYPE to HYPE rate, set by the owner on testnet). Mint and redeem are owner-gated here because the
///      hedge is placed in a separate transaction; an open version needs minting and hedging to settle together.
contract HylqSyntheticDollar is HylqCoreDesk, HylqToken {
    IERC20Min public immutable collateral;
    uint32 public immutable perp;
    /// @notice HYPE per unit of collateral at 1e18 (1e18 = one to one).
    uint256 public collateralRate1e18 = 1e18;

    struct Backing {
        uint256 collateral1e18;     // collateral tokens held
        uint256 collateralHype1e8;  // the same in HYPE
        uint256 collateralUsd1e8;   // at the HyperCore oracle price
        int256 short1e8;            // HYPE sold short on HyperCore
        int256 perpEquityUsd1e8;    // margin plus unrealised PnL of the short
        uint256 supplyUsd1e8;       // dollars in circulation
        int256 netDeltaHype1e8;     // collateral minus short: 0 when fully hedged
        uint256 backingBps;         // (collateral + perp equity) / supply; 10_000 = fully backed
        uint64 oraclePx1e8;
        uint64 coreHeight;          // HyperCore block the figures were read at
    }

    event Minted(address indexed to, uint256 collateralIn, uint256 dollarsOut);
    event Redeemed(address indexed from, uint256 dollarsIn, uint256 collateralOut);
    error BadRate();

    constructor(address owner_, address collateral_, uint32 perp_, uint32 epoch_, address accountFactory_)
        HylqCoreDesk(owner_, epoch_, accountFactory_)
        HylqToken("HYLQ Synthetic Dollar (testnet)", "hUSD")
    {
        collateral = IERC20Min(collateral_);
        perp = perp_;
    }

    function setCollateralRate(uint256 rate1e18) external onlyOwner {
        if (rate1e18 < 0.5e18 || rate1e18 > 2e18) revert BadRate();
        collateralRate1e18 = rate1e18;
    }

    /// @notice Takes collateral and mints dollars for its value at the oracle price.
    function mint(address to, uint256 collateralIn) external onlyOwner returns (uint256 dollarsOut) {
        EL1Read.requireLive(MAX_CORE_AGE_MS);
        require(collateral.transferFrom(msg.sender, address(this), collateralIn), "transfer failed");
        dollarsOut = (_hype(collateralIn) * ElysiumTokenLib.oraclePx1e8(perp)) / 1e8;
        _mint(to, dollarsOut);
        emit Minted(to, collateralIn, dollarsOut);
    }

    /// @notice Burns dollars and returns collateral worth the same at the oracle price.
    function redeem(uint256 dollarsIn) external onlyOwner returns (uint256 collateralOut) {
        EL1Read.requireLive(MAX_CORE_AGE_MS);
        _burn(msg.sender, dollarsIn);
        collateralOut = (((dollarsIn * 1e8) / ElysiumTokenLib.oraclePx1e8(perp)) * 1e18) / collateralRate1e18;
        require(collateral.transfer(msg.sender, collateralOut), "transfer failed");
        emit Redeemed(msg.sender, dollarsIn, collateralOut);
    }

    /// @notice Brings the short to the size of the collateral with one order.
    function hedge(uint16 slippageBps, uint64 callbackGasPrice) external payable onlyOwner returns (bytes32, bool, uint64, uint64) {
        return _moveShortTo(perp, _hype(collateral.balanceOf(address(this))) / 1e10, 0, 0, slippageBps, callbackGasPrice);
    }

    /// @notice Both legs of the backing, read in one call. Anyone can call it on any block.
    function backing() external view returns (Backing memory b) {
        b.collateral1e18 = collateral.balanceOf(address(this));
        b.collateralHype1e8 = _hype(b.collateral1e18) / 1e10;
        b.oraclePx1e8 = ElysiumTokenLib.oraclePx1e8(perp);
        b.collateralUsd1e8 = (b.collateralHype1e8 * b.oraclePx1e8) / 1e8;
        b.short1e8 = shortOf(perp);
        b.perpEquityUsd1e8 = perpEquity1e6() * 100;
        b.supplyUsd1e8 = totalSupply / 1e10;
        b.netDeltaHype1e8 = int256(b.collateralHype1e8) - b.short1e8;
        int256 assets = int256(b.collateralUsd1e8) + b.perpEquityUsd1e8;
        b.backingBps = b.supplyUsd1e8 == 0 || assets <= 0 ? 0 : (uint256(assets) * 10_000) / b.supplyUsd1e8;
        b.coreHeight = EL1Read.l1BlockNumber();
    }

    function _hype(uint256 collateral1e18) private view returns (uint256) {
        return (collateral1e18 * collateralRate1e18) / 1e18;
    }
}
