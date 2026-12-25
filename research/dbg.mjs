import { Den } from '../src/den.js'; import { Rpc } from '../src/rpc.js'; import { CHAIN, TOPIC, ETH } from '../src/const.js'; import { Engine } from '../src/engine.js'; import { rivals } from '../src/backtest.js';
const rpc = new Rpc(CHAIN.rpc, { gapMs: 50 }), hex = (n) => '0x' + n.toString(16); const A = 145997600, B = 145998330, den = new Den(); const logs = [];
for (let a = A - 6000; a <= B; a += 3000) logs.push(...await rpc.call('eth_getLogs', [{ fromBlock: hex(a), toBlock: hex(Math.min(B, a + 2999)), topics: [[TOPIC.v2, TOPIC.v3, TOPIC.v4]] }]));
den.block = B; den.absorb(logs); await den.identify(rpc); const eth = den.ethUsd(); const rv = rivals(logs.filter((l) => Number(l.blockNumber) >= A), den, eth).filter((r) => r.usd > 0.04);
const rate = (r) => { // best loop over exactly the rival's pools
  const f = den.sense(new Set(r.pools), {}).filter((x) => x.hops.every((h) => r.pools.includes(h.p.id)))[0]; return f ? `loop $${f.usd.toFixed(3)} edge ${(f.edge * 100).toFixed(2)}%` : 'no loop'; };
for (const r of rv) {
  const d2 = [`before block: `]; den.absorb(logs.filter((l) => Number(l.blockNumber) < r.block)); d2.push(rate(r));
  const inb = logs.filter((l) => Number(l.blockNumber) === r.block), at = inb.findIndex((l) => l.transactionHash === r.hash); den.absorb(inb.slice(0, at)); d2.push('| just before tx:', rate(r));
  const p = r.pools.map((id) => den.pools.get(id)); console.log(r.block, '$' + r.usd.toFixed(3), d2.join(' '), '| tx index', Number(inb[at].transactionIndex), p.map((x) => `v${x.kind}:${x.fee}/${x.swapFee ?? ''}${x.hooks && x.hooks !== ETH ? 'H' : ''}`).join(' '));
}
// why do finds fail? sample at one block
den.absorb(logs); den.block = B; const e = new Engine(rpc); const f = den.sense(new Set([...den.pools.keys()]), { minUsd: 0.05, limit: 14 });
const res = await e.rehearse(f, 5, hex(B)); for (const [x, r] of res) console.log(`$${x.usd.toFixed(2)} edge ${(x.edge * 100).toFixed(1)}% -> ${r.profit === null ? 'cannot trade' : Number(r.profit) / Number(r.size) * 100 + '% at ' + Number(r.size) / x.size}`, x.hops.map((h) => `v${h.p.kind}:${h.p.fee}/${h.p.swapFee ?? ''}${h.p.hooks && h.p.hooks !== ETH ? 'H' : ''} age ${B - h.p.block}`).join(' | '));
