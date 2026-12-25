// The chain as a turning globe. Points are tokens, arcs are pools; a swap runs along its pool, and a closed gap lights up as the loop it was.
import { useEffect, useRef } from 'react';
import { Form, lit } from '../../src/forms.js';
const CELL = 3, ROSE = [222, 128, 138], WHITE = [255, 246, 247], hash = (s, k) => { let h = 2166136261 ^ k; for (let i = 2; i < Math.min(s.length, 42); i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return ((h >>> 0) % 10007) / 10007; };
const place = (t, i) => { if (i < 2) { const a = i ? 0.62 : -0.62; return [Math.sin(a) * 0.98, 0.18, Math.cos(a) * 0.98]; } const y = 1 - 2 * ((i * 0.6180339 + hash(t, 1) * 0.12) % 1), a = i * 2.39996 + hash(t, 2) * 0.5, r = Math.sqrt(Math.max(0, 1 - y * y)); return [r * Math.sin(a), y, r * Math.cos(a)]; };

class Globe {
  constructor(el) { this.el = el; this.c = el.getContext('2d'); this.form = new Form('globe'); this.form.tint = [200, 150, 158]; this.nodes = new Map(); this.pools = new Map(); this.runs = []; this.loops = []; this.yaw = 0; this.pitch = 0.22; this.spin = 0.14; this.mouse = null; this.hot = null; }
  size() { const d = Math.min(2, devicePixelRatio || 1), { clientWidth: w, clientHeight: h } = this.el; if (!w || !h) return; this.w = w; this.h = h; this.d = d; this.el.width = w * d; this.el.height = h * d; this.dw = Math.floor(w / CELL); this.dh = Math.floor(h / CELL); this.soft = document.createElement('canvas'); this.soft.width = this.dw * CELL; this.soft.height = this.dh * CELL; this.sc = this.soft.getContext('2d'); this.img = this.sc.createImageData(this.soft.width, this.soft.height); this.px = new Uint32Array(this.img.data.buffer); this.R = Math.min(w, h) * 0.4; }
  map(m) { const old = this.nodes; this.nodes = new Map(); m.tokens.forEach((t, i) => this.nodes.set(t.t, { ...t, i, p: old.get(t.t)?.p || place(t.t, i), heat: old.get(t.t)?.heat || 0 })); this.pools = new Map(m.pools.map((p) => [p.id, p])); }
  swaps(ids) { for (const id of ids) { const p = this.pools.get(id), a = p && this.nodes.get(p.a), b = p && this.nodes.get(p.b); if (a && b && this.runs.length < 90) { this.runs.push({ a, b, at: performance.now() + Math.random() * 450 }); a.heat = b.heat = 1; } } }
  loop(e, mine) { const l = (e.pools || []).map((id) => this.pools.get(id)).filter(Boolean).map((p) => [this.nodes.get(p.a), this.nodes.get(p.b)]).filter(([a, b]) => a && b); if (l.length) this.loops = [...this.loops.slice(-5), { l, at: performance.now(), mine }]; }
  turn([x, y, z]) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw), o = Math.sin(this.pitch), q = Math.cos(this.pitch), X = x * c + z * s, d = -x * s + z * c, Y = y * q - d * o, Z = y * o + d * q, u = 2.6 / (2.6 - Z); return [this.w / 2 + X * this.R * u, this.h / 2 - Y * this.R * u, Z]; }
  arc(a, b, n = 16) { const p = a.p, q = b.p, far = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), out = []; for (let i = 0; i <= n; i++) { const t = i / n, v = [0, 1, 2].map((k) => p[k] * (1 - t) + q[k] * t), l = Math.hypot(...v) || 1, up = 1 + Math.sin(t * Math.PI) * (0.05 + far * 0.13); out.push(this.turn(v.map((x) => (x / l) * up))); } return out; }
  line(pts, rgb, alpha, width, from = 0, to = 1) { const { c } = this, n = pts.length - 1; c.lineWidth = width; for (let i = Math.floor(from * n); i < Math.min(n, Math.ceil(to * n)); i++) { const z = (pts[i][2] + pts[i + 1][2]) / 2, k = alpha * (z > 0 ? 1 : 0.16); if (k < 0.02) continue; c.strokeStyle = `rgb(${rgb} / ${k})`; c.beginPath(); c.moveTo(pts[i][0], pts[i][1]); c.lineTo(pts[i + 1][0], pts[i + 1][1]); c.stroke(); } }
  draw(now, dt, still) {
    if (!this.w) return; const { c, w, h, dw, dh } = this; if (!still && !this.drag) this.yaw += dt * this.spin * (this.hot ? 0.15 : 1);
    this.form.turn = this.yaw; this.form.tilt = this.pitch; const lum = this.form.draw(dw, dh, { size: 0.4, gain: 0.78 }), W = this.soft.width; this.px.fill(0);
    for (let y = 0, i = 0; y < dh; y++) for (let x = 0; x < dw; x++, i++) if (lum[i] > 0 && lit(lum[i], x, y)) { const k = 0.3 + 0.45 * lum[i], v = (Math.round(255 * k) << 24) | (158 << 16) | (146 << 8) | 196, q = y * CELL * W + x * CELL; this.px[q] = v; this.px[q + W] = v; }
    this.sc.putImageData(this.img, 0, 0); c.setTransform(this.d, 0, 0, this.d, 0, 0); c.clearRect(0, 0, w, h); c.imageSmoothingEnabled = false; c.drawImage(this.soft, 0, 0);
    for (const p of this.pools.values()) { const a = this.nodes.get(p.a), b = this.nodes.get(p.b); if (a && b && (this.hot ? a === this.hot || b === this.hot : a.i < 40 && b.i < 40)) this.line(this.arc(a, b, 18), this.hot ? '255 224 226' : '190 130 138', this.hot ? 0.5 : 0.13, 1); }
    this.runs = this.runs.filter((r) => now - r.at < 1500); for (const r of this.runs) { const t = (now - r.at) / 900; if (t < 0) continue; const pts = this.arc(r.a, r.b); this.line(pts, '246 206 209', 0.7 * Math.max(0, 1 - Math.max(0, t - 0.6) * 1.6), 1.4, Math.max(0, t - 0.45), Math.min(1, t)); }
    this.loops = this.loops.filter((l) => now - l.at < 9000); for (const l of this.loops) { const t = (now - l.at) / 9000, k = Math.min(1, t * 14) * (1 - Math.max(0, t - 0.7) / 0.3), rgb = l.mine ? WHITE : ROSE; for (const [a, b] of l.l) { const pts = this.arc(a, b, 24); this.line(pts, rgb.join(' '), 0.2 * k, 8); this.line(pts, rgb.join(' '), k, 2.2); a.heat = b.heat = Math.max(a.heat, k); a.keep = b.keep = now; } }
    const front = [...this.nodes.values()].map((n) => ({ n, s: this.turn(n.p) })).filter((x) => x.s[2] > 0.02).sort((a, b) => (b.n.keep > now - 200) - (a.n.keep > now - 200) || a.n.i - b.n.i), taken = []; this.front = front;
    c.font = '500 12px "JetBrains Mono Variable",monospace'; c.textBaseline = 'middle';
    for (const { n, s: [x, y, z] } of front) {
      n.heat = Math.max(0, n.heat - dt * 0.8); const big = n.i < 2, r = (big ? 4.5 : n.i < 24 ? 3 : 2) + n.heat * 1.6, a = Math.min(1, 0.35 + z); c.fillStyle = `rgb(${big || n.heat > 0.4 ? '255 246 247' : '216 150 157'} / ${a})`; c.fillRect(x - r, y - r, r * 2, r * 2);
      if (z < 0.3 && n !== this.hot) continue; const wide = c.measureText(n.n).width + 10, box = [x + r + 3, y - 9, wide, 18]; if (n !== this.hot && (taken.length > 15 || taken.some((b) => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1]))) continue; taken.push(box);
      c.fillStyle = `rgb(10 7 8 / ${0.72 * a})`; c.fillRect(...box); c.fillStyle = `rgb(${n === this.hot || big || n.heat > 0.4 ? '255 246 247' : '205 180 185'} / ${Math.min(1, a + 0.15)})`; c.fillText(n.n, x + r + 8, y + 0.5);
    }
  }
  near(x, y) { let best = null, far = 16; for (const { n, s } of this.front || []) { const d = Math.hypot(s[0] - x, s[1] - y); if (d < far) { far = d; best = n; } } return best; }
}

export function GlobeView({ map, moved, last, onHover }) {
  const ref = useRef(null), g = useRef(null);
  useEffect(() => {
    const el = ref.current, G = (g.current = new Globe(el)), still = matchMedia('(prefers-reduced-motion: reduce)').matches; let raf = 0, prev = performance.now(), seen = true; G.size(); if (still) G.yaw = 0.2;
    const tick = (now) => { raf = requestAnimationFrame(tick); const dt = (now - prev) / 1000; if (!seen || dt < (still ? 0.25 : 0.03)) return; prev = now; G.draw(now, Math.min(0.1, dt), still); }; raf = requestAnimationFrame(tick);
    const o = new ResizeObserver(() => { G.size(); G.draw(performance.now(), 0, true); }), v = new IntersectionObserver(([e]) => { seen = e.isIntersecting; }); o.observe(el); v.observe(el); let from = null;
    const down = (e) => { from = [e.clientX, e.clientY, G.yaw, G.pitch]; G.drag = true; el.setPointerCapture(e.pointerId); }, up = () => { from = null; G.drag = false; }, out = () => { if (!from) { G.hot = null; onHover(null); } };
    const move = (e) => { if (from) { G.yaw = from[2] + (e.clientX - from[0]) / G.R; G.pitch = Math.max(-1, Math.min(1, from[3] + (e.clientY - from[1]) / G.R)); return; } const b = el.getBoundingClientRect(), n = G.near(e.clientX - b.left, e.clientY - b.top); if (n !== G.hot) { G.hot = n; onHover(n); } };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', out); return () => { cancelAnimationFrame(raf); o.disconnect(); v.disconnect(); };
  }, []);
  useEffect(() => { if (map) g.current.map(map); }, [map]); useEffect(() => { if (moved?.length) g.current.swaps(moved); }, [moved]); useEffect(() => { if (last) g.current.loop(last, last.type !== 'rival'); }, [last]);
  return <canvas ref={ref} className="globe" role="img" aria-label="A turning globe of the tokens and pools on Robinhood Chain. Closed gaps light up; the list beside it names them." />;
}
