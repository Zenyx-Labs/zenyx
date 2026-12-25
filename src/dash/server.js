// The dashboard's server. It listens on this computer only and answers nobody without the secret from the terminal.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAIN } from '../const.js';
import { keyAddress, newKey, openKey, writeConfig } from '../keys.js';
import { LIMITS, STYLES } from '../session.js';
import { deployData, deployed, empty } from '../tx.js';
import { Rpc } from '../rpc.js';
import { study } from '../study.js';
const ROOT = fileURLToPath(new URL('../../dashboard/', import.meta.url)), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };

export async function serve(session, { port = 4646, watch = false } = {}) {
  const secret = randomBytes(18).toString('base64url'), want = Buffer.from(secret), clients = new Set(); let looking = null, moved = new Set(), swaps = 0, started = false, setup = null;
  const send = (e) => { const s = `data: ${JSON.stringify(e, (k, v) => (typeof v === 'bigint' ? String(v) : v))}\n\n`; for (const r of clients) r.write(s); };
  const unhear = session.listen((e) => { if (e.type === 'block') { swaps += e.swaps; for (const id of e.ids || []) if (moved.size < 120) moved.add(id); } else send(e); });
  const beat = setInterval(() => { if (clients.size) { send({ type: 'pulse', ...session.snapshot(), swapsNow: swaps, moved: [...moved] }); } swaps = 0; moved.clear(); }, 500);
  // the key and the contract: only addresses and balances, never the key itself
  const own = () => new Rpc(session.rpcUrl, { gapMs: session.own ? 0 : 90 }), about = async () => { const key = keyAddress(), bal = key ? await own().call('eth_getBalance', [key, 'latest']).catch(() => null) : null; return (setup = { type: 'setup', key, balance: bal === null ? (key && setup?.key === key ? setup.balance : null) : Number(bal) / 1e18, engine: session.engine, payout: session.payout, own: session.own, outside: Boolean(process.env.ZENYX_KEY) }); }, tellSetup = async () => { const s = await about(); send(s); return s; };
  const poll = setInterval(() => { if (clients.size) tellSetup().catch(() => {}); }, 12000), address = (a) => { if (!/^0x[0-9a-fA-F]{40}$/.test(String(a)) || /^0x0+$/.test(a)) throw new Error('That is not a wallet address.'); return String(a); }, unlock = (p) => { if (process.env.ZENYX_KEY) throw new Error('This key comes from ZENYX_KEY. Use it in the terminal: zenyx hunt --live'); return openKey(String(p ?? '')); };
  const json = (res, code, v) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) : x))); };
  const body = async (req) => { let s = ''; for await (const c of req) { s += c; if (s.length > 4096) throw new Error('Too long.'); } return s ? JSON.parse(s) : {}; };
  const server = createServer(async (req, res) => {
    try {
      const at = server.address().port, hosts = [`127.0.0.1:${at}`, `localhost:${at}`]; // a web page elsewhere may point its name at 127.0.0.1
      if (!hosts.includes(req.headers.host) || (req.headers.origin && !hosts.some((h) => req.headers.origin === `http://${h}`))) return json(res, 403, { error: 'Not from here.' });
      const path = new URL(req.url, 'http://x').pathname;
      if (path.startsWith('/api/')) {
        const got = Buffer.from(String(req.headers['x-zenyx'] || '')); if (got.length !== want.length || !timingSafeEqual(got, want)) return json(res, 401, { error: 'Open the dashboard from the terminal.' });
        if (path === '/api/events' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(`data: ${JSON.stringify({ type: 'hello', limits: LIMITS, styles: STYLES, log: session.log, map: session.map, chain: { id: CHAIN.id, name: CHAIN.name, rpc: CHAIN.rpc, explorer: CHAIN.explorer }, ...session.snapshot() }, (k, v) => (typeof v === 'bigint' ? String(v) : v))}\n\n`); clients.add(res); req.on('close', () => clients.delete(res)); if (watch && !started && session.state === 'idle') session.start(); started = true; tellSetup().catch(() => {}); return; }
        if (req.method !== 'POST') return json(res, 405, { error: 'Use POST.' });
        if (path === '/api/start') { const b = await body(req); if (b.live) { if (!session.engine) throw new Error('Deploy the contract first.'); await session.arm(unlock(b.password)); } else session.start(); return json(res, 200, session.snapshot()); }
        if (path === '/api/disarm') { await session.disarm(); return json(res, 200, session.snapshot()); }
        if (path === '/api/setup') return json(res, 200, await about());
        if (path === '/api/key') { newKey(String((await body(req)).password ?? '')); return json(res, 200, await tellSetup()); }
        if (path === '/api/payout') { if (session.live) throw new Error('Stop the live hunt before you change who is paid.'); writeConfig({ payout: address((await body(req)).address) }); return json(res, 200, await tellSetup()); }
        if (path === '/api/contract') { if (session.live) throw new Error('Stop the live hunt first.'); const b = await body(req), owner = address(b.owner); if (!b.hash) return json(res, 200, { data: deployData(owner) }); if (!/^0x[0-9a-f]{64}$/i.test(b.hash)) throw new Error('That is not a transaction.'); session.engine = await deployed({ rpc: own(), hash: b.hash, owner }); if (session.hunter) session.hunter.engine.address = session.engine; writeConfig({ engine: session.engine }); return json(res, 200, await tellSetup()); }
        if (path === '/api/withdraw') { if (session.live) throw new Error('Stop the live hunt first.'); if (!session.payout) throw new Error('Connect your wallet first.'); const r = await empty({ rpc: own(), who: unlock((await body(req)).password), to: session.payout }); return json(res, 200, { ...(await tellSetup()), hash: r.hash }); }
        if (path === '/api/stop') { session.stop(); return json(res, 200, session.snapshot()); }
        if (path === '/api/rules') { session.setRules(await body(req)); return json(res, 200, session.snapshot()); }
        if (path === '/api/study') { const minutes = Math.min(240, Math.max(1, Number((await body(req)).minutes) || 15)); if (looking) return json(res, 409, { error: 'Already looking back. Give it a moment.' }); looking = study({ rpc: new Rpc(session.rpcUrl, { gapMs: session.own ? 0 : 90 }), engine: session.engine, blocks: Math.round((minutes * 60) / 0.117), on: (e) => send({ type: 'study', done: e.done }) }); try { return json(res, 200, await looking); } finally { looking = null; } }
        return json(res, 404, { error: 'No such thing.' });
      }
      const file = normalize(join(ROOT, path === '/' ? 'index.html' : decodeURIComponent(path))); if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep) || !existsSync(file) || !statSync(file).isFile()) return json(res, 404, { error: 'Not found.' });
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" }); createReadStream(file).pipe(res);
    } catch (e) { if (!res.headersSent) json(res, 400, { error: e.message }); else res.end(); }
  });
  await new Promise((ok, no) => { const tryPort = (p, left) => { server.once('error', (e) => (e.code === 'EADDRINUSE' && left ? tryPort(p + 1, left - 1) : no(e))); server.listen(p, '127.0.0.1', ok); }; tryPort(port, 10); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  return { url, secret, link: `${url}#k=${secret}`, close: () => { clearInterval(beat); clearInterval(poll); unhear(); for (const r of clients) r.end(); server.close(); server.closeAllConnections?.(); } };
}
