import { readFileSync, writeFileSync } from 'node:fs';
const d = JSON.parse(readFileSync('research/swaps.json')); const v4 = JSON.parse(readFileSync('research/v4.json')).pools;
const pools = { ...v4, ...d.pools }; writeFileSync('research/pools.json', JSON.stringify(pools));
console.log('pools known', Object.keys(pools).length, 'v2/v3', Object.values(pools).filter((p) => p.kind < 4).length);
const WETH = '0x0bd7d308f8e1639fab988df18a8011f41eacad73', USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168', Z = '0x' + '0'.repeat(40);
const n = (t) => (t === Z ? WETH : t); const base = { [WETH]: ['ETH', 1e18], [USDG]: ['USDG', 1e6] };
const tx = new Map(); let unknown = 0;
for (const s of d.swaps) { if (!pools[s[5]]?.t0) { unknown++; continue; } (tx.get(s[3]) || tx.set(s[3], []).get(s[3])).push(s); }
const arbs = []; let multi = 0;
for (const [h, l] of tx) {
  if (l.length < 2) continue; multi++;
  const net = {}, gross = {};
  for (const s of l) { const p = pools[s[5]]; for (const [t, a] of [[n(p.t0), Number(s[6])], [n(p.t1), Number(s[7])]]) { net[t] = (net[t] || 0) + a; gross[t] = (gross[t] || 0) + Math.abs(a) / 2; } }
  const toks = Object.keys(net); const b = toks.filter((t) => base[t] && gross[t]).sort((x, y) => net[y] / gross[y] - net[x] / gross[x])[0]; if (!b) continue;
  if (new Set(l.map((s) => s[5])).size < 2) continue;
  if (!toks.every((t) => t === b || Math.abs(net[t]) < gross[t] * 0.03)) continue;
  if (Math.abs(net[b]) > gross[b] * 0.5) continue;
  arbs.push({ h, block: l[0][0], idx: l[0][1], legs: l.length, base: base[b][0], profit: net[b] / base[b][1], size: gross[b] / base[b][1], kinds: l.map((s) => s[4]).join(''), pools: l.map((s) => s[5]), toks });
}
const ETH = 1526; const usd = (a) => a.profit * (a.base === 'ETH' ? ETH : 1);
console.log('txs', tx.size, 'multi-swap', multi, 'unknown swaps', unknown, 'closed loops', arbs.length, 'hours', (d.head - d.from) * 0.117 / 3600);
const win = arbs.filter((a) => a.profit > 0); const q = (l, p) => l[Math.floor((l.length - 1) * p)];
const u = win.map(usd).sort((a, b) => a - b); console.log('winning', win.length, 'total $', u.reduce((a, b) => a + b, 0).toFixed(2), 'p10/50/90/99/max', [.1, .5, .9, .99, 1].map((p) => q(u, p)?.toFixed(4)));
console.log('>$0.05', u.filter((x) => x > .05).length, '>$1', u.filter((x) => x > 1).length, '>$10', u.filter((x) => x > 10).length);
const by = (f) => Object.entries(win.reduce((m, a) => { const k = f(a); (m[k] ||= [0, 0]); m[k][0]++; m[k][1] += usd(a); return m; }, {})).sort((a, b) => b[1][1] - a[1][1]).slice(0, 12).map(([k, v]) => `${k}: ${v[0]} $${v[1].toFixed(2)}`);
console.log('legs', by((a) => a.legs)); console.log('kinds', by((a) => a.kinds)); 
// latency: blocks between the last earlier swap in any of the route's pools and the winning transaction
const last = new Map(); const gaps = []; const wset = new Map(win.map((a) => [a.h, a])); const seen = new Set();
for (const s of [...d.swaps].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])) {
  const a = wset.get(s[3]); if (a && !seen.has(s[3])) { seen.add(s[3]); const prev = Math.max(...a.pools.map((p) => last.get(p) || 0)); if (prev) { a.lag = a.block - prev; gaps.push(a.lag); } }
  if (!a) last.set(s[5], s[0]); else for (const p of a.pools) last.set(p, s[0]);
}
gaps.sort((a, b) => a - b); console.log('lag blocks p10/25/50/75/90', [.1, .25, .5, .75, .9].map((p) => q(gaps, p)));
for (const [lo, hi] of [[0, 0], [1, 1], [2, 4], [5, 9], [10, 30], [31, 1e9]]) { const g = win.filter((a) => a.lag >= lo && a.lag <= hi); console.log(`lag ${lo}-${hi}`, g.length, '$' + g.reduce((s, a) => s + usd(a), 0).toFixed(2)); }
win.sort((a, b) => usd(b) - usd(a)); writeFileSync('research/arbs.json', JSON.stringify(win));
console.log(win.slice(0, 12).map((a) => `${a.h.slice(0, 12)} $${usd(a).toFixed(2)} size ${a.size.toFixed(2)} ${a.base} legs ${a.kinds} lag ${a.lag}`).join('\n'));
