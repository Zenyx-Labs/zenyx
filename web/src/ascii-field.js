// ASCII backgrounds for the page, drawn by the same engine as the terminal game.
import { createElement as h, useEffect, useRef } from 'react';
import { GLYPHS, Grid, chrome, drawMark, drawTerrain, drawTunnel, drawWaves } from '../../src/ascii3d.js';
const CW = 9, CH = 15, SHADES = 12, sheets = new Map();
/** Every glyph in every shade, drawn once per tone and pixel ratio. */
function sheet(tone, dpr) {
  const key = tone + dpr; if (sheets.has(key)) return sheets.get(key);
  const c = document.createElement('canvas'), w = Math.round(CW * dpr), k = Math.round(CH * dpr), g = c.getContext('2d', { willReadFrequently: true }); c.width = w * GLYPHS.length; c.height = k * SHADES;
  g.font = `500 ${12.5 * dpr}px "JetBrains Mono Variable", monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let s = 0; s < SHADES; s++) { const l = s / (SHADES - 1); g.fillStyle = tone === 'light' ? `rgb(${[178 - l * 40, 106 - l * 45, 116 - l * 45].map(Math.round)} / ${0.12 + l * 0.5})` : `rgb(${chrome(0.12 + l * 0.85)})`; for (let i = 0; i < GLYPHS.length; i++) g.fillText(GLYPHS[i], (i + 0.5) * w, (s + 0.54) * k); }
  const v = { px: new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer), row: c.width, w, k }; sheets.set(key, v); return v;
}
const scenes = {
  mark: (g, t, p, o) => drawMark(g, { t, yaw: Math.sin(t * 0.35) * 0.85 + p.x * 0.5, pitch: 0.16 + Math.sin(t * 0.23) * 0.16 + p.y * 0.35, size: g.w < 100 ? 0.86 : 0.5, step: g.w > 110 ? 0.3 : 0.45, ...o, ...(g.w < 60 ? o?.narrow : null) }),
  terrain: (g, t, p, o) => drawTerrain(g, { t, ...o }),
  tunnel: (g, t, p, o) => drawTunnel(g, { t, ...o, x: (o?.x ?? 0.5) + p.x * 0.05, y: (o?.y ?? 0.5) + p.y * 0.05 }),
  waves: (g, t, p, o) => drawWaves(g, { t, ...o }),
  title: (g, t, p) => { drawTerrain(g, { t, horizon: 0.7, height: 1.1 }); g.z.fill(-1e9); return drawMark(g, { t, yaw: Math.sin(t * 0.35) * 0.85 + p.x * 0.6, pitch: 0.16 + p.y * 0.35, y: 0.21, size: g.w < 60 ? 0.8 : Math.min(0.42, (g.h * 0.25 * g.aspect * 58) / 26 / g.w), step: 0.3 }); },
};
export function AsciiField({ scene, tone = 'dark', className = '', mask, fps = 20, options }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current, c = el.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches, draw = scenes[scene], p = { x: 0, y: 0, tx: 0, ty: 0 }; let g, s, image, out, raf = 0, last = 0, seen = false;
    const size = () => { const dpr = Math.min(1.5, (devicePixelRatio || 1) > 1.4 ? 1.5 : 1), W = el.clientWidth, H = el.clientHeight; if (!W || !H) return; s = sheet(tone, dpr); el.width = Math.round(W * dpr); el.height = Math.round(H * dpr); image = c.createImageData(el.width, el.height); out = new Uint32Array(image.data.buffer); g = new Grid(Math.ceil(W / CW), Math.ceil(H / CH), CH / CW); paint(still ? 7 : performance.now() / 1000); };
    const paint = (t) => { // glyphs are copied pixel by pixel into one image: thousands of draw calls would stall weak machines
      if (!g) return; draw(g.clear(), t, p, options); const n = GLYPHS.length, { px, row, w, k } = s, W = image.width, H = image.height; out.fill(0);
      for (let j = 0, q = 0; j < g.h; j++) for (let i = 0; i < g.w; i++, q++) {
        const l = g.lum[q]; if (l < 0.05) continue; const at = Math.min(n - 1, (l * n) | 0); if (!at) continue;
        const sx = at * w, sy = Math.min(SHADES - 1, (l * SHADES) | 0) * k, x = i * w, y = j * k, wide = Math.min(w, W - x), tall = Math.min(k, H - y);
        for (let b = 0; b < tall; b++) { let from = (sy + b) * row + sx, to = (y + b) * W + x; for (let a = 0; a < wide; a++) out[to++] = px[from++]; }
      }
      c.putImageData(image, 0, 0);
    };
    const loop = (now) => { raf = requestAnimationFrame(loop); if (now - last < 1000 / fps) return; last = now; p.x += (p.tx - p.x) * 0.08; p.y += (p.ty - p.y) * 0.08; paint(now / 1000); };
    const move = (e) => { p.tx = e.clientX / innerWidth - 0.5; p.ty = e.clientY / innerHeight - 0.5; };
    const ro = new ResizeObserver(size); ro.observe(el); document.fonts?.ready.then(() => { sheets.clear(); size(); });
    const io = new IntersectionObserver(([e]) => { if (still || e.isIntersecting === seen) return; seen = e.isIntersecting; if (seen) { addEventListener('pointermove', move, { passive: true }); raf = requestAnimationFrame(loop); } else { removeEventListener('pointermove', move); cancelAnimationFrame(raf); } }, { rootMargin: '80px' }); io.observe(el);
    return () => { ro.disconnect(); io.disconnect(); cancelAnimationFrame(raf); removeEventListener('pointermove', move); };
  }, []);
  return h('canvas', { ref, 'aria-hidden': true, className: `ascii-field ${className}`, style: mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined });
}
