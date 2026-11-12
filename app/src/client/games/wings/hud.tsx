// The Wobble Wings HUD in the kit's glossy cartoon look (app/art/refs/ui-hud.png): the blue-versus-red score pill
// and clock, the radar in a glossy round frame and the kill feed, marks on every plane (lock-on building, enemies off
// screen), the crosshair and hit marker, the bouncing MISSILE! warning, messages, the flight plate (icon-led bars for
// hull, boost, gun heat and throttle, round missile and flare buttons with their cooldown sweeps, speed and height),
// shot down, the scoreboard (hold Tab), watching, and the results card under a sash. Reads only the wings store;
// meters and marks are drawn straight from the per-frame object in requestAnimationFrame, so React only re-renders
// when something else changes.

import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { ICONS } from '../../icons/core';
import sparkle from '@phosphor-icons/core/fill/sparkle-fill.svg?raw';
import gauge from '@phosphor-icons/core/fill/gauge-fill.svg?raw';
import wrench from '@phosphor-icons/core/fill/wrench-fill.svg?raw';
import { WG_FLARE_CD, WG_MIS_CD } from './constants';
import { wingsActions, wingsFrame, wingsHud, type BoardRow, type WingsHud } from './store';
import './hud.css';

const use = <T,>(f: (s: WingsHud) => T): T => useStore(wingsHud, f);

/** run fn every animation frame while mounted */
function useFrame(fn: () => void): void {
    const ref = useRef(fn); ref.current = fn;
    useEffect(() => {
        let id = 0;
        const loop = () => { ref.current(); id = requestAnimationFrame(loop); };
        id = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(id);
    }, []);
}

const RAYS = 'M28 18 L15 7 M30 26 L11 26 M28 34 L15 45';
/** the little burst marks either side of a big word */
const Spark = ({ flip }: { flip?: boolean }) => (
    <svg className={'wings-spark' + (flip ? ' is-flip' : '')} viewBox="0 0 40 52" aria-hidden="true" focusable="false"><path className="o" d={RAYS} /><path className="f" d={RAYS} /></svg>
);

function Top() {
    const t = use((s) => s.top), teams = use((s) => s.teams);
    const clock = <span className={'wings-clock' + (t.low ? ' wings-low' : '')}><Icon name="timer" tone="ink" />{t.clock}</span>;
    return (
        <div className="wings-top">
            {teams ? <>
                <div className="wings-score">
                    <span className="wings-team wings-blue"><b className="wk-num">{t.sc[0]}</b></span>
                    {clock}
                    <span className="wings-team wings-red"><b className="wk-num">{t.sc[1]}</b></span>
                </div>
                <span className="wk-plate wk-plate--pill wings-to"><Icon name="flag" tone="sun" />to {t.target}</span>
            </> : <>
                <span className="wk-plate wk-plate--pill wings-mine"><Icon name="user" tone="sky" />{t.who} <b className="wk-num">{t.mine}</b></span>
                {clock}
                <span className="wk-plate wk-plate--pill wings-lead"><Icon name="crown" tone="sun" />{t.leader} <b className="wk-num wk-num--sun">{t.lead}</b><small>/{t.target}</small></span>
            </>}
        </div>
    );
}

/** the radar: drawn straight on a canvas every frame, in a glossy round frame */
function Radar() {
    const ref = useRef<HTMLCanvasElement>(null);
    const cols = useRef<Record<string, string>>({});
    useEffect(() => {
        const cs = getComputedStyle(document.documentElement), v = (n: string) => cs.getPropertyValue(n).trim() || '#fff';
        cols.current = { enemy: v('--wk-berry'), lock: v('--wk-sun'), mate: v('--wk-sky'), boost: v('--wk-sky'), fix: v('--wk-leaf'), me: v('--wk-white'), ring: v('--wk-on-plate-2'), ink: v('--wk-ink') };
    }, []);
    let last = -1;
    useFrame(() => {
        const cv = ref.current, F = wingsFrame; if (!cv || F.stamp === last) return; last = F.stamp;
        const g = cv.getContext('2d'); if (!g) return;
        const C = cols.current, RS = 170, c = RS / 2, rr = RS / 2 - 6;
        g.clearRect(0, 0, RS, RS);
        g.globalAlpha = 0.35; g.strokeStyle = C.ring!; g.lineWidth = 1.5; g.beginPath(); g.arc(c, c, rr * 0.5, 0, 7); g.moveTo(c - rr, c); g.lineTo(c + rr, c); g.moveTo(c, c - rr); g.lineTo(c, c + rr); g.stroke(); g.globalAlpha = 1;
        g.lineWidth = 2;
        for (const d of F.radar) {
            if (d.kind === 'boost' || d.kind === 'fix') { g.strokeStyle = C[d.kind]!; g.lineWidth = 2.5; g.beginPath(); g.arc(c + d.x, c + d.y, 3.5, 0, 7); g.stroke(); continue; }
            g.fillStyle = C[d.kind]!; g.strokeStyle = C.ink!; g.lineWidth = 2; g.beginPath(); g.arc(c + d.x, c + d.y, 4.5, 0, 7); g.fill(); g.stroke();
        }
        g.fillStyle = C.me!; g.strokeStyle = C.ink!; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath(); g.moveTo(c, c - 8); g.lineTo(c - 6, c + 6); g.lineTo(c + 6, c + 6); g.closePath(); g.stroke(); g.fill();
    });
    return <div className="wings-radar"><canvas ref={ref} width={170} height={170} /></div>;
}

function Feed() {
    const feed = use((s) => s.feed);
    return (
        <div className="wings-feed">
            {feed.map((f) => (
                <div key={f.id} className="wk-plate wk-plate--pill wings-line">
                    {f.killer ? <><b style={{ color: f.killer.col }}>{f.killer.name}</b><Icon name="crosshair" tone="berry" label="shot down" /><b style={{ color: f.victim.col }}>{f.victim.name}</b></>
                        : <><b style={{ color: f.victim.col }}>{f.victim.name}</b> crashed</>}
                </div>
            ))}
        </div>
    );
}

/** marks on planes: a pool of elements moved every frame */
function Marks() {
    const ref = useRef<HTMLDivElement>(null);
    let last = -1;
    useFrame(() => {
        const root = ref.current, F = wingsFrame; if (!root || F.stamp === last) return; last = F.stamp;
        const M = F.marks;
        while (root.children.length < M.length) {
            const d = document.createElement('div');
            d.innerHTML = '<div class="wings-box"></div><div class="wings-ring"></div><div class="wings-mhp"><i></i></div><span></span>';
            root.appendChild(d);
        }
        for (let i = 0; i < root.children.length; i++) {
            const el = root.children[i] as HTMLDivElement, m = M[i];
            if (!m) { el.style.display = 'none'; continue; }
            el.style.display = '';
            const cls = 'wings-mark wings-' + m.kind + (m.lockOn && m.lock >= 1 ? ' wings-locked' : '') + (m.lockOn && m.lock < 1 ? ' wings-locking' : '');
            if (el.className !== cls) el.className = cls;
            el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
            const box = el.children[0] as HTMLElement, ring = el.children[1] as HTMLElement, hp = el.children[2]!.firstChild as HTMLElement, lab = el.children[3] as HTMLElement;
            box.style.rotate = m.kind === 'edge' ? `${m.ang}rad` : '';
            if (m.lockOn && m.lock < 1) ring.style.setProperty('--p', `${Math.round(m.lock * 100)}%`);
            hp.style.width = `${Math.round(m.hp * 100)}%`;
            if (lab.textContent !== m.label) lab.textContent = m.label;
        }
    });
    return <div ref={ref} className="wings-marks" />;
}

/** the crosshair, hit marker and the white flash of a close explosion */
function Center() {
    const cross = useRef<HTMLDivElement>(null), hit = useRef<HTMLDivElement>(null), flash = useRef<HTMLDivElement>(null);
    useFrame(() => {
        const F = wingsFrame;
        if (cross.current) { cross.current.style.opacity = F.cross ? '1' : '0'; cross.current.classList.toggle('wings-on', F.locked); }
        if (hit.current) hit.current.style.opacity = F.hit ? '1' : '0';
        if (flash.current) flash.current.style.opacity = F.flash.toFixed(2);
    });
    return <>
        <div ref={flash} className="wings-flash" />
        <div ref={cross} className="wings-cross"><i /></div>
        <div ref={hit} className="wings-hit" />
    </>;
}

/** a meter on the flight plate: a sticker icon, then the bar */
function Meter({ icon, tone, bar, label, children }: { icon: string; tone: 'leaf' | 'sky' | 'tang' | 'sun'; bar: React.RefObject<HTMLDivElement | null>; label: string; children?: React.ReactNode }) {
    return <div className="wings-meter" title={label}>
        <Icon raw={icon} tone={tone} className="wings-mico" />
        <div ref={bar} className={`wk-bar wings-mbar${tone === 'leaf' ? '' : ' wk-bar--' + tone}`}>{children}</div>
    </div>;
}

/** the flight plate along the bottom */
function Panel() {
    const touch = use((s) => s.touch), watching = use((s) => s.watching);
    const hp = useRef<HTMLDivElement>(null), bo = useRef<HTMLDivElement>(null), he = useRef<HTMLDivElement>(null), th = useRef<HTMLDivElement>(null);
    const spd = useRef<HTMLElement>(null), alt = useRef<HTMLElement>(null), mis = useRef<HTMLDivElement>(null), misT = useRef<HTMLElement>(null), fl = useRef<HTMLDivElement>(null), flT = useRef<HTMLElement>(null);
    const hpN = useRef<HTMLElement>(null);
    useFrame(() => {
        const F = wingsFrame;
        hp.current?.style.setProperty('--v', F.hp.toFixed(3)); hp.current?.classList.toggle('wk-bar--berry', F.hp < 0.4);
        if (hpN.current) hpN.current.textContent = String(Math.max(0, Math.round(F.hp * 100)));
        bo.current?.style.setProperty('--v', F.boost.toFixed(3));
        he.current?.style.setProperty('--v', F.heat.toFixed(3)); he.current?.classList.toggle('wk-bar--berry', F.overheat); he.current?.classList.toggle('wk-bar--tang', !F.overheat);
        th.current?.style.setProperty('--v', F.thr.toFixed(3));
        if (spd.current) spd.current.textContent = String(F.mph);
        if (alt.current) alt.current.textContent = String(F.alt);
        const m = mis.current;
        if (m) { m.classList.toggle('wings-ready', F.misReady); m.classList.toggle('wings-cd', F.misCd > 0); m.style.setProperty('--p', (Math.min(1, F.misCd / WG_MIS_CD)).toFixed(3)); }
        if (misT.current) misT.current.textContent = F.misCd > 0 ? `${Math.ceil(F.misCd)}s` : F.locked ? 'LOCKED' : 'LOCK ON';
        const f = fl.current;
        if (f) { f.classList.toggle('wings-ready', F.flareReady); f.classList.toggle('wings-cd', F.flareCd > 0); f.style.setProperty('--p', (Math.min(1, F.flareCd / WG_FLARE_CD)).toFixed(3)); }
        if (flT.current) flT.current.textContent = F.flareCd > 0 ? `${Math.ceil(F.flareCd)}s` : 'READY';
    });
    return (
        <div className={'wk-plate wings-panel' + (watching ? ' wings-panel-watch' : '')}>
            <div className="wings-meters">
                <Meter icon={wrench} tone="leaf" bar={hp} label="Hull"><b ref={hpN} className="wk-num wings-mnum">100</b></Meter>
                {!watching && <>
                    <Meter icon={ICONS.bolt} tone="sky" bar={bo} label="Boost (Shift)" />
                    <Meter icon={ICONS.fire} tone="tang" bar={he} label="Gun heat" />
                    <Meter icon={gauge} tone="sun" bar={th} label="Throttle (W / S)" />
                </>}
            </div>
            {!watching && <div className="wings-abs">
                <div ref={mis} className="wings-kit" title="Missile (right click / Q)">
                    <span className="wings-ab"><Icon name="rocket" /></span>
                    <em ref={misT} className="wings-abt">LOCK ON</em>
                    {!touch && <span className="wings-keys"><i className="wk-key wk-key--sm">Q</i></span>}
                </div>
                <div ref={fl} className="wings-kit" title="Flares (E)">
                    <span className="wings-ab"><Icon raw={sparkle} /></span>
                    <em ref={flT} className="wings-abt">READY</em>
                    {!touch && <span className="wings-keys"><i className="wk-key wk-key--sm">E</i></span>}
                </div>
            </div>}
            <div className="wings-speed"><b ref={spd} className="wk-num">0</b><small className="wk-cap">mph</small><span className="wings-alt"><Icon name="up" tone="sky" /><em ref={alt}>0</em></span></div>
        </div>
    );
}

function Msg() {
    const m = use((s) => s.msg);
    if (!m) return null;
    return (
        <div key={m.id} className="wings-msg wk-pop-in">
            {m.big && <div className="wings-shout"><Spark /><div className="wk-title">{m.big === 'WATCHING' && <Icon name="watch" className="wings-tico" />}{m.big}</div><Spark flip /></div>}
            {m.small && <div className="wk-plate wk-plate--pill wings-small">{m.small}</div>}
        </div>
    );
}

function Warn() {
    return use((s) => s.warn) ? <div className="wings-warn"><Icon name="warning" tone="sun" /><span className="wk-title wk-title--berry">MISSILE!</span><Icon name="warning" tone="sun" /></div> : null;
}

function Dead() {
    const d = use((s) => s.dead);
    if (!d) return null;
    return (
        <div className="wings-dead wk-pop-in">
            <div className="wings-shout"><Spark /><div className="wk-title wk-title--berry">SHOT DOWN</div><Spark flip /></div>
            {d.by && <div className="wk-title wk-title--sm">by {d.by}</div>}
            <div className="wk-plate wk-plate--pill wings-small"><Icon name="timer" tone="sun" />Back in the air in <b>{d.t}</b>…</div>
        </div>
    );
}

function Click() {
    const on = use((s) => s.click);
    if (!on) return null;
    return <div className="wings-click"><button type="button" className="wk-btn wk-btn--sun" onClick={() => wingsActions.lock?.()}><Icon name="mouse" />Click to fly</button><span className="wk-plate wk-plate--pill"><i className="wk-key wk-key--sm">Esc</i> menu</span></div>;
}

function Watch() {
    const w = use((s) => s.watch), touch = use((s) => s.touch), results = use((s) => s.results);
    if (!w || results) return null;
    return (
        <div className="wings-watch">
            <button type="button" className="wk-btn wk-btn--sky wk-btn--icon" onClick={() => wingsActions.next?.(-1)} aria-label="Previous pilot"><Icon name="caretLeft" /></button>
            <div className="wk-plate wings-watchbox">
                <div><Icon name="watch" tone="sky" /><span className="wk-cap">Watching</span> <b style={{ color: w.col }}>{w.name}</b>{w.alive ? '' : ' · shot down'}</div>
                {!touch && <small className="wk-muted"><i className="wk-key wk-key--sm">Click</i> next pilot · <i className="wk-key wk-key--sm">Esc</i> stop watching</small>}
            </div>
            <button type="button" className="wk-btn wk-btn--sky wk-btn--icon" onClick={() => wingsActions.next?.(1)} aria-label="Next pilot"><Icon name="caretRight" /></button>
        </div>
    );
}

function Table({ rows, teams }: { rows: BoardRow[]; teams: boolean }) {
    return (
        <div className="wings-table">
            <div className="wings-row wings-head wk-label"><span>#</span><span>Pilot</span><span>Kills</span><span>Deaths</span></div>
            {rows.map((r) => (
                <div key={r.n + r.name} className={'wings-row' + (r.me ? ' wings-me' : '') + (teams ? ` wings-t${r.team}` : '') + (r.left ? ' wings-left' : '')}>
                    <b>{r.n === 1 ? <Icon name="crown" tone="sun" label="1" /> : r.n}</b>
                    <span className="wings-who">{r.img ? <img className="wk-head wk-head--sm" src={r.img} alt="" /> : <i className="wk-head wk-head--sm" />}<i className="wings-dot" style={{ background: r.col }} />{r.name}{r.bot && <i className="wk-tag">bot</i>}{r.left && <i className="wk-tag">left</i>}</span>
                    <span>{r.k}</span><span>{r.d}</span>
                </div>
            ))}
        </div>
    );
}

function Board() {
    const on = use((s) => s.board), rows = use((s) => s.rows), teams = use((s) => s.teams), t = use((s) => s.top);
    if (!on) return null;
    return (
        <div className="wings-center">
            <div className="wk-panel wings-board wk-pop-in">
                <div className="wk-sash wk-sash--sky">Scores</div>
                <div className="wings-rsc">{teams ? <><span className="wk-tag wk-tag--sky">Blue {t.sc[0]}</span><span className="wk-tag wk-tag--berry">Red {t.sc[1]}</span></> : <span className="wk-tag">first to {t.target}</span>}</div>
                <Table rows={rows} teams={teams} />
            </div>
        </div>
    );
}

function Results() {
    const r = use((s) => s.results), teams = use((s) => s.teams), touch = use((s) => s.touch);
    if (!r) return null;
    return (
        <div className="wings-resbg">
            <div className="wk-panel wings-res wk-drop-in" role="dialog" aria-label="Results">
                <div className={`wk-sash wk-sash--${r.tone}`}><Icon name="plane" className="wings-sashico" />Wobble Wings</div>
                <h2 className="wings-rtitle"><Spark /><span className={'wk-title' + (r.tone === 'sun' ? ' wk-title--sun' : r.tone === 'berry' ? ' wk-title--berry' : '')}>{r.title}</span><Spark flip /></h2>
                <div className="wings-rbody wk-scroll">
                    <p className="wings-sub">{r.sub}</p>
                    <Table rows={r.rows} teams={teams} />
                </div>
                <div className="wings-btns">
                    {r.back !== null && <span className="wings-back wk-muted">{r.watch ? 'Back to town' : 'Back to the lobby'} in {r.back} s</span>}
                    <button type="button" className="wk-btn wk-btn--berry" onClick={() => wingsActions.town?.()}>{r.watch ? 'Stop watching' : r.back !== null ? 'Leave' : 'Back to Town'}{!touch && <i className="wk-key">Esc</i>}</button>
                    {r.again && <button type="button" className="wk-btn wk-btn--sun wk-btn--lg" onClick={() => wingsActions.again?.()}>Rematch{!touch && <i className="wk-key">Enter</i>}</button>}
                </div>
            </div>
        </div>
    );
}

export function Hud() {
    const on = use((s) => s.on), watching = use((s) => s.watching), results = use((s) => s.results), touch = use((s) => s.touch);
    if (!on) return null;
    return (
        <div className={'wings-hud wk' + (watching ? ' wings-watching' : '') + (touch ? ' wings-touch' : '')}>
            <Center />
            <Marks />
            <Top />
            <Radar />
            <Feed />
            <Warn />
            <Msg />
            <Dead />
            {!results && <Panel />}
            <Click />
            <Watch />
            <Board />
            <Results />
        </div>
    );
}
