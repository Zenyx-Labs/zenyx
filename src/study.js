// A long look back that needs no archive node: the den's own arithmetic decides, block by block.
// Tested against the engine, its estimates are within about one percent when a route trades at all.
import { BASES, ETH, TOPIC } from './const.js';
import { Den, curve } from './den.js';
import { Engine, bid } from './engine.js';
import { rivals } from './rivals.js';
import { vet } from './hunter.js';
const hex = (n) => '0x' + n.toString(16);

export async function study({ rpc, engine = null, blocks = 36000, warm = 6000, minUsd = 0.05, tipShare = 0.5, maxLossUsd = 0.05, on = () => {} }) {
  const e = new Engine(rpc, engine), den = new Den(), head = Number(await rpc.call('eth_blockNumber')) - 5, from = head - blocks + 1, logs = [];
  for (let a = from - warm; a <= head; a += 3000) { logs.push(...await rpc.call('eth_getLogs', [{ fromBlock: hex(a), toBlock: hex(Math.min(head, a + 2999)), topics: [[TOPIC.v2, TOPIC.v3, TOPIC.v4]] }])); on({ type: 'read', done: Math.min(1, (a + 3000 - from + warm) / (blocks + warm)) }); }
  den.block = head; den.absorb(logs); await den.identify(rpc); await vet(den, e, { rounds: 25 }); // the traps are learned today and applied to the past
  den.absorb(logs.filter((l) => Number(l.blockNumber) < from)); for (const id of den.traps.keys()) den.traps.set(id, Infinity);
  const during = new Map(); for (const l of logs) { const b = Number(l.blockNumber); if (b >= from) (during.get(b) || during.set(b, []).get(b)).push(l); }
  const ethUsd = den.ethUsd(), open = [], out = [], cool = new Map(), usd = (f, raw) => (f.start === ETH ? (raw / 1e18) * ethUsd : raw / 1e6);
  const now = (f) => { const [a, b, c] = curve(f.hops, den); return usd(f, (a * f.size) / (b + c * f.size) - f.size); };
  for (let block = from; block <= head; block++) {
    den.block = block; const l = during.get(block); const moved = l ? den.absorb(l) : new Set();
    for (let i = open.length - 1; i >= 0; i--) { const o = open[i], age = block - o.block; o.at[age] = now(o.f); if (age >= 3 || o.at[age] <= 0) { for (let k = age; k <= 3; k++) o.at[k] ??= 0; open.splice(i, 1); } }
    if (!moved.size) continue; const [f] = den.sense(moved, { minUsd }).filter((x) => (cool.get(x.key) || 0) < block); if (!f) continue; // one per block: loops through the same gap are the same prey
    cool.set(f.key, block + 5); const o = { block, usd: f.usd, legs: f.hops.length, kinds: f.hops.map((h) => h.p.kind).join(''), at: [f.usd], f }; open.push(o); out.push(o);
  }
  for (const o of out) { for (let k = 1; k <= 3; k++) o.at[k] ??= 0; o.bid = bid({ profitUsd: o.usd, hops: o.legs, baseFee: 2e7, ethUsd, share: tipShare, maxLossUsd }); o.ghost = o.at[3] > o.usd * 0.5; }
  const real = out.filter((o) => !o.ghost), ghosts = out.filter((o) => o.ghost);
  // a gap nobody closes is either untradeable or worth a second look, so the engine gets the last word
  const still = ghosts.filter((o) => now(o.f) > minUsd).slice(-12); let leftovers = 0; for (const [, r] of await e.rehearse(still.map((o) => o.f))) if (r.profit > 0n) leftovers++;
  for (const o of out) delete o.f;
  const theirs = rivals([...during.values()].flat(), den, ethUsd), sum = (l, g) => l.reduce((a, x) => a + g(x), 0);
  return { from, to: head, minutes: (blocks * 0.117) / 60, ethUsd, pools: den.pools.size, traps: den.traps.size, swaps: logs.length, prey: real, ghosts: { count: ghosts.length, checked: still.length, tradeable: leftovers },
    total: { count: real.length, usd: sum(real, (o) => o.usd) }, after: [1, 2, 3].map((k) => ({ blocks: k, count: real.filter((o) => o.at[k] > 0.02).length, usd: sum(real, (o) => Math.max(0, o.at[k])) })), rivals: { count: theirs.length, usd: sum(theirs, (o) => o.usd) } };
}
