// The deploy and withdraw commands, typed into the real CLI against the private chain.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNTIME } from '../src/engine-code.js';
import { chain4663 } from './chain.mjs';
const home = mkdtempSync(join(tmpdir(), 'zenyx-')), env = { ...process.env, ZENYX_HOME: home, ZENYX_PASSWORD: 'correct horse', NO_COLOR: '1' }; delete env.ZENYX_KEY; let c;
const run = (args, typed) => new Promise((ok) => { const p = spawn(process.execPath, ['--import', 'data:text/javascript,process.stdin.isTTY=true', fileURLToPath(new URL('../bin/zenyx.js', import.meta.url)), ...args], { env }); let out = ''; const eat = (d) => { out += d; if (typed && /to stop: |Type yes: /.test(out)) { p.stdin.end(typed + '\n'); typed = null; } }; p.stdout.on('data', eat); p.stderr.on('data', eat); p.on('close', (code) => ok({ code, out })); });
before(async () => { c = await chain4663({ port: 8721 }); }, { timeout: 60000 }); after(() => { c?.stop(); rmSync(home, { recursive: true, force: true }); });
test('key, deploy and withdraw work, and a no is a no', async () => {
  let r = await run(['key']); assert.equal(r.code, 0, r.out); const key = r.out.match(/0x[0-9a-fA-F]{40}/)[0]; await c.raw('anvil_setBalance', [key, '0x' + (10n ** 18n).toString(16)]);
  r = await run(['deploy', '--rpc', c.url], 'no'); assert.match(r.out, /Nothing was sent/); assert.equal(Number(await c.raw('eth_getTransactionCount', [key, 'latest'])), 0);
  r = await run(['deploy'], 'deploy'); assert.equal(r.code, 0, r.out); const { engine } = JSON.parse(readFileSync(join(home, 'config.json'))); assert.equal(await c.raw('eth_getCode', [engine, 'latest']), RUNTIME); console.log(r.out.match(/Cost.*/)[0]);
  const to = '0x' + 'ab'.repeat(20); r = await run(['withdraw', to], 'yes'); assert.equal(r.code, 0, r.out); assert.ok(BigInt(await c.raw('eth_getBalance', [to, 'latest'])) > 9n * 10n ** 17n);
  r = await run(['hunt', '--live', '--min', '-4']); assert.equal(r.code, 1); r = await run(['fly']); assert.equal(r.code, 1);
});
