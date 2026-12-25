// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ElysiumCoreLinked} from "elysium-lib/contracts/ElysiumCoreLinked.sol";
import {IEL1Write} from "elysium-lib/interfaces/IEL1Write.sol";
import {IEL1WriteVerdictReceiver} from "elysium-lib/interfaces/IEL1WriteCallback.sol";
import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {ElysiumTokenLib} from "elysium-lib/libraries/ElysiumTokenLib.sol";
import {EL1Actions} from "elysium-lib/libraries/el1write/EL1Actions.sol";
import {EL1Write} from "elysium-lib/libraries/el1write/EL1Write.sol";
import {FillStreamLib} from "elysium-lib/libraries/el1write/FillStreamLib.sol";
import {VerdictLib} from "elysium-lib/libraries/el1write/VerdictLib.sol";

/// @title HylqHedgeVault (TESTNET EXPERIMENT)
/// @notice The hedge leg of a hedged liquidity vault: a contract on Elysium that owns a HyperCore account and keeps
///         a short perp position sized against a stated long exposure. It reads HyperCore through EL1Read and
///         trades through EL1Write, without holding a private key.
/// @dev Experimental, unaudited, owner-operated, for Elysium testnet (99801) only. On testnet the liquidity leg
///      is not wired in, so the long exposure is a number the owner sets; on mainnet it would be read from the
///      vault's Uniswap position. Emit, callback and agent handling follow elysium-lib's CoreLinkedProtocol example.
contract HylqHedgeVault is ElysiumCoreLinked, IEL1WriteVerdictReceiver {
    using FillStreamLib for FillStreamLib.Store;

    uint64 public constant CALLBACK_GAS_LIMIT = 200_000;
    uint256 public constant VERDICT_REACTION_GAS = 40_000;
    uint256 public constant VERDICT_OVERHEAD_GAS = 30_000;
    uint64 public constant MAX_CORE_AGE_MS = 2_000;
    uint16 public constant MAX_SLIPPAGE_BPS = 500;
    /// @notice HyperCore rejects perp orders under $10 of notional (1e8 scale here).
    uint256 public constant MIN_ORDER_NOTIONAL_1E8 = 10e8;

    address public immutable owner;
    /// @notice The perp used as the hedge (market index, e.g. HYPE).
    uint32 public immutable perp;

    /// @notice Long exposure to hedge, in base units at 1e8.
    uint64 public exposure1e8;
    /// @notice Share of the exposure to keep short, in basis points (10_000 = fully hedged).
    uint16 public hedgeRatioBps = 10_000;
    bytes32 public lastIntent;

    event ExposureSet(uint64 exposure1e8, uint16 hedgeRatioBps);
    event HedgeOrder(bytes32 indexed intentId, bool isBuy, uint64 limitPx1e8, uint64 sz1e8, int256 shortBefore1e8, uint256 target1e8);
    event ActionEmitted(bytes32 indexed intentId, uint24 indexed actionId);
    event VerdictSettled(bytes32 indexed intentId, uint8 rawStatus, uint8 normalizedStatus, uint128 filledSz);

    error NotOwner();
    error CoreLinkAlreadyInitialized();
    error BadRatio();
    error BadSlippage();
    error AlreadyHedged();
    error OrderTooSmall(uint256 notional1e8);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @param owner_ Passed explicitly: under the CREATE3 factory `msg.sender` is not the deployer.
    /// @param accountFactory_ ElysiumAccountFactory for a same-address HyperCore account, or zero to link later.
    constructor(address owner_, uint32 perp_, uint32 epoch_, address accountFactory_) {
        if (owner_ == address(0)) revert CoreLinkZeroAddress();
        owner = owner_;
        perp = perp_;
        if (accountFactory_ != address(0)) _initCoreLink(epoch_, address(this), accountFactory_);
    }

    // ------------------------------------------------------------------ admin

    function linkExistingCoreAccount(uint32 epoch_, address coreAccount_) external onlyOwner {
        if (coreAccount() != address(0)) revert CoreLinkAlreadyInitialized();
        _initCoreLink(epoch_, coreAccount_, address(0));
    }

    function dispatchToCoreAccount(bytes calldata callData) external payable onlyOwner returns (uint256 withdrawalId) {
        return _sendToCoreAccount(callData, msg.value);
    }

    function revokeAgent(address agent) external onlyOwner {
        _revokeAgent(agent);
    }

    function setExposure(uint64 exposure1e8_, uint16 hedgeRatioBps_) external onlyOwner {
        if (hedgeRatioBps_ > 10_000) revert BadRatio();
        exposure1e8 = exposure1e8_;
        hedgeRatioBps = hedgeRatioBps_;
        emit ExposureSet(exposure1e8_, hedgeRatioBps_);
    }

    /// @notice Moves USDC (1e6) on HyperCore from spot to perp margin.
    function fundMargin(uint64 usdc1e6, uint64 callbackGasPrice) external payable onlyOwner returns (bytes32 intentId) {
        intentId = _emitWithVerdict(EL1Actions.usdClassTransfer(usdc1e6, true), callbackGasPrice);
        emit ActionEmitted(intentId, EL1Actions.USD_CLASS_TRANSFER);
    }

    // ------------------------------------------------------------------ hedge

    /// @notice Short the vault should hold, in base units at 1e8.
    function targetShort1e8() public view returns (uint256) {
        return (uint256(exposure1e8) * hedgeRatioBps) / 10_000;
    }

    /// @notice Short the HyperCore account holds now, at 1e8 (negative means it is long). Reads 0x813 and 0x80A.
    function currentShort1e8() public view returns (int256) {
        uint8 szDecimals = EL1Read.perpAssetInfo(perp).szDecimals;
        return -int256(EL1Read.position2(coreAccount(), perp).szi) * int256(10 ** (8 - uint256(szDecimals)));
    }

    /// @notice Brings the short to its target with one immediate-or-cancel order priced off the live mark.
    /// @dev Reads HyperCore (0x806, 0x80A, 0x813): the transaction MUST carry an EIP-2930 access list from
    ///      `eth_createAccessList`. Sells to add short; buys reduce-only to cut it. Size is rounded down to the lot.
    function rebalanceHedge(uint16 slippageBps, uint64 callbackGasPrice)
        external
        payable
        onlyOwner
        returns (bytes32 intentId, bool isBuy, uint64 limitPx1e8, uint64 sz1e8)
    {
        if (slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS) revert BadSlippage();
        EL1Read.requireLive(MAX_CORE_AGE_MS);

        uint8 szDecimals = EL1Read.perpAssetInfo(perp).szDecimals;
        int256 short_ = -int256(EL1Read.position2(coreAccount(), perp).szi) * int256(10 ** (8 - uint256(szDecimals)));
        uint256 target = targetShort1e8();
        int256 diff = int256(target) - short_;
        if (diff == 0) revert AlreadyHedged();
        isBuy = diff < 0;

        uint256 lot = 10 ** (8 - uint256(szDecimals));
        uint256 size = (uint256(isBuy ? -diff : diff) / lot) * lot;
        uint256 mark = ElysiumTokenLib.markPx1e8(perp);
        uint256 px = (mark * (isBuy ? 10_000 + uint256(slippageBps) : 10_000 - uint256(slippageBps))) / 10_000;
        limitPx1e8 = ElysiumTokenLib.roundPxToTick1e8(uint64(px), szDecimals, false, isBuy);
        uint256 notional = (size * mark) / 1e8;
        if (size == 0 || limitPx1e8 == 0 || notional < MIN_ORDER_NOTIONAL_1E8) revert OrderTooSmall(notional);
        sz1e8 = uint64(size);

        bytes memory action = EL1Actions.limitOrder(ElysiumTokenLib.perpAsset(perp), isBuy, limitPx1e8, sz1e8, isBuy, EL1Actions.TIF_IOC, 0);
        intentId = _emitWithVerdict(action, callbackGasPrice);
        lastIntent = intentId;
        emit HedgeOrder(intentId, isBuy, limitPx1e8, sz1e8, short_, target);
    }

    /// @notice HYPE to send with a call that emits one action, with the 1.5x headroom the deliverer needs.
    function quoteReserve(uint64 callbackGasPrice) external view returns (uint256 reserve, uint64 effectiveGasPrice) {
        bytes memory sample = EL1Actions.limitOrder(0, true, 1e8, 1e8, false, EL1Actions.TIF_IOC, 0);
        IEL1Write.IntentOptions memory opts;
        (opts, effectiveGasPrice) = _verdictOpts(sample, callbackGasPrice);
        reserve = opts.maxVerdictFee;
    }

    function withdrawCallbackEscrow(uint256 amount) external onlyOwner {
        EL1Write.CANONICAL.withdrawCallbacks(amount);
        (bool ok,) = owner.call{value: amount}("");
        require(ok, "send failed");
    }

    // ------------------------------------------------------------------ callbacks

    /// @inheritdoc IEL1WriteVerdictReceiver
    function onVerdict(bytes32 intentId, uint8 status, uint64 coreHeight, uint128 filledSz, bytes calldata signature) external override {
        // Anyone may relay a verdict: trust the enclave agent's signature, never msg.sender.
        VerdictLib.requireSignedBy(_activeIntentAgent(intentId), intentId, status, coreHeight, filledSz, signature);
        VerdictLib.requireGas(VerdictLib.forwardable(VERDICT_REACTION_GAS, VERDICT_OVERHEAD_GAS));
        FillStreamLib.defaultStore().notePlace(intentId, status, filledSz);
        emit VerdictSettled(intentId, status, VerdictLib.statusOrUnknown(status), filledSz);
    }

    function verdictState(bytes32 intentId) external view returns (FillStreamLib.IntentState memory) {
        return FillStreamLib.defaultStore().intents[intentId];
    }

    function linkStatus() external view returns (uint32 epoch, uint32 highestR, address linkedCore, address activeAgent, address aliasedCore) {
        (epoch, highestR, linkedCore) = EL1Write.linkOf(address(this));
        activeAgent = currentAgent();
        aliasedCore = aliasedCoreAccount();
    }

    // ------------------------------------------------------------------ internals

    function _verdictOpts(bytes memory action, uint64 callbackGasPrice) private view returns (IEL1Write.IntentOptions memory opts, uint64 effectiveGasPrice) {
        uint256 recommended = EL1Write.REGISTRY.minCallbackGasPrice() * 2;
        effectiveGasPrice = uint256(callbackGasPrice) >= recommended ? callbackGasPrice : uint64(recommended);
        opts = IEL1Write.IntentOptions({
            confirmations: 1, callbackTo: address(this), callbackGasLimit: CALLBACK_GAS_LIMIT, callbackGasPrice: effectiveGasPrice,
            callbackPriorityFee: 0, maxVerdictFee: 0, maxFillFee: 0, blocking: false, maxFills: 0, fillGasLimit: 0, minFillNotional: 0, addFills: 0
        });
        (uint256 vCost,,) = EL1Write.quoteCallback(action, opts);
        opts.maxVerdictFee = (vCost * 3) / 2;
    }

    function _emitWithVerdict(bytes memory action, uint64 callbackGasPrice) private returns (bytes32 intentId) {
        (IEL1Write.IntentOptions memory opts,) = _verdictOpts(action, callbackGasPrice);
        intentId = EL1Write.CANONICAL.emitIntentWithOptions{value: msg.value}(action, opts);
        _recordIntentAgent(intentId);
    }
}
