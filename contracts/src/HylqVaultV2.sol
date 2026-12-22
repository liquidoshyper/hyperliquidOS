// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";

/// Pool key of a Uniswap v4 pool, laid out exactly as v4-core's PoolKey.
struct PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

interface IPositionManagerLike {
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
    function nextTokenId() external view returns (uint256);
    function getPositionLiquidity(uint256 tokenId) external view returns (uint128);
}

interface IStateViewLike {
    function getSlot0(bytes32 poolId) external view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee);
}

interface IPermit2Like {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

/// @title HYLQ full-range vault for one Uniswap v4 pool, with or without a hook (version 2)
/// @notice Holds a single full-range position and puts its fees back into it. No owner, no manager,
///         no upgrade path: the only moving parts are deposit, withdraw and compound, open to anyone.
///         A fixed share of the trading fees the position earns (never of deposits) is set aside for the
///         platform; the rate and the receiving address are fixed at deployment and cannot change.
/// @dev NOT AUDITED. Written and tested by simulation only. Do not deploy with real funds before an
///      independent review. Known limits: a pool's hook runs on every deposit, withdrawal and compound and
///      can charge, change or refuse them, so a vault is only as dependable as its pool's hook; fee-on-transfer and rebasing
///      tokens are not supported; compounding adds idle fees at the pool's spot price, so a price pushed
///      inside the same transaction can skew how much of the idle balance goes in (bounded by idle fees).
contract HylqVaultV2 is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint8 private constant INCREASE_LIQUIDITY = 0x00;
    uint8 private constant DECREASE_LIQUIDITY = 0x01;
    uint8 private constant MINT_POSITION = 0x02;
    uint8 private constant TAKE_PAIR = 0x11;
    uint8 private constant CLOSE_CURRENCY = 0x12;
    uint8 private constant SWEEP = 0x14;

    /// Shares locked forever at the first deposit, so share price cannot be inflated against later depositors.
    uint256 public constant MINIMUM_SHARES = 1000;
    address private constant DEAD = 0x000000000000000000000000000000000000dEaD;
    /// The platform's share of collected trading fees can never be set above 20%.
    uint16 public constant MAX_FEE_BPS = 2000;

    IPositionManagerLike public immutable positionManager;
    IStateViewLike public immutable stateView;
    address public immutable currency0; // address(0) is the chain's native coin
    address public immutable currency1;
    uint24 public immutable fee;
    int24 public immutable tickSpacing;
    /// The pool's hook contract, or address(0) when it has none.
    address public immutable hooks;
    int24 public immutable tickLower;
    int24 public immutable tickUpper;
    bytes32 public immutable poolId;
    /// Share of collected trading fees set aside for the platform, in hundredths of a percent.
    uint16 public immutable feeBps;
    /// Where the platform's share is paid. Set at deployment (by the factory) and never changes.
    address public immutable feeRecipient;

    /// Platform fees set aside and not yet paid out. They are never part of what shares are worth.
    uint256 public owed0;
    uint256 public owed1;

    /// The vault's position NFT in the PositionManager; 0 until the first deposit.
    uint256 public tokenId;

    event Deposit(address indexed from, address indexed to, uint256 shares, uint128 liquidity, uint256 amount0, uint256 amount1);
    event Withdraw(address indexed from, address indexed to, uint256 shares, uint128 liquidity, uint256 amount0, uint256 amount1);
    event Compound(uint128 liquidityAdded);
    event PlatformFee(uint256 amount0, uint256 amount1);
    event PlatformFeePaid(address indexed to, uint256 amount0, uint256 amount1);

    error BadCurrencies();
    error BadValue();
    error ZeroShares();
    error Expired();
    error TooLittleReceived();
    error TransferFailed();
    error FeeTooHigh();

    constructor(IPositionManagerLike positionManager_, IStateViewLike stateView_, IPermit2Like permit2, PoolKey memory key, uint16 feeBps_, address feeRecipient_, string memory name_, string memory symbol_)
        ERC20(name_, symbol_)
    {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        feeBps = feeBps_;
        feeRecipient = feeRecipient_;
        hooks = key.hooks;
        if (key.currency0 >= key.currency1) revert BadCurrencies();
        positionManager = positionManager_;
        stateView = stateView_;
        currency0 = key.currency0;
        currency1 = key.currency1;
        fee = key.fee;
        tickSpacing = key.tickSpacing;
        tickLower = (TickMath.MIN_TICK / key.tickSpacing) * key.tickSpacing;
        tickUpper = -tickLower;
        poolId = keccak256(abi.encode(key));
        // The PositionManager pulls ERC-20 tokens through Permit2. Both approvals only ever move tokens
        // the vault itself holds, inside calls the vault makes.
        if (key.currency0 != address(0)) {
            IERC20(key.currency0).forceApprove(address(permit2), type(uint256).max);
            permit2.approve(key.currency0, address(positionManager_), type(uint160).max, type(uint48).max);
        }
        IERC20(key.currency1).forceApprove(address(permit2), type(uint256).max);
        permit2.approve(key.currency1, address(positionManager_), type(uint160).max, type(uint48).max);
    }

    receive() external payable {}

    // ---------------------------------------------------------------- views

    function poolKey() public view returns (PoolKey memory) {
        return PoolKey(currency0, currency1, fee, tickSpacing, hooks);
    }

    /// Liquidity of the vault's position.
    function positionLiquidity() public view returns (uint128) {
        return tokenId == 0 ? 0 : positionManager.getPositionLiquidity(tokenId);
    }

    /// Tokens the position would pay out at the current price, plus what sits idle in the vault.
    /// Uncollected fees are not included until `compound` or any deposit or withdrawal collects them.
    function totalAmounts() external view returns (uint256 amount0, uint256 amount1) {
        (uint160 sqrtP,,,) = stateView.getSlot0(poolId);
        uint128 liquidity = positionLiquidity();
        // A full-range position always has the price inside it.
        amount0 = SqrtPriceMath.getAmount0Delta(sqrtP, TickMath.getSqrtPriceAtTick(tickUpper), liquidity, false);
        amount1 = SqrtPriceMath.getAmount1Delta(TickMath.getSqrtPriceAtTick(tickLower), sqrtP, liquidity, false);
        amount0 += _balance(currency0);
        amount1 += _balance(currency1);
    }

    // ---------------------------------------------------------------- actions

    /// Add `liquidity` to the vault's position and receive shares for it.
    /// @param amount0Max Most of currency0 to spend. For the native coin, send exactly this as msg.value.
    /// @param amount1Max Most of currency1 to spend; must be approved to the vault.
    /// Unused amounts are returned in the same call.
    function deposit(uint128 liquidity, uint256 amount0Max, uint256 amount1Max, address to, uint256 deadline)
        external payable nonReentrant returns (uint256 shares, uint256 amount0, uint256 amount1)
    {
        if (block.timestamp > deadline) revert Expired();
        bool native = currency0 == address(0);
        if (msg.value != (native ? amount0Max : 0)) revert BadValue();

        // Existing holders' fees go back into the position before the newcomer's shares are priced.
        if (tokenId != 0) _compound(msg.value);

        uint256 idle0 = _balance(currency0) - msg.value;
        uint256 idle1 = _balance(currency1);
        if (!native && amount0Max > 0) IERC20(currency0).safeTransferFrom(msg.sender, address(this), amount0Max);
        if (amount1Max > 0) IERC20(currency1).safeTransferFrom(msg.sender, address(this), amount1Max);
        // Fee-on-transfer tokens would leave less than amountMax here; they are not supported.

        uint256 supply = totalSupply();
        uint128 liquidityBefore = positionLiquidity();
        if (tokenId == 0) {
            tokenId = positionManager.nextTokenId();
            _modify(
                abi.encodePacked(MINT_POSITION, CLOSE_CURRENCY, CLOSE_CURRENCY, SWEEP),
                abi.encode(poolKey(), tickLower, tickUpper, uint256(liquidity), _u128(amount0Max), _u128(amount1Max), address(this), bytes("")),
                native ? amount0Max : 0
            );
        } else {
            _modify(
                abi.encodePacked(INCREASE_LIQUIDITY, CLOSE_CURRENCY, CLOSE_CURRENCY, SWEEP),
                abi.encode(tokenId, uint256(liquidity), _u128(amount0Max), _u128(amount1Max), bytes("")),
                native ? amount0Max : 0
            );
        }

        amount0 = idle0 + amount0Max - _balance(currency0);
        amount1 = idle1 + amount1Max - _balance(currency1);

        if (supply == 0) {
            if (liquidity <= MINIMUM_SHARES) revert ZeroShares();
            shares = liquidity - MINIMUM_SHARES;
            _mint(DEAD, MINIMUM_SHARES);
        } else {
            shares = FullMath.mulDiv(liquidity, supply, liquidityBefore);
        }
        if (shares == 0) revert ZeroShares();
        _mint(to, shares);

        _send(currency0, msg.sender, amount0Max - amount0);
        _send(currency1, msg.sender, amount1Max - amount1);
        emit Deposit(msg.sender, to, shares, liquidity, amount0, amount1);
    }

    /// Burn `shares` and receive that share of the position and of any idle balance.
    function withdraw(uint256 shares, uint256 amount0Min, uint256 amount1Min, address to, uint256 deadline)
        external nonReentrant returns (uint256 amount0, uint256 amount1)
    {
        if (block.timestamp > deadline) revert Expired();
        if (shares == 0) revert ZeroShares();
        _collect();

        uint256 supply = totalSupply();
        uint256 idle0 = _balance(currency0);
        uint256 idle1 = _balance(currency1);
        uint128 liquidity = uint128(FullMath.mulDiv(positionLiquidity(), shares, supply));
        _burn(msg.sender, shares);

        if (liquidity > 0) {
            _modify(
                abi.encodePacked(DECREASE_LIQUIDITY, TAKE_PAIR),
                abi.encode(tokenId, uint256(liquidity), uint128(0), uint128(0), bytes("")),
                0
            );
        }
        amount0 = _balance(currency0) - idle0 + FullMath.mulDiv(idle0, shares, supply);
        amount1 = _balance(currency1) - idle1 + FullMath.mulDiv(idle1, shares, supply);
        if (amount0 < amount0Min || amount1 < amount1Min) revert TooLittleReceived();

        _send(currency0, to, amount0);
        _send(currency1, to, amount1);
        emit Withdraw(msg.sender, to, shares, liquidity, amount0, amount1);
    }

    /// Collect the position's fees and add as much of the idle balance as fits back into the position.
    /// Anyone may call it; it mints no shares, so it raises what every share is worth.
    function compound() external nonReentrant returns (uint128 liquidityAdded) {
        if (tokenId == 0) return 0;
        return _compound(0);
    }

    /// Pay the platform fees set aside so far to `feeRecipient`. Anyone may call it.
    function claimPlatformFees() external nonReentrant returns (uint256 amount0, uint256 amount1) {
        (amount0, amount1) = (owed0, owed1);
        (owed0, owed1) = (0, 0);
        _send(currency0, feeRecipient, amount0);
        _send(currency1, feeRecipient, amount1);
        emit PlatformFeePaid(feeRecipient, amount0, amount1);
    }

    // ---------------------------------------------------------------- internals

    /// @param reserved Native coin in the vault that belongs to the caller of an in-flight deposit.
    function _compound(uint256 reserved) private returns (uint128 liquidityAdded) {
        _collect();
        uint256 idle0 = _balance(currency0) - (currency0 == address(0) ? reserved : 0);
        uint256 idle1 = _balance(currency1);
        if (idle0 == 0 || idle1 == 0) return 0;
        (uint160 sqrtP,,,) = stateView.getSlot0(poolId);
        uint128 fit = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(tickLower), TickMath.getSqrtPriceAtTick(tickUpper), idle0, idle1
        );
        // A small margin keeps rounding from asking for more than the idle balance.
        liquidityAdded = uint128((uint256(fit) * 995) / 1000);
        if (liquidityAdded == 0) return 0;
        bytes memory actions = abi.encodePacked(INCREASE_LIQUIDITY, CLOSE_CURRENCY, CLOSE_CURRENCY, SWEEP);
        bytes[] memory params = new bytes[](4);
        params[0] = abi.encode(tokenId, uint256(liquidityAdded), _u128(idle0), _u128(idle1), bytes(""));
        params[1] = abi.encode(currency0);
        params[2] = abi.encode(currency1);
        params[3] = abi.encode(currency0, address(this));
        // Best effort: a failed compound must never block deposits.
        try positionManager.modifyLiquidities{value: currency0 == address(0) ? idle0 : 0}(abi.encode(actions, params), block.timestamp) {
            emit Compound(liquidityAdded);
        } catch {
            liquidityAdded = 0;
        }
    }

    /// Move the position's accrued fees into the vault (a decrease of zero liquidity) and set the
    /// platform's share of them aside.
    function _collect() private {
        if (tokenId == 0) return;
        uint256 before0 = address(this).balance;
        if (currency0 != address(0)) before0 = IERC20(currency0).balanceOf(address(this));
        uint256 before1 = IERC20(currency1).balanceOf(address(this));
        _modify(
            abi.encodePacked(DECREASE_LIQUIDITY, TAKE_PAIR),
            abi.encode(tokenId, uint256(0), uint128(0), uint128(0), bytes("")),
            0
        );
        if (feeBps == 0) return;
        uint256 now0 = currency0 == address(0) ? address(this).balance : IERC20(currency0).balanceOf(address(this));
        uint256 fee0 = ((now0 - before0) * feeBps) / 10_000;
        uint256 fee1 = ((IERC20(currency1).balanceOf(address(this)) - before1) * feeBps) / 10_000;
        if (fee0 == 0 && fee1 == 0) return;
        owed0 += fee0;
        owed1 += fee1;
        emit PlatformFee(fee0, fee1);
    }

    /// Run one liquidity action followed by its settlement actions.
    function _modify(bytes memory actions, bytes memory first, uint256 value) private {
        bytes[] memory params = new bytes[](actions.length);
        params[0] = first;
        if (actions.length == 2) {
            params[1] = abi.encode(currency0, currency1, address(this)); // TAKE_PAIR
        } else {
            params[1] = abi.encode(currency0); // CLOSE_CURRENCY
            params[2] = abi.encode(currency1); // CLOSE_CURRENCY
            params[3] = abi.encode(currency0, address(this)); // SWEEP unspent native coin back
        }
        positionManager.modifyLiquidities{value: value}(abi.encode(actions, params), block.timestamp);
    }

    /// What the vault holds of `currency` for its shareholders: its balance less platform fees set aside.
    function _balance(address currency) private view returns (uint256) {
        return currency == address(0) ? address(this).balance - owed0 : IERC20(currency).balanceOf(address(this)) - (currency == currency0 ? owed0 : owed1);
    }

    function _send(address currency, address to, uint256 amount) private {
        if (amount == 0) return;
        if (currency == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            IERC20(currency).safeTransfer(to, amount);
        }
    }

    function _u128(uint256 v) private pure returns (uint128) {
        return v > type(uint128).max ? type(uint128).max : uint128(v);
    }
}
