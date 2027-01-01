// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Test-only helpers for one-call simulations (eth_call with state overrides). Never deployed.
contract SimActor {
    function go(address to, bytes calldata data) external payable returns (bool ok, bytes memory out) {
        (ok, out) = to.call{value: msg.value}(data);
    }
    receive() external payable {}
}

contract SimToken {
    mapping(address => uint256) public balanceOf;
    function mint(address to, uint256 amount) external { balanceOf[to] += amount; }
    function transfer(address to, uint256 amount) external returns (bool) { balanceOf[msg.sender] -= amount; balanceOf[to] += amount; return true; }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) { balanceOf[from] -= amount; balanceOf[to] += amount; return true; }
}

/// @dev Deploys contracts from creation code and runs a list of calls, all inside one eth_call.
///      A call's target is a deployed index, or an address when `toAddr` is set; `via` routes it through an actor.
contract Sim {
    struct Call { uint256 target; address toAddr; address via; uint256 value; bytes data; }

    function run(bytes[] calldata inits, Call[] calldata calls) external payable returns (address[] memory made, bool[] memory oks, bytes[] memory outs) {
        made = new address[](inits.length);
        for (uint256 i = 0; i < inits.length; i++) {
            bytes memory code = _fill(inits[i], made);
            address a;
            assembly { a := create(0, add(code, 32), mload(code)) }
            made[i] = a;
        }
        oks = new bool[](calls.length);
        outs = new bytes[](calls.length);
        for (uint256 i = 0; i < calls.length; i++) {
            address to = calls[i].toAddr != address(0) ? calls[i].toAddr : made[calls[i].target];
            bytes memory data = _fill(calls[i].data, made);
            if (calls[i].via != address(0)) {
                (bool ok, bytes memory ret) = calls[i].via.call{value: calls[i].value}(abi.encodeCall(SimActor.go, (to, data)));
                if (ok) (oks[i], outs[i]) = abi.decode(ret, (bool, bytes));
            } else {
                (oks[i], outs[i]) = to.call{value: calls[i].value}(data);
            }
        }
    }

    /// @dev Replaces the 20-byte markers 0x5151...51NN with the address of deployed contract NN.
    function _fill(bytes memory data, address[] memory made) private pure returns (bytes memory) {
        if (data.length < 20) return data;
        for (uint256 i = 0; i + 20 <= data.length; i++) {
            uint160 w;
            assembly { w := shr(96, mload(add(add(data, 32), i))) }
            if (w >> 8 == 0x51515151515151515151515151515151515151) {
                uint256 n = w & 0xff;
                if (n < made.length && made[n] != address(0)) {
                    bytes20 r = bytes20(made[n]);
                    for (uint256 k = 0; k < 20; k++) data[i + k] = r[k];
                }
            }
        }
        return data;
    }

    receive() external payable {}
}
