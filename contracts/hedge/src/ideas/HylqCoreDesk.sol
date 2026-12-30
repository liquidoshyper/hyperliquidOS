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

/// @title HylqCoreDesk (TESTNET EXPERIMENT)
/// @notice Shared plumbing for HYLQ contracts that own a HyperCore account: the link to that account, sending
///         one action through EL1Write with a signed verdict callback, and one perp order that moves a short
///         position to a target size. Experimental, unaudited, Elysium testnet (99801) only.
abstract contract HylqCoreDesk is ElysiumCoreLinked, IEL1WriteVerdictReceiver {
    using FillStreamLib for FillStreamLib.Store;

    uint64 public constant CALLBACK_GAS_LIMIT = 200_000;
    uint256 public constant VERDICT_REACTION_GAS = 40_000;
    uint256 public constant VERDICT_OVERHEAD_GAS = 30_000;
    uint64 public constant MAX_CORE_AGE_MS = 2_000;
    uint16 public constant MAX_SLIPPAGE_BPS = 500;
    /// @notice HyperCore rejects perp orders under $10 of notional (1e8 scale here).
    uint256 public constant MIN_ORDER_NOTIONAL_1E8 = 10e8;

    address public immutable owner;
    bytes32 public lastIntent;

    event ActionEmitted(bytes32 indexed intentId, uint24 indexed actionId);
    event HedgeOrder(bytes32 indexed intentId, bool isBuy, uint64 limitPx1e8, uint64 sz1e8, int256 shortBefore1e8, uint256 target1e8);
    event VerdictSettled(bytes32 indexed intentId, uint8 rawStatus, uint8 normalizedStatus, uint128 filledSz);

    error NotOwner();
    error CoreLinkAlreadyInitialized();
    error BadSlippage();
    error AlreadyHedged();
    error OrderTooSmall(uint256 notional1e8);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address owner_, uint32 epoch_, address accountFactory_) {
        if (owner_ == address(0)) revert CoreLinkZeroAddress();
        owner = owner_;
        if (accountFactory_ != address(0)) _initCoreLink(epoch_, address(this), accountFactory_);
    }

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

    /// @notice Moves USDC (1e6) on HyperCore between spot and perp margin.
    function moveMargin(uint64 usdc1e6, bool toPerp, uint64 callbackGasPrice) external payable onlyOwner returns (bytes32 intentId) {
        intentId = _emitWithVerdict(EL1Actions.usdClassTransfer(usdc1e6, toPerp), callbackGasPrice);
        emit ActionEmitted(intentId, EL1Actions.USD_CLASS_TRANSFER);
    }

    /// @notice Short the HyperCore account holds in `perp`, at 1e8 (negative means it is long). Reads 0x813 and 0x80A.
    function shortOf(uint32 perp) public view returns (int256) {
        uint8 szDecimals = EL1Read.perpAssetInfo(perp).szDecimals;
        return -int256(EL1Read.position2(coreAccount(), perp).szi) * int256(10 ** (8 - uint256(szDecimals)));
    }

    /// @notice Perp account value of the HyperCore account in USD at 1e6 (can be negative). Reads 0x80F.
    function perpEquity1e6() public view returns (int256) {
        return int256(EL1Read.accountMarginSummary(0, coreAccount()).accountValue);
    }

    /// @notice HYPE to send with a call that emits one action, with the 1.5x headroom the deliverer needs.
    function quoteReserve(uint64 callbackGasPrice) external view returns (uint256 reserve, uint64 effectiveGasPrice) {
        bytes memory sample = EL1Actions.limitOrder(0, true, 1e8, 1e8, false, EL1Actions.TIF_IOC, 0);
        IEL1Write.IntentOptions memory opts;
        (opts, effectiveGasPrice) = _verdictOpts(sample, callbackGasPrice);
        reserve = opts.maxVerdictFee;
    }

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

    // ------------------------------------------------------------------ internals

    /// @dev One immediate-or-cancel order that moves the short in `perp` to `target1e8`, at most `maxSz1e8` of it
    ///      (0 = no cap) and no worse than `limitPx1e8` (0 = mark +/- `slippageBps`). The caller's transaction
    ///      reads HyperCore and so needs an EIP-2930 access list from `eth_createAccessList`.
    function _moveShortTo(uint32 perp, uint256 target1e8, uint256 maxSz1e8, uint64 limitPx1e8, uint16 slippageBps, uint64 callbackGasPrice)
        internal
        returns (bytes32 intentId, bool isBuy, uint64 px1e8, uint64 sz1e8)
    {
        if (slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS) revert BadSlippage();
        EL1Read.requireLive(MAX_CORE_AGE_MS);
        uint8 szDecimals = EL1Read.perpAssetInfo(perp).szDecimals;
        int256 short_ = shortOf(perp);
        int256 diff = int256(target1e8) - short_;
        if (diff == 0) revert AlreadyHedged();
        isBuy = diff < 0;
        uint256 lot = 10 ** (8 - uint256(szDecimals));
        uint256 size = uint256(isBuy ? -diff : diff);
        if (maxSz1e8 != 0 && size > maxSz1e8) size = maxSz1e8;
        size = (size / lot) * lot;
        uint256 mark = ElysiumTokenLib.markPx1e8(perp);
        uint256 px = limitPx1e8 != 0 ? limitPx1e8 : (mark * (isBuy ? 10_000 + uint256(slippageBps) : 10_000 - uint256(slippageBps))) / 10_000;
        px1e8 = ElysiumTokenLib.roundPxToTick1e8(uint64(px), szDecimals, false, isBuy);
        uint256 notional = (size * mark) / 1e8;
        if (size == 0 || px1e8 == 0 || notional < MIN_ORDER_NOTIONAL_1E8) revert OrderTooSmall(notional);
        sz1e8 = uint64(size);
        // A buy only ever cuts the short, so it goes reduce-only.
        intentId = _emitWithVerdict(EL1Actions.limitOrder(ElysiumTokenLib.perpAsset(perp), isBuy, px1e8, sz1e8, isBuy, EL1Actions.TIF_IOC, 0), callbackGasPrice);
        lastIntent = intentId;
        emit HedgeOrder(intentId, isBuy, px1e8, sz1e8, short_, target1e8);
    }

    function _verdictOpts(bytes memory action, uint64 callbackGasPrice) internal view returns (IEL1Write.IntentOptions memory opts, uint64 effectiveGasPrice) {
        uint256 recommended = EL1Write.REGISTRY.minCallbackGasPrice() * 2;
        effectiveGasPrice = uint256(callbackGasPrice) >= recommended ? callbackGasPrice : uint64(recommended);
        opts = IEL1Write.IntentOptions({
            confirmations: 1, callbackTo: address(this), callbackGasLimit: CALLBACK_GAS_LIMIT, callbackGasPrice: effectiveGasPrice,
            callbackPriorityFee: 0, maxVerdictFee: 0, maxFillFee: 0, blocking: false, maxFills: 0, fillGasLimit: 0, minFillNotional: 0, addFills: 0
        });
        (uint256 vCost,,) = EL1Write.quoteCallback(action, opts);
        opts.maxVerdictFee = (vCost * 3) / 2;
    }

    function _emitWithVerdict(bytes memory action, uint64 callbackGasPrice) internal returns (bytes32 intentId) {
        (IEL1Write.IntentOptions memory opts,) = _verdictOpts(action, callbackGasPrice);
        intentId = EL1Write.CANONICAL.emitIntentWithOptions{value: msg.value}(action, opts);
        _recordIntentAgent(intentId);
    }
}

/// @dev The few ERC-20 calls these experiments make.
interface IERC20Min {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @dev A plain 18-decimal share or dollar token with mint and burn kept internal.
abstract contract HylqToken {
    string public name;
    string public symbol;
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed holder, address indexed spender, uint256 value);

    constructor(string memory name_, string memory symbol_) {
        name = name_;
        symbol = symbol_;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _move(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        if (a != type(uint256).max) allowance[from][msg.sender] = a - value;
        _move(from, to, value);
        return true;
    }

    function _move(address from, address to, uint256 value) private {
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }

    function _mint(address to, uint256 value) internal {
        totalSupply += value;
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }

    function _burn(address from, uint256 value) internal {
        balanceOf[from] -= value;
        totalSupply -= value;
        emit Transfer(from, address(0), value);
    }
}
