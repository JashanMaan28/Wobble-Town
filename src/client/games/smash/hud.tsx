// The Wobbly Smash HUD in the Wobble kit's glossy toy look (art/refs/ui-hud.png): the score pill at the top (HOME blue
// on the left, AWAY red on the right, the clock in a cream pill between them) with the touches your side has used
// under it, your Smash level and tasks (top right), the reticle and charge bar, messages and huge outlined banners
// with spark marks, the ultimate bar with its sticker and the round action buttons with cooldown sweeps (bottom), the
// frost when you're frozen, and the end-of-match card (a cream panel with a sash and the two scores).
// Reads smashStore; the bits that move every frame come from smashLive in one animation-frame loop.
// Icons come from the icon set, never emoji.

import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { Icon } from '../../icons/Icon';
import type { IconName } from '../../icons';
import i_eye from '@phosphor-icons/core/fill/eye-fill.svg?raw';
import i_swing from '@phosphor-icons/core/fill/racquet-fill.svg?raw';
import i_set from '@phosphor-icons/core/fill/arrow-fat-line-up-fill.svg?raw';
import i_dash from '@phosphor-icons/core/fill/sneaker-move-fill.svg?raw';
import { isPower, POWERS, ULTS } from './info';
import { DASH_CD } from './rules';
import { smashActions, smashLive, smashStore, type SmashHud } from './store';
import './hud.css';

const use = <T,>(f: (s: SmashHud) => T): T => useStore(smashStore, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);
const K = ({ k }: { k: string }) => <span className="wk-key">{k}</span>;
/** which icon goes on a results button */
const btnIcon = (label: string): IconName => /rematch/i.test(label) ? 'repeat' : /town/i.test(label) ? 'home' : /lobby/i.test(label) ? 'people' : 'leave';
/** the ultimate's icon, found by its name */
const ultIcon = (name: string): string => Object.values(ULTS).find((u) => u.name === name)?.icon ?? ULTS.tremor.icon;

/** the little yellow marks either side of a big word, like the reference's VICTORY */
const Sparks = ({ right }: { right?: boolean }) => <svg className={'smash-spark' + (right ? ' is-r' : '')} viewBox="0 0 44 64" aria-hidden="true">
    <path d="M34 14 18 5M38 32H14M34 50l-16 9" className="smash-spark__edge" /><path d="M34 14 18 5M38 32H14M34 50l-16 9" className="smash-spark__fill" />
</svg>;

function Num({ v, pop, cls }: { v: number; pop: number; cls: string }) {
    const [on, setOn] = useState(false);
    useEffect(() => { if (!pop) return; setOn(true); const t = setTimeout(() => setOn(false), 260); return () => clearTimeout(t); }, [pop]);
    return <div className={'smash-num wk-num' + (on ? ' is-pop' : '') + ' ' + cls}>{v}</div>;
}

function Score() {
    const sc = use((s) => s.sc), pop = use((s) => s.pop), target = use((s) => s.target), clock = use((s) => s.clock), touches = use((s) => s.touches);
    return <div className="smash-top">
        <div className="smash-score">
            <div className="smash-side home"><span className="lbl wk-cap">Home</span><Num v={sc[0]} pop={pop[0]} cls="h" /></div>
            <div className="smash-mid"><div className="clock"><Icon name="timer" tone="ink" />{clock}</div><div className="tgt">{target} points to win</div></div>
            <div className="smash-side away"><Num v={sc[1]} pop={pop[1]} cls="a" /><span className="lbl wk-cap">Away</span></div>
        </div>
        {touches !== null && <div className="smash-touches wk-plate wk-plate--pill"><span className="wk-cap">Touches</span>{[1, 2, 3].map((i) => <i key={i} className={i <= touches ? 'on' : ''} />)}</div>}
    </div>;
}

function Banner() {
    const b = use((s) => s.banner);
    const [out, setOut] = useState(false);
    useEffect(() => { if (!b) return; setOut(false); const t = setTimeout(() => setOut(true), b.dur * 1000); return () => clearTimeout(t); }, [b]);
    if (!b) return null;
    const count = /^\d$/.test(b.big);
    return <div key={b.key} className={'smash-banner ' + (out ? 'out' : 'show') + (count ? ' count' : '')}>
        <div className="smash-big"><Sparks /><div className="big wk-title" style={{ color: count ? 'var(--wk-sun)' : b.color }}>{b.big}</div><Sparks right /></div>
        {b.small && <div className="small wk-plate wk-plate--pill">{b.small}</div>}
    </div>;
}

function Msg() {
    const m = use((s) => s.msg), w = use((s) => s.watch), touch = useTouch();
    if (w) return <div className="smash-msg smash-watchbar wk-plate">
        <div className="smash-watchtx">
            <span className="smash-watchtag"><span className="wk-tag wk-tag--sun"><Icon raw={i_eye} />WATCHING</span> <i className="smash-dot" style={{ background: w.color }} /><b>{w.name}</b></span>
            <small>{touch ? <>Tap <Icon name="caretRight" tone="flat" /></> : <K k="Click" />} next player · <K k="Esc" /> stop watching</small>
        </div>
        <WatchButtons />
    </div>;
    if (!m) return null;
    return <div className={'smash-msg' + (m.text === 'FROZEN!' ? ' frozen' : '')}>
        {m.text && <b className={'wk-title wk-title--md' + (m.text === 'FROZEN!' ? ' wk-title--sky' : '')}>{m.text === 'FROZEN!' && <Icon name="snow" tone="sky" />}{m.text}</b>}
        {m.sub && <small className="wk-plate wk-plate--pill">{m.sub}</small>}
    </div>;
}

function Tasks() {
    const tasks = use((s) => s.tasks), lvl = use((s) => s.lvl), xp = use((s) => s.xp), need = use((s) => s.need);
    return <div className="smash-prog">
        <div className="smash-level wk-plate"><b className="smash-lvl"><Icon name="star" tone="sun" /><span className="wk-num">{lvl}</span></b><div className="smash-xpw"><div className="smash-xp wk-bar wk-bar--sun" style={{ ['--v' as string]: Math.min(1, xp / need) }} /><span className="wk-cap">{xp} / {need} XP</span></div></div>
        <div className="smash-tasks wk-plate"><h3><Icon name="target" tone="flat" />Tasks</h3>{tasks.map((t, i) => <div key={i} className={'smash-task' + (t.n >= t.goal ? ' done' : '')}>
            <div className="t"><span>{t.text}</span><span>{t.n >= t.goal ? <Icon name="check" tone="leaf" /> : null}{t.n} / {t.goal}</span></div>
            <div className="bar wk-bar wk-bar--sm wk-bar--sun" style={{ ['--v' as string]: Math.min(1, t.n / t.goal) }} />
        </div>)}</div>
    </div>;
}

/** a round glossy action button: the sticker, the cooldown ring and sweep (data-cd), seconds left (data-cdt) */
function Act({ icon, label, k, cd, lit, big, secs }: { icon: string; label: string; k: string; cd: number; lit?: boolean; big?: boolean; secs?: number }) {
    return <div className={'smash-act' + (big ? ' big' : '') + (lit ? ' lit' : '')}>
        <div className="c" data-cd={cd}><Icon raw={icon} className="ic" />{secs ? <div className="cdt wk-cap" data-cdt={cd} data-max={secs} /> : null}<K k={k} /></div>
        <div className="l wk-cap">{label}</div>
    </div>;
}

function Bottom() {
    const power = use((s) => s.power), ult = use((s) => s.ult), ready = use((s) => s.ultReady), swingLit = use((s) => s.swingLit), setLit = use((s) => s.setLit), powerLit = use((s) => s.powerLit), touch = useTouch();
    const pid = power && isPower(power.id) ? power.id : null;
    return <div className="smash-bottom">
        <div className={'smash-ult' + (ready ? ' ready' : '')}>
            <Icon raw={ultIcon(ult)} tone={ready ? 'sun' : 'grape'} className="smash-ult-ico" />
            <div className="smash-ultbar"><i className="fill" data-live="ult" /><span className="wk-key">2</span><div className="n wk-cap">{ready ? `${ult} ready!` : ult}</div><div className="p wk-cap" data-live="ultP">0%</div></div>
        </div>
        {/* on touch the engine's buttons do this job (the old game hid this row too) */}
        {!touch && <div className="smash-actions">
            <Act icon={i_dash} label="dash" k="Q" cd={1} secs={DASH_CD} />
            <Act icon={i_swing} label="swing" k="F" cd={2} lit={swingLit} big />
            <Act icon={i_set} label="set" k="E" cd={3} lit={setLit} />
            {power && pid && <Act icon={POWERS[pid].icon} label={power.name} k="1" cd={0} lit={powerLit} secs={POWERS[pid].cd} />}
        </div>}
    </div>;
}

function Click() {
    const on = use((s) => s.click), results = use((s) => s.results);
    if (!on || results) return null;
    return <div className="smash-click" onClick={() => smashActions.lockMouse()}>
        <span className="wk-btn wk-btn--lg wk-btn--sun"><Icon name="mouse" />Click to aim with the mouse</span>
        <small className="wk-plate wk-plate--pill"><K k="Esc" /> menu</small>
    </div>;
}

function WatchButtons() {
    const touch = useTouch();
    return <div className="smash-watchbtns">
        {touch && <button className="smash-btn wk-btn wk-btn--sun" onPointerDown={(e) => { e.stopPropagation(); smashActions.watchNext(1); }}>Next <Icon name="caretRight" /></button>}
        <button className="smash-btn wk-btn wk-btn--berry" onClick={() => smashActions.leave()}>Stop watching <Icon name="close" /></button>
    </div>;
}

function Results() {
    const r = use((s) => s.results), touch = useTouch();
    if (!r) return null;
    const sash = r.title === 'VICTORY' ? 'wk-sash--sun' : r.title === 'DEFEAT' ? 'wk-sash--berry' : r.title.startsWith('HOME') ? 'smash-sash-h' : 'smash-sash-a';
    const win = r.sc[0] === r.sc[1] ? -1 : r.sc[0] > r.sc[1] ? 0 : 1;
    return <div className="smash-overlay wk-scrim">
        <div className="smash-res wk-panel wk-drop-in">
            <h2 className={'smash-sash wk-sash ' + sash}>{r.title === 'VICTORY' && <Icon name="trophy" tone="sun" />}{r.title}</h2>
            <div className="smash-res-sc">
                <span className={'h' + (win === 0 ? ' win' : '')}>{win === 0 && <Icon name="crown" tone="sun" className="smash-crown" />}<b className="wk-num">{r.sc[0]}</b></span>
                <i className="smash-res-dash">–</i>
                <span className={'a' + (win === 1 ? ' win' : '')}>{win === 1 && <Icon name="crown" tone="sun" className="smash-crown" />}<b className="wk-num">{r.sc[1]}</b></span>
            </div>
            <p>{r.sub}</p>
            <div className="smash-table wk-panel--inset">
                <div className="smash-row hd"><span>PLAYER</span><span>HITS</span><span>SMASHES</span><span>SETS</span><span>WINNERS</span></div>
                {r.rows.map((x) => <div key={x.i} className={`smash-row t${x.t}${x.me ? ' me' : ''}`}><span><i className="smash-tdot" />{x.name}{x.gone && <em> (left)</em>}</span><span>{x.h}</span><span>{x.s}</span><span>{x.st}</span><span>{x.w}</span></div>)}
            </div>
            {r.left !== null && <div className="smash-back">Back to the lobby in {r.left}…</div>}
            <div className="smash-foot">
                {r.alt && <button className="smash-btn wk-btn wk-btn--lg wk-btn--paper" onClick={() => smashActions.alt()}><Icon name={btnIcon(r.alt)} tone="sky" />{r.alt}{!touch && <span className="wk-btn__key">Esc</span>}</button>}
                <button className="smash-btn solid wk-btn wk-btn--lg wk-btn--sun" onClick={() => smashActions.main()}><Icon name={btnIcon(r.main)} />{r.main}{!touch && <span className="wk-btn__key">Enter</span>}</button>
            </div>
        </div>
    </div>;
}

/** everything that moves every frame */
function useLive(root: React.RefObject<HTMLDivElement | null>): void {
    useEffect(() => {
        let raf = 0;
        const tick = () => {
            raf = requestAnimationFrame(tick);
            const el = root.current; if (!el) return;
            const L = smashLive;
            const f = el.querySelector<HTMLElement>('.smash-flash'); if (f) f.style.opacity = String(L.flash);
            el.querySelectorAll<HTMLElement>('[data-cd]').forEach((c) => c.style.setProperty('--p', ((L.cd[Number(c.dataset.cd)] ?? 0) * 100).toFixed(1) + '%'));
            // seconds left with one decimal, like 4.2s
            el.querySelectorAll<HTMLElement>('[data-cdt]').forEach((c) => {
                const fr = L.cd[Number(c.dataset.cdt)] ?? 0, v = fr > 0 ? (fr * (Number(c.dataset.max) || 0)).toFixed(1) + 's' : '';
                if (c.textContent !== v) c.textContent = v;
            });
            const u = el.querySelector<HTMLElement>('[data-live="ult"]'); if (u) u.style.width = L.ult + '%';
            const up = el.querySelector<HTMLElement>('[data-live="ultP"]'); if (up && up.textContent !== L.ult + '%') up.textContent = L.ult + '%';
            const ch = el.querySelector<HTMLElement>('.smash-charge');
            if (ch) { ch.classList.toggle('on', L.charging); ch.classList.toggle('full', L.charge >= 1); ch.style.setProperty('--v', L.charge.toFixed(3)); }
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [root]);
}

export function Hud() {
    const open = use((s) => s.open), watching = use((s) => s.watching), frozen = use((s) => s.frozen), touch = useTouch();
    const root = useRef<HTMLDivElement>(null);
    useLive(root);
    if (!open) return null;
    return <div ref={root} className={'smash-hud' + (watching ? ' watching' : '') + (touch ? ' touch' : '')}>
        <div className="smash-flash" />
        <div className="smash-frost" style={{ opacity: frozen ? 1 : 0 }} />
        <Score />
        {!watching && !touch && <Tasks />}
        {!watching && !touch && <div className="smash-reticle" />}
        {!watching && <div className="smash-charge wk-bar wk-bar--sm" />}
        <Msg />
        <Banner />
        {!watching && <Bottom />}
        {!watching && <Click />}
        <Results />
    </div>;
}

