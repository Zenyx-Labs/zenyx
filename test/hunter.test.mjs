// A whole hunt on the private chain: read swaps, find the gap, sign, land, count.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAbi, encodeFunctionData } from 'viem';
import { ENGINE_ABI, ETH } from '../src/const.js';
import { Hunter } from '../src/hunter.js';
import { Rpc } from '../src/rpc.js';
import { ERC20, FACTORY, USDG, WETH, accounts, chain4663 } from './chain.mjs';
const ONE = 10n ** 18n, PRICE = BigInt(Math.floor(Math.sqrt(1561e6 / 1e18) * 2 ** 48)) << 48n, DEEP = 40_000_000_000_000_000n, KEY = { a: ETH, b: USDG, fee: 500, ts: 10, hooks: ETH };
const KEEPER = parseAbi(['struct K { address a; address b; uint24 fee; int24 ts; address hooks; }', 'function open4(K key, uint160 price, int24 range, int256 liquidity)', 'function open3(address factory, address a, address b, uint24 fee, uint160 price, int24 range, uint128 liquidity) returns (address)', 'function push3(address pool, address a, address b, bool down, int256 amount)', 'function push4(K key, bool down, int256 amount)', 'function wrap(address weth, uint256 amount)']);
let c, z, keeper, pool, snap; const push = (eth) => c.send(keeper, KEEPER, 'push3', [pool, WETH, USDG, true, eth]);
before(async () => {
  c = await chain4663({ port: 8711 }); const rich = '0x' + (100000n * ONE).toString(16); await c.raw('anvil_setBalance', [accounts[0].address, rich]); await c.raw('anvil_setBalance', [accounts[1].address, rich]); keeper = await c.deploy('Keeper', 'Mocks'); await c.raw('anvil_setBalance', [keeper, rich]);
  await c.send(keeper, KEEPER, 'wrap', [WETH, 50000n * ONE]); await c.send(USDG, ERC20, 'mint', [keeper, 10n ** 15n]); await c.send(keeper, KEEPER, 'open4', [KEY, PRICE, 887220, DEEP]); await c.send(keeper, KEEPER, 'open3', [FACTORY, WETH, USDG, 500, PRICE, 887220, DEEP]);
  pool = '0x' + (await c.raw('eth_call', [{ to: FACTORY, data: encodeFunctionData({ abi: parseAbi(['function getPool(address,address,uint24) view returns (address)']), functionName: 'getPool', args: [WETH, USDG, 500] }) }, 'latest'])).slice(26);
  z = await c.deploy('Zenyx', 'Zenyx', [accounts[0].address, accounts[0].address, 500]); await push(ONE / 100n); await c.send(keeper, KEEPER, 'push4', [KEY, true, ONE / 100n]); snap = await c.raw('evm_snapshot');
}, { timeout: 60000 });
after(() => c?.stop());
async function hunt({ rules, budget, armed = true, during, seconds = 6 }) {
  await c.raw('evm_revert', [snap]); snap = await c.raw('evm_snapshot'); const events = [], on = (e) => { if (e.type !== 'block') events.push(e); };
  const h = new Hunter({ rpc: new Rpc(c.url, { gapMs: 0, retries: 0 }), engine: z, account: armed ? accounts[1] : null, feed: null, budget, rules: { warmBlocks: 60, maxTradeUsd: 1e6, ...rules }, on });
  const run = h.run({ seconds }); while (!events.some((e) => e.type === (armed ? 'armed' : 'warm'))) { await new Promise((ok) => setTimeout(ok, 30)); if (h.stop) break; } await during(h, events); const stats = await run; return { stats, events, h };
}
const until = async (events, type, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { const e = events.find((x) => x.type === type); if (e) return e; await new Promise((ok) => setTimeout(ok, 30)); } assert.fail(`no ${type} in ${JSON.stringify(events)}`); };

test('it sees a gap, strikes and keeps the profit', async () => {
  const { stats, events, h } = await hunt({ during: async (h, ev) => { await push(20n * ONE); await until(ev, 'kill'); h.stop = true; } });
  const prey = events.find((e) => e.type === 'prey'), kill = events.find((e) => e.type === 'kill'); assert.ok(kill.netUsd > 100, `kept ${kill.netUsd}`); assert.ok(Math.abs(kill.wonUsd - prey.profitUsd * 0.95) < prey.profitUsd * 0.01); assert.equal(stats.killed, 1);
  const f = h.den.pools.size; assert.equal(f, 2); console.log(`  prey $${prey.profitUsd.toFixed(2)}, kept $${kill.netUsd.toFixed(2)}, tip ${prey.tipGwei.toFixed(3)} gwei`);
});
test('instinct strikes on the local estimate alone', async () => {
  const { events } = await hunt({ rules: { instinct: true }, during: async (h, ev) => { await push(20n * ONE); await until(ev, 'kill'); h.stop = true; } }); assert.ok(!events.some((e) => e.type === 'prey')); assert.ok(events.find((e) => e.type === 'kill').netUsd > 100);
});
test('a lost race costs less than the limit', async () => {
  const { stats, events } = await hunt({ rules: { maxLossUsd: 0.05 }, during: async (h, ev) => {
    const add = ev.push; ev.push = (e) => { if (e.type === 'escaped') h.stop = true; return add.call(ev, e); }; // one strike only: on a busy computer a second one could land before the stop
    const real = h.sender; h.sender = { call: async (m, p) => { await c.send(keeper, KEEPER, 'push4', [KEY, true, 20n * ONE]); await c.send(keeper, KEEPER, 'push3', [pool, WETH, USDG, false, 31000n * 10n ** 6n]); return real.call(m, p); } }; // somebody closes the gap first
    await push(20n * ONE); await until(ev, 'escaped'); h.stop = true; } });
  const e = events.find((x) => x.type === 'escaped'); assert.ok(e.gasUsd <= 0.055, `lost ${e.gasUsd}`); assert.equal(stats.killed, 0); console.log(`  a lost race cost $${e.gasUsd.toFixed(4)}`);
});
test('the daily gas limit stops the strikes', async () => { const { stats, events } = await hunt({ rules: { dailyGasUsd: 0 }, during: async (h, ev) => { await push(20n * ONE); await until(ev, 'rest'); h.stop = true; } }); assert.equal(stats.struck, 0); assert.ok(events.some((e) => e.type === 'rest')); });
test('a paper hunt never sends anything', async () => {
  const n = await c.raw('eth_getTransactionCount', [accounts[1].address, 'latest']); const { events } = await hunt({ armed: false, during: async (h, ev) => { await push(20n * ONE); await until(ev, 'prey'); for (let i = 0; i < 4; i++) await c.raw('evm_mine'); await until(ev, 'paper'); h.stop = true; } });
  assert.equal(events.find((e) => e.type === 'paper').alive, true); assert.equal(await c.raw('eth_getTransactionCount', [accounts[1].address, 'latest']), n);
});
test('a restart does not refill the daily gas budget', async () => {
  const { stats } = await hunt({ budget: { day: new Date().toISOString().slice(0, 10), burnt: 1.9999 }, during: async (h, ev) => { await push(20n * ONE); await until(ev, 'rest'); h.stop = true; } }); assert.equal(stats.struck, 0);
});
