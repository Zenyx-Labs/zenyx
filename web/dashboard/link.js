// Talks to the Zenyx that runs in the terminal. The secret arrives behind the # of the address, so it is never sent in a URL.
import { useSyncExternalStore } from 'react';
import { setNetwork } from './wallet.js';
const m = /^#k=([\w-]+)$/.exec(location.hash); if (m) { sessionStorage.setItem('zenyx', m[1]); history.replaceState(null, '', location.pathname); }
const secret = sessionStorage.getItem('zenyx') || '', ears = new Set();
let state = { link: secret ? 'opening' : 'denied', events: [], study: null, studied: 0 };
const set = (v) => { state = { ...state, ...v }; for (const f of ears) f(); };
export const useZenyx = () => useSyncExternalStore((f) => { ears.add(f); return () => ears.delete(f); }, () => state);
export async function ask(path, body = {}) { const r = await fetch(`/api/${path}`, { method: 'POST', headers: { 'x-zenyx': secret, 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new Error(j.error); if (j.type === 'setup') set({ setup: j }); if (j.rules && j.stats) set({ now: j }); return j; }
function take(e) {
  if (e.type === 'hello') { setNetwork(e.chain); return set({ link: 'open', now: e, limits: e.limits, styles: e.styles, events: e.log, map: e.map, chain: e.chain, rate: [], lastLoop: e.log.findLast((x) => x.type === 'rival') || null }); }
  if (e.type === 'map') return set({ map: e }); if (e.type === 'setup') return set({ setup: e });
  if (e.type === 'pulse') return set({ now: e, moved: e.moved, rate: [...state.rate.slice(-119), e.swapsNow] }); if (e.type === 'study') return set({ studied: e.done });
  if (e.type === 'state') return set({ now: { ...state.now, state: e.state }, ...(e.state === 'warming' ? { events: [] } : {}) });
  set({ events: [...state.events, e].sort((x, y) => x.t - y.t).slice(-1500), ...(['rival', 'prey', 'kill'].includes(e.type) && !(e.type === 'kill' && !e.pools) ? { lastLoop: e } : {}) });
}
export async function look(minutes) { set({ studied: 0, study: null, looking: true, lookError: '' }); try { set({ study: await ask('study', { minutes }) }); } catch (e) { set({ lookError: e.message }); } set({ looking: false }); }
async function listen() {
  for (;;) {
    try {
      const r = await fetch('/api/events', { headers: { 'x-zenyx': secret } }); if (r.status === 401) return set({ link: 'denied' });
      const read = r.body.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
      for (;;) { const { value, done } = await read.read(); if (done) break; const parts = (rest + value).split('\n\n'); rest = parts.pop(); for (const p of parts) if (p.startsWith('data: ')) take(JSON.parse(p.slice(6))); }
    } catch { /* the terminal was closed */ }
    set({ link: 'lost' }); await new Promise((ok) => setTimeout(ok, 1500));
  }
}
if (secret) listen();
