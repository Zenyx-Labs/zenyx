import { readFileSync, writeFileSync } from 'node:fs';
import { encodeFunctionData, decodeFunctionResult, parseAbi } from 'viem';
import { rpc } from './rpc.mjs';
const d = JSON.parse(readFileSync('research/swaps.json')); const pools = JSON.parse(readFileSync('research/pools.json'));
const kind = new Map(d.swaps.filter((s) => s[4] !== 4).map((s) => [s[5], s[4]])); const ids = [...kind.keys()].filter((p) => !pools[p]);
const fns = ['token0', 'token1', 'fee', 'factory'];
const abi = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)', 'function fee() view returns (uint24)', 'function factory() view returns (address)', 'function aggregate3((address target,bool allowFailure,bytes callData)[] c) payable returns ((bool success,bytes returnData)[])']);
const cd = Object.fromEntries(fns.map((f) => [f, encodeFunctionData({ abi, functionName: f })]));
for (let i = 0; i < ids.length; i += 120) { const g = ids.slice(i, i + 120);
  const r = decodeFunctionResult({ abi, functionName: 'aggregate3', data: await rpc('eth_call', [{ to: '0xcA11bde05977b3631167028862bE2a173976CA11', data: encodeFunctionData({ abi, functionName: 'aggregate3', args: [g.flatMap((p) => fns.map((f) => ({ target: p, allowFailure: true, callData: cd[f] })))] }) }, 'latest']) });
  g.forEach((p, k) => { const v = fns.map((f, j) => { const x = r[k * 4 + j]; try { return String(decodeFunctionResult({ abi, functionName: f, data: x.returnData })).toLowerCase(); } catch { return null; } }); if (v[0]) pools[p] = { kind: kind.get(p), t0: v[0], t1: v[1], fee: Number(v[2] || 0), factory: v[3] }; });
}
writeFileSync('research/v4.json', JSON.stringify({ pools })); console.log('v2/v3', ids.length, Object.values(pools).filter((p) => p.kind < 4).length);
const f = {}; for (const p of Object.values(pools)) if (p.kind < 4) { const k = p.kind + ' ' + p.factory; f[k] = (f[k] || 0) + 1; } console.log(Object.entries(f).sort((a, b) => b[1] - a[1]).slice(0, 12));
