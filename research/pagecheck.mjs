// Does the page's smaller den catch the same closed gaps as the full one?
import { Den } from '../src/den.js'; import { Rpc } from '../src/rpc.js'; import { rivals } from '../src/rivals.js'; import { TOPIC, CHAIN } from '../src/const.js';
const s = await (await fetch('http://127.0.0.1:4663/api/den')).json(), page = new Den(); for (const p of s.pools) page.add({ ...p, sqrt: p.sqrt && BigInt(p.sqrt) });
const rpc = new Rpc(CHAIN.rpc), hex = (n) => '0x' + n.toString(16), logs = [], N = 9000;
for (let a = s.block - N; a <= s.block; a += 3000) logs.push(...await rpc.call('eth_getLogs', [{ fromBlock: hex(a), toBlock: hex(Math.min(s.block, a + 2999)), topics: [[TOPIC.v2, TOPIC.v3, TOPIC.v4]] }]));
const full = new Den(); full.block = s.block; full.absorb(logs); await full.identify(rpc);
const f = rivals(logs, full, s.ethUsd), p = new Set(rivals(logs, page, s.ethUsd).map((k) => k.hash)), big = f.filter((k) => k.usd >= 0.005);
console.log(JSON.stringify({ minutes: +(N * 0.1 / 60).toFixed(0), swaps: logs.length, full: f.length, page: p.size, fullOver: big.length, pageOver: big.filter((k) => p.has(k.hash)).length, missed: big.filter((k) => !p.has(k.hash)).map((k) => [k.usd.toFixed(3), k.pools.filter((x) => !page.pools.has(x)).length]) }));
