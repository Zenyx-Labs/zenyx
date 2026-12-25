export const num = (n) => Math.round(n || 0).toLocaleString('en-US');
export const usd = (n = 0) => (n < 0 ? '-$' : '$') + (Math.abs(n) >= 100 ? num(Math.abs(n)) : Math.abs(n) >= 0.0995 || !n ? Math.abs(n).toFixed(2) : Math.abs(n).toFixed(3).replace(/(\.\d\d)0$/, '$1'));
export const clock = (t) => new Date(t).toTimeString().slice(0, 8), short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : ''), eth = (n) => `${n >= 1 ? n.toFixed(3) : n.toFixed(5)} ETH`;
export const span = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600); return (h ? `${h}:` : '') + `${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
