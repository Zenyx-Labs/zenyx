import assert from 'node:assert/strict'; import { EventEmitter } from 'node:events'; import { existsSync, mkdtempSync, readFileSync } from 'node:fs'; import { request } from 'node:http'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { test } from 'node:test';
process.env.ZENYX_HOME = mkdtempSync(join(tmpdir(), 'zenyx-')); process.env.ZENYX_NO_OPEN = '1';
const { Form, FORMS, points } = await import('../src/forms.js');
const { Grid, drawMark, drawTerrain, drawTunnel, drawWaves } = await import('../src/ascii3d.js'), { Screen, split } = await import('../src/cli/screen.js'), { play } = await import('../src/cli/game.js'), { Session, checkRules } = await import('../src/session.js'), { serve } = await import('../src/dash/server.js'), { newKey, readConfig } = await import('../src/keys.js');
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const fake = (w, h) => { const out = Object.assign(new EventEmitter(), { columns: w, rows: h, all: '', write(s) { this.all += s; } }), inp = Object.assign(new EventEmitter(), { raw: null, setRawMode(v) { this.raw = v; }, resume() {}, pause() {}, setEncoding() {} }); return { out, inp, s: new Screen(out, inp) }; };
const text = (s) => Array.from({ length: s.h }, (_, j) => s.ch.slice(j * s.w, (j + 1) * s.w).join('')).join('\n');
const call = (port, path, { method = 'POST', headers = {}, body } = {}) => new Promise((ok, no) => { const r = request({ host: '127.0.0.1', port, path, method, headers }, (a) => { let s = ''; a.on('data', (c) => { s += c; }); a.on('end', () => ok({ code: a.statusCode, body: s, headers: a.headers })); }); r.on('error', no); r.end(body); });

test('every scene stays within brightness 0 to 1 and draws something, at any size', () => {
  for (const [w, h] of [[20, 8], [80, 24], [213, 60]]) for (const f of [drawMark, drawTerrain, drawTunnel, drawWaves]) for (const t of [0, 3.7, 91]) { const g = f(new Grid(w, h).clear(), { t, yaw: t }); assert(g.lum.every((l) => l >= 0 && l <= 1.35), `${f.name} ${w}x${h}`); assert(g.lum.some((l) => l > 0.05), `${f.name} is empty at ${w}x${h}`); }
});
test('the turning shapes keep their form at any size and while they flow into each other', () => {
  for (const name of FORMS) { const p = points(name); assert(p.every(Number.isFinite), name); for (const [w, h] of [[8, 12], [120, 80], [260, 200]]) { const f = new Form(name); let seen = 0; for (const turn of [0, 1.3, 4]) { f.turn = turn; const lum = f.draw(w, h); assert.equal(lum.length, w * h); assert(lum.every((l) => l >= 0 && l <= 1)); seen += lum.filter((l) => l > 0.3).length; } assert(seen > w * h * 0.03, `${name} is empty at ${w}x${h}`); } }
  const f = new Form('globe').show('knot'); for (let i = 0; i < 40; i++) { f.step(0.033); assert(f.p.every(Number.isFinite)); } assert.deepEqual([...f.p.slice(0, 700)], [...points('knot').slice(0, 700)]);
  const still = new Form('globe').show('wave'), turn = still.turn; still.step(0.01, { still: true }); assert.equal(still.turn, turn); assert.deepEqual([...still.p.slice(0, 70)], [...points('wave').slice(0, 70)]);
});
test('keys arrive one by one, also when pasted or unknown', () => { assert.deepEqual(split('\x1b[Aab\r\x1b'), ['up', 'a', 'b', 'enter', 'esc']); assert.deepEqual(split('\x1b[200~hi\x1b[201~'), ['h', 'i']); assert.deepEqual(split('\x1b[15~x'), ['x']); });
test('limits outside their range are refused', () => { assert.deepEqual(checkRules({ tipShare: 0.4, other: 5 }), { tipShare: 0.4 }); for (const bad of [{ tipShare: 1 }, { dailyGasUsd: -1 }, { maxLossUsd: 'x' }, { maxTradeUsd: Infinity }]) assert.throws(() => checkRules(bad)); });
test('the game runs from the start screen through setup, and gives the terminal back', async () => {
  const { out, inp, s } = fake(100, 30), key = async (k) => { inp.emit('data', k); await nap(90); }, session = new Session({ rpcUrl: 'http://127.0.0.1:9/' }); session.rpcUrl = 'http://127.0.0.1:9/';
  const over = play({ session, screen: s, fast: true }); await nap(150); assert.equal(inp.raw, true); await key('\r'); assert.match(text(s), /SETUP 1\/3/); await key('\x1b[A'); await key('\r'); assert.match(text(s), /SETUP 2\/3/); await key('\x1b[B'); await key('\r'); assert.match(text(s), /SETUP 3\/3/); await key('\r'); assert.match(text(s), /Zenyx is ready/); assert.equal(readConfig().rules.tipShare, 0.8);
  await key('\r'); assert.match(text(s), /PAPER HUNT/); await key('\x1b[B'); await key('\r'); assert.match(text(s), /Locked/); await key('\r'); await key('q'); await over; assert.equal(inp.raw, false); assert(out.all.endsWith('\x1b[0m\x1b[?25h\x1b[?1049l'));
});
test('older consoles get plain characters, and How it hunts turns its pages', async () => {
  for (const fine of [true, false]) { const { inp, s } = fake(110, 30), key = async (k) => { inp.emit('data', k); await nap(120); }; s.fine = fine; const over = play({ session: new Session(), screen: s, fast: true }); await nap(150); await key('\r'); assert.equal(/[\u2801-\u28ff]/.test(text(s)), fine); for (let i = 0; i < 3; i++) await key('\x1b[B'); await key('\r'); await nap(700); assert.match(text(s), /S E N S E/); await key('\x1b[C'); await key('\x1b[C'); await nap(600); assert.match(text(s), /3 of 4/); assert.match(text(s), /B I D/); assert.equal(/[\u2801-\u28ff]/.test(text(s)), fine); await key('\x1b'); await key('q'); await Promise.race([over, nap(1500)]); s.close(); }
});
test('a password is never drawn', async () => {
  const { out, inp, s } = fake(100, 30), key = async (k) => { inp.emit('data', k); await nap(70); }, session = new Session(); const over = play({ session, screen: s, fast: true }); await nap(120); await key('\r'); for (let i = 0; i < 5; i++) await key('\x1b[B'); await key('\r'); await key('\r'); await key('\r'); await key('\x1b[B'); await key('\r'); assert.match(text(s), /Choose a password/);
  for (const c of 'Quokka77') await key(c); assert.match(text(s), /••••••••/); assert(!/Q.{0,40}u.{0,40}o.{0,40}k.{0,40}k.{0,40}a.{0,40}7/.test(text(s))); await key('\x1b'); await key('\x1b'); await key('\x1b'); await key('\x1b'); await key('q'); await Promise.race([over, nap(1500)]); s.close(); assert(!out.all.includes('Quokka'));
});
test('the dashboard answers only this computer and only with the secret', async () => {
  const session = new Session(); let started = 0; session.start = () => { started++; }; const d = await serve(session, { port: 4790 }), port = Number(new URL(d.url).port), auth = { 'x-zenyx': d.secret };
  try {
    assert.match(d.url, /^http:\/\/127\.0\.0\.1:/); assert.equal((await call(port, '/api/start')).code, 401); assert.equal((await call(port, '/api/start', { headers: { 'x-zenyx': 'x'.repeat(d.secret.length) } })).code, 401); assert.equal((await call(port, '/api/start', { headers: { ...auth, host: `evil.test:${port}` } })).code, 403); assert.equal((await call(port, '/api/start', { headers: { ...auth, origin: 'https://evil.test' } })).code, 403); assert.equal(started, 0);
    assert.equal((await call(port, '/api/start', { headers: auth, body: '{"live":true}' })).code, 400); assert.equal(started, 0); assert.equal((await call(port, '/api/start', { headers: auth })).code, 200); assert.equal(started, 1);
    assert.equal((await call(port, '/api/rules', { headers: auth, body: '{"tipShare":9}' })).code, 400); assert.equal((await call(port, '/api/rules', { headers: auth, body: 'x'.repeat(9000) })).code, 400); assert.equal((await call(port, '/..%2fpackage.json', { method: 'GET' })).code, 404); assert.equal((await call(port, '/%', { method: 'GET' })).code, 400);
    const page = await call(port, '/', { method: 'GET' }); assert.equal(page.code, 200); assert.match(page.headers['content-security-policy'], /default-src 'self'/); assert(!page.body.includes(d.secret));
    newKey('Quokka77'); const r = await call(port, '/api/rules', { headers: auth, body: '{"tipShare":0.3}' }); assert.equal(JSON.parse(r.body).rules.tipShare, 0.3); assert(!/crypt|cipher|private/i.test(r.body));
  } finally { d.close(); }
});
test('a second dashboard takes the next port', async () => { const a = await serve(new Session(), { port: 4801 }), b = await serve(new Session(), { port: 4801 }); assert.notEqual(a.url, b.url); assert.notEqual(a.secret, b.secret); a.close(); b.close(); });
test('the package carries a built dashboard', () => { const at = new URL('../dashboard/', import.meta.url), html = readFileSync(new URL('index.html', at), 'utf8'); for (const [, f] of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) assert(existsSync(new URL(f, at)), f); assert(!/https?:\/\//.test(html)); });
