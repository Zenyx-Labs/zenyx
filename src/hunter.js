// The hunt: listen to the sequencer, keep the den current, rehearse what looks good, bid and strike.
import { BASES, CHAIN, ENGINE_ABI, ETH, TOPIC } from './const.js';
import { Den, node } from './den.js';
import { Engine, bid, big, fangs, reason } from './engine.js';
import { rivals } from './rivals.js';
import { decodeEventLog, encodeFunctionData, keccak256 } from './vendor/viem.js';

const hex = (n) => '0x' + n.toString(16), nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const SWAPS = [[TOPIC.v2, TOPIC.v3, TOPIC.v4]];
export const DEFAULTS = {
  minNetUsd: 0.02, // after the tip and gas
  tipShare: 0.5, // of the expected profit
  maxLossUsd: 0.05, // the most one failed strike may cost, gas and tip
  dailyGasUsd: 2, // stop for the day after burning this much
  maxTradeUsd: 5000, // flash-borrowed, never yours
  instinct: false, // strike on the den's own estimate, without asking a node first
  warmBlocks: 6000,
};

export class Hunter {
  /** account: a viem account, or null for a paper hunt. payout: who gets the profit, the account itself if empty. on: (event) => void. watch: also tell what others closed */
  constructor({ rpc, sender = rpc, engine = null, account = null, rules = {}, feed = CHAIN.feed, payout = null, budget = {}, saveBudget = () => {}, watch = false, on = () => {} }) {
    Object.assign(this, { rpc, sender, account, payout, feedUrl: feed, watch, on }); this.rules = { ...DEFAULTS, ...rules };
    this.engine = new Engine(rpc, engine, account?.address); this.den = new Den(); this.names = new Map([[ETH, 'ETH'], ...Object.entries(BASES).map(([a, b]) => [a, b.symbol])]);
    this.head = 0; this.read = 0; this.stop = false; this.cool = new Map(); this.nonce = null; this.baseFee = 2e7; this.feeBps = 0;
    this.stats = { blocks: 0, swaps: 0, sensed: 0, rehearsed: 0, prey: 0, preyUsd: 0, escaped: 0, struck: 0, killed: 0, netUsd: 0, gasUsd: 0 };
    this.day = budget.day || null; this.burnt = budget.burnt || 0; this.saveBudget = saveBudget; this.pending = new Set(); // the budget outlives a restart
  }

  async run({ seconds = Infinity } = {}) {
    if (this.account && !this.engine.address) throw new Error('A live hunt needs the address of a deployed engine.');
    await this.warm(); const until = Date.now() + seconds * 1000; this.#listen();
    if (this.account) await this.#ready(this.account);
    while (!this.stop && Date.now() < until) {
      try { if (!this.live) this.head = Math.max(this.head, Number(await this.rpc.call('eth_blockNumber'))); if (this.head > this.read) await this.#round(); else await nap(15); if (!this.live) await nap(250); }
      catch (e) { this.on({ type: 'error', message: reason(e) }); await nap(500); }
    }
    this.stop = true; this.socket?.close(); await Promise.allSettled(this.pending); return this.stats;
  }

  /** Fills the den from the swaps of the last minutes. */
  async warm() {
    this.head = Number(await this.rpc.call('eth_blockNumber')); this.read = this.head; const logs = [];
    for (let to = this.head, left = this.rules.warmBlocks; left > 0 && to >= 0; left -= 3000, to -= 3000) logs.unshift(...await this.rpc.call('eth_getLogs', [{ fromBlock: hex(Math.max(0, to - Math.min(left, 3000) + 1)), toBlock: hex(to), topics: SWAPS }]));
    this.den.block = this.head; this.den.absorb(logs); await this.den.identify(this.rpc); const traps = await vet(this.den, this.engine);
    this.on({ type: 'warm', traps, block: this.head, pools: this.den.pools.size, tokens: this.den.near.size, swaps: logs.length, ethUsd: this.den.ethUsd() });
    if (this.watch) this.#later(this.#past(logs).then(() => this.#draw()));
  }
  /** What others closed in the swaps that were just read, so a new screen does not start empty. */
  async #past(logs) {
    const list = rivals(logs, this.den, this.den.ethUsd() || 0).filter((k) => k.usd >= 0.01 && k.usd < 1e5).slice(-300); if (!list.length) return;
    const first = Number(logs[0].blockNumber), time = async (n) => Number((await this.rpc.call('eth_getBlockByNumber', [hex(n), false])).timestamp) * 1000, [a, b] = await Promise.all([time(first), time(this.head)]), at = (n) => Math.min(Date.now(), a + ((n - first) / Math.max(1, this.head - first)) * (b - a));
    await this.#name({ hops: list.flatMap((k) => k.pools.map((id) => ({ p: this.den.pools.get(id) }))).filter((h) => h.p) }).catch(() => {}); for (const k of list) this.on({ ...this.#rival(k), old: true, t: at(k.block) });
  }
  /** Tokens and pools for the picture of the chain: the pools that moved last. */
  async #draw() {
    this.drawn = Date.now(); const pools = [...this.den.pools.values()].filter((p) => !this.den.trapped(p.id)).sort((x, y) => y.block - x.block).slice(0, 260); if (!pools.length) return;
    await this.#name({ hops: pools.map((p) => ({ p })) }).catch(() => {}); const at = new Map(), of = (t) => { if (!at.has(t)) at.set(t, { t, n: this.names.get(t) || t.slice(0, 6), d: 0 }); at.get(t).d++; return t; }; for (const p of pools) { of(p.a); of(p.b); }
    this.on({ type: 'map', tokens: [...at.values()].sort((x, y) => y.d - x.d), pools: pools.map((p) => ({ id: p.id, k: p.kind, a: p.a, b: p.b })) });
  }

  /** Turns a hunt that only watches into a live one, without learning the pools again. */
  async arm(account, payout = null) { if (this.account) throw new Error('This hunt is live already.'); if (!this.engine.address) throw new Error('A live hunt needs the address of a deployed engine.'); await this.#ready(account); this.engine.wallet = account.address; this.payout = payout; for (const k of Object.keys(this.stats)) this.stats[k] = 0; this.account = account; }
  /** Back to watching. A strike that is on its way is still counted. */
  async disarm() { this.halt = true; try { while (this.busy) await nap(50); this.account = null; this.feeBps = 0; } finally { this.halt = false; } }


  // Each feed message is one block. It only says that there is something new to read: the logs come from the node.
  #listen() {
    if (this.stop || !this.feedUrl) return; let quiet;
    const ws = (this.socket = new WebSocket(this.feedUrl)); const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => ws.close(), 10000); quiet.unref?.(); };
    ws.onopen = alive;
    ws.onmessage = (m) => { alive(); try { const l = JSON.parse(m.data).messages; if (l?.length) { this.live = true; this.head = Math.max(this.head, l.at(-1).sequenceNumber); } } catch { /* keep-alive frames */ } };
    ws.onerror = () => {}; ws.onclose = () => { this.live = false; clearTimeout(quiet); if (!this.stop) setTimeout(() => this.#listen(), 2000).unref?.(); };
  }

  async #round() {
    const from = this.read + 1, to = Math.min(this.head, this.read + 3000);
    let logs; try { logs = await this.rpc.call('eth_getLogs', [{ fromBlock: hex(from), toBlock: hex(to), topics: SWAPS }]); }
    catch (e) { if (/beyond|unknown block|not found|after last/i.test(e.message)) { await nap(20); return; } throw e; } // the feed can be ahead of the node
    this.read = to; this.den.block = to; this.stats.blocks += to - from + 1; this.stats.swaps += logs.length;
    if (this.watch) this.#others(rivals(logs, this.den, this.den.ethUsd() || 0).filter((k) => !this.ours?.has(k.hash) && k.usd >= 0.01 && k.usd < 1e5));
    const moved = this.den.absorb(logs); this.on({ type: 'block', block: to, swaps: logs.length, moved: moved.size, ...(this.watch ? { ids: [...moved].slice(0, 80) } : {}) }); if (this.watch && Date.now() - (this.drawn || Date.now()) > 60_000) this.#later(this.#draw());
    if (this.den.unknown.size) this.#later(this.den.identify(this.rpc).then((ids) => { if (ids.size) return this.#chase(ids, to); }));
    if (moved.size) this.#later(this.#chase(moved, to));
  }
  #others(list) {
    for (const k of list) { const hops = k.pools.map((id) => ({ p: this.den.pools.get(id) })).filter((h) => h.p); this.stats.others = (this.stats.others || 0) + 1; this.stats.othersUsd = (this.stats.othersUsd || 0) + k.usd;
      this.#later(this.#name({ hops }).catch(() => {}).then(() => this.on(this.#rival(k)))); }
  }
  #rival(k) { const p = k.pools.map((id) => this.den.pools.get(id)).filter(Boolean); return { type: 'rival', block: k.block, usd: k.usd, hash: k.hash, pools: k.pools, kinds: p.map((x) => x.kind), tokens: [...new Set(p.flatMap((x) => [x.a, x.b]))].map((t) => this.names.get(t) || t.slice(0, 8)) }; }
  #later(p) { const q = p.catch((e) => this.on({ type: 'error', message: reason(e) })).finally(() => this.pending.delete(q)); this.pending.add(q); }

  async #chase(ids, block) {
    const ethUsd = this.den.ethUsd(); if (!ethUsd) return;
    const capped = (f) => { const unit = f.start === ETH ? ethUsd / 1e18 : 1e-6; return f.size * unit > this.rules.maxTradeUsd ? { ...f, size: this.rules.maxTradeUsd / unit } : f; };
    const finds = this.den.sense(ids, { minUsd: this.rules.minNetUsd }).filter((f) => (this.cool.get(f.key) || 0) < block).slice(0, 8).map(capped); if (!finds.length) return;
    this.stats.sensed += finds.length; for (const f of finds) this.cool.set(f.key, block + 10); if (this.cool.size > 20000) this.cool.clear();
    if (this.rules.instinct && this.account) { const f = finds[0]; const b = this.#price(f, f.usd, ethUsd); if (b) return this.#strike(f, big(f.size), f.usd, b, block, ethUsd, 5); return; }
    const got = await this.engine.rehearse(finds); this.stats.rehearsed += finds.length; let best = null;
    for (const [f, r] of got) {
      this.den.judge(f, r.profit !== null); if (r.profit === null) { this.cool.set(f.key, block + 600); continue; }
      if (r.profit <= 0n) { this.den.learn(f, Number(r.profit), Number(r.size)); continue; }
      const usd = f.start === ETH ? (Number(r.profit) / 1e18) * ethUsd : Number(r.profit) / 1e6, b = this.#price(f, usd, ethUsd);
      if (b && (!best || b.netUsd > best.b.netUsd)) best = { f, r, usd, b };
    }
    if (!best) return;
    const { f, r, usd, b } = best; this.stats.prey++; this.stats.preyUsd += b.netUsd; await this.#name(f);
    const event = { type: 'prey', block, route: this.describe(f), pools: f.hops.map((h) => h.p.id), kinds: f.hops.map((h) => h.p.kind), start: f.start, size: String(r.size), sizeUsd: (Number(r.size) / 10 ** BASES[f.start].decimals) * (f.start === ETH ? ethUsd : 1), profitUsd: usd, netUsd: b.netUsd, tipGwei: b.tipWei / 1e9, lag: this.head - block };
    this.on(event); if (this.account) return this.#strike(f, r.size, usd, b, block, ethUsd, 0);
    // on paper: a transaction sent now lands a block or two later, so it only counts if the prey is still there then
    const seen = this.head; while (!this.stop && this.head < seen + 3) await nap(30);
    const [again] = await this.engine.scout([{ fangs: fangs(f), low: r.size, high: r.size }], f.start, 0);
    const still = again.profit !== null && again.profit > 0n ? (f.start === ETH ? (Number(again.profit) / 1e18) * ethUsd : Number(again.profit) / 1e6) : 0, late = still ? this.#price(f, still, ethUsd) : null;
    if (late) { this.stats.killed++; this.stats.netUsd += late.netUsd; this.cool.set(f.key, block + 600); /* a real strike would have closed this gap, so count it once */ } else this.stats.escaped++;
    this.on({ type: 'paper', block, alive: Boolean(late), netUsd: late?.netUsd || 0, route: event.route });
  }

  #price(f, usd, ethUsd) { const b = bid({ profitUsd: usd, hops: f.hops.length, baseFee: this.baseFee, ethUsd, share: this.rules.tipShare, maxLossUsd: this.rules.maxLossUsd, feeBps: this.feeBps }); return b && b.netUsd >= this.rules.minNetUsd ? b : null; }

  async #ready(account) {
    const at = this.engine.address, read = async (fn) => BigInt(await this.rpc.call('eth_call', [{ to: at, data: encodeFunctionData({ abi: ENGINE_ABI, functionName: fn }) }, 'latest']));
    if ((await this.rpc.call('eth_getCode', [at, 'latest'])) === '0x') throw new Error(`There is no contract at ${at}.`);
    this.feeBps = Number(await read('feeBps')); this.nonce = Number(await this.rpc.call('eth_getTransactionCount', [account.address, 'pending']));
    const balance = Number(await this.rpc.call('eth_getBalance', [account.address, 'latest'])) / 1e18; if (balance >= 0.0002) this.on({ type: 'armed', address: account.address, balance, engine: at, feeBps: this.feeBps });
    if (balance < 0.0002) throw new Error('The hunting wallet needs a little ETH for gas.');
    const fee = async () => { this.baseFee = Number((await this.rpc.call('eth_getBlockByNumber', ['latest', false])).baseFeePerGas); }; await fee();
    if (!this.fees) this.fees = (async () => { while (!this.stop) { await nap(5000); await fee().catch(() => {}); } })();
  }

  async #strike(f, size, usd, b, block, ethUsd, steps) {
    const today = new Date().toISOString().slice(0, 10); if (this.day !== today) { this.day = today; this.burnt = 0; this.told = false; }
    if (this.burnt + b.costUsd > this.rules.dailyGasUsd) { if (!this.told) { this.told = true; this.on({ type: 'rest', burnt: this.burnt }); } return; }
    if (this.busy || this.halt || !this.account) return; this.busy = true; const who = this.account; // one shot at a time keeps the nonce simple and the losses small
    try {
      const unit = f.start === ETH ? 1e18 / ethUsd : 1e6, minProfit = big(b.costUsd * unit) || 1n, deadline = Math.floor(Date.now() / 1000) + 3;
      const data = this.engine.strikeData({ find: f, size, steps, minProfit, to: this.payout || who.address, deadline });
      const raw = await who.signTransaction({ type: 'eip1559', chainId: CHAIN.id, nonce: this.nonce, to: this.engine.address, data, gas: BigInt(b.gas + 250_000 + steps * f.hops.length * 160_000), maxPriorityFeePerGas: BigInt(b.tipWei), maxFeePerGas: BigInt(Math.floor(this.baseFee * 2 + b.tipWei)), value: 0n });
      const hash = keccak256(raw); (this.ours ||= new Set()).add(hash); this.stats.struck++; this.on({ type: 'strike', hash, block, route: this.describe(f), expectUsd: usd, tipGwei: b.tipWei / 1e9 });
      try { await this.sender.call('eth_sendRawTransaction', [raw]); } catch (e) { this.nonce = Number(await this.rpc.call('eth_getTransactionCount', [who.address, 'pending'])); this.on({ type: 'refused', hash, message: reason(e) }); return; }
      this.nonce++; await this.#settle(hash, ethUsd, b.costUsd, f, who);
    } finally { this.busy = false; }
  }

  #burn(usd) { this.burnt += usd; this.stats.gasUsd += usd; this.saveBudget({ day: this.day, burnt: this.burnt }); }

  async #settle(hash, ethUsd, costUsd, f, who) {
    let r = null; for (let i = 0; i < 40 && !r; i++) { await nap(i < 10 ? 120 : 500); r = await this.rpc.call('eth_getTransactionReceipt', [hash]).catch(() => null); }
    if (!r) { this.#burn(costUsd); /* it may still land */ this.nonce = Number(await this.rpc.call('eth_getTransactionCount', [who.address, 'latest'])); this.on({ type: 'lost', hash }); return; }
    const gasUsd = ((Number(r.gasUsed) * Number(r.effectiveGasPrice)) / 1e18) * ethUsd; this.#burn(gasUsd); let won = 0;
    for (const l of r.logs) if (l.address.toLowerCase() === this.engine.address.toLowerCase()) try { const { args } = decodeEventLog({ abi: ENGINE_ABI, data: l.data, topics: l.topics }); if (args.profit !== undefined) { const n = Number(args.profit - args.fee); won += args.start === ETH ? (n / 1e18) * ethUsd : n / 1e6; } } catch { /* another event */ }
    this.den.settle(f, won > 0); if (won) this.stats.killed++; else this.stats.escaped++; this.stats.netUsd += won - gasUsd;
    this.on({ type: won ? 'kill' : 'escaped', hash, block: Number(r.blockNumber), wonUsd: won, gasUsd, netUsd: won - gasUsd });
  }

  async #name(f) {
    const need = [...new Set(f.hops.flatMap((h) => [h.p.t0, h.p.t1]).map(node))].filter((t) => !this.names.has(t)); if (!need.length) return;
    const s = await this.rpc.multicall(need.map((to) => ({ to, fn: 'symbol' }))); need.forEach((t, i) => this.names.set(t, clean(s[i]) || t.slice(0, 8)));
  }
  describe(f) { return f.hops.map((h) => `${this.names.get(h.from) || h.from.slice(0, 8)} -v${h.p.kind}-> `).join('') + (this.names.get(f.start) || f.start.slice(0, 8)); }
}
/** Finds the traps before the hunt starts: rehearse the best looking loops until the list is no longer full of them. */
export async function vet(den, engine, { rounds = 12, block = 'latest' } = {}) {
  const done = new Set();
  for (let i = 0; i < rounds; i++) {
    const l = den.sense(den.pools.keys(), { minUsd: 0.02, limit: 60 }).filter((f) => !done.has(f.key)), pick = [], used = new Set();
    for (const f of l) if (pick.length < 9 && !f.hops.some((h) => used.has(h.p.id) && !den.good.has(h.p.id))) { pick.push(f); f.hops.forEach((h) => used.add(h.p.id)); }
    if (!pick.length) break; for (const [f, r] of await engine.rehearse(pick, 0, block)) { done.add(f.key); den.judge(f, r.profit !== null); if (r.profit !== null) den.learn(f, Number(r.profit), Number(r.size)); }
  }
  return den.traps.size;
}
// token names are written by strangers: keep them short and printable
export const clean = (s) => String(s || '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 14);
