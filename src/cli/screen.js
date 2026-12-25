// A full-screen terminal: a character buffer that only sends what changed, and keys with names.
import { release } from 'node:os';
import { chrome, glyph } from '../ascii3d.js';
import { lit } from '../forms.js';
export const C = { white: [246, 234, 236], text: [214, 196, 199], dim: [152, 126, 132], faint: [74, 55, 59], rose: [214, 150, 156], deep: [140, 68, 80], good: [178, 214, 178], warn: [232, 190, 120], bad: [226, 102, 96] };
const deep = process.env.COLORTERM === 'truecolor' || process.env.COLORTERM === '24bit' || process.env.WT_SESSION || process.platform === 'win32' || /iTerm|vscode|WezTerm|ghostty/i.test(process.env.TERM_PROGRAM || '');
const code = ([r, g, b]) => { if (deep) return `38;2;${r};${g};${b}`; const q = (v) => Math.round((v / 255) * 5); return `38;5;${16 + 36 * q(r) + 6 * q(g) + q(b)}`; };
const back = ([r, g, b]) => code([r, g, b]).replace(/^38/, '48');

// Eight small dots per character, where the terminal can show them. The console of older Windows versions cannot.
export const finePrint = () => !process.env.ZENYX_ASCII && (process.platform !== 'win32' || Boolean(process.env.WT_SESSION) || Boolean(process.env.TERM_PROGRAM) || Number(release().split('.')[2]) >= 22621);
const BITS = [[1, 8], [2, 16], [4, 32], [64, 128]];

export class Screen {
  constructor(out = process.stdout, input = process.stdin) { this.out = out; this.input = input; this.on = false; this.keys = null; this.fine = finePrint(); this.size(); }
  size() { this.w = Math.max(20, this.out.columns || 80); this.h = Math.max(8, this.out.rows || 24); const n = this.w * this.h; this.ch = new Array(n).fill(' '); this.st = new Array(n).fill(''); this.last = new Array(n).fill(null); }
  open() {
    if (this.on) return; this.on = true; this.out.write('\x1b[?1049h\x1b[?25l\x1b[2J'); this.resize = () => { this.size(); this.out.write('\x1b[2J'); }; this.out.on('resize', this.resize);
    this.input.setRawMode?.(true); this.input.resume(); this.input.setEncoding('utf8'); this.data = (s) => { for (const k of split(s)) { if (k === 'ctrl-c') { this.close(); process.exit(130); } this.keys?.(k); } }; this.input.on('data', this.data);
    this.bail = () => this.close(); process.on('exit', this.bail);
  }
  close() { if (!this.on) return; this.on = false; this.out.off('resize', this.resize); this.input.off('data', this.data); this.input.setRawMode?.(false); this.input.pause(); process.off('exit', this.bail); this.out.write('\x1b[0m\x1b[?25h\x1b[?1049l'); }
  clear() { this.ch.fill(' '); this.st.fill(''); return this; }
  put(x, y, s, color = C.text, { bold = false, bg = null } = {}) {
    x = Math.round(x); y = Math.round(y); if (y < 0 || y >= this.h) return x; const st = (bold ? '1;' : '') + code(color) + (bg ? ';' + back(bg) : '');
    for (const c of String(s)) { if (x >= 0 && x < this.w) { const q = y * this.w + x; this.ch[q] = c; this.st[q] = st; } x++; } return x;
  }
  mid(y, s, color, o) { return this.put((this.w - [...String(s)].length) / 2, y, s, color, o); }
  right(x, y, s, color, o) { return this.put(x - [...String(s)].length, y, s, color, o); }
  /** Copies a grid of brightness onto the screen. gain darkens it when it is only a background. */
  grid(g, x0 = 0, y0 = 0, gain = 1) { for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) { const l = g.lum[j * g.w + i]; if (l < 0.05) continue; const x = x0 + i, y = y0 + j; if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue; const q = y * this.w + x, c = glyph(l); if (c === ' ') continue; this.ch[q] = c; const k = chrome(l * gain); this.st[q] = code(k.map((v) => v & 0xf8)); } }
  /** A turning shape in a box of w by h characters. */
  form(f, x0, y0, w, h, o = {}) {
    if (w < 4 || h < 3) return; const W = w * 2, H = h * 4, lum = f.draw(W, H, o);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let bits = 0, sum = 0, n = 0; for (let b = 0; b < 4; b++) for (let a = 0; a < 2; a++) { const x = i * 2 + a, y = j * 4 + b, l = lum[y * W + x]; if (l > 0) { sum += l; n++; if (lit(l, x, y)) bits |= BITS[b][a]; } }
      const x = x0 + i, y = y0 + j; if (!n || x < 0 || y < 0 || x >= this.w || y >= this.h) continue; const l = sum / n, c = this.fine ? String.fromCharCode(0x2800 + bits) : glyph(l * Math.min(1, 0.25 + n / 6)); const q = y * this.w + x; if (c === ' ' || (this.fine && !bits)) { if (n > 2) this.ch[q] = ' '; continue; } // the shape hides what is behind it
      const k = 0.42 + 0.68 * l; this.ch[q] = c; this.st[q] = code(f.tint.map((v) => Math.min(255, v * k) & 0xf8));
    }
  }
  /** Corner marks, as on the website. */
  frame(x, y, w, h, color = C.faint, title = '') { const r = x + w - 1, b = y + h - 1; this.put(x, y, '┌─', color); this.put(r - 1, y, '─┐', color); this.put(x, b, '└─', color); this.put(r - 1, b, '─┘', color); if (title) this.put(x + 3, y, title, C.dim); }
  bar(x, y, w, part, color = C.rose) { const n = Math.max(0, Math.min(1, part)) * w, f = Math.floor(n); this.put(x, y, '━'.repeat(f), color); if (f < w) this.put(x + f, y, (n - f > 0.5 ? '╸' : '─'), n - f > 0.5 ? color : C.faint); if (f + 1 < w) this.put(x + f + 1, y, '─'.repeat(w - f - 1), C.faint); }
  /** Static on random cells: 0 none, 1 everything. */
  noise(amount) { if (amount <= 0) return; const n = this.ch.length, k = n * amount * 0.5; for (let i = 0; i < k; i++) { const q = (Math.random() * n) | 0; this.ch[q] = '01#%/\\<>=+*:.'[(Math.random() * 13) | 0]; this.st[q] = code(chrome(0.1 + Math.random() * 0.6 * amount)); } for (let r = 0; r < this.h; r++) if (Math.random() < amount * 0.35) { const by = Math.round((Math.random() - 0.5) * 14 * amount), a = r * this.w, row = this.ch.slice(a, a + this.w), st = this.st.slice(a, a + this.w); for (let i = 0; i < this.w; i++) { const f = (((i - by) % this.w) + this.w) % this.w; this.ch[a + i] = row[f]; this.st[a + i] = st[f]; } } }
  flush() {
    let s = '\x1b[?2026h', st = null, at = -2; for (let q = 0; q < this.ch.length; q++) { const v = this.st[q] + this.ch[q]; if (v === this.last[q] || q === this.ch.length - 1) continue; if (q !== at + 1 || q % this.w === 0) s += `\x1b[${((q / this.w) | 0) + 1};${(q % this.w) + 1}H`; if (this.st[q] !== st) { st = this.st[q]; s += `\x1b[0;${st || 0}m`; } s += this.ch[q]; this.last[q] = v; at = q; }
    this.out.write(s + '\x1b[0m\x1b[?2026l');
  }
}
const NAMES = { '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left', '\x1bOA': 'up', '\x1bOB': 'down', '\x1bOC': 'right', '\x1bOD': 'left', '\r': 'enter', '\n': 'enter', '\x7f': 'back', '\b': 'back', '\x1b': 'esc', '\t': 'tab', '\x03': 'ctrl-c', ' ': 'space' };
export function split(s) { // one read can hold several keys, or a pasted address
  const out = []; for (let i = 0; i < s.length; ) { if (s.startsWith('\x1b[200~', i) || s.startsWith('\x1b[201~', i)) { i += 6; continue; } const three = s.slice(i, i + 3); if (NAMES[three]) { out.push(NAMES[three]); i += 3; continue; } if (s[i] === '\x1b' && (s[i + 1] === '[' || s[i + 1] === 'O')) { const m = /^\x1b[[O][0-9;]*[A-Za-z~]?/.exec(s.slice(i)); i += m[0].length; continue; } out.push(NAMES[s[i]] || s[i]); i++; } return out;
}
export const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
