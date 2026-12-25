#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { getContractAddress } from '../src/vendor/viem.js';
import { CHAIN } from '../src/const.js';
import { ENGINE } from '../src/deployment.js';
import { DEFAULTS, Hunter } from '../src/hunter.js';
import { HOME, keyAddress, newKey, openKey, readConfig, writeConfig } from '../src/keys.js';
import { Rpc } from '../src/rpc.js';
import { deployData, empty, mined, prepare } from '../src/tx.js';
import { study } from '../src/study.js';
import { Session } from '../src/session.js';
import { serve } from '../src/dash/server.js';
import { openUrl } from '../src/cli/open.js';
import { play } from '../src/cli/game.js';
import { feed, lag, latency } from '../src/cli/checks.js';
import { readFileSync } from 'node:fs';

const HELP = `zenyx: flash arbitrage on Robinhood Chain

  zenyx                   the start screen: setup, hunts, limits and the dashboard
  zenyx dashboard         the dashboard in your browser, on this computer only
  zenyx hunt              watch the chain and hunt on paper; nothing is sent
  zenyx hunt --live       hunt for real with your key and a deployed engine
  zenyx study             look back over the last hour: what was there, who took it
  zenyx doctor            check your node, your latency and your setup
  zenyx key               make an encrypted hunting key
  zenyx deploy            put the engine on chain, owned by your hunting key
  zenyx withdraw <to>     send the ETH of the hunting key somewhere else

Options
  --rpc <url>             your node; the public one is slow and rate-limited
  --sender <url>          where transactions go       (default: the chain's sequencer)
  --engine <address>      the engine to strike with
  --min <usd>             least profit after costs    (default: ${DEFAULTS.minNetUsd})
  --tip <0-0.95>          share of the profit to bid  (default: ${DEFAULTS.tipShare})
  --max-loss <usd>        most a failed strike costs  (default: ${DEFAULTS.maxLossUsd})
  --daily-gas <usd>       stop for the day after this (default: ${DEFAULTS.dailyGasUsd})
  --max-trade <usd>       largest size to borrow      (default: ${DEFAULTS.maxTradeUsd})
  --instinct              strike without a rehearsal by the node: faster, less certain
  --minutes <n>           how long to hunt, or how far back to study
  --json                  one JSON object per line
  --port <n>              where the dashboard listens (default: 4646)
  --still                 no moving pictures
  --ascii                 plain characters instead of fine dots, for older consoles

Settings are kept in ${HOME}. ZENYX_KEY or ZENYX_PASSWORD can replace the prompts.`;

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const tty = process.stdout.isTTY && !process.env.NO_COLOR, paint = (n) => (s) => (tty ? `\x1b[${n}m${s}\x1b[0m` : String(s));
const rose = paint('38;5;181'), dim = paint(2), bold = paint(1), red = paint('38;5;167');
const usd = (n) => (n < 0 ? '-$' : '$') + (Math.abs(n) >= 1 ? Math.abs(n).toFixed(2) : Math.abs(n).toFixed(4)), at = () => dim(new Date().toISOString().slice(11, 23));
const say = (s = '') => process.stdout.write(s + '\n');

function ask(q, { secret = false } = {}) {
  if (!process.stdin.isTTY) return Promise.reject(new Error('This needs a terminal to ask you something.'));
  return new Promise((ok) => { const r = createInterface({ input: process.stdin, output: process.stdout, terminal: true }); r.question(q, (a) => { r.close(); if (secret) say(); ok(a); }); if (secret) r._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(q); }; });
}
const password = async (q = 'Password: ') => process.env.ZENYX_PASSWORD || ask(q, { secret: true });
const account = async () => openKey(process.env.ZENYX_KEY ? '' : await password());

function number(v, name, lo, hi) { if (v === undefined) return undefined; const n = Number(v); if (!(n >= lo && n <= hi)) throw new Error(`--${name} must be between ${lo} and ${hi}.`); return n; }

async function main() {
  const { values: o, positionals: [cmd, arg] } = parseArgs({ allowPositionals: true, options: { live: { type: 'boolean' }, instinct: { type: 'boolean' }, json: { type: 'boolean' }, still: { type: 'boolean' }, ascii: { type: 'boolean' }, version: { type: 'boolean', short: 'v' }, help: { type: 'boolean', short: 'h' }, ...Object.fromEntries(['rpc', 'sender', 'engine', 'min', 'tip', 'max-loss', 'daily-gas', 'max-trade', 'minutes', 'port'].map((k) => [k, { type: 'string' }])) } });
  if (o.version) return say(VERSION); const game = !cmd && process.stdin.isTTY && process.stdout.isTTY && !process.env.NO_COLOR && !process.env.CI && process.env.TERM !== 'dumb';
  if (o.help || cmd === 'help' || (!cmd && !game)) return say(HELP);
  const saved = readConfig(), url = o.rpc || saved.rpc || CHAIN.rpc, own = url !== CHAIN.rpc, rpc = new Rpc(url, { gapMs: own ? 0 : 90 }), engine = o.engine || saved.engine || ENGINE; if (engine && !/^0x[0-9a-fA-F]{40}$/.test(engine)) throw new Error('--engine must be an address.');
  if (o.rpc) writeConfig({ rpc: o.rpc }); if (o.engine) writeConfig({ engine: o.engine });
  if (!cmd || cmd === 'dashboard') { const session = new Session({ rpcUrl: url, sender: o.sender, engine, rules: { ...saved.rules, ...rulesOf(o) } }); if (cmd) return board({ o, session }); if (o.ascii) process.env.ZENYX_ASCII = '1'; await play({ session, version: VERSION, fast: o.still }); process.exit(0); }
  if (cmd === 'hunt') return hunt({ o, rpc, engine, own });
  if (cmd === 'study') return look({ o, rpc, engine });
  if (cmd === 'doctor') return doctor({ rpc, engine, own });
  if (cmd === 'key') { const p = await password('Choose a password: '); if (!process.env.ZENYX_PASSWORD && p !== await password('Once more: ')) throw new Error('The passwords differ.'); const a = newKey(p); return say(`Your hunting key is ${bold(a)}\nIt is encrypted in ${HOME}. Send it a little ETH on Robinhood Chain for gas, and nothing you would miss.`); }
  if (cmd === 'deploy') return deploy({ rpc });
  if (cmd === 'withdraw') return withdraw({ rpc, to: arg });
  throw new Error(`There is no command "${cmd}". Try: zenyx help`);
}

const rulesOf = (o) => Object.fromEntries(Object.entries({ minNetUsd: number(o.min, 'min', 0, 1e6), tipShare: number(o.tip, 'tip', 0, 0.95), maxLossUsd: number(o['max-loss'], 'max-loss', 0, 1000), dailyGasUsd: number(o['daily-gas'], 'daily-gas', 0, 1e5), maxTradeUsd: number(o['max-trade'], 'max-trade', 1, 1e7), instinct: o.instinct }).filter(([, v]) => v !== undefined));

async function board({ o, session }) {
  const who = o.live ? await account() : null, d = await serve(session, { port: number(o.port, 'port', 1, 65535) || 4646, watch: true }); if (who) session.start({ account: who });
  say(`\n  ${rose('◢◤')} ${bold('ZENYX')}  dashboard${who ? red('  live: this spends real gas') : ''}\n\n  ${d.link}\n\n  ${dim('It works on this computer only, while this window stays open. Ctrl+C stops it.')}\n`); openUrl(d.link);
  let asked = false; process.on('SIGINT', async () => { if (asked) process.exit(1); asked = true; await session.stop(); d.close(); process.exit(0); });
}

async function hunt({ o, rpc, engine, own }) {
  const rules = { ...readConfig().rules, ...rulesOf(o) };
  if (o.live && !engine) throw new Error('A live hunt needs an engine. Deploy one with: zenyx deploy');
  const who = o.live ? await account() : null, minutes = number(o.minutes, 'minutes', 0.1, 1e6);
  let line = 0; const quiet = () => { if (line && tty) process.stdout.write('\r\x1b[2K'); line = 0; };
  const print = (s) => { quiet(); say(`${at()} ${s}`); };
  const on = (e) => {
    if (o.json) return say(JSON.stringify(e, (k, v) => (typeof v === 'bigint' ? String(v) : v)));
    if (e.type === 'warm') print(`${rose('den')}      ${e.pools} pools, ${e.tokens} tokens, ${e.traps} traps marked, ETH ${usd(e.ethUsd)}`);
    else if (e.type === 'armed') print(`${rose('armed')}    ${e.address} with ${e.balance.toFixed(5)} ETH, engine ${e.engine}, fee ${e.feeBps / 100}%${readConfig().payout ? `, profit to ${readConfig().payout}` : ''}`);
    else if (e.type === 'prey') print(`${bold(rose('prey'))}     ${usd(e.netUsd)} after costs on ${usd(e.sizeUsd)}  ${e.route}  ${dim(`tip ${e.tipGwei.toFixed(3)} gwei`)}`);
    else if (e.type === 'paper') print(e.alive ? `${bold('kill')}     ${usd(e.netUsd)} on paper: still there three blocks later` : `${dim('escaped')}  somebody else was faster`);
    else if (e.type === 'strike') print(`${rose('strike')}   ${e.hash}`);
    else if (e.type === 'kill') print(`${bold(rose('kill'))}     ${usd(e.netUsd)} kept, ${usd(e.gasUsd)} gas`);
    else if (e.type === 'escaped') print(`${dim('escaped')}  cost ${usd(e.gasUsd)}`);
    else if (e.type === 'rest') print(`${red('rest')}     the daily gas limit is reached, no more strikes today`);
    else if (['error', 'refused', 'lost'].includes(e.type)) print(`${red(e.type)}    ${e.message || e.hash}`);
    else if (e.type === 'block' && tty) { quiet(); process.stdout.write(dim(`block ${e.block}  ${h.stats.swaps} swaps read  ${h.stats.sensed} scents  ${h.stats.prey} prey`)); line = 1; }
  };
  const h = new Hunter({ rpc, sender: o.live ? new Rpc(o.sender || CHAIN.sequencer, { gapMs: 0, retries: 0 }) : rpc, engine, account: who, payout: readConfig().payout || null, rules, budget: readConfig().budget, saveBudget: (budget) => writeConfig({ budget }), on });
  if (!o.json) { say(`\n  ${rose('◢◤')} ${bold('ZENYX')}  ${o.live ? red('live: this spends real gas') : 'on paper: nothing is sent'}\n`); if (!own) say(dim('  You are on the public node. Real hunters use their own, close to the sequencer: --rpc <url>\n')); }
  let asked = false; process.on('SIGINT', () => { if (asked) process.exit(1); asked = true; h.stop = true; });
  const s = await h.run({ seconds: minutes ? minutes * 60 : Infinity }); quiet();
  if (o.json) say(JSON.stringify({ type: 'end', ...s })); else say(`\n  ${s.blocks} blocks, ${s.swaps} swaps, ${s.prey} prey, ${s.killed} ${o.live ? 'killed' : 'still there in time'}, ${s.escaped} escaped, ${usd(s.netUsd)} ${o.live ? 'net' : 'on paper'}\n`);
  process.exit(0);
}

async function look({ o, rpc, engine }) {
  const minutes = number(o.minutes, 'minutes', 1, 240) || 60;
  const r = await study({ rpc, engine, blocks: Math.round((minutes * 60) / 0.117), on: (e) => { if (tty && !o.json) process.stdout.write(`\r${dim(`reading ${(e.done * 100).toFixed(0)}%`)}`); } }); if (o.json) return say(JSON.stringify(r)); if (tty) process.stdout.write('\r\x1b[2K');
  say(`\n  ${bold(`The last ${Math.round(r.minutes)} minutes`)}  ${r.swaps} swaps in ${r.pools} pools, ${r.traps} traps\n`);
  say(`  Others closed ${r.rivals.count} loops for ${usd(r.rivals.usd)} before gas.`);
  say(`  ${r.total.count} gaps worth ${usd(r.total.usd)} were still open when a block ended, so another bot could see them.`);
  for (const a of r.after) say(`  ${a.blocks} block${a.blocks > 1 ? 's' : ' '} later  ${String(a.count).padStart(4)} left, ${usd(a.usd)}`);
  if (r.ghosts.count) say(dim(`  ${r.ghosts.count} more stayed open and are not counted: ${r.ghosts.tradeable} of the ${r.ghosts.checked} checked can be traded at all.`)); say();
}

async function doctor({ rpc, engine, own }) {
  const row = (ok, name, text) => say(`  ${ok ? rose('ok  ') : red('look')}  ${name.padEnd(10)} ${text}`); say();
  const { id, ms } = await latency(rpc.url);
  row(id === CHAIN.id, 'chain', id === CHAIN.id ? `${CHAIN.name}, ${id}` : `this node serves chain ${id}, not ${CHAIN.id}`); row(own, 'node', own ? 'your own' : 'the public one: rate-limited, fine for paper hunts');
  row(ms < 25, 'latency', `${ms.toFixed(0)} ms per call. A block takes ${CHAIN.blockMs} ms${ms < 25 ? '.' : ', so you see prey about ' + lag(ms) + ' blocks late. Run Zenyx in AWS us-east-2, next to the sequencer.'}`);
  const n = await feed(); row(n, 'feed', n ? `the sequencer is talking, block ${n}` : 'no answer from the sequencer feed; Zenyx will poll the node instead');
  const code = engine ? await rpc.call('eth_getCode', [engine, 'latest']) : '0x'; row(code !== '0x', 'engine', engine ? (code !== '0x' ? engine : `nothing is deployed at ${engine}`) : 'none yet. Paper hunts work without one');
  const a = keyAddress(); if (!a) row(false, 'key', 'none yet. Paper hunts work without one'); else { const b = Number(await rpc.call('eth_getBalance', [a, 'latest'])) / 1e18; row(b >= 0.0002, 'key', `${a}, ${b.toFixed(5)} ETH`); } say();
}

async function deploy({ rpc }) {
  const who = await account(), s = await prepare({ rpc, who, tx: { data: deployData(who.address) } }), address = getContractAddress({ from: who.address, nonce: BigInt(s.nonce) });
  say(`\n  Engine    ${bold(address)}\n  Owner     ${who.address}\n  Fee       5% of each profit to the owner, 10% at most\n  Cost      about ${(Number(s.gas * s.base) / 1e18).toFixed(6)} ETH\n  Audit     none. The tests are public, the risk is yours.\n`);
  if ((await ask('Type deploy to send it, anything else to stop: ')).trim() !== 'deploy') return say('Nothing was sent.');
  const hash = await rpc.call('eth_sendRawTransaction', [await s.sign()]), r = await mined(rpc, hash); if (BigInt(r.status) !== 1n) throw new Error(`The deployment reverted: ${hash}`);
  writeConfig({ engine: address }); say(`\n  Deployed in block ${Number(r.blockNumber)}. Your hunts use it from now on.\n  ${CHAIN.explorer}/address/${address}\n  For the website, set ENGINE in src/deployment.js to '${address}'.\n`);
}
async function withdraw({ rpc, to }) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(to || '')) throw new Error('Say where to: zenyx withdraw 0x...'); const who = await account(), r = await empty({ rpc, who, to, sure: async (value) => (await ask(`Send ${Number(value) / 1e18} ETH from ${who.address} to ${to}? Type yes: `)).trim() === 'yes' }); say(r ? `Sent. ${CHAIN.explorer}/tx/${r.hash}` : 'Nothing was sent.');
}
main().catch((e) => { process.stderr.write(`${red('zenyx:')} ${e.message}\n`); process.exit(1); });
