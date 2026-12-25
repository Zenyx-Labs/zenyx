// Downloads every v2, v3 and v4 swap of the last day and the tokens of each pool.
import { writeFileSync } from 'node:fs';
import { decodeAbiParameters, encodeFunctionData, decodeFunctionResult, parseAbi } from 'viem';
import { rpc, pool } from './rpc.mjs';
const T = { v3: '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67', v4: '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f', v2: '0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822' };
const INIT = '0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438';
const MGR = '0x8366a39CC670B4001A1121B8F6A443A643e40951', MC = '0xcA11bde05977b3631167028862bE2a173976CA11';
const BLOCKS = Number(process.argv[2] || 246000), STEP = 6000;
const head = Number(await rpc('eth_blockNumber')), from = head - BLOCKS, hex = (n) => '0x' + n.toString(16);
const jobs = []; for (let a = from; a < head; a += STEP) jobs.push([a, Math.min(head, a + STEP - 1)]);
const s18 = (h) => BigInt.asIntN(256, BigInt('0x' + h));
const logs = async (a, b) => {
  try { return await rpc('eth_getLogs', [{ fromBlock: hex(a), toBlock: hex(b), topics: [[T.v2, T.v3, T.v4]] }]); }
  catch (e) { if (b - a < 50 || !e.code || !/more than|too many|limit|size|result/i.test(e.message)) throw e; const m = (a + b) >> 1; return [...await logs(a, m), ...await logs(m + 1, b)]; }
};
let t0 = Date.now(); const swaps = [];
await pool(jobs, 1, async ([a, b]) => { for (const l of await logs(a, b)) {
  const w = l.data.slice(2).match(/.{64}/g); let kind, p, a0, a1;
  if (l.topics[0] === T.v3) { kind = 3; p = l.address; a0 = -s18(w[0]); a1 = -s18(w[1]); }
  else if (l.topics[0] === T.v4) { kind = 4; p = l.topics[1]; a0 = s18(w[0]); a1 = s18(w[1]); }
  else { kind = 2; p = l.address; a0 = s18(w[2]) - s18(w[0]); a1 = s18(w[3]) - s18(w[1]); }
  swaps.push([Number(l.blockNumber), Number(l.transactionIndex), Number(l.logIndex), l.transactionHash, kind, p.toLowerCase(), String(a0), String(a1), kind === 4 && w[5] ? Number(BigInt('0x' + w[5])) : 0]);
} });
writeFileSync('research/swaps.json', JSON.stringify({ from, head, swaps, pools: {} }));
console.log('swaps', swaps.length, (Date.now() - t0) / 1000, 's');
const pools = {}, ids = new Map(swaps.map((s) => [s[5], s[4]]));
const v23 = [...ids].filter((x) => x[1] !== 4).map((x) => x[0]), v4 = [...ids].filter((x) => x[1] === 4).map((x) => x[0]);
const abi = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)', 'function fee() view returns (uint24)', 'function factory() view returns (address)', 'function aggregate3((address target,bool allowFailure,bytes callData)[] c) payable returns ((bool success,bytes returnData)[])']);
const groups = []; for (let i = 0; i < v23.length; i += 100) groups.push(v23.slice(i, i + 100));
await pool(groups, 1, async (g) => {
  const fns = ['token0', 'token1', 'fee', 'factory'];
  const data = encodeFunctionData({ abi, functionName: 'aggregate3', args: [g.flatMap((p) => fns.map((f) => ({ target: p, allowFailure: true, callData: encodeFunctionData({ abi, functionName: f }) })))] });
  const r = decodeFunctionResult({ abi, functionName: 'aggregate3', data: await rpc('eth_call', [{ to: MC, data }, 'latest']) });
  g.forEach((p, i) => { const v = fns.map((f, j) => { const x = r[i * 4 + j]; try { return x.success ? String(decodeFunctionResult({ abi, functionName: f, data: x.returnData })).toLowerCase() : null; } catch { return null; } }); pools[p] = { kind: ids.get(p), t0: v[0], t1: v[1], fee: Number(v[2] || 0), factory: v[3] }; });
});
const g4 = []; for (let i = 0; i < v4.length; i += 50) g4.push(v4.slice(i, i + 50));
await pool(g4, 1, async (g) => { for (let a = 0; a < head; a += 10_000_000) {
  if (g.every((x) => pools[x])) break; const hi = head - a, lo = Math.max(0, hi - 9_999_999);
  for (const l of await rpc('eth_getLogs', [{ address: MGR, fromBlock: hex(lo), toBlock: hex(hi), topics: [INIT, g] }]).catch((e) => { console.log(e.message.slice(0, 120)); return []; })) {
    const [fee, ts, hooks] = decodeAbiParameters([{ type: 'uint24' }, { type: 'int24' }, { type: 'address' }], '0x' + l.data.slice(2, 194));
    pools[l.topics[1].toLowerCase()] = { kind: 4, t0: '0x' + l.topics[2].slice(26), t1: '0x' + l.topics[3].slice(26), fee, ts, hooks: hooks.toLowerCase(), born: Number(l.blockNumber) };
  } } });
console.log('pools', Object.keys(pools).length, 'of', ids.size, (Date.now() - t0) / 1000, 's');
writeFileSync('research/swaps.json', JSON.stringify({ from, head, swaps, pools }));
