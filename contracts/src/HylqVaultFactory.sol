// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {HylqVaultV2, PoolKey, IPositionManagerLike, IStateViewLike, IPermit2Like} from "./HylqVaultV2.sol";

/// @title Creates one HYLQ vault per Uniswap v4 pool
/// @notice Anyone may create the vault of any initialised pool. Every vault gets the same platform
///         share and the same recipient, both fixed here at deployment. The factory has no owner and
///         holds no funds; it only deploys vaults and remembers them.
/// @dev NOT AUDITED. See HylqVaultV2.
contract HylqVaultFactory {
    IPositionManagerLike public immutable positionManager;
    IStateViewLike public immutable stateView;
    IPermit2Like public immutable permit2;
    /// Paid the platform share of every vault this factory creates.
    address public immutable feeRecipient;
    /// Platform share of collected trading fees, in hundredths of a percent, for every vault.
    uint16 public immutable feeBps;

    /// The vault of a pool, or address(0) when none has been created yet.
    mapping(bytes32 poolId => address vault) public vaultOf;
    address[] public allVaults;

    event VaultCreated(bytes32 indexed poolId, address vault, address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks);

    error VaultExists();
    error PoolNotInitialised();
    error ZeroRecipient();

    constructor(IPositionManagerLike positionManager_, IStateViewLike stateView_, IPermit2Like permit2_, address feeRecipient_, uint16 feeBps_) {
        if (feeRecipient_ == address(0)) revert ZeroRecipient();
        if (feeBps_ > 2000) revert HylqVaultV2.FeeTooHigh();
        positionManager = positionManager_;
        stateView = stateView_;
        permit2 = permit2_;
        feeRecipient = feeRecipient_;
        feeBps = feeBps_;
    }

    function vaultCount() external view returns (uint256) {
        return allVaults.length;
    }

    /// Deploy the vault for the pool described by `key`. Reverts if it exists or the pool does not.
    function createVault(PoolKey calldata key) external returns (address vault) {
        bytes32 id = keccak256(abi.encode(key));
        if (vaultOf[id] != address(0)) revert VaultExists();
        (uint160 sqrtP,,,) = stateView.getSlot0(id);
        if (sqrtP == 0) revert PoolNotInitialised();
        vault = address(new HylqVaultV2{salt: id}(positionManager, stateView, permit2, key, feeBps, feeRecipient, "HYLQ Vault", "hvLP"));
        vaultOf[id] = vault;
        allVaults.push(vault);
        emit VaultCreated(id, vault, key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks);
    }
}
