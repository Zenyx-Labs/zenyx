// A private chain for tests, with the Uniswap v3 and v4 code that runs on Robinhood Chain. The code is downloaded once and
// kept in test/.cache.json. After that no test needs the network, and none can reach the real chain.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, defineChain, encodeAbiParameters, encodeFunctionData, http, keccak256, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { Rpc } from '../src/rpc.js';
import { CHAIN, ENGINE_ABI, MANAGER, MULTICALL, USDG, WETH } from '../src/const.js';

const EXE = { win32: 'anvil-win32-amd64/bin/anvil.exe', linux: `anvil-linux-${process.arch === 'arm64' ? 'arm64' : 'amd64'}/bin/anvil`, darwin: `anvil-darwin-${process.arch === 'arm64' ? 'arm64' : 'amd64'}/bin/anvil` }[process.platform];
export const FACTORY = '0x1f7d7550b1b028f7571e69a784071f0205fd2efa';
const CACHE = new URL('./.cache.json', import.meta.url);
async function code() {
  if (existsSync(CACHE)) return JSON.parse(readFileSync(CACHE)); const rpc = new Rpc(process.env.ZENYX_RPC || CHAIN.rpc), out = {};
  for (const a of [MANAGER, FACTORY, MULTICALL]) out[a] = await rpc.call('eth_getCode', [a, 'latest']); writeFileSync(CACHE, JSON.stringify(out)); return out;
}
export const accounts = ['0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80', '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'].map((k) => privateKeyToAccount(k)); // anvil's published test keys
export const ERC20 = parseAbi(['function approve(address,uint256) returns (bool)', 'function transfer(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)', 'function deposit() payable', 'function mint(address,uint256)']);

export async function chain4663({ port = 8701 } = {}) {
  const exe = new URL(`../node_modules/@foundry-rs/${EXE}`, import.meta.url); if (!existsSync(exe)) throw new Error('anvil is missing: run npm install');
  const { fileURLToPath } = await import('node:url'); const args = ['--port', String(port), '--chain-id', '4663', '--silent', '--hardfork', 'cancun', '--gas-limit', '1000000000', '--block-base-fee-per-gas', '20000000'];
  const p = spawn(fileURLToPath(exe), args, { stdio: ['ignore', 'inherit', 'inherit'] }), url = `http://127.0.0.1:${port}`;
  const chain = defineChain({ id: 4663, name: 'fork', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [url] } } }), transport = http(url, { timeout: 90000, retryCount: 0 });
  const pub = createPublicClient({ chain, transport, pollingInterval: 100 }), wallets = accounts.map((account) => createWalletClient({ chain, transport, account }));
  for (let i = 0; i < 80; i++) { try { await pub.getChainId(); break; } catch (e) { if (i === 79 || p.exitCode !== null) throw e; await new Promise((ok) => setTimeout(ok, 250)); } }
  const raw = (method, params = []) => pub.request({ method, params });
  const art = (n, f = n) => { const j = JSON.parse(readFileSync(new URL(`../out/${f}.sol/${n}.json`, import.meta.url))); return { abi: j.abi, bytecode: j.bytecode.object }; };
  const wait = async (hash) => { const r = await pub.waitForTransactionReceipt({ hash }); return r; };
  const deploy = async (n, f, a = []) => (await wait(await wallets[0].deployContract({ ...art(n, f), args: a, gas: 12_000_000n }))).contractAddress;
  const send = async (to, abi, functionName, args = [], o = {}) => wait(await wallets[o.from || 0].sendTransaction({ to, data: encodeFunctionData({ abi, functionName, args }), value: o.value || 0n, gas: o.gas || 8_000_000n }));
  const read = (to, abi, functionName, args = []) => pub.readContract({ address: to, abi, functionName, args });
  for (const [a, c] of Object.entries(await code())) await raw('anvil_setCode', [a, c]);
  const plant = async (at, n) => raw('anvil_setCode', [at, JSON.parse(readFileSync(new URL(`../out/Mocks.sol/${n}.json`, import.meta.url))).deployedBytecode.object]);
  await plant(WETH, 'MockWETH'); await plant(USDG, 'MockToken');
  await raw('anvil_setStorageAt', [FACTORY, keccak256(encodeAbiParameters([{ type: 'uint24' }, { type: 'uint256' }], [500, 4n])), '0x' + '0'.repeat(63) + 'a']); // fee tier 0.05%, tick spacing 10
  return { url, pub, raw, deploy, send, read, engineAbi: ENGINE_ABI, stop: () => p.kill() };
}
export { MANAGER, USDG, WETH };
