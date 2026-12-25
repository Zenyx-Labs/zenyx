for (const u of ['wss://rpc.mainnet.chain.robinhood.com', 'wss://feed.mainnet.chain.robinhood.com', 'wss://ws.mainnet.chain.robinhood.com']) await new Promise((ok) => {
  const t = Date.now(); let w; const end = (m) => { console.log(u, m, Date.now() - t, 'ms'); try { w.close(); } catch {} ok(); };
  w = new WebSocket(u); const k = setTimeout(() => end('timeout'), 6000); let n = 0;
  w.onopen = () => { console.log(u, 'open'); w.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] })); };
  w.onmessage = (m) => { n++; if (n >= 3) { clearTimeout(k); end('messages: ' + String(m.data).slice(0, 200)); } }; w.onerror = (e) => { clearTimeout(k); end('error ' + (e.message || '')); };
});
const lat = []; for (let i = 0; i < 12; i++) { const s = performance.now(); await fetch('https://rpc.mainnet.chain.robinhood.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}' }).then((r) => r.text()); lat.push(Math.round(performance.now() - s)); } console.log('rpc latency ms', lat.join(' '));
process.exit(0);
