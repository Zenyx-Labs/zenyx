import { Hunter } from '../src/hunter.js'; import { Rpc } from '../src/rpc.js'; import { CHAIN } from '../src/const.js';
const h = new Hunter({ rpc: new Rpc(process.env.ZENYX_RPC || CHAIN.rpc, { gapMs: 90 }), on: (e) => { if (e.type !== 'block') console.log(JSON.stringify(e)); } });
const s = await h.run({ seconds: Number(process.argv[2] || 45) }); console.log(JSON.stringify(s), 'rpc', h.rpc.calls, 'limited', h.rpc.limited, 'ms', h.rpc.latency | 0, 'taxed pools', h.den.tax.size); process.exit(0);
