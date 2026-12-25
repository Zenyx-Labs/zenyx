// Boils eight measured hours down to what the website replays. Usage: node tools/replay.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const a = JSON.parse(readFileSync('research/arbs.json')), ETH = 1526, usd = (x) => x.profit * (x.base === 'ETH' ? ETH : 1), from = 145745677, blocks = 246000;
const loops = a.map((x) => ({ b: x.block - from, u: usd(x), l: x.lag, n: x.legs })).filter((x) => x.u > 0 && x.b >= 0).sort((p, q) => p.b - q.b);
const bin = [[0, 0], [1, 1], [2, 4], [5, Infinity]].map(([lo, hi]) => { const l = loops.filter((x) => x.l >= lo && x.l <= hi); return { lo, count: l.length, usd: +l.reduce((s, x) => s + x.u, 0).toFixed(2) }; });
const sorted = loops.map((x) => x.u).sort((p, q) => p - q), over = (n) => loops.filter((x) => x.u >= n).length;
const shown = loops.filter((x) => x.u >= 0.05);
writeFileSync('web/src/replay.json', JSON.stringify({ from, blocks, swaps: 373072, pools: 4494, ethUsd: ETH, total: { count: loops.length, usd: +loops.reduce((s, x) => s + x.u, 0).toFixed(2) }, median: +sorted[sorted.length >> 1].toFixed(3), over: { 1: over(1), 10: over(10) }, bins: bin, left: Array.from({ length: 13 }, (_, k) => +loops.filter((x) => x.l >= k).reduce((s, x) => s + x.u, 0).toFixed(2)), loops: shown.map((x) => [x.b, +x.u.toFixed(2), Math.min(x.l ?? 9, 9), x.n]) }));
console.log(loops.length, shown.length, JSON.stringify(bin), sorted[sorted.length >> 1], over(1), over(10));
