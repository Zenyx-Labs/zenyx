// JSON-RPC over HTTP. Requests are spaced out, and a 429 slows everything down instead of being hammered.
import { decodeFunctionResult, encodeFunctionData } from './vendor/viem.js';
import { MULTICALL, READ_ABI } from './const.js';

const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
export class RpcError extends Error { constructor(e) { super(e.message || 'RPC error'); this.code = e.code; this.data = typeof e.data === 'string' ? e.data : e.data?.data; } }

export class Rpc {
  #id = 0; #next = 0; #gap;
  constructor(url, { gapMs = 60, timeoutMs = 12000, retries = 4 } = {}) { Object.assign(this, { url, gapMs, timeoutMs, retries }); this.#gap = gapMs; this.latency = null; this.calls = 0; this.limited = 0; }
  async #post(body) {
    for (let i = 0; ; i++) {
      const at = Math.max(Date.now(), this.#next); this.#next = at + this.#gap; if (at > Date.now()) await nap(at - Date.now());
      let wait = Math.min(4000, 200 * 2 ** i);
      try {
        const t = performance.now(); this.calls++;
        const r = await fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs) });
        if (r.ok) { const j = await r.json(); const ms = performance.now() - t; this.latency = this.latency === null ? ms : this.latency * 0.9 + ms * 0.1; this.#gap = Math.max(this.gapMs, this.#gap * 0.95); return j; }
        if (r.status === 429) { this.limited++; this.#gap = Math.min(3000, Math.max(200, this.#gap * 2)); wait = Math.max(wait, 1000 * (Number(r.headers.get('retry-after')) || 1)); }
        if (i >= this.retries) throw new Error(`The node answered HTTP ${r.status}`);
      } catch (e) { if (i >= this.retries) throw e; }
      await nap(wait);
    }
  }
  async call(method, params = []) { const j = await this.#post({ jsonrpc: '2.0', id: ++this.#id, method, params }); if (j.error) throw new RpcError(j.error); return j.result; }
  async multicall(calls) { // [{ to, fn, args }] -> decoded value or null
    const out = [];
    for (let i = 0; i < calls.length; i += 400) {
      const part = calls.slice(i, i + 400);
      const data = encodeFunctionData({ abi: READ_ABI, functionName: 'aggregate3', args: [part.map((c) => ({ target: c.to, allowFailure: true, callData: encodeFunctionData({ abi: READ_ABI, functionName: c.fn, args: c.args || [] }) }))] });
      const r = decodeFunctionResult({ abi: READ_ABI, functionName: 'aggregate3', data: await this.call('eth_call', [{ to: MULTICALL, data }, 'latest']) });
      r.forEach((x, k) => { try { out.push(x.success ? decodeFunctionResult({ abi: READ_ABI, functionName: part[k].fn, data: x.returnData }) : null); } catch { out.push(null); } });
    }
    return out;
  }
}
