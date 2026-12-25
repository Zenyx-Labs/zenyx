// Minimal JSON-RPC client for the research scripts: batches, retries, bounded concurrency.
export const RPC = process.env.ZENYX_RPC || 'https://rpc.mainnet.chain.robinhood.com';
let id = 0, next = 0, gap = 400; // ms between requests; grows when the node says 429, shrinks when it is happy
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function turn() { const at = Math.max(Date.now(), next); next = at + gap; await nap(at - Date.now()); }
export async function send(body, tries = 8) {
  for (let i = 0; ; i++) {
    await turn();
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      if (r.ok) { gap = Math.max(300, gap * 0.98); return await r.json(); }
      if (r.status === 429) { gap = Math.min(5000, gap * 2); next = Math.max(next, Date.now() + 1000 * (Number(r.headers.get('retry-after')) || 1)); }
      if (i >= tries) throw new Error(`HTTP ${r.status}`);
    } catch (e) { if (i >= tries) throw e; }
    await nap(Math.min(5000, 250 * 2 ** i));
  }
}
export async function rpc(method, params = []) {
  const j = await send({ jsonrpc: '2.0', id: ++id, method, params });
  if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code });
  return j.result;
}
export async function pool(items, n, fn) {
  const out = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < items.length) { const i = k++; out[i] = await fn(items[i], i); } }));
  return out;
}
