// What Zenyx can find out about the machine and the chain. Used by the start screen, the setup and `zenyx doctor`.
import { CHAIN } from '../const.js';
import { Rpc } from '../rpc.js';
export async function latency(url, tries = 5) { const rpc = new Rpc(url, { gapMs: 0, retries: 0 }), t = [], id = Number(await rpc.call('eth_chainId')); for (let i = 0; i < tries; i++) { const s = performance.now(); await rpc.call('eth_blockNumber'); t.push(performance.now() - s); } return { id, ms: t.sort((a, b) => a - b)[tries >> 1] }; }
export const feed = (ms = 6000) => new Promise((ok) => { const w = new WebSocket(CHAIN.feed), k = setTimeout(() => { w.close(); ok(0); }, ms); w.onmessage = (m) => { try { const l = JSON.parse(m.data).messages; if (l?.length) { clearTimeout(k); w.close(); ok(l.at(-1).sequenceNumber); } } catch { /* keep-alive */ } }; w.onerror = () => { clearTimeout(k); ok(0); }; });
export const lag = (ms) => Math.max(1, Math.ceil((2 * ms) / CHAIN.blockMs));
