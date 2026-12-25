// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Fang, IPoolManager, IV3Pool, PoolKey, Prey, Scent, SwapParams, Zenyx} from "../Zenyx.sol";

/// @dev Small stand-ins for the tests. None of this is deployed.
contract MockToken {
    mapping(address => uint256) public balanceOf;
    uint256 public tax; // in millionths, taken from every transfer

    constructor(uint256 tax_) {
        tax = tax_;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount - amount * tax / 1_000_000;
        return true;
    }
}

/// @dev A v2 pair with the real invariant check.
contract MockPair {
    address public immutable token0;
    address public immutable token1;
    uint112 private r0;
    uint112 private r1;

    constructor(address a, address b) {
        (token0, token1) = a < b ? (a, b) : (b, a);
    }

    function sync() external {
        (r0, r1) = (uint112(_bal(token0)), uint112(_bal(token1)));
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (r0, r1, 0);
    }

    function swap(uint256 out0, uint256 out1, address to, bytes calldata) external {
        if (out0 > 0) MockToken(token0).transfer(to, out0);
        if (out1 > 0) MockToken(token1).transfer(to, out1);
        (uint256 b0, uint256 b1) = (_bal(token0), _bal(token1));
        uint256 in0 = b0 + out0 > r0 ? b0 + out0 - r0 : 0;
        uint256 in1 = b1 + out1 > r1 ? b1 + out1 - r1 : 0;
        require((b0 * 1000 - in0 * 3) * (b1 * 1000 - in1 * 3) >= uint256(r0) * r1 * 1e6, "K");
        (r0, r1) = (uint112(b0), uint112(b1));
    }

    function _bal(address t) private view returns (uint256) {
        (, bytes memory ret) = t.staticcall(abi.encodeWithSignature("balanceOf(address)", address(this)));
        return abi.decode(ret, (uint256));
    }
}

/// @dev Pools that lie: 0 pays nothing, 1 asks for payment twice, 2 asks for too much, 3 tries to start another hunt.
contract EvilPool {
    uint256 public immutable mode;

    constructor(uint256 mode_) {
        mode = mode_;
    }

    function swap(address, bool down, int256 amount, uint160, bytes calldata) external returns (int256, int256) {
        Zenyx z = Zenyx(payable(msg.sender));
        if (mode == 3) z.strike(new Prey[](1), Scent(0, address(0), 0, 0, 0), address(0), 1, 0, address(this), block.timestamp);
        int256 ask = mode == 2 ? amount + 1 : amount;
        z.uniswapV3SwapCallback(down ? ask : -int256(1), down ? -int256(1) : ask, "");
        if (mode == 1) z.uniswapV3SwapCallback(down ? ask : -int256(1), down ? -int256(1) : ask, "");
        return down ? (amount, -amount * 2) : (-amount * 2, amount);
    }
}

contract MockWETH {
    mapping(address => uint256) public balanceOf;

    function deposit() external payable {
        balanceOf[msg.sender] += msg.value;
    }

    function withdraw(uint256 amount) external {
        balanceOf[msg.sender] -= amount;
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok);
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

interface IManager {
    struct Liquidity {
        int24 low;
        int24 high;
        int256 delta;
        bytes32 salt;
    }

    function initialize(PoolKey memory key, uint160 price) external returns (int24);
    function modifyLiquidity(PoolKey memory key, Liquidity memory p, bytes calldata data) external returns (int256, int256);
}

interface IFactory3 {
    function createPool(address a, address b, uint24 fee) external returns (address);
}

interface IPool3 {
    function initialize(uint160 price) external;
    function mint(address to, int24 low, int24 high, uint128 amount, bytes calldata data) external returns (uint256, uint256);
}

/// @dev Opens real Uniswap pools, fills them and pushes their price around.
contract Keeper {
    IPoolManager constant MANAGER = IPoolManager(0x8366a39CC670B4001A1121B8F6A443A643e40951);

    receive() external payable {}

    function open4(PoolKey calldata key, uint160 price, int24 range, int256 liquidity) external {
        IManager(address(MANAGER)).initialize(key, price);
        MANAGER.unlock(abi.encode(key, true, range, liquidity));
    }

    function push4(PoolKey calldata key, bool down, int256 amount) external {
        MANAGER.unlock(abi.encode(key, false, down ? int24(1) : int24(0), amount));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, bool add, int24 x, int256 n) = abi.decode(data, (PoolKey, bool, int24, int256));
        int256 d;
        if (add) (d,) = IManager(address(MANAGER)).modifyLiquidity(key, IManager.Liquidity(-x, x, n, 0), "");
        else d = MANAGER.swap(key, SwapParams(x == 1, -n, x == 1 ? 4295128740 : 1461446703485210103287273052203988822378723970341), "");
        _clear(key.currency0, d >> 128);
        _clear(key.currency1, int128(d));
        return "";
    }

    function _clear(address token, int256 d) private {
        if (d > 0) return MANAGER.take(token, address(this), uint256(d));
        MANAGER.sync(token);
        if (token == address(0)) {
            MANAGER.settle{value: uint256(-d)}();
        } else {
            MockToken(token).transfer(address(MANAGER), uint256(-d));
            MANAGER.settle();
        }
    }

    function open3(address factory, address a, address b, uint24 fee, uint160 price, int24 range, uint128 liquidity)
        external
        returns (address pool)
    {
        pool = IFactory3(factory).createPool(a, b, fee);
        IPool3(pool).initialize(price);
        IPool3(pool).mint(address(this), -range, range, liquidity, abi.encode(a < b ? a : b, a < b ? b : a));
    }

    function push3(address pool, address a, address b, bool down, int256 amount) external {
        IV3Pool(pool).swap(address(this), down, amount, down ? 4295128740 : 1461446703485210103287273052203988822378723970341, abi.encode(a, b));
    }

    function uniswapV3MintCallback(uint256 a, uint256 b, bytes calldata data) external {
        (address x, address y) = abi.decode(data, (address, address));
        if (a > 0) MockToken(x).transfer(msg.sender, a);
        if (b > 0) MockToken(y).transfer(msg.sender, b);
    }

    function uniswapV3SwapCallback(int256 a, int256 b, bytes calldata data) external {
        (address x, address y) = abi.decode(data, (address, address));
        if (a > 0) MockToken(x).transfer(msg.sender, uint256(a));
        if (b > 0) MockToken(y).transfer(msg.sender, uint256(b));
    }

    function wrap(address weth, uint256 amount) external {
        MockWETH(weth).deposit{value: amount}();
    }
}

/// @dev Seen on the real chain as a v4 hook: generous to a bare eth_call, greedy to a transaction.
contract BaitPair {
    address public immutable token0;
    address public immutable token1;
    uint112 private r0;
    uint112 private r1;

    constructor(address a, address b) {
        (token0, token1) = a < b ? (a, b) : (b, a);
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (r0, r1, 0);
    }

    function sync() external {
        (r0, r1) = (uint112(MockToken(token0).balanceOf(address(this))), uint112(MockToken(token1).balanceOf(address(this))));
    }

    function swap(uint256 a, uint256 b, address to, bytes calldata) external {
        require(tx.gasprice == 0, "thank you for the gas");
        if (a > 0) MockToken(token0).transfer(to, a);
        if (b > 0) MockToken(token1).transfer(to, b);
    }
}
