// The Paint & Seek HUD in the Wobble kit's chunky cartoon look: the round clock at the top centre with your role
// under it, the player list top right, the find feed top left, the big banners, the crosshair with the colour
// under it, a seeker's miss wait, the eyes-shut screen, the painting palette (a hue / shade picker, paint pots,
// recent colours, copy-what's-next-to-me, one-click buttons for each body part, undo, the tools, body and pose), the hints, the tip next to the mouse in mirror mode, and the results.
// Reads camoHud; the tip's position comes from camoLive in an animation frame.

import { useEffect, useRef, type PointerEvent as RPE, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { hexHsv, hsvHex } from './colors';
import { BODIES, BODY, GROUPS, POSES, PRESET, TOOLS, TOOL_SIDE } from './constants';
import { camoActions, camoHud, camoLive, type CamoHud, type PaintPanel } from './store';
import { Icon } from '../../icons/Icon';
import { CI } from './icons';
import './hud.css';

const use = <T,>(f: (s: CamoHud) => T): T => useStore(camoHud, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

/** [[key]] **bold** ##red## %%green%% $$yellow$$ {{icon}} (an icon from ./icons) */
export function Mk({ t }: { t: string }): ReactNode {
    const out: ReactNode[] = [], re = /\[\[(.+?)\]\]|\*\*(.+?)\*\*|##(.+?)##|%%(.+?)%%|\$\$(.+?)\$\$|\{\{(\w+)\}\}/g;
    let last = 0, m: RegExpExecArray | null, k = 0;
    while ((m = re.exec(t))) {
        if (m.index > last) out.push(t.slice(last, m.index));
        if (m[1] !== undefined) out.push(<kbd key={k++}>{m[1]}</kbd>);
        else if (m[2] !== undefined) out.push(<b key={k++}>{m[2]}</b>);
        else if (m[3] !== undefined) out.push(<span key={k++} className="camo-r">{m[3]}</span>);
        else if (m[4] !== undefined) out.push(<span key={k++} className="camo-g">{m[4]}</span>);
        else if (m[5] !== undefined) out.push(<span key={k++} className="camo-y">{m[5]}</span>);
        else if (CI[m[6]!]) out.push(<Icon key={k++} raw={CI[m[6]!]} className="camo-ico" />);
        last = re.lastIndex;
    }
    if (last < t.length) out.push(t.slice(last));
    return <>{out}</>;
}

/** a banner's colour, from what it says */
function tone(big: string): string {
    if (/WERE FOUND/.test(big)) return 'berry';
    if (/FOUND ONE/.test(big)) return 'leaf';
    if (/PAINT|HIDER/.test(big)) return 'paint';
    if (/FIND THEM|SEEK|HERE THEY COME/.test(big)) return 'tang';
    if (/WATCHING/.test(big)) return 'grape';
    if (/ROUND OVER/.test(big)) return 'sun';
    return 'white';
}

function Top() {
    const t = use((s) => s.top);
    if (!t.round) return null;
    return <div className="camo-top"><span className="camo-tround">{t.round}</span><b className={t.low ? 'low' : ''}>{t.time}</b><span className="camo-tphase">{t.phase}</span></div>;
}

function Role() {
    const r = use((s) => s.role);
    if (!r.title) return null;
    return <div className="camo-role"><b key={r.cls} className={r.cls}><Mk t={r.title} /></b>{r.sub && <small><Mk t={r.sub} /></small>}</div>;
}

function List() {
    const list = use((s) => s.list), show = use((s) => s.showList), touch = useTouch();
    return <div className={'camo-list' + (touch ? ' touch' : '') + (show ? ' open' : '')} onClick={() => camoActions.toggleList()}>
        <h5>Players {touch ? <i className="camo-caret"><Icon raw={show ? CI.up : CI.down} tone="flat" size="sm" /></i> : <kbd>Tab</kbd>}</h5>
        {show && list.map((o) => <div key={o.i} className={(o.me ? 'me ' : '') + (o.gone ? 'gone ' : '') + (o.seeker ? 'sk' : '')}>
            {o.thumb ? <img src={o.thumb} alt="" /> : <img alt="" />}<span>{o.name}</span><em>{o.status === 'left' ? <i>left</i> : <Mk t={o.status} />}</em><b>{o.score}</b>
        </div>)}
    </div>;
}

function Feed() {
    const f = use((s) => s.feed);
    return <div className="camo-feed">{f.map((x) => <div key={x.id}><Mk t={x.text} /></div>)}</div>;
}

function Msg() {
    const m = use((s) => s.msg);
    if (!m || (!m.big && !m.small)) return null;
    const t = tone(m.big);
    // paint & hide: every letter in a paint colour
    const big = t === 'paint' ? Array.from(m.big).map((ch, i) => <span key={i}>{ch}</span>) : m.big;
    return <div key={m.key} className={'camo-msg camo-pop ' + t}>{m.big && <b>{big}</b>}{m.small && <small><Mk t={m.small} /></small>}</div>;
}

function Blind() {
    const b = use((s) => s.blind), touch = useTouch();
    if (b === null) return null;
    return <div className="camo-blind"><div className="cab">
        <div className="caeye"><Icon raw={CI.watch} size="xl" /></div>
        <b>You're a seeker · eyes shut!</b>
        <div className="camo-blindt">{b}</div>
        <div className="cacard wk-panel">
            <div className="wk-ribbon wk-ribbon--tang"><Icon raw={CI.paint} /> The hiders are painting themselves to blend into the walls…</div>
            <small>When the time is up: walk around and look for shapes that don't belong, or anything that moves.<br />{touch ? 'Tap the tap button with a hider in the middle of the screen, up close, to tag them.' : <><kbd>Click</kbd> a hider up close to tag them.</>} Clicking scenery is a miss: a 2 s wait and −10 points.</small>
        </div>
    </div></div>;
}

function Cross() {
    const c = use((s) => s.cross), cd = use((s) => s.crossCd), aim = use((s) => s.aim), p = use((s) => s.cd);
    return <>
        {c && <div className={'camo-cross' + (cd ? ' cd' : '')} />}
        {aim && <div className="camo-aim" style={{ background: aim }} />}
        {p !== null && <div className="camo-cd" style={{ ['--p' as string]: p + '%' }} />}
    </>;
}

// ---------- the painting palette ----------
function Picker({ col }: { col: string }) {
    const sv = useRef<HTMLCanvasElement>(null), hu = useRef<HTMLCanvasElement>(null), hsv = useRef<[number, number, number]>([0, 0, 1]), forCol = useRef('');
    const draw = () => {
        const a = sv.current, b = hu.current; if (!a || !b) return;
        const [H, S, V] = hsv.current, g = a.getContext('2d'), h = b.getContext('2d'); if (!g || !h) return;
        const W = a.width, Hh = a.height;
        g.fillStyle = hsvHex(H, 1, 1); g.fillRect(0, 0, W, Hh);
        let gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, Hh);
        gr = g.createLinearGradient(0, 0, 0, Hh); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, W, Hh);
        // the ring on the picked shade: a white ring with the kit's ink round it
        g.lineWidth = 4; g.strokeStyle = '#1b2440'; g.beginPath(); g.arc(S * W, (1 - V) * Hh, 6, 0, 7); g.stroke();
        g.lineWidth = 2; g.strokeStyle = '#fff'; g.beginPath(); g.arc(S * W, (1 - V) * Hh, 6, 0, 7); g.stroke();
        for (let y = 0; y < b.height; y++) { h.fillStyle = hsvHex(y / b.height, 1, 1); h.fillRect(0, y, b.width, 1); }
        h.fillStyle = '#1b2440'; h.fillRect(0, H * b.height - 3, b.width, 6); h.fillStyle = '#fff'; h.fillRect(0, H * b.height - 1.5, b.width, 3);
    };
    if (forCol.current !== col) { const n = hexHsv(col); if (n[1] > 0.02) hsv.current[0] = n[0]; hsv.current[1] = n[1]; hsv.current[2] = n[2]; forCol.current = col; }
    useEffect(draw);
    const at = (el: HTMLCanvasElement, hue: boolean, ev: RPE, done: boolean) => {
        const r = el.getBoundingClientRect(), x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y = Math.min(0.999, Math.max(0, (ev.clientY - r.top) / r.height));
        if (hue) hsv.current[0] = y; else { hsv.current[1] = x; hsv.current[2] = 1 - y; }
        const c = hsvHex(...hsv.current); forCol.current = c;
        camoActions.hsv(hsv.current[0], hsv.current[1], hsv.current[2], done); draw();
    };
    const handlers = (hue: boolean) => ({
        onPointerDown: (ev: RPE<HTMLCanvasElement>) => { ev.stopPropagation(); try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch { /* ignore */ } at(ev.currentTarget, hue, ev, false); },
        onPointerMove: (ev: RPE<HTMLCanvasElement>) => { if (ev.currentTarget.hasPointerCapture(ev.pointerId)) at(ev.currentTarget, hue, ev, false); },
        onPointerUp: (ev: RPE<HTMLCanvasElement>) => { if (ev.currentTarget.hasPointerCapture(ev.pointerId)) { ev.currentTarget.releasePointerCapture(ev.pointerId); at(ev.currentTarget, hue, ev, true); } },
    });
    return <div className="camo-pick"><canvas ref={sv} width={150} height={96} {...handlers(false)} /><canvas ref={hu} width={16} height={96} {...handlers(true)} /></div>;
}

function Paint({ p }: { p: PaintPanel }) {
    const touch = useTouch();
    const how = p.mode ? 'click yourself to paint · click a wall to copy its colour'
        : touch ? <><Icon raw={CI.pick} tone="ink" size="sm" /> copies the colour at the crosshair · <Icon raw={CI.bucket} tone="ink" size="sm" /> paints all of you</>
        : <><kbd>Click</kbd> copies the colour at the crosshair · <kbd>E</kbd> the wall next to you · <kbd>Q</kbd> mirror</>;
    return <div className={'camo-paint wk-panel' + (p.mode ? ' on' : '') + (touch ? ' touch' : '')} onPointerDown={(e) => e.stopPropagation()}>
        <div className="carow">
            <Picker col={p.col} />
            <div className="cacol">
                <div className="camo-cur"><div className="cacur" style={{ background: p.col }} /><div><b>{p.mode ? <><Icon raw={CI.paint} tone="ink" size="sm" /> Mirror mode</> : 'Your colour'}</b><small>{how}</small></div>
                    <button className="camo-near wk-chip" title="Copy the colour of the wall next to you" onClick={() => camoActions.near()}><Icon raw={CI.pick} tone="ink" size="sm" />Next to me{!touch && <kbd>E</kbd>}</button></div>
                <div className="camo-pre">{PRESET.map((c) => <button key={c} className={c === p.col ? 'on' : ''} style={{ background: c }} title={c} onClick={() => camoActions.color(c, true)} />)}</div>
                <div className="camo-sw">{p.sw.length ? p.sw.map((c) => <button key={c} className={c === p.col ? 'on' : ''} style={{ background: c }} title={c} onClick={() => camoActions.color(c)} />) : <span className="caem">Colours you pick show up here</span>}</div>
            </div>
        </div>
        <div className="camo-parts"><span>Paint</span>
            {GROUPS.map(([n], g) => <button key={n} className="wk-chip" title={`Paint ${n === 'All' ? 'all of you' : 'your ' + n.toLowerCase()} this colour`} onClick={() => camoActions.group(g)}>{!touch && <kbd>{g + 1}</kbd>}<i className="capot" style={{ background: p.col }} />{n === 'All' ? 'All of me' : n}</button>)}
            <button className={'wk-chip caundo' + (p.canUndo ? '' : ' off is-off')} title="Undo the last stroke or fill" onClick={() => camoActions.undo()}><Icon raw={CI.undo} tone="ink" size="sm" />Undo{!touch && <kbd>U</kbd>}</button>
        </div>
        <div className="cachips camo-tools"><span>Tool {!touch && <kbd>G</kbd>}</span>{TOOLS.map(([n], i) => <button key={n} className={'wk-chip' + (p.bsize === i ? ' on is-on' : '')} onClick={() => camoActions.brush(i)}>{i < TOOL_SIDE ? <i className={'cabr b' + i} /> : <Icon raw={CI.bucket} tone="ink" size="sm" />}{n}</button>)}</div>
        <div className="cachips camo-bodyrow"><span>Body {!touch && <kbd>B</kbd>}</span>{BODIES.map((k) => <button key={k} className={'wk-chip' + (p.body === k ? ' on is-on' : '') + (p.canBody ? '' : ' off is-off')} onClick={() => camoActions.body(k)}>{BODY[k].n}</button>)}</div>
        <div className="cachips camo-poserow"><span>Pose {!touch && <><kbd>R</kbd><kbd>F</kbd></>}</span>{POSES.map(([k, n]) => <button key={k} className={'wk-chip' + (p.pose === k ? ' on is-on' : '')} onClick={() => camoActions.pose(k)}>{n}</button>)}</div>
    </div>;
}

function PaintBox() {
    const p = use((s) => s.paint);
    return p ? <Paint p={p} /> : null;
}

function Hint() {
    const h = use((s) => s.hint), painting = use((s) => !!s.paint?.mode), touch = useTouch();
    if (!h || painting || touch) return null;
    return <div className="camo-hint"><Mk t={h} /></div>;
}

function Tip() {
    const t = use((s) => s.tip), el = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!t) return;
        let raf = 0, lx = NaN, ly = NaN;
        const tick = () => { raf = requestAnimationFrame(tick); const d = el.current; if (d && (lx !== camoLive.tipX || ly !== camoLive.tipY)) { lx = camoLive.tipX; ly = camoLive.tipY; d.style.left = lx + 'px'; d.style.top = ly + 'px'; } };
        tick();
        return () => cancelAnimationFrame(raf);
    }, [t]);
    if (!t) return null;
    return <div ref={el} className="camo-tip" style={{ left: camoLive.tipX, top: camoLive.tipY }}><i style={{ background: t.col }} /><Mk t={t.text} /><small>{t.sub}</small></div>;
}

function Click() {
    const c = use((s) => s.click);
    if (!c) return null;
    return <div className="camo-click" onClick={() => camoActions.lockMouse()}><b>Click to look around</b></div>;
}

function Results() {
    const r = use((s) => s.results), touch = useTouch();
    if (!r) return null;
    const won = r.title.includes('YOU WIN');
    return <div className="camo-over"><div className="camo-res wk-panel">
        <div className={'wk-ribbon ' + (won ? 'wk-ribbon--leaf' : 'wk-ribbon--grape')}><h2><Mk t={r.title} /></h2></div>
        <p>{r.sub}</p>
        <div className="camo-table">
            <div className="atrow h"><span>#</span><span /><span>Player</span><span>Finds</span><span>Hidden</span><span>Misses</span><span>Score</span></div>
            {r.rows.map((e) => <div key={e.n} className={'atrow' + (e.me ? ' me' : '') + (e.gone ? ' gone' : '')}>
                <b className={'carank r' + e.n}>{e.n}</b>{e.thumb ? <img src={e.thumb} alt="" /> : <img alt="" />}<span>{e.name}{e.bot && <i className="cabot">bot</i>}</span><span>{e.finds}</span><span>{e.hidden}</span><span>{e.misses}</span><span><b>{e.score}</b></span>
            </div>)}
        </div>
        <p className="canote">Hiders score 1 point a second while hidden, +75 for lasting the whole round · seekers +100 a find (+60 once found themselves) · −10 a miss</p>
        {r.left !== null && <p className="canote caleft">Everyone goes back in {r.left} s</p>}
        <div className="camo-foot">
            {r.alt && <button className="camo-obtn wk-btn wk-btn--lg" onClick={() => camoActions.alt()}>{r.alt} {!touch && <kbd>Esc</kbd>}</button>}
            <button className="camo-obtn solid wk-btn wk-btn--sun wk-btn--lg" onClick={() => camoActions.main()}>{r.main} {!touch && <kbd>Enter</kbd>}</button>
        </div>
    </div></div>;
}

export function Hud() {
    const on = use((s) => s.on), painting = use((s) => !!s.paint?.mode), touch = useTouch(), watching = use((s) => s.watching);
    if (!on) return null;
    return <div className={'camo-hud' + (painting ? ' painting' : '') + (touch ? ' touch' : '') + (watching ? ' watching' : '')}>
        <Blind />
        <Top />
        <Role />
        <List />
        <Feed />
        <Msg />
        <Cross />
        <PaintBox />
        <Hint />
        <Tip />
        <Click />
        <Results />
    </div>;
}
