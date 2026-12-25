import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk'; import '@fontsource-variable/jetbrains-mono';
import { AsciiField } from '../src/ascii-field.js';
import { Icon } from './icons.jsx';
import { ask, look, useZenyx } from './link.js';
import { GlobeView } from './globe.jsx';
import { GoLive, Live, WalletButton } from './live.jsx';
import { useWallet } from './wallet.js';
import { num, usd, clock, span } from './format.js';
import './style.css';

const SCAN = 'https://robinhoodchain.blockscout.com/tx/';
const useWidth = () => { const ref = useRef(null), [w, set] = useState(0); useEffect(() => { const o = new ResizeObserver(([e]) => set(Math.round(e.contentRect.width))); o.observe(ref.current); return () => o.disconnect(); }, []); return [ref, w]; };
const useNow = (ms) => { const [t, set] = useState(Date.now()); useEffect(() => { const i = setInterval(() => set(Date.now()), ms); return () => clearInterval(i); }, [ms]); return t; };

const Mark = () => <svg viewBox="0 0 64 28" width="36" height="16" aria-hidden="true"><path fill="currentColor" transform="translate(0 -18)" d="M18.6 19H61L32.8 33.5 31 33 39.4 26.2H23.6zM45.4 45H3L31.2 30.5 33 31 24.6 37.8H40.4z" /></svg>;
const VIEWS = [['hunt', 'Hunt', 'radar'], ['look', 'Look back', 'history'], ['limits', 'Limits', 'sliders']];
function Top({ z, view, setView, openWallet }) {
  const { now } = z, t = useNow(1000), live = now.live, words = now.state === 'warming' ? 'Learning the pools' : live ? 'Live' : now.state === 'hunting' ? 'Watching' : now.state === 'stopping' ? 'Finishing' : 'Paused';
  return <header className="top">
    <div className="brand"><Mark /><span>Zenyx</span></div>
    <nav aria-label="Views">{VIEWS.map(([id, name, icon]) => <button key={id} className="tab" aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}><Icon name={icon} />{name}</button>)}</nav>
    <span className={`state ${now.state} ${live ? 'live' : ''}`} role="status">{words}{now.state === 'hunting' && <time>{span(t - now.since)}</time>}</span>
    <WalletButton open={openWallet} />
  </header>;
}

// ---- the chain ------------------------------------------------------------------------------------------------------
function Pulse({ rate }) { // swaps per half second, the last minute
  const top = Math.max(4, ...rate), n = 120; return <svg className="pulse" viewBox={`0 0 ${n * 2} 34`} preserveAspectRatio="none" aria-hidden="true">{rate.map((v, i) => <rect key={i} x={(n - rate.length + i) * 2} width="1.4" y={34 - Math.max(1, (v / top) * 34)} height={Math.max(1, (v / top) * 34)} />)}</svg>;
}
function Chain({ z }) {
  const { now, map, moved, rate, lastLoop, events } = z, [hot, setHot] = useState(null), t = useNow(1000), warming = now.state === 'warming', fresh = lastLoop && t - lastLoop.t < 9000 && !lastLoop.old, per = rate.length ? rate.slice(-20).reduce((a, b) => a + b, 0) / (Math.min(20, rate.length) / 2) : 0;
  const latest = events.findLast((e) => e.type === 'rival' || e.type === 'prey');
  return <section className="chain" aria-label="The chain now">
    <dl className="vitals"><div><dt>Block</dt><dd>{now.head ? num(now.head) : '…'}</dd></div><div><dt>ETH</dt><dd>{now.ethUsd ? usd(now.ethUsd) : '…'}</dd></div><div><dt>Pools</dt><dd>{now.pools ? num(now.pools) : '…'}</dd></div><div><dt>{now.own ? 'Your node' : 'Public node'}</dt><dd>{now.latency ? `${Math.round(now.latency)} ms` : '…'}</dd></div></dl>
    <GlobeView map={map} moved={moved} last={fresh ? lastLoop : null} onHover={setHot} />
    <div className="caption" aria-live="polite">{warming ? <><b>Learning the pools</b><span>{now.own ? 'Reading the last ten minutes. A few seconds.' : 'Reading the last ten minutes. Up to a minute on the public node.'}</span></> : hot ? <><b>{hot.n}</b><span>in {hot.d} active pool{hot.d === 1 ? '' : 's'}</span></> : latest ? <><b className={latest.type === 'rival' ? '' : 'mine'}>{usd(latest.type === 'rival' ? latest.usd : latest.netUsd)}</b><span>{latest.type === 'rival' ? 'taken by another hunter' : 'seen by Zenyx'}, {ago(t - latest.t)}<br />{latest.tokens?.join(', ') || latest.route}</span></> : <><b>Quiet</b><span>No gap has closed yet.</span></>}</div>
    <div className="flow"><Pulse rate={rate} /><span><b>{per.toFixed(1)}</b> swaps a second</span></div>
  </section>;
}
const ago = (ms) => (ms < 5000 ? 'just now' : ms < 60000 ? `${Math.floor(ms / 1000)} s ago` : `${Math.floor(ms / 60000)} min ago`);

// ---- every gap by time and size --------------------------------------------------------------------------------------
const LO = -2.1, HI = Math.log10(300), WINDOWS = [2, 10, 30];
function Gaps({ z }) {
  const { now, events } = z, [ref, w] = useWidth(), [minutes, setMinutes] = useState(10), [hot, setHot] = useState(null), t = useNow(500), H = 190, pad = { l: 40, r: 8, t: 10, b: 24 };
  const dots = useMemo(() => events.filter((e) => e.type === 'rival' || e.type === 'prey').map((e, i) => ({ ...e, key: `${e.t}-${i}`, mine: e.type === 'prey', worth: e.type === 'prey' ? e.netUsd : e.usd })), [events]);
  const ms = minutes * 60000, x = (at) => pad.l + (1 - (t - at) / ms) * (w - pad.l - pad.r), y = (v) => pad.t + (1 - Math.min(1, Math.max(0, (Math.log10(Math.max(v, 0.001)) - LO) / (HI - LO)))) * (H - pad.t - pad.b), seen = dots.filter((d) => t - d.t < ms && d.t <= t), sum = seen.filter((d) => !d.mine).reduce((a, d) => a + d.worth, 0), tip = hot && t - hot.t < ms ? hot : null;
  const near = (e) => { const b = e.currentTarget.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top; let best = null, far = 28; for (const d of seen) { const r = Math.hypot(x(d.t) - px, y(d.worth) - py); if (r < far) { far = r; best = d; } } setHot(best); };
  return <section className="gaps" aria-label="Gaps by time and size"><div className="bar"><h2>{now.state === 'warming' && !seen.length ? 'Gaps on the chain' : <>{num(seen.filter((d) => !d.mine).length)} {seen.filter((d) => !d.mine).length === 1 ? "gap" : "gaps"} closed, worth {usd(sum)}</>}</h2><ul className="legend"><li><i className="dot" />Others</li><li><i className="gem" />Zenyx</li></ul><div className="seg" role="group" aria-label="Time shown">{WINDOWS.map((m) => <button key={m} aria-pressed={m === minutes} onClick={() => setMinutes(m)}>{m} min</button>)}</div></div>
    <div ref={ref} className="plot">{w > 0 && <svg width={w} height={H} onPointerMove={near} onPointerLeave={() => setHot(null)} role="img" aria-label={`${seen.length} gaps in the last ${minutes} minutes. The feed lists them.`}>
      {[0.01, 1, 100].map((v) => <g key={v}><line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="grid" /><text x={pad.l - 8} y={y(v) + 4} textAnchor="end">{v < 1 ? '1¢' : `$${v}`}</text></g>)}
      {[1, 0.5, 0].map((p) => <text key={p} x={pad.l + (1 - p) * (w - pad.l - pad.r)} y={H - 5} textAnchor={p === 1 ? 'start' : p ? 'middle' : 'end'}>{p ? `${minutes * p} min ago` : 'now'}</text>)}
      {seen.map((d) => <g key={d.key}><line x1={x(d.t)} x2={x(d.t)} y1={H - pad.b} y2={y(d.worth)} className={d.mine ? 'stem mine' : 'stem'} />{d.mine ? <path className="mine" d="M0-6L6 0 0 6-6 0z" transform={`translate(${x(d.t)} ${y(d.worth)})`} /> : <circle className="theirs" cx={x(d.t)} cy={y(d.worth)} r={d === tip ? 6 : 4} />}</g>)}
    </svg>}{!seen.length && <p className="hush">{now.state === 'warming' ? 'Filling in the last ten minutes.' : `Nothing closed in the last ${minutes} minutes. Quiet stretches are normal.`}</p>}
      {tip && <div className="tip" style={{ left: Math.min(w - 210, Math.max(0, x(tip.t) - 100)), bottom: H - y(tip.worth) + 12 }}><b>{usd(tip.worth)}</b> {tip.mine ? 'after costs' : 'taken by another hunter'}<br />{tip.mine ? tip.route : tip.tokens?.join(', ')}<br /><span>{clock(tip.t)}, block {num(tip.block)}</span></div>}</div>
  </section>;
}

// ---- from every swap to a strike ------------------------------------------------------------------------------------
function Steps({ now }) {
  const s = now.stats || {}, rows = [['Swaps read', s.swaps], ['Loops tried', s.rehearsed], ['Worth a strike', s.prey], now.live ? ['Won', s.killed] : ['Still there in time', s.killed]];
  return <ol className="steps" aria-label="From swaps to strikes">{rows.map(([name, n], i) => <li key={name} className={n ? '' : 'none'}><b>{num(n)}</b><span>{name}</span>{i < 3 && <Icon name="next" />}</li>)}</ol>;
}

const KINDS = {
  disarmed: ['square', 'Stopped', () => 'Back to watching, nothing is sent'], warm: ['timer', 'Ready', (e) => `${num(e.pools)} pools learned, ${num(e.traps)} trap${e.traps === 1 ? '' : 's'} marked`], rival: ['swords', 'Taken', (e) => `Another hunter closed ${e.tokens?.join(', ') || 'a loop'} in ${e.kinds?.length || 'some'} swaps`, (e) => e.usd], prey: ['crosshair', 'Worth a strike', (e) => e.route, (e) => e.netUsd],
  paper: ['check', (e) => (e.alive ? 'In time' : 'Too late'), (e) => (e.alive ? 'Still there three blocks later' : 'Somebody else was faster'), (e) => (e.alive ? e.netUsd : null)], armed: ['zap', 'Live', (e) => `${e.address.slice(0, 6)}…${e.address.slice(-4)} with ${e.balance.toFixed(5)} ETH`], strike: ['zap', 'Strike', () => 'Sent to the sequencer'], kill: ['check', 'Won', (e) => `${usd(e.gasUsd)} of gas`, (e) => e.netUsd], escaped: ['ghost', 'Lost', () => 'Reverted, only gas was spent', (e) => -e.gasUsd],
  rest: ['timer', 'Resting', () => 'The gas limit of today is reached'], error: ['alert', 'Problem', (e) => e.message], refused: ['alert', 'Refused', (e) => e.message], lost: ['alert', 'No receipt', (e) => e.message || 'The transaction disappeared'],
};
const FILTERS = [['all', 'All', () => true], ['mine', 'Zenyx', (e) => e.type !== 'rival'], ['theirs', 'Others', (e) => e.type === 'rival']];
function Feed({ events }) {
  const [f, setF] = useState('all'), [many, setMany] = useState(40), list = events.filter((e) => KINDS[e.type] && FILTERS.find((x) => x[0] === f)[2](e)).reverse(), t = useNow(5000);
  return <section className="feed" aria-label="Feed"><div className="bar"><h2>Feed</h2><div className="seg" role="group" aria-label="What to list">{FILTERS.map(([id, name]) => <button key={id} aria-pressed={f === id} onClick={() => setF(id)}>{name}</button>)}</div></div>
    {list.length ? <ul>{list.slice(0, many).map((e, i) => { const [icon, name, text, worth] = KINDS[e.type], v = worth?.(e), title = typeof name === 'function' ? name(e) : name, link = /^0x[0-9a-f]{64}$/i.test(e.hash || ''), Row = link ? 'a' : 'div'; return <li key={`${e.t}-${list.length - i}`} className={e.type}><Row {...(link ? { href: SCAN + e.hash, target: '_blank', rel: 'noreferrer' } : {})}><Icon name={e.type === 'paper' && !e.alive ? 'ghost' : icon} /><span><b>{e.type === 'rival' ? e.tokens?.join(', ') || 'A loop' : title}</b><small>{e.type === 'rival' ? `Taken in ${e.kinds?.length || 'some'} swaps` : text(e)}</small></span><span className="end">{v == null ? null : <em>{usd(v)}</em>}<time dateTime={new Date(e.t).toISOString()}>{t - e.t < 3600000 ? ago(t - e.t) : clock(e.t)}</time></span></Row></li>; })}</ul> : <p className="empty">{f === 'mine' ? 'Zenyx has nothing to report yet. Most gaps are gone before anybody else can act.' : 'Gaps appear here as soon as somebody closes one.'}</p>}
    {list.length > many && <button className="button quiet more" onClick={() => setMany(many + 80)}>Show more</button>}</section>;
}

// ---- look back ------------------------------------------------------------------------------------------------------
function Look({ z }) {
  const [m, setM] = useState(15), { study: r, looking, studied, lookError } = z, bars = r && [{ name: 'When the block ended', ...r.total }, ...r.after.map((a) => ({ name: `${a.blocks} block${a.blocks > 1 ? 's' : ''} later`, ...a }))], top = r && Math.max(0.001, ...bars.map((b) => b.usd));
  return <main className="page look"><div className="intro"><h1>How fast is it gone?</h1><p>Zenyx reads old blocks, works out every gap that was there, and checks how long each one lasted.</p>
    <div className="row"><div className="seg" role="group" aria-label="How far back">{[15, 60, 180].map((n) => <button key={n} aria-pressed={m === n} disabled={looking} onClick={() => setM(n)}>{n < 60 ? `${n} min` : `${n / 60} h`}</button>)}</div><button className="button" disabled={looking} onClick={() => look(m)}><Icon name="history" />{looking ? 'Looking back' : 'Look back'}</button></div>
    {lookError && <p className="bad"><Icon name="alert" />{lookError}</p>}</div>
    <div className="answer" aria-live="polite">{looking ? <div className="reading"><AsciiField scene="tunnel" options={{ gain: 0.8 }} /><div className="plate">{studied < 1 ? <><b>{Math.round(studied * 100)}%</b><progress max="1" value={studied} />Reading old blocks</> : <><progress />Learning the pools and their traps.<small>{z.now.own ? 'A few seconds.' : 'Up to a minute on the public node.'}</small></>}</div></div>
      : r ? <><p className="lead">Others closed <b>{num(r.rivals.count)} gaps</b> worth <b>{usd(r.rivals.usd)}</b> in {Math.round(r.minutes)} minutes.</p>{r.total.count ? <><h2>Still open for somebody else</h2><table className="bars"><thead className="sr"><tr><th>When</th><th>Share</th><th>Worth</th><th>Gaps</th></tr></thead><tbody>{bars.map((b) => <tr key={b.name}><th scope="row">{b.name}</th><td><div className="barline" style={{ '--w': b.usd / top }} title={`${usd(b.usd)} in ${num(b.count)} gaps`} /></td><td className="n">{usd(b.usd)}</td><td className="n dim">{num(b.count)} gaps</td></tr>)}</tbody></table></> : <p className="none">Every one was closed inside its own block. Nothing above 5¢ was left for a hunter that waits for the block to end.</p>}<p className="note">{num(r.swaps)} swaps in {num(r.pools)} pools. Values are before gas. What is left when you arrive is all you can win.</p></>
        : <div className="reading"><AsciiField scene="waves" options={{ gain: 0.7 }} /><div className="plate">Pick a time and look back.</div></div>}</div></main>;
}

// ---- limits ---------------------------------------------------------------------------------------------------------
const RULES = [['minNetUsd', 'Least profit', 'Smaller gaps are ignored.', usd], ['tipShare', 'Share you bid', 'Part of the profit offered to be first in the block.', (v) => `${Math.round(v * 100)}%`], ['maxLossUsd', 'Most a strike may lose', 'Gas and tip of one failed strike.', usd], ['dailyGasUsd', 'Gas for one day', 'When it is spent, Zenyx rests until midnight UTC.', usd], ['maxTradeUsd', 'Largest loan', 'Borrowed and repaid in the same transaction.', (v) => `$${num(v)}`]];
function Limits({ z }) {
  const { now, limits, styles } = z, [mine, setMine] = useState(now.rules), [note, setNote] = useState(''), [gap, setGap] = useState(1), wait = useRef(0), locked = now.live && now.state !== 'idle';
  const save = (r) => { setMine((o) => ({ ...o, ...r })); setNote(''); clearTimeout(wait.current); wait.current = setTimeout(() => ask('rules', { ...mine, ...r }).then(() => setNote('Saved')).catch((e) => { setNote(e.message); setMine(now.rules); }), 250); };
  const pick = Object.entries(styles).find(([, s]) => Object.keys(s).every((k) => s[k] === mine[k]))?.[0], bid = gap * mine.tipShare;
  return <main className="page limits"><div className="intro"><h1>What it may risk.</h1><p>{locked ? 'A live hunt is running. Stop it to change its limits.' : 'Changes count from the next gap on, on paper and live.'}</p>
    <div className="seg" role="group" aria-label="Style">{Object.entries(styles).map(([k, s]) => <button key={k} disabled={locked} aria-pressed={pick === k} onClick={() => save(s)}>{k[0].toUpperCase() + k.slice(1)}</button>)}</div>
    <div className="example"><h2>Try it on a gap</h2><label>Gap of <output>{usd(gap)}</output><input type="range" min="-2" max="2" step="0.05" value={Math.log10(gap)} onChange={(e) => setGap(10 ** e.target.value)} /></label>{gap - bid < mine.minNetUsd ? <p>Ignored. At most {usd(gap - bid)} would be left, less than your {usd(mine.minNetUsd)}.</p> : <p>Bids up to {usd(bid)} and leaves up to {usd(gap - bid)}, before gas and the contract's fee.</p>}<div className="split" aria-hidden="true"><i style={{ flexGrow: bid }} /><i style={{ flexGrow: Math.max(0.0001, gap - bid) }} /></div><div className="ends" aria-hidden="true"><span>Bid</span><span>Left</span></div></div></div>
    <div className="dials">{RULES.map(([k, name, text, f]) => { const steps = limits[k][2], near = steps.reduce((b, v, i) => (Math.abs(v - mine[k]) < Math.abs(steps[b] - mine[k]) ? i : b), 0); return <div className="dial" key={k}><label htmlFor={k}>{name}</label><output htmlFor={k}>{f(mine[k])}</output><input id={k} type="range" min="0" max={steps.length - 1} step="1" value={near} disabled={locked} aria-valuetext={f(mine[k])} style={{ '--p': near / (steps.length - 1) }} onChange={(e) => save({ [k]: steps[e.target.value] })} /><small>{text}</small></div>; })}<p className="saved" role="status">{note === 'Saved' ? <><Icon name="check" />Saved</> : note}</p></div></main>;
}

function Closed({ why }) { return <main className="closed"><AsciiField scene="mark" className="aside" /><div className="over"><h1>{why === 'lost' ? 'Zenyx stopped answering.' : why === 'opening' ? 'Connecting.' : 'Open it from the terminal.'}</h1>{why !== 'opening' && <><p>{why === 'lost' ? 'The terminal window was closed or the computer slept. This page connects again by itself when it returns.' : 'This page only opens with the link that Zenyx prints, so no other page or person can use it.'}</p><code><Icon name="terminal" />npx @zenyx/cli dashboard</code></>}</div></main>; }

function App() {
  const z = useZenyx(), wallet = useWallet(), [view, setView] = useState('hunt'), [bad, setBad] = useState(''), panel = useRef(null);
  if (z.link !== 'open') return <Closed why={z.link} />;
  const openWallet = () => { setView('hunt'); requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'nearest' })); };
  return <><Top {...{ z, view, setView, openWallet }} />{bad && <p className="bad strip" role="alert"><Icon name="alert" />{bad}<button aria-label="Close" onClick={() => setBad('')}><Icon name="x" /></button></p>}
    {view === 'hunt' ? <main className="hunt"><div className="side" ref={panel}>{z.now.live ? <Live z={z} fail={setBad} /> : <GoLive z={z} wallet={wallet} fail={setBad} setView={setView} />}</div><div className="middle"><Chain z={z} /><Steps now={z.now} /><Gaps z={z} /></div><Feed events={z.events} /></main> : view === 'look' ? <Look z={z} /> : <Limits z={z} />}</>;
}
createRoot(document.getElementById('app')).render(<App />);
