// A small ASCII 3D engine without dependencies. The terminal game, the website and the dashboard all draw with it.
// Every scene writes brightness (0 to 1) into a grid of characters; the caller decides how a brightness looks.
export const GLYPHS = ' .`:-~=+*x#%8@';
export const CHROME = [[34, 20, 23], [104, 66, 73], [168, 124, 130], [214, 184, 187], [246, 234, 236], [255, 255, 255]]; // sampled from the logo
export const chrome = (l) => { const x = Math.min(0.9999, Math.max(0, l)) * (CHROME.length - 1), i = x | 0, f = x - i; return CHROME[i].map((a, k) => Math.round(a + (CHROME[i + 1][k] - a) * f)); };
export const glyph = (l) => GLYPHS[Math.min(GLYPHS.length - 1, Math.max(0, Math.floor(l * GLYPHS.length)))];

export class Grid {
  /** aspect: height of one character divided by its width */
  constructor(w, h, aspect = 2) { this.w = w; this.h = h; this.aspect = aspect; this.lum = new Float32Array(w * h); this.z = new Float32Array(w * h); }
  clear() { this.lum.fill(0); this.z.fill(-1e9); return this; }
}
const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const mix = (a, b, f) => a + (b - a) * f, ease = (f) => f * f * (3 - 2 * f), clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j); return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v); }

// The two blades of the logo, in the units of mark.svg.
const BLADES = [[[18.6, 19], [61, 19], [32.8, 33.5], [31, 33], [39.4, 26.2], [23.6, 26.2]], [[45.4, 45], [3, 45], [31.2, 30.5], [33, 31], [24.6, 37.8], [40.4, 37.8]]];
const solids = new Map();
/** The logo as a cloud of surface points with normals: bevelled faces and thin sides. */
export function solid(step = 0.34) {
  if (solids.has(step)) return solids.get(step); const out = [], DEEP = 1.9, BEVEL = 2.6;
  for (const poly of BLADES) {
    const edges = poly.map((a, i) => { const b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return { a, dx: dx / l, dy: dy / l, l }; });
    const inside = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    for (let y = 18; y < 46; y += step) for (let x = 2; x < 62; x += step) {
      if (!inside(x, y)) continue; let d = 1e9, nx = 0, ny = 0;
      for (const e of edges) { const s = Math.max(0, Math.min(e.l, (x - e.a[0]) * e.dx + (y - e.a[1]) * e.dy)), qx = e.a[0] + e.dx * s, qy = e.a[1] + e.dy * s, r = Math.hypot(x - qx, y - qy); if (r < d) { d = r; nx = (qx - x) / (r || 1); ny = (qy - y) / (r || 1); } }
      const k = Math.min(1, d / BEVEL), tilt = 0.95 * (1 - k * k), n = Math.hypot(1, tilt), z = DEEP + 1.5 * Math.sin((k * Math.PI) / 2);
      for (const s of [1, -1]) out.push(x - 32, 32 - y, z * s, (nx * tilt) / n, (-ny * tilt) / n, s / n);
    }
    for (const e of edges) for (let s = 0; s < e.l; s += step) for (let z = -DEEP; z <= DEEP; z += step) out.push(e.a[0] + e.dx * s - 32, 32 - e.a[1] - e.dy * s, z, e.dy, e.dx, 0);
  }
  const f = new Float32Array(out); solids.set(step, f); return f;
}

/** Draws the logo. size: width of the logo as a part of the grid width. burst: 0 whole, 1 scattered. */
export function drawMark(g, { t = 0, yaw = 0, pitch = 0, roll = 0, size = 0.7, x = 0.5, y = 0.5, burst = 0, gain = 1, step = 0.34 } = {}) {
  const P = solid(step), cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll), S = (g.w * size) / 58, ox = g.w * x, oy = g.h * y, lx = Math.sin(t * 0.7) * 0.7;
  for (let i = 0; i < P.length; i += 6) {
    let a = P[i], b = P[i + 1], c = P[i + 2], n0 = P[i + 3], n1 = P[i + 4], n2 = P[i + 5];
    if (burst) { const h = hash(i), k = burst * burst * 90; a += (hash(i, 1) - 0.5) * k * (1 + h); b += (hash(i, 2) - 0.5) * k; c += (hash(i, 3) - 0.3) * k * 2; }
    let u = a * cr - b * sr, v = a * sr + b * cr; a = u; b = v; u = a * cy + c * sy; c = c * cy - a * sy; a = u; v = b * cp - c * sp; c = b * sp + c * cp; b = v;
    u = n0 * cr - n1 * sr; v = n0 * sr + n1 * cr; n0 = u; n1 = v; u = n0 * cy + n2 * sy; n2 = n2 * cy - n0 * sy; n0 = u; v = n1 * cp - n2 * sp; n2 = n1 * sp + n2 * cp; n1 = v;
    if (n2 < -0.05 && !burst) continue; const w = 110 / (110 - c); if (w <= 0) continue;
    const px = Math.round(ox + a * w * S), py = Math.round(oy - (b * w * S) / g.aspect); if (px < 0 || py < 0 || px >= g.w || py >= g.h) continue; const q = py * g.w + px; if (c <= g.z[q]) continue; g.z[q] = c;
    // chrome: what the surface mirrors is a bright sky, a dark horizon and a warm floor
    const ry = 2 * n2 * n1, rx = 2 * n2 * n0 + a * 0.012 - lx, sky = clamp(0.62 + ry * 0.55), line = Math.exp(-((ry + 0.12 - rx * 0.25) ** 2) * 26), glint = Math.max(0, 1 - Math.abs(rx + ry * 0.4) * 1.5) ** 5;
    g.lum[q] = Math.max(0.09, clamp((0.2 + sky * 0.62 - line * 0.42 + glint * 0.55) * (0.62 + 0.38 * Math.max(0, n2)) * gain * (1 - burst * 0.5)));
  }
  return g;
}

/** Flying low over sharp ridges, drawn as contour wires. horizon: 0 top to 1 bottom. */
export function drawTerrain(g, { t = 0, horizon = 0.35, height = 1, gain = 1 } = {}) {
  const { w, h } = g, H = h * horizon, D = (h * (1 - horizon) * 1.05), front = new Float32Array(w).fill(h), go = t * 0.8, first = Math.floor(go);
  const peak = (x, z) => { const a = 1 - Math.abs(noise(x * 0.42 + 40, z * 0.5) * 2 - 1), b = 1 - Math.abs(noise(x * 1.1, z * 1.1 + 9) * 2 - 1); return (a * a * 1.5 + b * 0.45) * Math.min(1, 0.06 + (x * x) / 9) * height; };
  for (let row = 1; row < 34; row++) { // near rows first, each hides what is behind it
    const z = (row - (go - first)) * 0.34 + 0.75, wz = (first + row) * 0.34; if (z < 0.75) continue; let was = null;
    for (let x = 0; x < w; x++) {
      const wx = ((x - w / 2) / w) * 2.6 * z, p = peak(wx, wz), y = H + ((1.02 - p) / z) * D; const top = front[x];
      if (y < top) { const l = clamp((0.2 + p * 0.55) * Math.max(0.12, 1 - z / 11.5) * gain * 1.25), a = Math.max(0, Math.floor(Math.min(y, was ?? y))), b = Math.min(h - 1, Math.floor(Math.max(y, Math.min(was ?? y, top)))); for (let r = a; r <= b; r++) g.lum[r * w + x] = Math.max(g.lum[r * w + x], l); front[x] = y; }
      was = y;
    }
  }
  return g;
}

/** A tunnel made of blocks. */
export function drawTunnel(g, { t = 0, x = 0.5, y = 0.5, gain = 1, twist = 0.35 } = {}) {
  const cx = g.w * x, cy = g.h * y, R = Math.max(g.w, g.h * g.aspect) * 0.62;
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) {
    const dx = (i - cx) / R, dy = ((j - cy) * g.aspect) / R, r = Math.hypot(dx, dy) + 1e-4, d = 0.34 / r + t * 0.5, a = (Math.atan2(dy, dx) / 6.28318 + 0.5 + d * twist * 0.12) * 26, u = Math.floor(a), v = Math.floor(d * 5), k = hash(((u % 26) + 26) % 26, v), edge = a - u < 0.14 || d * 5 - v < 0.12;
    g.lum[j * g.w + i] = clamp((k > 0.66 ? 0.25 + (k - 0.66) * 2.1 : edge ? 0.13 : 0) * Math.min(1, r * 2.1) * gain);
  }
  return g;
}

/** Slow interference waves, for light backgrounds. */
export function drawWaves(g, { t = 0, gain = 1 } = {}) {
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) {
    const x = i / 26, y = (j * g.aspect) / 26, n = noise(x * 0.9 + t * 0.09, y * 0.9 - t * 0.06) * 2.6, s = Math.sin(x * 1.5 + n * 2.2 + t * 0.35) * Math.cos(y * 1.7 - n * 1.6 - t * 0.22);
    g.lum[j * g.w + i] = clamp((s * 0.5 + 0.5 - 0.42) * 1.5 * gain);
  }
  return g;
}
