// Transactions that are not strikes: putting the contract on chain and emptying the hunting key.
import { CHAIN, ENGINE_ABI } from './const.js';
import { CREATION } from './engine-code.js';
import { encodeDeployData } from './vendor/viem.js';
export const FEE_BPS = 500;
export const deployData = (owner) => encodeDeployData({ abi: ENGINE_ABI, bytecode: CREATION, args: [owner, owner, FEE_BPS] });

export async function prepare({ rpc, who, tx }) {
  const nonce = Number(await rpc.call('eth_getTransactionCount', [who.address, 'pending'])), base = BigInt((await rpc.call('eth_getBlockByNumber', ['latest', false])).baseFeePerGas);
  const call = { from: who.address, ...(tx.to ? { to: tx.to } : {}), data: tx.data || '0x', value: '0x' + (tx.value || 0n).toString(16) }, gas = (BigInt(await rpc.call('eth_estimateGas', [call])) * 13n) / 10n; return { nonce, gas, fee: base * 2n, base, sign: (value = tx.value || 0n) => who.signTransaction({ type: 'eip1559', chainId: CHAIN.id, nonce, ...(tx.to ? { to: tx.to } : {}), data: tx.data, value, gas, maxFeePerGas: base * 2n, maxPriorityFeePerGas: 0n }) };
}
export async function mined(rpc, hash) { for (let i = 0; i < 60; i++) { const r = await rpc.call('eth_getTransactionReceipt', [hash]); if (r) return r; await new Promise((ok) => setTimeout(ok, 500)); } throw new Error(`No receipt yet for ${hash}`); }

/** Sends everything the key holds, less the gas. */
export async function empty({ rpc, who, to, sure = () => true }) {
  const s = await prepare({ rpc, who, tx: { to, value: 0n } }), value = BigInt(await rpc.call('eth_getBalance', [who.address, 'latest'])) - s.gas * s.fee; if (value <= 0n) throw new Error('The key holds less than the gas for a transfer.');
  if (!(await sure(value))) return null; const hash = await rpc.call('eth_sendRawTransaction', [await s.sign(value)]), r = await mined(rpc, hash); if (BigInt(r.status) !== 1n) throw new Error(`The transfer reverted: ${hash}`); return { hash, value };
}
/** The address of a Zenyx that `owner` just deployed. Anything else than our own code is refused. */
export async function deployed({ rpc, hash, owner }) {
  const r = await mined(rpc, hash); if (BigInt(r.status) !== 1n) throw new Error('The deployment reverted. Only gas was spent.'); const t = await rpc.call('eth_getTransactionByHash', [hash]);
  if (!r.contractAddress || (t.input || t.data || '').toLowerCase() !== deployData(owner).toLowerCase()) throw new Error('That transaction did not deploy Zenyx for this wallet.'); return r.contractAddress;
}
