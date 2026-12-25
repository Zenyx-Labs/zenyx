// No chain, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Den, curve } from '../src/den.js';
import { bid, big, scentOf } from '../src/engine.js';
import { clean } from '../src/hunter.js';
import { ETH, TOPIC, USDG, WETH } from '../src/const.js';

const T = '0x' + '11'.repeat(20), Q96 = 2n ** 96n, id = (n) => '0x' + String(n).padStart(40, '0');
const v2 = (n, t0, t1, r0, r1) => ({ id: id(n), kind: 2, t0, t1, fee: 3000, r0, r1, block: 1 });
function den() { const d = new Den(); d.block = 1; d.add({ id: id(1), kind: 3, t0: WETH, t1: USDG, fee: 100, sqrt: BigInt(Math.floor(Math.sqrt(1500e6 / 1e18) * 2 ** 96)), liq: 4e16, block: 1 }); return d; }
const run = (hops, x) => hops.reduce((a, h) => { const [i, o] = h.from === h.p.a ? [h.p.x, h.p.y] : [h.p.y, h.p.x], g = a * (1 - h.p.fee / 1e6); return (o * g) / (i + g); }, x);

test('the price of ETH comes from the deepest pool', () => assert.ok(Math.abs(den().ethUsd() - 1500) < 1));
test('two pools that disagree make a loop, and the size is the best one', () => {
  const d = den(); d.add(v2(2, WETH, T, 10e18, 1000e18)); d.add(v2(3, WETH, T, 10e18, 900e18)); const [f, ...rest] = d.sense([id(2)]); assert.ok(f); assert.equal(rest.length, 0); assert.equal(f.hops[0].p.id, id(2));
  assert.ok(Math.abs(run(f.hops, f.size) - f.size - f.profit) < f.profit * 1e-6); for (const k of [0.5, 0.9, 1.1, 2]) assert.ok(run(f.hops, f.size * k) - f.size * k < f.profit);
});
test('pools that agree within their fees make no loop', () => { const d = den(); d.add(v2(2, WETH, T, 10e18, 1000e18)); d.add(v2(3, WETH, T, 10e18, 996e18)); assert.equal(d.sense([id(2)]).length, 0); });
test('three and four swaps are found from the pool that moved', () => {
  const U = '0x' + '22'.repeat(20); let d = den(); d.add(v2(2, WETH, T, 10e18, 1000e18)); d.add(v2(3, USDG, T, 15000e6, 900e18)); assert.equal(d.sense([id(3)])[0].hops.length, 3);
  d = den(); d.add(v2(2, WETH, T, 10e18, 1000e18)); d.add(v2(3, T, U, 1000e18, 1000e18)); d.add(v2(4, USDG, U, 15000e6, 800e18)); const f = d.sense([id(3)])[0]; assert.equal(f.hops.length, 4); assert.deepEqual(f.hops.map((h) => h.from).slice(1), f.hops.map((h) => h.to).slice(0, -1)); assert.equal(f.hops.at(-1).to, f.start);
});
test('chained curves equal the swaps one by one', () => { const d = den(); d.add(v2(2, WETH, T, 7e18, 500e18)); d.add(v2(3, USDG, T, 9000e6, 700e18)); const p = (n) => d.pools.get(id(n)), hops = [{ p: p(2), from: ETH, to: T }, { p: p(3), from: T, to: USDG }, { p: p(1), from: USDG, to: ETH }], [a, b, c] = curve(hops, d); for (const x of [1e15, 1e18, 5e18]) assert.ok(Math.abs((a * x) / (b + c * x) / run(hops, x) - 1) < 1e-9); });
test('swap logs move prices, unknown pools wait, junk is ignored', () => {
  const d = den(); d.add(v2(2, WETH, T, 10e18, 1000e18)); const w = (n) => BigInt(n).toString(16).padStart(64, '0');
  const m = d.absorb([{ topics: [TOPIC.v2], address: id(2), data: '0x' + w(5e18) + w(2e18), blockNumber: '0x9' }, { topics: [TOPIC.v2], address: id(9), data: '0x' + w(1) + w(1), blockNumber: '0x9' }, { topics: ['0x00'], address: id(2), data: '0x', blockNumber: '0x9' }]);
  assert.deepEqual([...m], [id(2)]); assert.equal(d.pools.get(id(2)).x, 5e18); assert.equal(d.unknown.size, 1);
});
test('a pool that never trades is marked as a trap, a proven one is not', () => {
  const d = den(); d.add(v2(2, WETH, T, 10e18, 1000e18)); d.add(v2(3, WETH, T, 10e18, 500e18)); const [f] = d.sense([id(2)]); d.good.add(id(3)); d.judge(f, false); assert.ok(d.trapped(id(2))); assert.ok(!d.trapped(id(3))); assert.equal(d.sense([id(3)]).length, 0); d.block += 40_000; assert.ok(!d.trapped(id(2)));
});
test('a bid leaves a profit and never risks more than allowed', () => {
  const o = { hops: 3, baseFee: 2e7, ethUsd: 1500, share: 0.5, maxLossUsd: 0.05 }; let last = 0;
  for (const profitUsd of [0.03, 0.1, 1, 50]) { const b = bid({ ...o, profitUsd }); assert.ok(b.netUsd > 0); assert.ok(b.costUsd <= 0.0500001, `${b.costUsd}`); assert.ok(b.tipWei >= last); last = b.tipWei; }
  assert.equal(bid({ ...o, profitUsd: 0.001 }), null); assert.equal(bid({ ...o, profitUsd: 5, maxLossUsd: 0.001 }), null, 'gas alone is over the limit');
});
test('the scent accepts the price now and refuses a closed gap, in both directions', () => {
  for (const [r0, r1] of [[900e18, 1], [1100e18, 2]]) { const d = den(), sq = (x) => BigInt(Math.floor(Math.sqrt(x) * 2 ** 48)) << 48n; d.add({ id: id(5), kind: 3, t0: WETH, t1: T, fee: 500, sqrt: sq(100), liq: 1e20, block: 1 }); d.add({ id: id(6), kind: 3, t0: WETH, t1: T, fee: 500, sqrt: sq(Number(r0) / 1e19), liq: 1e20, block: 1 }); const [f] = d.sense([id(5)]), s = scentOf(f), p = sq(100); assert.equal(s.pool, id(5)); assert.ok(p >= s.low && p <= s.high); const gone = f.hops.find((h) => h.p.id === id(5)).from === ETH ? sq(80) : sq(125); assert.ok(gone < s.low || gone > s.high, `${r1}`); }
});
test('big keeps whole numbers and never goes negative', () => { assert.equal(big(1e21), 10n ** 21n); assert.equal(big(-5), 0n); assert.equal(big(1.9), 1n); });
test('token names cannot paint the terminal', () => { const s = clean('\x1b[31mFREE\u202eETH\n'); assert.ok(!/[\x00-\x1f\u202e]/.test(s || '')); });
test('the key file opens with its password only and never holds the key in the clear', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'zenyx-')); process.env.ZENYX_HOME = dir; delete process.env.ZENYX_KEY;
  try { const k = await import('../src/keys.js?t'); assert.throws(() => k.newKey('short')); const a = k.newKey('correct horse'); assert.equal(k.openKey('correct horse').address, a); assert.throws(() => k.openKey('wrong horse'), /password/); assert.throws(() => k.newKey('correct horse'), /already/); assert.ok(!/0x[0-9a-f]{64}/.test(readFileSync(join(dir, 'key.json'), 'utf8'))); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});
test('the shipped engine is the compiled source', async (t) => { const f = new URL('../out/Zenyx.sol/Zenyx.json', import.meta.url); if (!existsSync(f)) return t.skip('run npm run build:engine'); const { RUNTIME, CREATION } = await import('../src/engine-code.js'), j = JSON.parse(readFileSync(f)); assert.equal(RUNTIME, j.deployedBytecode.object); assert.equal(CREATION, j.bytecode.object); });
test('a hooked pool that keeps lying becomes a trap, and one win clears its name', () => {
  const d = den(), p = { id: 'x', kind: 4, hooks: T }, f = { hops: [{ p }, { p: d.pools.get(id(1)) }] }; d.settle(f, false); d.settle(f, false); d.settle(f, true); d.settle(f, false); d.settle(f, false); assert.ok(!d.trapped('x')); d.settle(f, false); assert.ok(d.trapped('x')); assert.ok(!d.trapped(id(1)));
});
