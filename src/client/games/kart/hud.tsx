// The kart HUD over the race, in the Wobble kit's glossy toy look (art/refs/ui-hud.png): the item box (top left),
// place, lap and times (top right), the minimap (bottom left), speed and drift charge (bottom right, or bottom centre
// on touch), the countdown lights, huge outlined banners with spark marks, wrong way, speed lines, and the
// end-of-race card (a cream panel with a sash, a podium and what the race paid). Watching: who you follow and how to
// switch. The garage (buy cars with kart coins, pick what you drive) opens from a button on the grid when racing
// alone, and from the results card.
// Reads only the kart store. Icons come from the icon set, never emoji.

import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import i_eye from '@phosphor-icons/core/fill/eye-fill.svg?raw';
import i_wrong from '@phosphor-icons/core/fill/arrow-u-up-left-fill.svg?raw';
import i_speed from '@phosphor-icons/core/fill/gauge-fill.svg?raw';
import i_drift from '@phosphor-icons/core/fill/fire-fill.svg?raw';
import i_flag from '@phosphor-icons/core/fill/flag-checkered-fill.svg?raw';
import i_cam from '@phosphor-icons/core/fill/video-camera-fill.svg?raw';
import i_box from '@phosphor-icons/core/fill/question-fill.svg?raw';
import i_garage from '@phosphor-icons/core/fill/garage-fill.svg?raw';
import i_coins from '@phosphor-icons/core/fill/coins-fill.svg?raw';
import i_car from '@phosphor-icons/core/fill/car-profile-fill.svg?raw';
import i_lock from '@phosphor-icons/core/fill/lock-fill.svg?raw';
import i_wheel from '@phosphor-icons/core/fill/steering-wheel-fill.svg?raw';
import { ITEM_ICON, ITEM_TONE, type ItemId } from './constants';
import { kartHud, type GarageCar, type KartHud, type ResultRow } from './store';
import './hud.css';

const use = <T,>(f: (s: KartHud) => T): T => useStore(kartHud, f);
const ord = (p: number): string => p === 1 ? 'st' : p === 2 ? 'nd' : p === 3 ? 'rd' : 'th';
/** place colours: gold, sky, tangerine, then white */
const placeTone = (p: number): string => p === 1 ? ' wk-num--sun' : p === 2 ? ' wk-num--sky' : p === 3 ? ' wk-num--tang' : '';
const isItem = (s: string): s is ItemId => s in ITEM_ICON;

/** the little yellow marks either side of a big word, like the reference's VICTORY */
const Sparks = ({ right }: { right?: boolean }) => <svg className={'kart-spark' + (right ? ' is-r' : '')} viewBox="0 0 44 64" aria-hidden="true">
    <path d="M34 14 18 5M38 32H14M34 50l-16 9" className="kart-spark__edge" /><path d="M34 14 18 5M38 32H14M34 50l-16 9" className="kart-spark__fill" />
</svg>;

/** a word in huge outlined lettering between spark marks */
const Big = ({ text, tone }: { text: string; tone: string }) => <div className="kart-big"><Sparks /><b className={'kart-bigw wk-title wk-title--' + tone}>{text}</b><Sparks right /></div>;

function Lights() {
    const n = use((s) => s.lights);
    if (n < 0) return null;
    return <div className="kart-lights wk-drop-in">{[0, 1, 2].map((i) => <i key={i} className={n === 4 ? 'kart-green' : i < n ? 'kart-red' : ''} />)}</div>;
}

/** the big word's colour */
const msgTone = (t: string): string => t.startsWith('GO') ? 'leaf' : t.startsWith('FINISH') ? 'sun' : t.startsWith('FINAL') ? 'tang' : 'sky';

function Msg() {
    const m = use((s) => s.msg);
    if (!m || (!m.text && !m.sub)) return null;
    if (!m.text) return <div key={m.id} className="kart-msg kart-quiet"><small className="wk-plate wk-plate--pill">{m.sub}</small></div>;
    return <div key={m.id} className="kart-msg kart-pop">
        <Big text={m.text} tone={msgTone(m.text)} />
        {m.sub && <small className="wk-plate wk-plate--pill">{m.sub}</small>}
    </div>;
}

function Place() {
    const p = use((s) => s.place);
    return <div key={p} className="kart-pos"><b className={'wk-num' + placeTone(p)}>{p}</b><span className={'wk-num' + placeTone(p)}>{ord(p)}</span></div>;
}

function Times() {
    const lap = use((s) => s.lap), cur = use((s) => s.cur), laps = use((s) => s.laps);
    return <div className="kart-tr">
        <div className="kart-lap wk-tone--sky"><span className="wk-cap">Lap</span><b className="wk-num">{lap.replace(/^LAP\s*/, '')}</b></div>
        <div className="kart-times wk-plate">
            <div className="kart-cur"><Icon name="timer" tone="sun" />{cur}</div>
            {laps.map((t) => <div key={t} className="kart-split">{t}</div>)}
        </div>
    </div>;
}

function Item() {
    const item = use((s) => s.item), rolling = use((s) => s.rolling), touch = use((s) => s.touch);
    const id = isItem(item) ? item : null;
    return <div className="kart-itembox">
        <div className={'kart-item' + (rolling ? ' kart-rolling' : id ? ' kart-full' : '') + (id ? ' wk-tone--' + ITEM_TONE[id] : '')}>
            <span key={rolling ? 'r' : item}>{id ? <Icon raw={ITEM_ICON[id]} /> : <Icon raw={i_box} className="kart-empty" />}</span>
        </div>
        {!touch && <div className="kart-itemkey"><span className="wk-key">Shift</span><span className="wk-cap">Item</span></div>}
    </div>;
}

function Speed() {
    const mph = use((s) => s.mph), boosting = use((s) => s.boosting), drift = use((s) => s.drift), col = use((s) => s.driftCol), watching = use((s) => s.watching);
    return <div className={'kart-speed' + (boosting ? ' kart-boost' : '')}>
        <div className="kart-mph"><Icon raw={i_speed} tone={boosting ? 'sun' : undefined} className="kart-mph-ico" /><b className={'wk-num' + (boosting ? ' wk-num--sun' : '')}>{mph}</b><small className="wk-cap">mph</small></div>
        {!watching && <div className={'kart-driftrow' + (drift > 0 ? ' on' : '')}>
            <Icon raw={i_drift} tone="tang" className="kart-drift-ico" />
            <div className="kart-drift wk-bar" style={{ ['--v' as string]: drift / 100, ['--fill' as string]: col }}><span className="kart-drift-t wk-cap">{drift > 0 ? `${drift}%` : 'Drift'}</span></div>
        </div>}
    </div>;
}

/** the minimap: the track drawn once, the dots every frame (straight on the canvas, no re-render) */
function MiniMap() {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        // the kit's ink and white, read once (a canvas can't use CSS variables)
        const css = getComputedStyle(document.documentElement);
        const ink = css.getPropertyValue('--wk-ink').trim() || 'black', white = css.getPropertyValue('--wk-white').trim() || 'white';
        const draw = (s: KartHud) => {
            const cv = ref.current; if (!cv) return;
            const g = cv.getContext('2d'); if (!g) return;
            g.clearRect(0, 0, 420, 420);
            if (s.map) g.drawImage(s.map, 0, 0);
            for (const d of s.dots) {
                g.fillStyle = d.color; g.strokeStyle = d.me ? white : ink; g.lineWidth = d.me ? 6 : 4;
                g.beginPath(); g.arc(d.x, d.y, d.me ? 14 : 10, 0, 7); g.fill(); g.stroke();
                if (d.me) { g.strokeStyle = ink; g.lineWidth = 3; g.beginPath(); g.arc(d.x, d.y, 18, 0, 7); g.stroke(); }
                if (d.follow && s.watching) { g.strokeStyle = white; g.lineWidth = 5; g.beginPath(); g.arc(d.x, d.y, 17, 0, 7); g.stroke(); }
            }
        };
        draw(kartHud.getState());
        let last: KartHud['dots'] | null = null;
        return kartHud.subscribe((s) => { if (s.dots !== last) { last = s.dots; draw(s); } });
    }, []);
    return <div className="kart-mapbox"><canvas ref={ref} className="kart-map" width={420} height={420} /></div>;
}

function Effects() {
    const lines = use((s) => s.lines), vig = use((s) => s.vig);
    return <><div className="kart-lines" style={{ opacity: lines }} /><div className="kart-vig" style={{ opacity: vig }} /></>;
}

function Wrong() {
    if (!use((s) => s.wrong)) return null;
    return <div className="kart-wrong"><div className="kart-big"><Sparks /><Icon raw={i_wrong} tone="berry" className="kart-wrong-ico" /><b className="kart-bigw wk-title wk-title--berry">WRONG WAY</b><Sparks right /></div></div>;
}

const K = ({ k }: { k: string }) => <span className="wk-key">{k}</span>;

function Hint() {
    const touch = use((s) => s.touch), watching = use((s) => s.watching);
    if (touch || watching) return null;
    return <div className="kart-hint wk-plate">
        <span><K k="W" /><K k="↑" /> gas</span><span><K k="S" /><K k="↓" /> brake</span><span><K k="A" /><K k="D" /><K k="←" /><K k="→" /> steer</span>
        <span>hold <K k="Space" /> drift</span><span><K k="Shift" /> item</span><span><K k="Q" /> look back</span><span><K k="R" /> reset</span>
    </div>;
}

function Watch() {
    const who = use((s) => s.who), cam = use((s) => s.cam), next = use((s) => s.onNext), touch = use((s) => s.touch);
    if (!who) return null;
    return <div className="kart-watch wk-plate">
        <div className="kart-watch-tx">
            <div className="kart-watch-t">
                <span className="wk-tag wk-tag--sun"><Icon raw={i_eye} />WATCHING</span>
                <b className="kart-watch-pl wk-num">{who.place}<small>{ord(who.place)}</small></b>
                <i className="kart-dot" style={{ background: who.color }} />
                <b className="kart-watch-nm">{who.name}</b>{who.human && <Icon name="globe" tone="sky" className="kart-human" label="online player" />}
                <span className="kart-watch-st">{who.status}</span>
            </div>
            {!touch && <div className="kart-watch-k"><K k="←" /><K k="→" /> or <K k="Click" /> switch player · <K k="V" /> <Icon raw={i_cam} tone="flat" /> <b>{cam}</b> · <K k="Esc" /> menu</div>}
        </div>
        {next && touch && <button className="kart-btn wk-btn wk-btn--sun" onPointerDown={(e) => { e.stopPropagation(); next(1); }}>Next <Icon name="caretRight" /></button>}
    </div>;
}

/** a racer's face: the avatar picture, or their kart colour */
const Face = ({ r, cls }: { r: ResultRow; cls: string }) => r.img ? <img className={cls} src={r.img} alt="" /> : <i className={cls} style={{ background: r.color }} />;

/** the top three on glossy blocks: 2nd, 1st, 3rd */
function Podium({ rows, watch }: { rows: ResultRow[]; watch: boolean }) {
    const top = [rows[1], rows[0], rows[2]].filter((r): r is ResultRow => !!r);
    if (rows.length < 2) return null;
    return <div className="kart-podium">
        {top.map((r) => <div key={r.n} className={`kart-pod kart-pod${r.n}` + (r.me ? ' kart-pod-me' : '')} style={{ animationDelay: `${(3 - r.n) * 90 + 120}ms` }}>
            <div className="kart-pod-head"><Face r={r} cls="wk-head" />{r.n === 1 && <Icon name="crown" tone="sun" className="kart-crown" />}</div>
            <div className="kart-pod-nm">{r.name}{watch && r.human && <Icon name="globe" tone="sky" className="kart-human" />}</div>
            <div className={'kart-pod-block wk-tone--' + (r.n === 1 ? 'sun' : r.n === 2 ? 'sky' : 'tang')}><b className="wk-num">{r.n}</b><small>{r.time}</small></div>
        </div>)}
    </div>;
}

/** the Garage button on the grid (racing alone): the lights wait while it's open */
function GarageButton() {
    const can = use((s) => s.canGarage), open = use((s) => !!s.garage), results = use((s) => !!s.results), on = use((s) => s.onGarage), touch = use((s) => s.touch);
    if (!can || open || results || !on) return null;
    return <button className="kart-garbtn wk-btn wk-btn--sky" onClick={() => on(true)}><Icon raw={i_garage} />Garage{!touch && <span className="wk-btn__key">G</span>}</button>;
}

const BARS: [keyof GarageCar['bars'], string][] = [['speed', 'Speed'], ['accel', 'Accel'], ['handling', 'Handling'], ['offroad', 'Off-road'], ['weight', 'Weight']];

function CarCard({ c, coins }: { c: GarageCar; coins: number }) {
    const buy = use((s) => s.onBuy), drive = use((s) => s.onDrive);
    return <div className={'kart-car wk-panel--inset' + (c.driving ? ' is-on' : '')}>
        <div className="kart-car-top">
            <i className="kart-car-pic" style={{ ['--car' as string]: c.color }}><Icon raw={i_car} /></i>
            <div className="kart-car-nm"><b>{c.name}</b><small>{c.kind}</small></div>
        </div>
        <p className="kart-car-blurb">{c.blurb}</p>
        <div className="kart-car-bars">{BARS.map(([k, label]) => <div key={k} className="kart-car-bar"><span>{label}</span><div className="wk-bar wk-bar--sm" style={{ ['--v' as string]: c.bars[k] / 10, ['--fill' as string]: c.color }} /></div>)}</div>
        <div className="kart-car-act">
            {c.driving ? <span className="wk-tag wk-tag--leaf"><Icon raw={i_wheel} />Driving</span>
                : c.owned ? <button className="kart-btn wk-btn wk-btn--sm wk-btn--sky" onClick={() => drive?.(c.id)}><Icon raw={i_wheel} />Drive</button>
                : <button className={'kart-btn wk-btn wk-btn--sm ' + (coins >= c.price ? 'wk-btn--sun' : 'wk-btn--paper')} disabled={coins < c.price} onClick={() => buy?.(c.id)}>
                    <Icon raw={coins >= c.price ? i_coins : i_lock} />{c.price} coins
                </button>}
        </div>
    </div>;
}

/** the garage: your coins, every car with its stats, buy or drive */
function GarageScreen() {
    const g = use((s) => s.garage), on = use((s) => s.onGarage), touch = use((s) => s.touch);
    if (!g) return null;
    return <div className="kart-overlay kart-garage-wrap wk-scrim">
        <div className="kart-garage wk-panel wk-drop-in">
            <h2 className="kart-sash wk-sash wk-sash--sky"><Icon raw={i_garage} />GARAGE</h2>
            <div className="kart-coins"><Icon raw={i_coins} tone="sun" /><b className="wk-num wk-num--sun">{g.coins}</b><span>kart coins</span><small>won so far: {g.earned}</small></div>
            <p className={'kart-gnote' + (g.note ? ' is-hi' : '')}>{g.note || (g.holding ? 'The lights wait while you shop. Win coins in races: more for a better place and longer tracks.' : 'Win coins in races: more for a better place and longer tracks. A new car is ready for your next race.')}</p>
            <div className="kart-cars wk-scroll">{g.cars.map((c) => <CarCard key={c.id} c={c} coins={g.coins} />)}</div>
            <div className="kart-foot">
                <button className="kart-btn wk-btn wk-btn--lg wk-btn--sun" onClick={() => on?.(false)}><Icon raw={g.holding ? i_flag : i_wheel} />{g.holding ? 'Race!' : 'Done'}{!touch && <span className="wk-btn__key">G</span>}</button>
            </div>
        </div>
    </div>;
}

function Results() {
    const r = use((s) => s.results), again = use((s) => s.onAgain), town = use((s) => s.onTown), touch = use((s) => s.touch);
    const garage = use((s) => s.onGarage), canGarage = use((s) => s.canGarage);
    if (!r) return null;
    const first = r.rows.find((x) => x.me)?.n === 1 || r.watch;
    return <div className="kart-overlay wk-scrim">
        <div className="kart-res wk-panel wk-drop-in">
            <h2 className={'kart-sash wk-sash ' + (first ? 'wk-sash--sun' : 'wk-sash--tang')}>{first && <Icon name="trophy" tone="sun" />}{r.title}</h2>
            <p className="kart-sub"><Icon raw={i_flag} tone="ink" />{r.sub}</p>
            <Podium rows={r.rows} watch={r.watch} />
            <div className="kart-table wk-panel--inset wk-scroll">
                <div className="kart-row kart-head"><span>#</span><span /><span>Racer</span><span>Time</span></div>
                {r.rows.map((row) => (
                    <div key={row.n + row.name} className={'kart-row' + (row.me ? ' kart-me' : '') + (r.watch && row.n === 1 ? ' kart-win' : '')}>
                        <b className={'kart-n kart-n' + Math.min(row.n, 4)}>{row.n}</b>
                        <Face r={row} cls="wk-head wk-head--sm" />
                        <span className="kart-nm">{row.name}{r.watch && row.human && <Icon name="globe" tone="sky" className="kart-human" />}</span>
                        <span className="kart-t">{row.time}</span>
                    </div>
                ))}
            </div>
            {r.earn && <div className="kart-earn"><Icon raw={i_coins} tone="sun" /><b>+{r.earn.coins}</b><span>kart coins · {r.earn.total} in your garage</span>{r.earn.note && <small>{r.earn.note}</small>}</div>}
            {!r.again && !r.watch && <p className="kart-back">{r.back !== null ? `Back to the lobby in ${r.back}` : 'Waiting for the others to finish…'}</p>}
            <div className="kart-foot">
                {town && <button className={'kart-btn wk-btn wk-btn--lg ' + (r.again && again ? 'wk-btn--paper' : 'wk-btn--sun')} onClick={town}><Icon name="home" tone={r.again && again ? 'sky' : undefined} />Back to Town{r.watch && r.back !== null ? ` (${r.back})` : ''}{!touch && <span className="wk-btn__key">Esc</span>}</button>}
                {canGarage && garage && <button className="kart-btn wk-btn wk-btn--lg wk-btn--sky" onClick={() => garage(true)}><Icon raw={i_garage} />Garage{!touch && <span className="wk-btn__key">G</span>}</button>}
                {r.again && again && <button className="kart-btn kart-solid wk-btn wk-btn--lg wk-btn--sun" onClick={again}><Icon name="repeat" />Race Again{!touch && <span className="wk-btn__key">Enter</span>}</button>}
            </div>
        </div>
    </div>;
}

export function Hud() {
    const on = use((s) => s.on), name = use((s) => s.trackName), watching = use((s) => s.watching), touch = use((s) => s.touch);
    if (!on) return null;
    return <div className={'kart-hud' + (watching ? ' kart-watching' : '') + (touch ? ' kart-touch' : '')}>
        <Effects />
        <div className="kart-track wk-plate wk-plate--pill">{watching ? <Icon raw={i_eye} tone="sun" /> : <Icon raw={i_flag} />}<span>{name}</span></div>
        {!watching && <Item />}
        <div className="kart-right"><Place /><Times /></div>
        <MiniMap />
        <Speed />
        <Lights />
        <Msg />
        {!watching && <Wrong />}
        <Hint />
        <Watch />
        {!watching && <GarageButton />}
        <Results />
        <GarageScreen />
    </div>;
}
