// Replays past blocks through the same den and the same engine code, one block at a time.
import { BASES, ETH, TOPIC } from './const.js';
import { Den, node } from './den.js';
import { Engine, bid, fangs } from './engine.js';
import { vet } from './hunter.js';
import { rivals } from './rivals.js';
const hex = (n) => '0x' + n.toString(16);
const usdOf = (start, raw, ethUsd) => (start === ETH ? (Number(raw) / 1e18) * ethUsd : Number(raw) / 1e6);

export async function backtest({ rpc, engine = null, blocks = 1500, warm = 6000, minUsd = 0.05, end = null, on = () => {} }) {
  const e = new Engine(rpc, engine), den = new Den(), head = end || Number(await rpc.call('eth_blockNumber')) - 5, from = head - blocks + 1, logs = [];
  for (let a = from - warm; a <= head; a += 3000) logs.push(...await rpc.call('eth_getLogs', [{ fromBlock: hex(a), toBlock: hex(Math.min(head, a + 2999)), topics: [[TOPIC.v2, TOPIC.v3, TOPIC.v4]] }]));
  const before = logs.filter((l) => Number(l.blockNumber) < from), during = new Map();
  for (const l of logs) { const b = Number(l.blockNumber); if (b >= from) (during.get(b) || during.set(b, []).get(b)).push(l); }
  den.block = head; den.absorb(logs); await den.identify(rpc); den.absorb(before); den.block = from; const traps = await vet(den, e, { block: hex(from) }); // tokens of all pools first, then the prices as they were
  const ethUsd = den.ethUsd(), others = rivals([...during.values()].flat(), den, ethUsd); on({ type: 'loaded', pools: den.pools.size, swaps: logs.length, traps, rivals: others.length });
  // first the den alone, in order; then the rehearsals, which can overlap because the past does not move
  const cool = new Map(), seen = [], jobs = [], tally = { from, to: head, sensed: 0, rehearsed: 0, alive: 0, usd: 0, kept: 0, keptUsd: 0 };
  for (const [block, l] of [...during].sort((x, y) => x[0] - y[0])) {
    den.block = block; const finds = den.sense(den.absorb(l), { minUsd }).filter((f) => (cool.get(f.key) || 0) < block).slice(0, 6);
    for (const f of finds) { cool.set(f.key, block + 10); f.hops = f.hops.map((h) => ({ ...h, p: { ...h.p } })); }
    tally.sensed += finds.length; for (const start of Object.keys(BASES)) { const g = finds.filter((f) => f.start === start); if (g.length) jobs.push({ block, start, g }); }
  }
  on({ type: 'sensed', finds: tally.sensed, jobs: jobs.length }); let k = 0; const bad = new Map();
  await Promise.all(Array.from({ length: 6 }, async () => { while (k < jobs.length) {
    const { block, start, g } = jobs[k++], ask = g.filter((f) => (bad.get(f.key) || 0) < 2 && !f.hops.some((h) => den.traps.has(h.p.id))); if (!ask.length) continue; // a route that failed twice is left alone
    const r = await e.rehearse(ask, 6, hex(block)); tally.rehearsed += ask.length; let best = null;
    for (const [f, x] of r) { den.judge(f, x.profit !== null); if (x.profit === null || x.profit <= 0n) { bad.set(f.key, (bad.get(f.key) || 0) + 1); continue; } const usd = usdOf(start, x.profit, ethUsd); if (!best || usd > best.usd) best = { f, x, usd }; }
    if (!best) continue; const b = bid({ profitUsd: best.usd, hops: best.f.hops.length, baseFee: 2e7, ethUsd, share: 0.5, maxLossUsd: 0.05 });
    const [late] = await e.scout([{ fangs: fangs(best.f), low: best.x.size, high: best.x.size }], start, 0, hex(Math.min(head, block + 2)));
    const left = late.profit > 0n ? usdOf(start, late.profit, ethUsd) : 0; tally.alive++; tally.usd += best.usd; if (left > 0.02) { tally.kept++; tally.keptUsd += left; }
    const taker = others.find((o) => o.block > block && o.block <= block + 3 && best.f.hops.some((h) => o.pools.includes(h.p.id)));
    const row = { block, usd: best.usd, guess: best.f.usd, left, legs: best.f.hops.length, kinds: best.f.hops.map((h) => h.p.kind).join(''), pools: best.f.hops.map((h) => h.p.id), bid: b, taker: taker?.usd ?? null }; seen.push(row); on({ type: 'prey', ...row });
  } }));
  return { ...tally, ethUsd, seen, rivals: others };
}
export { node };
