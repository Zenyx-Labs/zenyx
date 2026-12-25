// The browser wallet: found the standard way (EIP-6963), asked only when a person clicks.
import { useSyncExternalStore } from 'react';
const ears = new Set(), found = new Map(); let state = { list: [], account: null, chain: null, wallet: null }, live = null, net = null;
const set = (v) => { state = { ...state, ...v }; for (const f of ears) f(); };
export const useWallet = () => useSyncExternalStore((f) => { ears.add(f); return () => ears.delete(f); }, () => state);
export const setNetwork = (c) => { net = c; };
const add = (info, provider) => { if (!provider?.request || found.has(info.uuid)) return; found.set(info.uuid, { id: info.uuid, rdns: info.rdns, name: String(info.name).slice(0, 40), icon: /^data:image\//.test(info.icon || '') ? info.icon : null, provider }); set({ list: [...found.values()] }); if (info.rdns && info.rdns === localStorage.getItem('zenyx-wallet')) use(found.get(info.uuid), true).catch(() => {}); };
addEventListener('eip6963:announceProvider', (e) => add(e.detail.info, e.detail.provider)); dispatchEvent(new Event('eip6963:requestProvider'));
setTimeout(() => { if (!found.size && window.ethereum) add({ uuid: 'window', rdns: 'window', name: 'Browser wallet' }, window.ethereum); }, 600);

const why = (e) => { if (e?.code === 4001 || /reject|denied/i.test(e?.message || '')) return new Error('You declined it in your wallet. Nothing happened.'); if (e?.code === -32002) return new Error('Your wallet is already asking. Open it to answer.'); return new Error(e?.data?.message || e?.message || 'The wallet did not answer.'); };
const ask = async (w, method, params) => { try { return await w.provider.request({ method, params }); } catch (e) { throw Object.assign(why(e), { code: e?.code ?? e?.data?.originalError?.code }); } };
const id = () => '0x' + net.id.toString(16);
async function use(w, quiet) {
  const accounts = await ask(w, quiet ? 'eth_accounts' : 'eth_requestAccounts'); if (!accounts?.length) { if (quiet) return; throw new Error('The wallet shared no account.'); }
  if (live !== w) { live?.off?.(); const a = (l) => (l.length ? set({ account: l[0] }) : leave()), c = (x) => set({ chain: Number(x) }); w.provider.on?.('accountsChanged', a); w.provider.on?.('chainChanged', c); w.off = () => { w.provider.removeListener?.('accountsChanged', a); w.provider.removeListener?.('chainChanged', c); }; live = w; }
  if (w.rdns) localStorage.setItem('zenyx-wallet', w.rdns); set({ wallet: w, account: accounts[0], chain: Number(await ask(w, 'eth_chainId')) });
}
export async function connect(w) { await use(w); await network(); return state.account; }
export async function network() {
  if (Number(await ask(live, 'eth_chainId')) !== net.id) {
    try { await ask(live, 'wallet_switchEthereumChain', [{ chainId: id() }]); }
    catch (e) { if (e.code !== 4902 && !/unrecognized|not been added|unknown chain/i.test(e.message)) throw e; await ask(live, 'wallet_addEthereumChain', [{ chainId: id(), chainName: net.name, rpcUrls: [net.rpc], blockExplorerUrls: [net.explorer], nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 } }]); }
    const now = Number(await ask(live, 'eth_chainId')); set({ chain: now }); if (now !== net.id) throw new Error(`Switch your wallet to ${net.name}.`);
  }
}
/** One transaction, confirmed by the person in their own wallet. Returns its hash. */
export async function send(tx) { if (!live) throw new Error('Connect your wallet first.'); await network(); const [from] = await ask(live, 'eth_accounts'); if (from?.toLowerCase() !== state.account?.toLowerCase()) throw new Error('The account in your wallet changed. Check it and try again.'); return ask(live, 'eth_sendTransaction', [{ from, ...tx }]); }
export function leave() { live?.off?.(); live = null; localStorage.removeItem('zenyx-wallet'); set({ account: null, chain: null, wallet: null }); }
export const wei = (eth) => { const [a, b = ''] = String(eth).trim().replace(',', '.').split('.'); if (!/^\d+$/.test(a || '0') || !/^\d{0,18}$/.test(b)) throw new Error('That is not an amount of ETH.'); return '0x' + (BigInt(a || 0) * 10n ** 18n + BigInt((b || '0').padEnd(18, '0'))).toString(16); };
