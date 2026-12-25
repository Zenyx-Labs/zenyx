// The turning shapes of the website, for the terminal. All of them are the same cloud of points, so one can flow into another.
import { solid } from './ascii3d.js';
const NU = 560, NV = 44, N = NU * NV, TAU = Math.PI * 2, BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((e) => (e + 0.5) / 16);
const hash = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); }, mix = (a, b, f) => a + (b - a) * f, ease = (f) => f * f * (3 - 2 * f);
function noise(x, y, z) { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = ease(x - i), v = ease(y - j), w = ease(z - k), at = (a, b, c) => hash(i + a, j + b, k + c); return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v), mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v), w); }
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const tube = (path, r) => (i, j) => { const p = path(i / NU), q = path(i / NU + 0.001), d = unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]), a = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), b = cross(d, a), t = (j / NV) * TAU + 0.2 * hash(i, j, 1), n = a.map((x, k) => Math.cos(t) * x + Math.sin(t) * b[k]); return [...p.map((x, k) => x + n[k] * r), ...n, 1]; };
const SHAPES = {
  globe: { tint: [214, 184, 187], tilt: 0.25, at(i, j) { const a = hash(i, j, 2) * TAU, c = 1 - (2 * (i * NV + j + hash(i, j, 6))) / N, s = Math.sqrt(Math.max(0, 1 - c * c)), l = s * Math.cos(a), m = s * Math.sin(a), v = noise(2.2 * l + 5, 2.2 * c + 9, 2.2 * m + 9) + 0.5 * noise(5 * l + 9, 5 * c + 9, 5 * m + 9); return [l, c, m, l, c, m, v > 0.8 ? 1 : 0.45]; } },
  wave: { tint: [246, 234, 236], tilt: 0.55, flat: true, at(i, j) { const a = (i / (NU - 1)) * 2 - 1, b = (j / (NV - 1)) * 2 - 1 + (hash(i, j, 5) - 0.5) * 0.045, s = 0.2 * Math.sin(4 * a + 1.5 * b) * Math.cos(2.5 * b), n = 0.8 * Math.cos(4 * a + 1.5 * b) * Math.cos(2.5 * b), l = 0.2 * (1.5 * Math.cos(4 * a + 1.5 * b) * Math.cos(2.5 * b) - 2.5 * Math.sin(4 * a + 1.5 * b) * Math.sin(2.5 * b)), r = Math.hypot(n, 1, l); return [1.1 * a, s, 0.8 * b, -n / r, 1 / r, -l / r, 1]; } },
  helix: { tint: [230, 176, 171], tilt: 0.25, at: tube((e) => [0.42 * Math.cos(e * Math.PI * 5), (e - 0.5) * 2.1, 0.42 * Math.sin(e * Math.PI * 5)], 0.17) },
  knot: { tint: [214, 150, 156], tilt: 0.25, at: tube((e) => { const a = e * TAU, t = 0.62 + 0.3 * Math.cos(3 * a); return [t * Math.cos(2 * a), 0.42 * Math.sin(3 * a), t * Math.sin(2 * a)]; }, 0.17) },
  torus: { tint: [200, 160, 166], tilt: 0.5, at(i, j) { const a = (i / NU) * TAU, b = (j / NV) * TAU + 0.1 * hash(i, j, 3), n = [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)]; return [0.72 * Math.cos(a) + 0.3 * n[0], 0.3 * n[1], 0.72 * Math.sin(a) + 0.3 * n[2], ...n, 1]; } },
  mark: { tint: [246, 234, 236], tilt: 0.2, at(i, j) { const s = solid(0.34), k = Math.floor(((i * NV + j) / N) * (s.length / 6)) * 6; return [s[k] / 29, s[k + 1] / 29, s[k + 2] / 29, s[k + 3], s[k + 4], s[k + 5], 1]; } },
};
const made = new Map();
export function points(name) { if (!made.has(name)) { const f = new Float32Array(N * 7), at = SHAPES[name].at; for (let i = 0, q = 0; i < NU; i++) for (let j = 0; j < NV; j++, q += 7) f.set(at(i, j), q); made.set(name, f); } return made.get(name); }
export const FORMS = Object.keys(SHAPES);

/** One shape on the screen. show() lets it flow into another one. */
export class Form {
  constructor(name = 'globe') { this.name = name; this.p = points(name).slice(); this.tint = [...SHAPES[name].tint]; this.tilt = SHAPES[name].tilt; this.left = 0; this.turn = 0.7; }
  show(name) { if (name !== this.name) { this.name = name; this.left = 1.1; } return this; }
  /** dt: seconds since the last picture; still: jump instead of flowing and do not turn */
  step(dt, { still = false, speed = 0.7 } = {}) {
    const s = SHAPES[this.name], to = points(this.name); if (!still) this.turn += dt * speed; if (this.left <= 0) return this; this.left -= dt; if (still || this.left <= 0) { this.p.set(to); this.tint = [...s.tint]; this.tilt = s.tilt; this.left = 0; return this; }
    const { p } = this, k = 1 - Math.exp(-dt * 6.5); for (let q = 0, i = 0; q < p.length; q += 7, i++) { const f = Math.min(1, k * (0.55 + ((i * 0.618) % 1) * 0.9)); for (let c = 0; c < 7; c++) p[q + c] += (to[q + c] - p[q + c]) * f; }
    this.tint = this.tint.map((x, c) => x + (s.tint[c] - x) * k); this.tilt += (s.tilt - this.tilt) * k; return this;
  }
  /** Brightness of every dot, w by h dots. The dots are square. */
  draw(w, h, { size = 0.42, gain = 1 } = {}) {
    const lum = new Float32Array(w * h), z = new Float32Array(w * h).fill(-1e9), { p } = this, l = Math.sin(this.turn), r = Math.cos(this.turn), o = Math.sin(this.tilt), c = Math.cos(this.tilt), m = Math.min(w, h) * size, flat = SHAPES[this.name].flat;
    for (let q = 0; q < p.length; q += 7) {
      const x = p[q] * r + p[q + 2] * l, d = -p[q] * l + p[q + 2] * r, y = p[q + 1] * c - d * o, a = p[q + 1] * o + d * c; let n0 = p[q + 3] * r + p[q + 5] * l; const e = -p[q + 3] * l + p[q + 5] * r, n1 = p[q + 4] * c - e * o; let n2 = p[q + 4] * o + e * c;
      if (!flat && n2 < -0.15) continue; if (flat && n1 < 0) { n0 = -n0; n2 = -n2; } const u = 2.6 / (2.6 - a), i = Math.floor(w / 2 + x * m * u), j = Math.floor(h / 2 - y * m * u); if (i < 0 || j < 0 || i >= w || j >= h) continue; const at = j * w + i; if (a <= z[at]) continue; z[at] = a;
      lum[at] = Math.min(1, Math.max(0.02, (0.24 + 0.85 * Math.max(0, -0.5 * n0 + (flat ? Math.abs(n1) : n1) * 0.65 + 0.58 * n2)) * p[q + 6] * (0.75 + 0.25 * u) * gain));
    }
    return lum;
  }
}
export const lit = (l, x, y) => l > BAYER[(y & 3) * 4 + (x & 3)];
