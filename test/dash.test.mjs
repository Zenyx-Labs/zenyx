// From an empty computer to a live strike, the way the dashboard does it. The wallet is a test account of the private chain.
import { after, before, test } from 'node:test'; import assert from 'node:assert/strict'; import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { parseAbi, encodeFunctionData } from 'viem'; import { ETH } from '../src/const.js'; import { ERC20, FACTORY, USDG, WETH, accounts, chain4663 } from './chain.mjs';
process.env.ZENYX_HOME = mkdtempSync(join(tmpdir(), 'zenyx-')); delete process.env.ZENYX_KEY;
const { Session } = await import('../src/session.js'), { serve } = await import('../src/dash/server.js');
const ONE = 10n ** 18n, PRICE = BigInt(Math.floor(Math.sqrt(1561e6 / 1e18) * 2 ** 48)) << 48n, DEEP = 40_000_000_000_000_000n, KEY = { a: ETH, b: USDG, fee: 500, ts: 10, hooks: ETH }, OWNER = accounts[1].address, PASS = 'Quokka77-test';
const KEEPER = parseAbi(['struct K { address a; address b; uint24 fee; int24 ts; address hooks; }', 'function open4(K key, uint160 price, int24 range, int256 liquidity)', 'function open3(address factory, address a, address b, uint24 fee, uint160 price, int24 range, uint128 liquidity) returns (address)', 'function push3(address pool, address a, address b, bool down, int256 amount)', 'function push4(K key, bool down, int256 amount)', 'function wrap(address weth, uint256 amount)']);
let c, d, session, keeper, pool; const nap = (ms) => new Promise((ok) => setTimeout(ok, ms)), push = (eth) => c.send(keeper, KEEPER, 'push3', [pool, WETH, USDG, true, eth]);
const ask = async (path, body = {}) => { const r = await fetch(`${d.url}/api/${path}`.replace('//api', '/api'), { method: 'POST', headers: { 'x-zenyx': d.secret, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { code: r.status, ...(await r.json()) }; };
const wallet = async (tx) => { const hash = await c.raw('eth_sendTransaction', [{ from: OWNER, ...tx }]); await c.pub.waitForTransactionReceipt({ hash }); return hash; }, balance = async (a) => BigInt(await c.raw('eth_getBalance', [a, 'latest']));
before(async () => {
  c = await chain4663({ port: 8741 }); const rich = '0x' + (100000n * ONE).toString(16); for (const a of accounts) await c.raw('anvil_setBalance', [a.address, rich]); keeper = await c.deploy('Keeper', 'Mocks'); await c.raw('anvil_setBalance', [keeper, rich]);
  await c.send(keeper, KEEPER, 'wrap', [WETH, 50000n * ONE]); await c.send(USDG, ERC20, 'mint', [keeper, 10n ** 15n]); await c.send(keeper, KEEPER, 'open4', [KEY, PRICE, 887220, DEEP]); await c.send(keeper, KEEPER, 'open3', [FACTORY, WETH, USDG, 500, PRICE, 887220, DEEP]);
  pool = '0x' + (await c.raw('eth_call', [{ to: FACTORY, data: encodeFunctionData({ abi: parseAbi(['function getPool(address,address,uint24) view returns (address)']), functionName: 'getPool', args: [WETH, USDG, 500] }) }, 'latest'])).slice(26); await push(ONE / 100n); await c.send(keeper, KEEPER, 'push4', [KEY, true, ONE / 100n]);
  session = new Session({ rpcUrl: c.url, sender: c.url, feed: null, rules: { maxTradeUsd: 1e6 } }); d = await serve(session, { port: 4820 });
}, { timeout: 60000 });
after(async () => { d?.close(); await session?.stop(); c?.stop(); });

test('a wallet, a key, a contract, gas, a live strike, and everything back', { timeout: 40000 }, async () => {
  assert.equal((await ask('start', { live: true, password: PASS })).code, 400, 'nothing is live without a contract');
  assert.equal((await ask('payout', { address: '0x123' })).code, 400); assert.equal((await ask('payout', { address: OWNER })).payout, OWNER);
  assert.equal((await ask('key', { password: 'short' })).code, 400); const { key } = await ask('key', { password: PASS }); assert.match(key, /^0x[0-9a-fA-F]{40}$/); assert.equal((await ask('key', { password: PASS })).code, 400, 'a key is never replaced');
  const plain = await wallet({ to: key, value: '0x1' }); assert.equal((await ask('contract', { owner: OWNER, hash: plain })).code, 400, 'only our own contract is accepted'); assert.equal(session.engine, null);
  const { data } = await ask('contract', { owner: OWNER }), hash = await wallet({ data, gas: '0xb71b00' }), other = await ask('contract', { owner: accounts[0].address, hash }); assert.equal(other.code, 400, 'and only for this owner'); const { engine } = await ask('contract', { owner: OWNER, hash }); assert.match(engine, /^0x[0-9a-f]{40}$/i);
  await wallet({ to: key, value: '0x' + (ONE / 100n).toString(16) }); assert(Math.abs((await ask('setup')).balance - 0.01) < 1e-9);
  assert.equal((await ask('start', { live: true, password: 'wrong-password' })).code, 400); assert.equal(session.live, false); const live = await ask('start', { live: true, password: PASS }); assert.equal(live.code, 200, live.error); assert.equal(live.live, true);
  for (const p of ['withdraw', 'payout', 'contract']) assert.equal((await ask(p, { password: PASS, address: accounts[0].address, owner: OWNER })).code, 400, `${p} waits for the stop`);
  const tokens = () => Promise.all([WETH, USDG].map((t) => c.read(t, ERC20, 'balanceOf', [OWNER]))), rich = await balance(OWNER), had = await tokens(); await push(20n * ONE); for (let i = 0; i < 160 && !session.stats.killed; i++) await nap(50);
  assert.equal(session.stats.killed, 1, JSON.stringify(session.log.slice(-4))); const has = await tokens(); assert((await balance(OWNER)) > rich || has.some((v, i) => v > had[i]), 'the wallet has the profit');
  await nap(600); const strike = session.log.find((e) => e.type === 'strike'); assert(!session.log.some((e) => e.type === 'rival' && e.hash === strike.hash), 'our own strike is not another hunter'); assert(session.log.find((e) => e.type === 'prey').pools.length >= 2);
  assert.equal((await ask('disarm')).live, false); assert.equal(session.state, 'hunting'); const struck = session.stats.struck; await push(20n * ONE); await nap(800); assert.equal(session.stats.struck, struck, 'after the stop nothing is sent');
  const before_ = await balance(OWNER), back = await ask('withdraw', { password: PASS }); assert.equal(back.code, 200, back.error); assert((await balance(OWNER)) > before_ + ONE / 200n); assert(back.balance < 0.0005);
  for (const f of readdirSync(process.env.ZENYX_HOME)) assert(!readFileSync(join(process.env.ZENYX_HOME, f), 'utf8').includes(PASS), f); assert(!JSON.stringify(session.log).includes(PASS));
});
