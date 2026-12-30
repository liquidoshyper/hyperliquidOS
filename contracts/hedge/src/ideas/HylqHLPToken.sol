// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EL1Read} from "elysium-lib/libraries/EL1Read.sol";
import {HylqCoreDesk, HylqToken, IERC20Min} from "./HylqCoreDesk.sol";

/// @title HylqHLPToken (TESTNET EXPERIMENT)
/// @notice A transferable share of a HyperCore vault deposit (HLP). The contract's HyperCore account holds the
///         vault deposit; the share price is read on chain from the vault equity, so anyone can check it.
/// @dev Experimental and unaudited. elysium-lib has no EL1Write encoder for vault deposits or withdrawals yet,
///      so moving USDC into and out of the vault is done by the owner through the linked CoreAccount
///      (`dispatchToCoreAccount`). Until an encoder exists, mint and redeem are owner-settled and USDC waiting
///      in this contract counts as idle assets.
contract HylqHLPToken is HylqCoreDesk, HylqToken {
    IERC20Min public immutable usdc; // 6 decimals on Elysium
    address public immutable vault;
    /// @notice USDC on HyperCore token index.
    uint64 public constant USDC_TOKEN = 0;

    struct Nav {
        uint256 vaultEquity1e6;   // the account's equity in the vault
        uint256 coreSpotUsdc1e6;  // USDC in the account's spot balance
        int256 corePerpUsdc1e6;   // perp account value
        uint256 idleUsdc1e6;      // USDC held by this contract on Elysium
        uint256 total1e6;
        uint256 sharePrice1e18;   // USD per share
        uint64 lockedUntilMs;     // vault lock-up of the deposit
        uint64 coreHeight;
    }

    event Deposited(address indexed to, uint256 usdcIn, uint256 sharesOut);
    event Redeemed(address indexed from, uint256 sharesIn, uint256 usdcOut);

    constructor(address owner_, address usdc_, address vault_, uint32 epoch_, address accountFactory_)
        HylqCoreDesk(owner_, epoch_, accountFactory_)
        HylqToken("HYLQ tokenized HLP (testnet)", "tHLP")
    {
        usdc = IERC20Min(usdc_);
        vault = vault_;
    }

    /// @notice Net asset value behind the shares, read in one call. Reads 0x802, 0x801 and 0x80F.
    function nav() public view returns (Nav memory n) {
        address a = coreAccount();
        EL1Read.UserVaultEquity memory e = EL1Read.userVaultEquity(a, vault);
        n.vaultEquity1e6 = e.equity;
        n.lockedUntilMs = e.lockedUntilTimestamp;
        (bool ok, EL1Read.SpotBalance memory s) = EL1Read.trySpotBalance(a, USDC_TOKEN);
        if (ok) n.coreSpotUsdc1e6 = s.total / 100; // spot USDC is 1e8
        n.corePerpUsdc1e6 = perpEquity1e6();
        n.idleUsdc1e6 = usdc.balanceOf(address(this));
        int256 total = int256(n.vaultEquity1e6 + n.coreSpotUsdc1e6 + n.idleUsdc1e6) + n.corePerpUsdc1e6;
        n.total1e6 = total > 0 ? uint256(total) : 0;
        n.sharePrice1e18 = totalSupply == 0 ? 1e18 : (n.total1e6 * 1e30) / totalSupply;
        n.coreHeight = EL1Read.l1BlockNumber();
    }

    /// @notice Takes USDC and mints shares at the current share price.
    function deposit(address to, uint256 usdcIn) external onlyOwner returns (uint256 sharesOut) {
        EL1Read.requireLive(MAX_CORE_AGE_MS);
        uint256 price = nav().sharePrice1e18;
        require(usdc.transferFrom(msg.sender, address(this), usdcIn), "transfer failed");
        sharesOut = (usdcIn * 1e30) / price;
        _mint(to, sharesOut);
        emit Deposited(to, usdcIn, sharesOut);
    }

    /// @notice Burns shares and pays USDC at the current share price, from the USDC idle in this contract.
    function redeem(uint256 sharesIn) external onlyOwner returns (uint256 usdcOut) {
        EL1Read.requireLive(MAX_CORE_AGE_MS);
        usdcOut = (sharesIn * nav().sharePrice1e18) / 1e30;
        _burn(msg.sender, sharesIn);
        require(usdc.transfer(msg.sender, usdcOut), "transfer failed");
        emit Redeemed(msg.sender, sharesIn, usdcOut);
    }
}
