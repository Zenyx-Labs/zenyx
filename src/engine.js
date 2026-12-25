// Everything that talks to the Zenyx contract: rehearsals, bids and transactions.
import { decodeErrorResult, decodeFunctionResult, encodeFunctionData } from './vendor/viem.js';
import { BASES, ENGINE_ABI, ETH } from './const.js';
import { RUNTIME } from './engine-code.js';
export { GAS, bid, gasFor } from './bid.js';

// Some hooks pay well when they notice a simulation (no sender, no gas price) and take the money when the trade is real.
// So a rehearsal looks like a transaction: from a funded wallet, at a gas price, to an address nobody can list in advance.
const dice = () => '0x' + [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');
const GHOST = dice(), WALLET = dice(), PURSE = { balance: '0x56bc75e2d63100000' };
const NONE = -(2n ** 255n), ZERO32 = '0x' + '0'.repeat(64);
export const big = (n) => BigInt(Math.max(0, Math.floor(n)).toLocaleString('fullwide', { useGrouping: false }));

export function fangs(find) {
  return find.hops.map(({ p, from }) => {
    const up = from === p.a; // the pool's own token addresses, because v2 and v3 pools hold WETH and v4 pools hold ETH
    return { kind: p.kind, pool: p.kind === 4 ? ETH : p.id, tokenIn: up ? p.t0 : p.t1, tokenOut: up ? p.t1 : p.t0, fee: p.fee, tickSpacing: p.spacing || 0, hooks: p.hooks || ETH };
  });
}

/** The price of the pool that opened the gap must not have moved so far that the gap is gone. */
export function scentOf(find) {
  const h = find.hops.find((x) => x.p.id === find.moved && x.p.kind !== 2) || find.hops.find((x) => x.p.kind !== 2);
  if (!h) return { kind: 0, pool: ETH, id: ZERO32, low: 0n, high: 0n };
  const slack = BigInt(Math.round(Math.sqrt(1 + find.edge) * 1e9)), up = h.from === h.p.a, s = h.p.sqrt, top = 2n ** 160n - 1n;
  return { kind: h.p.kind, pool: h.p.kind === 3 ? h.p.id : ETH, id: h.p.kind === 4 ? h.p.id : ZERO32, low: up ? (s * 1_000_000_000n) / slack : 0n, high: up ? top : (s * slack) / 1_000_000_000n };
}

export class Engine {
  constructor(rpc, address = null, wallet = null) { this.rpc = rpc; this.address = address; this.wallet = wallet || WALLET; }

  /** Best size and profit of routes that share a start token, on the state after `block`. Nothing is sent. */
  async scout(preys, start, steps, block = 'latest') {
    const data = encodeFunctionData({ abi: ENGINE_ABI, functionName: 'scout', args: [preys, start, BigInt(steps)] });
    const params = [{ from: this.wallet, to: this.address || GHOST, data, gas: '0x1dcd6500', gasPrice: '0x5f5e100' }, block, { [this.wallet]: PURSE, ...(this.address ? {} : { [GHOST]: { code: RUNTIME } }) }];
    const [sizes, profits] = decodeFunctionResult({ abi: ENGINE_ABI, functionName: 'scout', data: await this.rpc.call('eth_call', params) });
    return sizes.map((size, i) => ({ size, profit: profits[i] === NONE ? null : profits[i] }));
  }

  /** Rehearses finds at the sizes the den worked out and a little around them. */
  async rehearse(finds, steps = 7, block = 'latest') {
    const out = new Map();
    await Promise.all(Object.keys(BASES).map(async (start) => {
      const l = finds.filter((f) => f.start === start); if (!l.length) return;
      // the node caps the gas of one call, so a long list goes out in pieces, and a piece that still fails goes one by one
      const ask = async (part) => {
        try { const r = await this.scout(part.map(preyOf), start, steps, block); part.forEach((f, i) => out.set(f, r[i])); }
        catch (e) { if (!/gas/i.test(e.message)) throw e; if (part.length === 1) out.set(part[0], { size: 0n, profit: null }); else for (const f of part) await ask([f]); }
      };
      for (let i = 0; i < l.length; i += 3) await ask(l.slice(i, i + 3));
    }));
    return out;
  }

  strikeData({ find, size, steps = 0, minProfit, to, deadline }) {
    const prey = steps ? preyOf(find) : { fangs: fangs(find), low: size, high: size };
    return encodeFunctionData({ abi: ENGINE_ABI, functionName: 'strike', args: [[prey], scentOf(find), find.start, BigInt(steps), minProfit, to, BigInt(deadline)] });
  }
}
export const preyOf = (f) => { const low = big(f.size / 8); return { fangs: fangs(f), low: low || 1n, high: big(f.size * 1.6) || 2n }; };

export function reason(e) {
  if (e?.data && e.data.length >= 10) try { const d = decodeErrorResult({ abi: ENGINE_ABI, data: e.data }); return d.errorName; } catch { /* not ours */ }
  return e?.message || String(e);
}
