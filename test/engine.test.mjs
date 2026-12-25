// The engine against real Uniswap code on a private chain. Run with: npm run test:engine
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeEventLog, decodeFunctionResult, encodeFunctionData, keccak256, encodeAbiParameters, parseAbi } from 'viem';
import { ENGINE_ABI, ETH } from '../src/const.js';
import { Engine, reason } from '../src/engine.js';
import { Rpc } from '../src/rpc.js';
import { ERC20, FACTORY, USDG, WETH, accounts, chain4663 } from './chain.mjs';

const [me, friend] = accounts.map((a) => a.address), NONE = -(2n ** 255n), ONE = 10n ** 18n, CLEAN = { kind: 0, pool: ETH, id: '0x' + '0'.repeat(64), low: 0n, high: 0n };
const V4 = { fee: 500, tickSpacing: 10, hooks: ETH }, PRICE = BigInt(Math.floor(Math.sqrt(1561e6 / 1e18) * 2 ** 48)) << 48n, RANGE = 887220, DEEP = 40_000_000_000_000_000n; // ETH at 1561 USDG, about 1000 ETH on each side
const KEEPER = parseAbi(['struct K { address a; address b; uint24 fee; int24 ts; address hooks; }', 'function open4(K key, uint160 price, int24 range, int256 liquidity)', 'function open3(address factory, address a, address b, uint24 fee, uint160 price, int24 range, uint128 liquidity) returns (address)', 'function push3(address pool, address a, address b, bool down, int256 amount)', 'function wrap(address weth, uint256 amount)']);
const KEY = { a: ETH, b: USDG, fee: V4.fee, ts: V4.tickSpacing, hooks: V4.hooks };
let V3, keeper, c, z, treasury = '0x000000000000000000000000000000000000beef', snap;
const v3 = (tokenIn, tokenOut) => ({ kind: 3, pool: V3, tokenIn, tokenOut, fee: 500, tickSpacing: 0, hooks: ETH });
const v4 = (tokenIn, tokenOut) => ({ kind: 4, pool: ETH, tokenIn, tokenOut, ...V4 });
const v2 = (pool, tokenIn, tokenOut) => ({ kind: 2, pool, tokenIn, tokenOut, fee: 3000, tickSpacing: 0, hooks: ETH });
let cheapV4, cheapV3; // ETH -> USDG -> ETH in both directions
const poolId = keccak256(encodeAbiParameters(['address', 'address', 'uint24', 'int24', 'address'].map((type) => ({ type })), [ETH, USDG, V4.fee, V4.tickSpacing, V4.hooks]));
const scout = async (preys, start, steps) => (await c.pub.simulateContract({ address: z, abi: ENGINE_ABI, functionName: 'scout', args: [preys, start, BigInt(steps)], gas: 400_000_000n })).result;
const strike = (preys, start, steps, { scent = CLEAN, min = 1n, to = me, deadline = 2n ** 40n, gas = 25_000_000n } = {}) => c.send(z, ENGINE_ABI, 'strike', [preys, scent, start, BigInt(steps), min, to, deadline], { gas });
const failure = async (preys, start, steps, { scent = CLEAN, min = 1n, to = me, deadline = 2n ** 40n } = {}) => { try { await c.pub.call({ to: z, account: me, data: encodeFunctionData({ abi: ENGINE_ABI, functionName: 'strike', args: [preys, scent, start, BigInt(steps), min, to, deadline] }), gas: 25_000_000n }); return 'nothing'; } catch (e) { const w = e.walk?.((x) => x.data) || e; return reason({ data: w.data?.data || w.data, message: e.shortMessage }); } };
const bal = (t, a) => (t === ETH ? c.pub.getBalance({ address: a }) : c.read(t, ERC20, 'balanceOf', [a]));
const kill = (r) => r.logs.filter((l) => l.address.toLowerCase() === z.toLowerCase()).map((l) => decodeEventLog({ abi: ENGINE_ABI, ...l }).args)[0];
const empty = async (...tokens) => { for (const t of [ETH, WETH, USDG, ...tokens]) assert.equal(await bal(t, z), 0n, `the engine must keep nothing of ${t}`); };
const gap = (eth) => c.send(keeper, KEEPER, 'push3', [V3, WETH, USDG, true, eth]); // makes ETH cheap on v3

before(async () => {
  c = await chain4663(); for (const a of [me, friend]) await c.raw('anvil_setBalance', [a, '0x' + (100000n * ONE).toString(16)]);
  keeper = await c.deploy('Keeper', 'Mocks'); await c.raw('anvil_setBalance', [keeper, '0x' + (100000n * ONE).toString(16)]); await c.send(keeper, KEEPER, 'wrap', [WETH, 50000n * ONE]); await c.send(USDG, ERC20, 'mint', [keeper, 10n ** 15n]); await c.send(USDG, ERC20, 'mint', [me, 10n ** 9n]);
  await c.send(keeper, KEEPER, 'open4', [KEY, PRICE, RANGE, DEEP]); await c.send(keeper, KEEPER, 'open3', [FACTORY, WETH, USDG, 500, PRICE, RANGE, DEEP]);
  V3 = '0x' + (await c.raw('eth_call', [{ to: FACTORY, data: encodeFunctionData({ abi: parseAbi(['function getPool(address,address,uint24) view returns (address)']), functionName: 'getPool', args: [WETH, USDG, 500] }) }, 'latest'])).slice(26);
  cheapV4 = [v4(ETH, USDG), v3(USDG, WETH)]; cheapV3 = [v3(WETH, USDG), v4(USDG, ETH)];
  z = await c.deploy('Zenyx', 'Zenyx', [me, treasury, 500]); snap = await c.raw('evm_snapshot');
}, { timeout: 120000 });
after(() => c?.stop());
const fresh = async () => { await c.raw('evm_revert', [snap]); snap = await c.raw('evm_snapshot'); };

test('a real gap between v3 and v4 pays the hunter and the treasury', async () => {
  await fresh(); await gap(20n * ONE); const prey = { fangs: cheapV4, low: ONE / 100n, high: 30n * ONE };
  const [[size], [profit]] = await scout([prey], ETH, 14); assert.ok(profit > 0n, `profit ${profit}`);
  const t0 = await bal(ETH, treasury), m0 = await bal(ETH, me), r = await strike([prey], ETH, 14); assert.equal(r.status, 'success');
  const k = kill(r), paid = r.gasUsed * r.effectiveGasPrice; assert.equal(k.profit, profit); assert.equal(k.size, size); assert.equal(k.fee, profit / 20n);
  assert.equal(await bal(ETH, treasury) - t0, k.fee); assert.equal(await bal(ETH, me) - m0 + paid, k.profit - k.fee); await empty();
  console.log(`  size ${Number(size) / 1e18} ETH, profit ${Number(profit) / 1e18} ETH, gas with 14 steps ${r.gasUsed}`);
});
test('the search beats fixed sizes and there is no gap left worth the same trade', async () => {
  await fresh(); await gap(20n * ONE); const prey = { fangs: cheapV4, low: ONE / 100n, high: 30n * ONE }, [, [best]] = await scout([prey], ETH, 16);
  for (const s of [ONE, 3n * ONE, 6n * ONE, 12n * ONE, 25n * ONE]) { const [, [p]] = await scout([{ fangs: cheapV4, low: s, high: s }], ETH, 0); assert.ok(best >= p - best / 100n, `${s} pays ${p}, search found ${best}`); }
  await strike([prey], ETH, 16); assert.equal(await failure([{ ...prey, low: ONE / 2n, high: ONE / 2n }], ETH, 1), 'NoPrey');
});
test('one route at a known size skips the rehearsal', async () => {
  await fresh(); await gap(20n * ONE); const [[size]] = await scout([{ fangs: cheapV4, low: ONE, high: 30n * ONE }], ETH, 10);
  const r = await strike([{ fangs: cheapV4, low: size, high: size }], ETH, 0); assert.equal(r.status, 'success'); await empty(); console.log(`  gas for a direct strike with 2 swaps ${r.gasUsed}`);
});
test('it picks the paying route out of several', async () => {
  await fresh(); await gap(20n * ONE); const r = await strike([{ fangs: cheapV3, low: ONE, high: 30n * ONE }, { fangs: cheapV4, low: ONE, high: 30n * ONE }], ETH, 6); assert.equal(r.status, 'success'); assert.ok(kill(r).profit > 0n); await empty();
});
test('USDG can be the borrowed token', async () => {
  await fresh(); await gap(20n * ONE); const r = await strike([{ fangs: [v3(USDG, WETH), v4(ETH, USDG)], low: 10_000_000n, high: 45_000_000_000n }], USDG, 12); assert.equal(r.status, 'success'); assert.equal(await bal(USDG, treasury), kill(r).fee); await empty();
});
test('v2 pairs and tokens with a transfer tax', async () => {
  await fresh(); const t = await c.deploy('MockToken', 'Mocks', [10_000n]), a = await c.deploy('MockPair', 'Mocks', [WETH, t]), b = await c.deploy('MockPair', 'Mocks', [WETH, t]), sync = parseAbi(['function sync()']);
  await c.send(WETH, ERC20, 'deposit', [], { value: 40n * ONE }); for (const [p, n] of [[a, 2000n], [b, 1000n]]) { await c.send(WETH, ERC20, 'transfer', [p, 20n * ONE]); await c.send(t, ERC20, 'mint', [p, n * ONE]); await c.send(p, sync, 'sync'); }
  const r = await strike([{ fangs: [v2(a, WETH, t), v2(b, t, WETH)], low: ONE / 1000n, high: 20n * ONE }], ETH, 14); assert.equal(r.status, 'success'); assert.ok(kill(r).profit > ONE); await empty(t);
});
test('no gap: it reverts and moves nothing', async () => {
  await fresh(); const m = await bal(USDG, me); for (const f of [cheapV3, cheapV4]) { assert.equal(await failure([{ fangs: f, low: ONE, high: 10n * ONE }], ETH, 4), 'NoPrey'); assert.equal(await failure([{ fangs: f, low: ONE / 2n, high: ONE / 2n }], ETH, 0), 'NoPrey'); } assert.equal(await bal(USDG, me), m);
});
test('a cold scent ends a lost race cheaply', async () => {
  await fresh(); await gap(20n * ONE); const prey = [{ fangs: cheapV4, low: ONE / 2n, high: ONE / 2n }], top = 2n ** 160n - 1n;
  const s3 = BigInt((await c.raw('eth_call', [{ to: V3, data: '0x3850c7bd' }, 'latest'])).slice(0, 66)), word = BigInt(await c.raw('eth_call', [{ to: '0x8366a39cc670b4001a1121b8f6a443a643e40951', data: encodeFunctionData({ abi: parseAbi(['function extsload(bytes32) view returns (bytes32)']), functionName: 'extsload', args: [keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [poolId, 6n]))] }) }, 'latest'])), s4 = word & top;
  for (const [base, p] of [[{ kind: 3, pool: V3, id: CLEAN.id }, s3], [{ kind: 4, pool: ETH, id: poolId }, s4]]) {
    assert.ok(p > 0n); assert.equal(await failure(prey, ETH, 0, { scent: { ...base, low: p, high: p } }), 'nothing'); assert.equal(await failure(prey, ETH, 0, { scent: { ...base, low: p + 1n, high: top } }), 'Cold'); assert.equal(await failure(prey, ETH, 0, { scent: { ...base, low: 0n, high: p - 1n } }), 'Cold');
    const r = await strike(prey, ETH, 0, { scent: { ...base, low: p + 1n, high: top } }); assert.equal(r.status, 'reverted'); assert.ok(r.gasUsed < 60_000n, `cold strike used ${r.gasUsed}`); console.log(`  gas for a lost race, v${base.kind} scent ${r.gasUsed}`);
  }
});
test('limits hold: minimum profit, deadline, recipient, sizes, routes', async () => {
  await fresh(); await gap(20n * ONE); const good = { fangs: cheapV4, low: ONE / 2n, high: ONE / 2n }, bad = async (p, name, start = ETH, o = {}, steps = 1) => assert.equal(await failure([p], start, steps, o), name);
  await bad(good, 'Escaped', ETH, { min: 1000n * ONE }); await bad(good, 'Expired', ETH, { deadline: 1n }); await bad(good, 'BadSetting', ETH, { to: ETH }); await bad(good, 'BadSetting', ETH, { to: z });
  await bad({ ...good, low: 0n }, 'BadSize'); await bad({ ...good, low: 0n, high: 0n }, 'BadSize', ETH, {}, 0); await bad({ ...good, high: 1n }, 'BadSize'); await bad(good, 'BadSize', ETH, {}, 25);
  for (const fangs of [[], [cheapV4[0]], [cheapV4[0], cheapV4[0]], [v3(ETH, USDG), v4(USDG, ETH)], [{ ...cheapV4[0], kind: 5 }, cheapV4[1]], [v4(ETH, WETH), v4(WETH, ETH)], Array(6).fill(cheapV4[0])]) await bad({ ...good, fangs }, 'BadRoute');
  await bad(good, 'BadRoute', USDG);
});
test('pools that lie only make the hunt revert', async () => {
  await fresh(); await gap(20n * ONE); for (const mode of [0n, 1n, 2n, 3n]) { const evil = await c.deploy('EvilPool', 'Mocks', [mode]), f = [{ ...v3(WETH, USDG), pool: evil }, v4(USDG, ETH)]; assert.notEqual(await failure([{ fangs: f, low: ONE / 2n, high: ONE / 2n }], ETH, 0), 'nothing', `mode ${mode}`); assert.equal((await scout([{ fangs: f, low: ONE, high: 2n * ONE }], ETH, 2))[1][0], NONE); }
  const r = await strike([{ fangs: [{ ...v3(WETH, USDG), pool: await c.deploy('EvilPool', 'Mocks', [1n]) }, v4(USDG, ETH)], low: ONE / 2n, high: ONE / 2n }, { fangs: cheapV4, low: ONE, high: 30n * ONE }], ETH, 2); assert.equal(r.status, 'success', 'a trap next to a good route does not stop the hunt'); await empty();
});
test('strangers reach nothing', async () => {
  await fresh(); const no = async (fn, args, from = 1) => assert.equal((await c.send(z, fn.abi, fn.name, args, { from, gas: 900_000n })).status, 'reverted', fn.name), own = (name) => ({ abi: ENGINE_ABI, name }), raw = parseAbi(['function unlockCallback(bytes) returns (bytes)', 'function uniswapV3SwapCallback(int256,int256,bytes)', 'function pancakeV3SwapCallback(int256,int256,bytes)', 'function rehearse((uint8 kind,address pool,address tokenIn,address tokenOut,uint24 fee,int24 tickSpacing,address hooks)[] f,address,uint256)']), r = (name) => ({ abi: raw, name });
  await no(r('unlockCallback'), ['0x']); await no(r('uniswapV3SwapCallback'), [1n, 0n, '0x']); await no(r('pancakeV3SwapCallback'), [1n, 0n, '0x']); await no(r('rehearse'), [cheapV4, ETH, ONE]);
  await no(own('setTithe'), [friend, 0]); await no(own('nameHeir'), [friend]); await no(own('inherit'), []); await no(own('rescue'), [ETH, friend, 0n]); await assert.rejects(c.pub.call({ account: friend, to: z, value: 1n }));
});
test('the owner can do only what the source says', async () => {
  await fresh(); const own = (fn, a, from = 0) => c.send(z, ENGINE_ABI, fn, a, { from, gas: 900_000n });
  assert.equal((await own('setTithe', [treasury, 1001])).status, 'reverted'); assert.equal((await own('setTithe', [ETH, 1])).status, 'reverted'); assert.equal((await own('setTithe', [ETH, 0])).status, 'success');
  await gap(20n * ONE); const r = await strike([{ fangs: cheapV4, low: ONE, high: 30n * ONE }], ETH, 8); assert.equal(kill(r).fee, 0n);
  await c.send(USDG, ERC20, 'transfer', [z, 5n]); await own('rescue', [USDG, friend, 5n]); assert.equal(await bal(USDG, friend), 5n);
  await own('nameHeir', [friend]); assert.equal((await own('inherit', [], 1)).status, 'success'); assert.equal((await own('setTithe', [me, 0])).status, 'reverted');
});
test('bait that pays only a simulation does not fool a rehearsal', async () => {
  await fresh(); const x = await c.deploy('MockToken', 'Mocks', [0n]); const pay = async (p, n) => { await c.send(WETH, ERC20, 'transfer', [p, n]); };
  await c.send(WETH, ERC20, 'deposit', [], { value: 100n * ONE }); const bait = await c.deploy('BaitPair', 'Mocks', [WETH, x]), pair = await c.deploy('MockPair', 'Mocks', [WETH, x]); await pay(bait, 40n * ONE); await pay(pair, 20n * ONE); await c.send(x, ERC20, 'mint', [bait, 100n * ONE]); await c.send(x, ERC20, 'mint', [pair, 20n * ONE]); await c.send(pair, parseAbi(['function sync()']), 'sync');
  await c.send(bait, parseAbi(['function sync()']), 'sync'); const prey = [{ fangs: [v2(bait, WETH, x), v2(pair, x, WETH)], low: ONE / 10n, high: ONE }];
  const data = encodeFunctionData({ abi: ENGINE_ABI, functionName: 'scout', args: [prey, ETH, 4n] }), naive = decodeFunctionResult({ abi: ENGINE_ABI, functionName: 'scout', data: await c.raw('eth_call', [{ to: z, data, gas: '0x5f5e100', gasPrice: '0x0' }, 'latest']) }); assert.ok(naive[1][0] > 0n, 'the bait works on a bare call');
  const [r] = await new Engine(new Rpc(c.url, { gapMs: 0 })).scout(prey, ETH, 4); assert.ok(r.profit === null || r.profit <= 0n, `fooled: ${r.profit}`);
});
