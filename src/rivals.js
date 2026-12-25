import { BASES, ETH, TOPIC } from './const.js';
const usdOf = (start, raw, ethUsd) => (start === ETH ? (Number(raw) / 1e18) * ethUsd : Number(raw) / 1e6);

/** Closed loops that other people really traded: [{ hash, block, usd, pools }] */
export function rivals(logs, den, ethUsd) {
  const tx = new Map(), out = [];
  const sign = (h) => BigInt.asIntN(256, BigInt('0x' + h));
  for (const l of logs) { if (l.topics[0] === TOPIC.v2) { (tx.get(l.transactionHash) || tx.set(l.transactionHash, []).get(l.transactionHash)).v2 = true; continue; }
    const id = (l.topics[0] === TOPIC.v4 ? l.topics[1] : l.address).toLowerCase(), p = den.pools.get(id), w = l.data.slice(2).match(/.{64}/g); if (!p) continue; const k = l.topics[0] === TOPIC.v4 ? 1 : -1;
    (tx.get(l.transactionHash) || tx.set(l.transactionHash, []).get(l.transactionHash)).push({ id, p, block: Number(l.blockNumber), d0: k * Number(sign(w[0])), d1: k * Number(sign(w[1])) }); }
  for (const [hash, l] of tx) {
    if (l.v2 || new Set(l.map((s) => s.id)).size < 2) continue; const net = {}, gross = {};
    for (const s of l) for (const [t, d] of [[s.p.a, s.d0], [s.p.b, s.d1]]) { net[t] = (net[t] || 0) + d; gross[t] = (gross[t] || 0) + Math.abs(d) / 2; }
    const b = Object.keys(net).filter((t) => BASES[t] && net[t] > 0).sort((x, y) => net[y] / gross[y] - net[x] / gross[x])[0];
    if (b && net[b] < gross[b] * 0.5 && Object.keys(net).every((t) => t === b || Math.abs(net[t]) < gross[t] * 0.03)) out.push({ hash, block: l[0].block, usd: usdOf(b, net[b], ethUsd), pools: l.map((s) => s.id) });
  }
  return out;
}
