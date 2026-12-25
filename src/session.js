// One hunt that the terminal, the dashboard, or both can watch.
import { CHAIN } from './const.js';
import { DEFAULTS, Hunter } from './hunter.js';
import { readConfig, writeConfig } from './keys.js';
import { Rpc } from './rpc.js';

/** The limits a person may set: [lowest, highest, steps for the arrow keys]. */
export const LIMITS = {
  minNetUsd: [0, 1000, [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 5]], tipShare: [0, 0.95, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]], maxLossUsd: [0.01, 1000, [0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5]],
  dailyGasUsd: [0, 1e5, [0.5, 1, 2, 5, 10, 25, 50]], maxTradeUsd: [1, 1e7, [250, 500, 1000, 2500, 5000, 10000, 50000]],
};
export const STYLES = {
  careful: { minNetUsd: 0.1, tipShare: 0.3, maxLossUsd: 0.02, dailyGasUsd: 0.5, maxTradeUsd: 1000 },
  steady: Object.fromEntries(Object.keys(LIMITS).map((k) => [k, DEFAULTS[k]])),
  bold: { minNetUsd: 0.02, tipShare: 0.8, maxLossUsd: 0.5, dailyGasUsd: 10, maxTradeUsd: 50000 },
};
export function checkRules(r) { const out = {}; for (const [k, v] of Object.entries(r || {})) { const l = LIMITS[k]; if (!l) continue; const n = Number(v); if (!Number.isFinite(n) || n < l[0] || n > l[1]) throw new Error(`${k} must be between ${l[0]} and ${l[1]}.`); out[k] = n; } return out; }

export class Session {
  #ears = new Set(); #run = null;
  constructor({ rpcUrl = CHAIN.rpc, sender = CHAIN.sequencer, engine = null, rules = {}, feed = CHAIN.feed } = {}) { Object.assign(this, { rpcUrl, sender, engine, feed }); this.rules = { ...DEFAULTS, ...rules }; this.state = 'idle'; this.live = false; this.log = []; this.head = 0; this.since = 0; this.ethUsd = null; this.pools = 0; this.traps = 0; this.stats = {}; this.address = null; this.map = null; }
  get payout() { return readConfig().payout || null; }
  get own() { return this.rpcUrl !== CHAIN.rpc; }
  get burnt() { const b = readConfig().budget; return b?.day === new Date().toISOString().slice(0, 10) ? b.burnt : 0; }
  listen(f) { this.#ears.add(f); return () => this.#ears.delete(f); }
  #tell(e) { e.t ??= Date.now(); if (e.type === 'block') this.head = e.block; else if (e.type === 'map') this.map = e; else { this.log.push(e); if (this.log.length > 900) this.log.shift(); } if (e.type === 'warm') Object.assign(this, { ethUsd: e.ethUsd, pools: e.pools, traps: e.traps, head: e.block }); for (const f of this.#ears) f(e); }
  #set(state) { this.state = state; this.#tell({ type: 'state', state }); }
  setRules(r) { if (this.live && this.state !== 'idle') throw new Error('Stop the live hunt before you change its limits.'); const ok = checkRules(r); Object.assign(this.rules, ok); if (this.hunter) Object.assign(this.hunter.rules, ok); writeConfig({ rules: Object.fromEntries(Object.keys(LIMITS).map((k) => [k, this.rules[k]])) }); return this.rules; }
  start({ account = null, seconds = Infinity } = {}) {
    if (this.state !== 'idle') return this.#run; if (account && !this.engine) throw new Error('A live hunt needs an engine. Deploy one with: zenyx deploy');
    const rpc = new Rpc(this.rpcUrl, { gapMs: this.own ? 0 : 90 }); this.live = Boolean(account); this.address = account?.address || null; this.since = Date.now(); this.log = []; this.#set('warming');
    const h = (this.hunter = new Hunter({ rpc, sender: account ? new Rpc(this.sender, { gapMs: 0, retries: 0 }) : rpc, engine: this.engine, account, feed: this.feed, payout: this.payout, rules: this.rules, budget: readConfig().budget, saveBudget: (budget) => writeConfig({ budget }), watch: true, on: (e) => { if ((e.type === 'block' || e.type === 'warm') && this.state === 'warming') this.#set('hunting'); this.#tell(e); } })); this.stats = h.stats; this.rpc = rpc;
    this.#run = h.run({ seconds }).catch((e) => this.#tell({ type: 'error', message: e.message })).then(() => { this.hunter = null; this.live = false; this.#set('idle'); return this.stats; }); return this.#run;
  }
  /** Goes live. A hunt that is already watching keeps everything it learned. */
  async arm(account) {
    if (!this.engine) throw new Error('A live hunt needs the contract. Deploy it first.'); if (this.live) throw new Error('This hunt is live already.'); if (this.arming) throw new Error('Already going live.'); this.arming = true;
    try {
      this.start(); for (let i = 0; this.state !== 'hunting'; i++) { if (this.state === 'idle' || i > 1200) throw new Error(this.log.findLast((e) => e.type === 'error')?.message || 'The hunt did not start.'); await new Promise((ok) => setTimeout(ok, 100)); }
      const h = this.hunter; h.engine.address = this.engine; h.sender = new Rpc(this.sender, { gapMs: 0, retries: 0 }); await h.arm(account, this.payout); this.live = true; this.address = account.address; this.since = Date.now(); this.#tell({ type: 'state', state: this.state });
    } finally { this.arming = false; }
  }
  async disarm() { if (!this.live || !this.hunter) return; await this.hunter.disarm(); this.live = false; this.address = null; this.since = Date.now(); this.#tell({ type: 'disarmed' }); this.#tell({ type: 'state', state: this.state }); }
  async stop() { if (!this.hunter) return; this.hunter.stop = true; this.#set('stopping'); await this.#run; }
  snapshot() { return { state: this.state, live: this.live, own: this.own, engine: this.engine, payout: this.payout, address: this.address, head: this.head, since: this.since, ethUsd: this.hunter?.den.ethUsd() || this.ethUsd, pools: this.hunter?.den.pools.size || this.pools, traps: this.hunter?.den.traps.size ?? this.traps, latency: this.rpc?.latency ?? null, burnt: this.burnt, rules: Object.fromEntries(Object.keys(LIMITS).map((k) => [k, this.rules[k]])), stats: this.stats }; }
}
