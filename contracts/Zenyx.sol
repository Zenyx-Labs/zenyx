// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

struct PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

struct SwapParams {
    bool zeroForOne;
    int256 amountSpecified;
    uint160 sqrtPriceLimitX96;
}

interface IPoolManager {
    function unlock(bytes calldata data) external returns (bytes memory);
    function swap(PoolKey memory key, SwapParams memory params, bytes calldata hookData) external returns (int256);
    function take(address currency, address to, uint256 amount) external;
    function sync(address currency) external;
    function settle() external payable returns (uint256);
    function extsload(bytes32 slot) external view returns (bytes32);
}

interface IV3Pool {
    function swap(address to, bool zeroForOne, int256 amount, uint160 limit, bytes calldata data)
        external
        returns (int256, int256);
}

interface IV2Pair {
    function getReserves() external view returns (uint112, uint112, uint32);
    function swap(uint256 out0, uint256 out1, address to, bytes calldata data) external;
}

interface IERC20 {
    function balanceOf(address owner) external view returns (uint256);
}

interface IWETH {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}

/// @notice One swap. `kind` is the Uniswap version: 2, 3 or 4.
struct Fang {
    uint8 kind;
    address pool; // v2 and v3
    address tokenIn; // address(0) is ETH
    address tokenOut;
    uint24 fee; // v2: the pair's fee in millionths. v4: part of the pool key
    int24 tickSpacing; // v4
    address hooks; // v4
}

/// @notice A closed route and the range of sizes worth trying on it.
struct Prey {
    Fang[] fangs;
    uint256 low;
    uint256 high;
}

/// @notice A price that must still hold, checked before anything else. `kind` 0 skips the check.
struct Scent {
    uint8 kind; // 3 or 4
    address pool; // v3
    bytes32 id; // v4
    uint160 low; // sqrt price, as the pool stores it
    uint160 high;
}

/**
 * @title Zenyx
 * @notice Flash arbitrage that finds its own size.
 *
 * A price gap changes between the moment a bot sees it and the moment its transaction lands. Zenyx therefore does not
 * trust the size it is given. `strike` takes several routes with a range each, rehearses them against the pools as
 * they are in that very block, keeps the best route at the best size and trades only that one.
 *
 * Robinhood Chain sorts each block by tip, and a transaction that reverts still pays its tip on the gas it used. The
 * scent makes a lost race cheap: one price is read first, and when somebody else already closed the gap the
 * transaction ends there.
 *
 * The size is borrowed from the Uniswap v4 PoolManager at no charge and repaid in the same transaction. When no route
 * pays at least `minProfit`, everything reverts and only gas is spent.
 *
 * Zenyx holds nothing between transactions, asks for no allowances and cannot be upgraded. Routes and pools are chosen
 * by the caller, who alone bears a bad choice: profit is what is left of the start token after the loan is repaid.
 */
contract Zenyx {
    IPoolManager public constant MANAGER = IPoolManager(0x8366a39CC670B4001A1121B8F6A443A643e40951);
    address public constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    uint256 public constant MAX_FANGS = 5;
    uint256 public constant MAX_STEPS = 24;
    uint16 public constant MAX_FEE_BPS = 1000;

    address private constant ETH = address(0);
    uint160 private constant MIN_PRICE = 4295128740;
    uint160 private constant MAX_PRICE = 1461446703485210103287273052203988822378723970341;
    uint256 private constant REHEARSAL_GAS = 3_000_000;

    address public owner;
    address public heir;
    address public treasury;
    uint16 public feeBps;

    bool private transient _hunting;
    bool private transient _unlocking;
    address private transient _creditor; // the v3 pool that may ask to be paid now
    address private transient _owedToken;
    uint256 private transient _owed;

    event Kill(address indexed hunter, address indexed start, uint256 size, uint256 profit, uint256 fee, bytes32 route);
    event Tithe(address treasury, uint16 feeBps);
    event Heir(address indexed heir);
    event Owner(address indexed owner);

    error Cold();
    error NoPrey(int256 best);
    error Escaped(uint256 share, uint256 minProfit);
    error BadRoute();
    error BadSize();
    error Partial(uint256 fang);
    error Rehearsed(int256 profit);
    error Expired();
    error Locked();
    error Stranger();
    error SendFailed();
    error BadSetting();

    constructor(address owner_, address treasury_, uint16 feeBps_) {
        if (owner_ == address(0)) revert BadSetting();
        owner = owner_;
        emit Owner(owner_);
        _setTithe(treasury_, feeBps_);
    }

    /// @dev ETH arrives only from WETH and the PoolManager, in the middle of a hunt.
    receive() external payable {
        if (msg.sender != WETH && msg.sender != address(MANAGER)) revert Stranger();
    }

    // ------------------------------------------------------------------------------------------------------ hunting

    /// @notice Rehearse every route, trade the best one, pay `to`.
    /// @param preys     closed routes that all begin and end in `start` (ETH and WETH count as one)
    /// @param scent     the price that must still hold
    /// @param start     the borrowed token, address(0) for ETH
    /// @param steps     how many times to narrow the size of each route; 0 uses `low` as it is
    /// @param minProfit the least `to` must receive after the fee
    function strike(
        Prey[] calldata preys,
        Scent calldata scent,
        address start,
        uint256 steps,
        uint256 minProfit,
        address to,
        uint256 deadline
    ) external returns (uint256 share) {
        _sniff(scent);
        if (_hunting) revert Locked();
        _hunting = true;
        if (block.timestamp > deadline) revert Expired();
        if (to == address(0) || to == address(this)) revert BadSetting();

        uint256 pick;
        uint256 size;
        if (preys.length == 1 && steps == 0) {
            // nothing to choose from, so a rehearsal would only burn gas
            _check(preys[0].fangs, start);
            size = preys[0].low;
            if (size == 0 || size > uint128(type(int128).max)) revert BadSize();
        } else {
            int256 best = type(int256).min;
            for (uint256 i; i < preys.length; ++i) {
                _check(preys[i].fangs, start);
                (uint256 s, int256 p) = _hone(preys[i], start, steps);
                if (p > best) (best, size, pick) = (p, s, i);
            }
            if (best <= 0) revert NoPrey(best);
        }

        _unlocking = true;
        uint256 profit =
            abi.decode(MANAGER.unlock(abi.encode(preys[pick].fangs, start, size, false)), (uint256));
        uint256 fee = profit * feeBps / 10_000;
        share = profit - fee;
        if (share < minProfit) revert Escaped(share, minProfit);
        if (fee != 0) _send(start, treasury, fee);
        _send(start, to, share);
        emit Kill(msg.sender, start, size, profit, fee, keccak256(abi.encode(preys[pick].fangs)));
        _hunting = false;
    }

    /// @notice The best size and profit (before the fee) of each route right now. Call it with eth_call.
    /// @dev A route that cannot be traded at any size tried comes back with the lowest int256.
    function scout(Prey[] calldata preys, address start, uint256 steps)
        external
        returns (uint256[] memory sizes, int256[] memory profits)
    {
        if (_hunting) revert Locked();
        _hunting = true;
        sizes = new uint256[](preys.length);
        profits = new int256[](preys.length);
        for (uint256 i; i < preys.length; ++i) {
            _check(preys[i].fangs, start);
            (sizes[i], profits[i]) = _hone(preys[i], start, steps);
        }
        _hunting = false;
    }

    /// @dev One half of a rehearsal. It always reverts, so it cannot change anything.
    function rehearse(Fang[] calldata fangs, address start, uint256 size) external {
        if (msg.sender != address(this)) revert Stranger();
        _unlocking = true;
        MANAGER.unlock(abi.encode(fangs, start, size, true));
    }

    /**
     * @dev Golden-section search. Profit rises with size until price impact eats the gap, then falls, so it has one
     * peak. A size the pools cannot fill counts as the worst result, which pushes the search towards smaller sizes.
     */
    function _hone(Prey calldata prey, address start, uint256 steps) private returns (uint256 size, int256 profit) {
        uint256 a = prey.low;
        uint256 b = prey.high;
        if (a == 0 || b < a || b > uint128(type(int128).max) || steps > MAX_STEPS) revert BadSize();
        (size, profit) = (a, _try(prey.fangs, start, a));
        // a route that cannot trade its smallest size is broken, not too large
        if (steps == 0 || a == b || profit == type(int256).min) return (size, profit);

        uint256 x = b - (b - a) * 618 / 1000;
        uint256 y = a + (b - a) * 618 / 1000;
        int256 px = _try(prey.fangs, start, x);
        int256 py = _try(prey.fangs, start, y);
        for (uint256 i; ; ++i) {
            if (px > profit) (size, profit) = (x, px);
            if (py > profit) (size, profit) = (y, py);
            if (i + 1 >= steps || b - a < 3) break;
            if (px >= py) {
                (b, y, py) = (y, x, px);
                x = b - (b - a) * 618 / 1000;
                px = _try(prey.fangs, start, x);
            } else {
                (a, x, px) = (x, y, py);
                y = a + (b - a) * 618 / 1000;
                py = _try(prey.fangs, start, y);
            }
        }
    }

    function _try(Fang[] calldata fangs, address start, uint256 size) private returns (int256 profit) {
        try this.rehearse{gas: REHEARSAL_GAS}(fangs, start, size) {
            return type(int256).min;
        } catch (bytes memory why) {
            if (why.length != 36 || bytes4(why) != Rehearsed.selector) return type(int256).min;
            assembly ("memory-safe") {
                profit := mload(add(why, 36))
            }
        }
    }

    function _sniff(Scent calldata s) private view {
        if (s.kind == 0) return;
        uint160 price;
        if (s.kind == 4) {
            // `slot0` of a pool is the first word of its state, in the mapping at slot 6 of the PoolManager
            price = uint160(uint256(MANAGER.extsload(keccak256(abi.encode(s.id, uint256(6))))));
        } else {
            (bool ok, bytes memory ret) = s.pool.staticcall(hex"3850c7bd"); // slot0()
            if (!ok || ret.length < 32) revert Cold();
            price = uint160(uint256(bytes32(ret)));
        }
        if (price < s.low || price > s.high) revert Cold();
    }

    function _check(Fang[] calldata fangs, address start) private pure {
        uint256 n = fangs.length;
        if (n < 2 || n > MAX_FANGS) revert BadRoute();
        address at = start;
        for (uint256 i; i < n; ++i) {
            Fang calldata f = fangs[i];
            if (f.kind < 2 || f.kind > 4 || !_same(at, f.tokenIn) || _same(f.tokenIn, f.tokenOut)) revert BadRoute();
            if (f.kind != 4 && (f.tokenIn == ETH || f.tokenOut == ETH)) revert BadRoute();
            at = f.tokenOut;
        }
        if (!_same(at, start)) revert BadRoute();
    }

    // -------------------------------------------------------------------------------------------------- one cycle

    /// @dev Called by the PoolManager. What Zenyx takes in here is on loan until this returns.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(MANAGER) || !_unlocking) revert Stranger();
        _unlocking = false;
        (Fang[] memory fangs, address start, uint256 size, bool rehearsal) =
            abi.decode(data, (Fang[], address, uint256, bool));

        // `amount` of `at` travels along the route: as tokens in this contract when `held`, else as manager credit
        address at = start;
        uint256 amount = size;
        bool held;
        for (uint256 i; i < fangs.length; ++i) {
            Fang memory f = fangs[i];
            bool manager = f.kind == 4;
            if (!held && (at != f.tokenIn || !manager)) {
                amount = _take(at, amount);
                held = true;
            }
            if (at != f.tokenIn) _wrap(at, amount);
            if (manager) {
                if (held) amount = _settle(f.tokenIn, amount);
                held = false;
                amount = _bite4(f, amount, i);
            } else {
                amount = f.kind == 3 ? _bite3(f, amount, i) : _bite2(f, amount);
            }
            at = f.tokenOut;
        }
        if (rehearsal) revert Rehearsed(int256(amount) - int256(size));
        if (amount <= size) revert NoPrey(int256(amount) - int256(size));

        if (at != start) {
            if (!held) MANAGER.take(at, address(this), amount);
            held = true;
            _wrap(at, amount);
        }
        if (held) _settle(start, size);
        else MANAGER.take(start, address(this), amount - size);
        return abi.encode(amount - size);
    }

    function _bite4(Fang memory f, uint256 amount, uint256 i) private returns (uint256) {
        bool down = f.tokenIn < f.tokenOut;
        (address a, address b) = down ? (f.tokenIn, f.tokenOut) : (f.tokenOut, f.tokenIn);
        int256 delta = MANAGER.swap(
            PoolKey(a, b, f.fee, f.tickSpacing, f.hooks),
            SwapParams(down, -int256(amount), down ? MIN_PRICE : MAX_PRICE),
            ""
        );
        (int256 paid, int256 got) = (delta >> 128, int256(int128(delta)));
        if (!down) (paid, got) = (got, paid);
        if (paid != -int256(amount) || got <= 0) revert Partial(i);
        return uint256(got);
    }

    function _bite3(Fang memory f, uint256 amount, uint256 i) private returns (uint256) {
        bool down = f.tokenIn < f.tokenOut;
        uint256 before = IERC20(f.tokenOut).balanceOf(address(this));
        (_creditor, _owedToken, _owed) = (f.pool, f.tokenIn, amount);
        (int256 d0, int256 d1) =
            IV3Pool(f.pool).swap(address(this), down, int256(amount), down ? MIN_PRICE : MAX_PRICE, "");
        if (_creditor != address(0) || (down ? d0 : d1) != int256(amount)) revert Partial(i);
        return IERC20(f.tokenOut).balanceOf(address(this)) - before;
    }

    function _bite2(Fang memory f, uint256 amount) private returns (uint256) {
        bool down = f.tokenIn < f.tokenOut;
        (uint256 r0, uint256 r1,) = IV2Pair(f.pool).getReserves();
        (uint256 rIn, uint256 rOut) = down ? (r0, r1) : (r1, r0);
        _send(f.tokenIn, f.pool, amount);
        // what the pair really received: some tokens take a cut of every transfer
        uint256 kept = (IERC20(f.tokenIn).balanceOf(f.pool) - rIn) * (1_000_000 - f.fee);
        uint256 out = kept * rOut / (rIn * 1_000_000 + kept);
        uint256 before = IERC20(f.tokenOut).balanceOf(address(this));
        IV2Pair(f.pool).swap(down ? 0 : out, down ? out : 0, address(this), "");
        return IERC20(f.tokenOut).balanceOf(address(this)) - before;
    }

    function uniswapV3SwapCallback(int256 d0, int256 d1, bytes calldata) external {
        _payCreditor(d0 > 0 ? d0 : d1);
    }

    function pancakeV3SwapCallback(int256 d0, int256 d1, bytes calldata) external {
        _payCreditor(d0 > 0 ? d0 : d1);
    }

    function _payCreditor(int256 due) private {
        if (msg.sender != _creditor) revert Stranger();
        _creditor = address(0);
        if (due <= 0 || uint256(due) > _owed) revert Stranger();
        _send(_owedToken, msg.sender, uint256(due));
    }

    function _take(address token, uint256 amount) private returns (uint256) {
        if (token == ETH) {
            MANAGER.take(token, address(this), amount);
            return amount;
        }
        uint256 before = IERC20(token).balanceOf(address(this));
        MANAGER.take(token, address(this), amount);
        return IERC20(token).balanceOf(address(this)) - before;
    }

    /// @return what the manager credits, which is less than `amount` for tokens with a transfer tax
    function _settle(address token, uint256 amount) private returns (uint256) {
        MANAGER.sync(token);
        if (token == ETH) return MANAGER.settle{value: amount}();
        _send(token, address(MANAGER), amount);
        return MANAGER.settle();
    }

    function _wrap(address from, uint256 amount) private {
        if (from == ETH) IWETH(WETH).deposit{value: amount}();
        else IWETH(WETH).withdraw(amount);
    }

    function _same(address a, address b) private pure returns (bool) {
        return a == b || (a == ETH && b == WETH) || (a == WETH && b == ETH);
    }

    function _send(address token, address to, uint256 amount) private {
        if (token == ETH) {
            (bool sent,) = to.call{value: amount}("");
            if (!sent) revert SendFailed();
            return;
        }
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        if (!ok || (ret.length == 0 ? token.code.length == 0 : ret.length < 32 || uint256(bytes32(ret)) != 1)) {
            revert SendFailed();
        }
    }

    // ------------------------------------------------------------------------------------------------------ owner

    modifier onlyOwner() {
        if (msg.sender != owner) revert Stranger();
        _;
    }

    /// @notice The share of each profit that goes to the treasury, at most 10%.
    function setTithe(address treasury_, uint16 feeBps_) external onlyOwner {
        _setTithe(treasury_, feeBps_);
    }

    function _setTithe(address treasury_, uint16 feeBps_) private {
        if (feeBps_ > MAX_FEE_BPS || treasury_ == address(this) || (treasury_ == address(0) && feeBps_ != 0)) {
            revert BadSetting();
        }
        (treasury, feeBps) = (treasury_, feeBps_);
        emit Tithe(treasury_, feeBps_);
    }

    function nameHeir(address next) external onlyOwner {
        heir = next;
        emit Heir(next);
    }

    function inherit() external {
        if (msg.sender != heir) revert Stranger();
        (owner, heir) = (msg.sender, address(0));
        emit Owner(msg.sender);
    }

    /// @notice Returns tokens somebody sent here by mistake. Hunts never leave anything behind.
    function rescue(address token, address to, uint256 amount) external onlyOwner {
        if (_hunting) revert Locked();
        if (to == address(0)) revert BadSetting();
        _send(token, to, amount);
    }
}
