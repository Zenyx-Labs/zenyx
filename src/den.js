// The den: every active pool, kept current from swap events alone, and the search for loops that pay.
// Sizing is done here with plain arithmetic, so a gap is priced in microseconds without asking a node.
import { decodeAbiParameters } from './vendor/viem.js';
import { BASES, ETH, MANAGER, POSITIONS, TOPIC, USDG, WETH } from './const.js';

const Q96 = 2 ** 96, low = (a) => a.toLowerCase(), hex = (n) => '0x' + n.toString(16);
const word = (data, i) => BigInt('0x' + data.slice(2 + i * 64, 66 + i * 64));
export const node = (t) => (t === WETH ? ETH : t); // ETH and WETH are one place on the map
const pair = (a, b) => (a < b ? a + b : b + a);

export class Den {
  constructor() { this.pools = new Map(); this.unknown = new Map(); this.near = new Map(); this.pairs = new Map(); this.tax = new Map(); this.dead = new Set(); this.block = 0; this.good = new Set(); this.doubt = new Map(); this.traps = new Map(); this.lies = new Map(); }

  /** Applies logs in chain order and returns the ids of the pools they moved. */
  absorb(logs) {
    const moved = new Set();
    for (const l of logs) {
      let kind, id, s;
      if (l.topics[0] === TOPIC.v3) { kind = 3; id = low(l.address); s = { sqrt: word(l.data, 2), liq: Number(word(l.data, 3)) }; }
      else if (l.topics[0] === TOPIC.v4 && low(l.address) === MANAGER) { kind = 4; id = low(l.topics[1]); s = { sqrt: word(l.data, 2), liq: Number(word(l.data, 3)), swapFee: Number(word(l.data, 5)) }; }
      else if (l.topics[0] === TOPIC.v2) { kind = 2; id = low(l.address); s = { r0: Number(word(l.data, 0)), r1: Number(word(l.data, 1)) }; }
      else continue;
      if (this.dead.has(id)) continue;
      const p = this.pools.get(id);
      s.block = Number(l.blockNumber);
      if (p) { Object.assign(p, s); reserves(p); moved.add(id); } else this.unknown.set(id, { id, kind, ...s });
    }
    return moved;
  }

  /** Looks up the tokens of pools seen for the first time. Returns the ids that became usable. */
  async identify(rpc) {
    const todo = [...this.unknown.values()], added = new Set(); this.unknown.clear();
    const v4 = todo.filter((p) => p.kind === 4), v23 = todo.filter((p) => p.kind !== 4);
    const keys = await rpc.multicall(v4.map((p) => ({ to: POSITIONS, fn: 'poolKeys', args: [p.id.slice(0, 52)] })));
    for (const [i, p] of v4.entries()) {
      let k = keys[i];
      if (!k || k[3] === 0) k = await this.#birth(rpc, p).catch(() => null);
      if (!k) { this.dead.add(p.id); continue; }
      this.#add({ ...p, t0: low(k[0]), t1: low(k[1]), fee: Number(k[2]), spacing: Number(k[3]), hooks: low(k[4]) }); added.add(p.id);
    }
    const info = await rpc.multicall(v23.flatMap((p) => ['token0', 'token1', 'fee'].map((fn) => ({ to: p.id, fn }))));
    v23.forEach((p, i) => {
      const [t0, t1, fee] = info.slice(i * 3, i * 3 + 3);
      if (!t0 || !t1 || (p.kind === 3 && fee === null)) { this.dead.add(p.id); return; }
      this.#add({ ...p, t0: low(t0), t1: low(t1), fee: p.kind === 2 ? 3000 : Number(fee) }); added.add(p.id);
    });
    return added;
  }
  async #birth(rpc, p) { // pools opened without the position manager: their Initialize event has the key
    const head = p.block || Number(await rpc.call('eth_blockNumber'));
    const [l] = await rpc.call('eth_getLogs', [{ address: MANAGER, fromBlock: hex(Math.max(0, head - 9_900_000)), toBlock: hex(head), topics: [TOPIC.init, p.id] }]);
    if (!l) return null;
    const [fee, spacing, hooks] = decodeAbiParameters([{ type: 'uint24' }, { type: 'int24' }, { type: 'address' }], '0x' + l.data.slice(2, 194));
    return ['0x' + l.topics[2].slice(26), '0x' + l.topics[3].slice(26), fee, spacing, hooks];
  }
  add(p) { this.#add(p); }
  #add(p) {
    const a = node(p.t0), b = node(p.t1); if (a === b) return;
    p.a = a; p.b = b; reserves(p); this.pools.set(p.id, p);
    for (const [x, y] of [[a, b], [b, a]]) (this.near.get(x) || this.near.set(x, new Set()).get(x)).add(y);
    const k = pair(a, b); (this.pairs.get(k) || this.pairs.set(k, []).get(k)).push(p);
  }

  /** Dollars per ETH from the deepest ETH/USDG pool. */
  ethUsd() {
    const p = (this.pairs.get(pair(ETH, USDG)) || []).reduce((m, x) => (x.x > (m?.a === x.a ? m.x : 0) ? x : m), null);
    if (!p) return null; const [e, u] = p.a === ETH ? [p.x, p.y] : [p.y, p.x]; return u / 1e6 / (e / 1e18);
  }

  /** What a pool gives for a tiny amount, after its fee and any cut a hook was seen to take. */
  rate(p, from) { const [i, o] = from === p.a ? [p.x, p.y] : [p.y, p.x]; return i > 0 && o > 0 ? (o / i) * keep(p) * (1 - (this.tax.get(p.id) || 0)) : 0; }

  /** Loops of 2 to 4 swaps through the moved pools, best first: [{ hops, start, size, profit, usd, edge, moved }] */
  sense(ids, { minUsd = 0, limit = 24, maxAge = Infinity } = {}) {
    const best = new Map(), ethUsd = this.ethUsd() || 0;
    const fresh = (p) => this.block - p.block <= maxAge;
    const between = (a, b, not) => { const l = this.pairs.get(pair(a, b)); if (!l) return []; const r = l.filter((p) => !not.includes(p) && fresh(p) && !this.trapped(p.id) && this.rate(p, a) > 0); return r.length > 3 ? r.sort((p, q) => this.rate(q, a) - this.rate(p, a)).slice(0, 3) : r; };
    const offer = (hops, moved) => { // hops: [{ p, from, to }], a closed loop
      const at = hops.findIndex((h) => BASES[h.from]); if (at < 0) return;
      let r = 1; for (const h of hops) r *= this.rate(h.p, h.from); if (!(r > 1.00005)) return;
      const loop = [...hops.slice(at), ...hops.slice(0, at)], s = size(loop, this); if (!s || !(s.profit > 0)) return;
      const start = loop[0].from, usd = start === ETH ? (s.profit / 1e18) * ethUsd : s.profit / 1e6; if (usd < minUsd) return;
      const key = loop.map((h) => h.p.id + h.from).join(); if (!best.has(key) || best.get(key).usd < usd) best.set(key, { key, hops: loop, start, size: s.size, profit: s.profit, usd, edge: r - 1, moved });
    };
    const small = (a, b) => { const x = this.near.get(a), y = this.near.get(b); return !x || !y ? [] : x.size < y.size ? x : y; };
    for (const id of ids) {
      const p = this.pools.get(id); if (!p || this.trapped(id)) continue;
      for (const [a, b] of [[p.a, p.b], [p.b, p.a]]) { // the loop runs a -> b through p, then home
        const first = { p, from: a, to: b };
        for (const q of between(b, a, [p])) offer([first, { p: q, from: b, to: a }], id);
        for (const c of small(a, b)) {
          if (c === a || c === b) continue; const qs = between(b, c, [p]); if (!qs.length) continue;
          for (const r of between(c, a, [p])) for (const q of qs) offer([first, { p: q, from: b, to: c }, { p: r, from: c, to: a }], id);
        }
        for (const h of Object.keys(BASES)) { // four swaps: one of the two middle stops is a base
          if (h === a || h === b) continue;
          const [bh] = between(b, h, [p]);
          if (bh) for (const d of small(h, a)) { if (d === a || d === b || d === h) continue; const [hd] = between(h, d, [p, bh]); if (!hd) continue; const [da] = between(d, a, [p, bh, hd]); if (da) offer([first, { p: bh, from: b, to: h }, { p: hd, from: h, to: d }, { p: da, from: d, to: a }], id); }
          const [ha] = between(h, a, [p]);
          if (ha) for (const c of small(b, h)) { if (c === a || c === b || c === h) continue; const [bc] = between(b, c, [p, ha]); if (!bc) continue; const [ch] = between(c, h, [p, ha, bc]); if (ch) offer([first, { p: bc, from: b, to: c }, { p: ch, from: c, to: h }, { p: ha, from: h, to: a }], id); }
        }
      }
    }
    return [...best.values()].sort((x, y) => y.usd - x.usd).slice(0, limit);
  }

  trapped(id) { const until = this.traps.get(id); if (!until) return false; if (until > this.block) return true; this.traps.delete(id); return false; }

  /**
   * Some pools show a wonderful price and cannot be traded: honeypots, frozen tokens, odd forks. A rehearsal only says
   * that a route failed, so the blame falls on the pools never seen working, at once when there is only one of them.
   */
  judge(find, traded) {
    const ids = find.hops.map((h) => h.p.id); if (traded) { for (const id of ids) { this.good.add(id); this.doubt.delete(id); } return; }
    const suspects = ids.filter((id) => !this.good.has(id));
    for (const id of suspects) { const n = (this.doubt.get(id) || 0) + (suspects.length === 1 ? 3 : 1); this.doubt.set(id, n); if (n >= 3) { this.doubt.delete(id); this.traps.set(id, this.block + 36_000); } } // about an hour
  }

  /** A hooked pool that rehearses well and then fails for real, three times in a row, is bait. */
  settle(find, won) { for (const { p } of find.hops) if (p.kind === 4 && p.hooks !== ETH) { const n = won ? 0 : (this.lies.get(p.id) || 0) + 1; this.lies.set(p.id, n); if (n >= 3) { this.lies.delete(p.id); this.good.delete(p.id); this.traps.set(p.id, this.block + 864_000); } } } // about a day

  /** Compares a rehearsal with the estimate and remembers what a hook keeps for itself. */
  learn(find, realProfit, realSize) {
    const hooked = find.hops.filter((h) => h.p.kind === 4 && h.p.hooks !== ETH); if (!hooked.length || !realSize) return;
    const guess = 1 + quote(find.hops, realSize, this) / realSize - 1, real = 1 + realProfit / realSize; if (!(real > 0) || real >= guess) return;
    const cut = 1 - (real / guess) ** (1 / hooked.length);
    for (const h of hooked) this.tax.set(h.p.id, Math.min(0.9, 1 - (1 - (this.tax.get(h.p.id) || 0)) * (1 - cut)));
  }
}

const DYNAMIC = 0x800000;
const keep = (p) => 1 - (p.kind === 4 ? (p.swapFee ?? (p.fee === DYNAMIC ? 0 : p.fee)) : p.fee) / 1e6;
function reserves(p) { // what a constant-product pool with the same price and depth would hold
  if (p.kind === 2) { [p.x, p.y] = [p.r0, p.r1]; return; }
  const s = Number(p.sqrt) / Q96; [p.x, p.y] = s > 0 ? [p.liq / s, p.liq * s] : [0, 0];
}

/** out(x) = a x / (b + c x) for a whole route, because such curves stay in that family when chained. */
export function curve(hops, den) {
  let a = 1, b = 1, c = 0;
  for (const h of hops) {
    const [i, o] = h.from === h.p.a ? [h.p.x, h.p.y] : [h.p.y, h.p.x], g = keep(h.p), t = 1 - (den.tax.get(h.p.id) || 0);
    [a, b, c] = [g * t * o * a, i * b, i * c + g * a]; const m = Math.max(a, b) || 1; a /= m; b /= m; c /= m;
  }
  return [a, b, c];
}
function size(hops, den) { const [a, b, c] = curve(hops, den); if (!(a > b) || !(c > 0)) return null; const x = (Math.sqrt(a * b) - b) / c; return { size: x, profit: (a * x) / (b + c * x) - x }; }
function quote(hops, x, den) { const [a, b, c] = curve(hops, den); return (a * x) / (b + c * x); }
