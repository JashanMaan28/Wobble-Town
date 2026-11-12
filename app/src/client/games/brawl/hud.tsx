// The Brawl HUD over the fight, in the Wobble kit's glossy toy look (art/refs/ui-hud.png): the fighter cards along the
// top (your team VS the enemy team) with big outlined damage %, name tags with damage % over everyone's head, the
// lock-on ring, your energy bar with a bolt sticker (bottom left), your four powers and ultimate as round glossy
// buttons with cooldown sweeps and seconds (bottom right), huge outlined banners with spark marks, the KO feed (right)
// and the end-of-match card (a cream panel with a sash and a podium). Watching: who you follow and how to switch.
// Reads brawlStore; the bits that move every frame (tags, energy, cooldown sweeps) come from brawlLive in one
// animation-frame loop, so React only re-renders when something changes. Icons come from the icon set, never emoji.

import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { Icon } from '../../icons/Icon';
import { isSvg, type IconName } from '../../icons';
import i_eye from '@phosphor-icons/core/fill/eye-fill.svg?raw';
import i_cam from '@phosphor-icons/core/fill/video-camera-fill.svg?raw';
import { pctCol } from './rules';
import type { Seg } from './model';
import { brawlActions, brawlLive, brawlStore, type BrawlHud, type CardView, type ResultRow } from './store';
import './hud.css';

const use = <T,>(f: (s: BrawlHud) => T): T => useStore(brawlStore, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

/** coloured text; a segment holding an <svg> is an icon (tinted with its colour) */
const Segs = ({ s }: { s: Seg[] }) => <>{s.map((x, i) => isSvg(x.t)
    ? <Icon key={i} raw={x.t} className="brawl-segico" style={x.c ? { fill: x.c } : undefined} />
    : x.c ? <span key={i} style={{ color: x.c }}>{x.t}</span> : <span key={i}>{x.t}</span>)}</>;
const K = ({ k }: { k: string }) => <span className="wk-key">{k}</span>;
/** a sticker icon tinted with a fighter's element colour */
const ElIcon = ({ raw, el, className }: { raw: string; el: string; className?: string }) => <Icon raw={raw} className={className} style={{ fill: el }} />;
/** which icon goes on a results button */
const btnIcon = (label: string): IconName => /rematch/i.test(label) ? 'repeat' : /town/i.test(label) ? 'home' : /lobby/i.test(label) ? 'people' : 'leave';

/** the little yellow marks either side of a big word, like the reference's VICTORY */
const Sparks = ({ right }: { right?: boolean }) => <svg className={'brawl-spark' + (right ? ' is-r' : '')} viewBox="0 0 44 64" aria-hidden="true">
    <path d="M34 14 18 5M38 32H14M34 50l-16 9" className="brawl-spark__edge" /><path d="M34 14 18 5M38 32H14M34 50l-16 9" className="brawl-spark__fill" />
</svg>;

function Hearts({ n, max = 3 }: { n: number; max?: number }) {
    return <span className="brawl-hearts">{Array.from({ length: Math.max(n, max) }, (_, i) => <Icon key={i} name="heart" tone={i < n ? 'berry' : undefined} className={i < n ? '' : 'gone'} />)}</span>;
}

function Card({ c }: { c: CardView }) {
    const l = use((s) => s.live[c.idx]), followed = use((s) => s.watch?.i === c.idx);
    const pct = l?.pct ?? 0, hits = l?.hits ?? 0, stocks = l?.stocks ?? 3;
    return <div key={hits} className={`brawl-card ${c.side}${followed ? ' me' : ''}${l?.out ? ' out' : ''}${hits ? ' hit' : ''}${stocks === 1 && !l?.out ? ' last' : ''}`} style={{ ['--k' as string]: c.color }}>
        <div className="brawl-face">
            {c.thumb ? <img className="wk-head" src={c.thumb} alt="" /> : <i className="wk-head is-empty" />}
            <span className="el"><ElIcon raw={c.icon} el={c.el} /></span>
        </div>
        <div className="brawl-cbody">
            <div className="nm">{c.name}</div>
            <div className={'pc wk-num' + (pct >= 110 ? ' hot' : '')} style={{ color: pctCol(pct) }}>{pct}<small>%</small></div>
            <div className="st"><Hearts n={stocks} /></div>
        </div>
        {c.tag && <div className="tg">{c.tag}</div>}
        {l?.out && <div className="brawl-outst wk-title wk-title--berry">OUT</div>}
    </div>;
}

function Cards() {
    const cards = use((s) => s.cards), solo = use((s) => s.solo), sides = use((s) => s.sides);
    if (solo) return <div className="brawl-cards">{cards.map((c) => <Card key={c.idx} c={c} />)}</div>;
    return <div className="brawl-cards">
        <div className="brawl-side ally"><div className="brawl-sl">{sides[0]}</div>{cards.filter((c) => c.left).map((c) => <Card key={c.idx} c={c} />)}</div>
        <div className="brawl-vs wk-title wk-title--sun">VS</div>
        <div className="brawl-side enemy"><div className="brawl-sl">{sides[1]}</div>{cards.filter((c) => !c.left).map((c) => <Card key={c.idx} c={c} />)}</div>
    </div>;
}

function Tag({ c }: { c: CardView }) {
    const l = use((s) => s.live[c.idx]), watching = use((s) => s.watching), lock = use((s) => s.lock);
    if (c.side === 'me') return null;
    const pct = l?.pct ?? 0, hits = l?.hits ?? 0;
    const cls = watching ? c.side : c.side === 'ally' ? 'ally' : 'enemy';
    return <div className={`brawl-tag ${cls}${lock === c.idx ? ' locked' : ''}`} data-tag={c.idx} style={{ display: 'none' }}>
        <span>{!watching && c.side === 'ally' && <Icon name="shield" tone="flat" />}{c.name}</span>
        <b key={hits} className={'wk-num' + (hits ? ' bump' : '') + (pct >= 110 ? ' hot' : '')} style={{ color: pctCol(pct) }}>{pct}%</b>
    </div>;
}

/** the big word's colour */
const msgTone = (t: string): string => t === 'FIGHT!' || t === 'GAME!' || /^\d$/.test(t) ? 'sun' : t === 'KO!' || t === 'ELIMINATED' ? 'berry' : t === 'GUARD BREAK' ? 'tang' : t === 'WATCHING' ? 'sky' : 'leaf';

function Msg() {
    const m = use((s) => s.msg);
    if (!m) return null;
    const count = /^\d$/.test(m.text);
    return <div key={m.key} className={'brawl-msg' + (count ? ' count' : '')}>
        <div className="brawl-big"><Sparks /><b className={'brawl-bigw wk-title wk-title--' + msgTone(m.text)}>{m.text}</b><Sparks right /></div>
        {m.sub.length > 0 && <small className="wk-plate wk-plate--pill"><Segs s={m.sub} /></small>}
    </div>;
}

function Feed() {
    const f = use((s) => s.feed);
    return <div className="brawl-feed">{f.map((x) => <div key={x.id} className="wk-plate wk-plate--pill"><Segs s={x.segs} /></div>)}</div>;
}

function Left() {
    const low = use((s) => s.enLow), fail = use((s) => s.enFail), useE = use((s) => s.enUse), touch = useTouch();
    return <div className="brawl-left">
        {!touch && <div className="brawl-hint wk-plate">
            <div><K k="WASD" /> move · <K k="Space" /> jump (again in the air) · hold <K k="Shift" /> sprint · <K k="Q" /> dash</div>
            <div><K k="1" />–<K k="4" /> powers · <K k="G" /> ultimate · <K k="R" /> lock on · <K k="Tab" /> next target</div>
            <div>Mouse: <K k="Click" /> punch · hold <K k="Right-click" /> block</div>
            <div>Keyboard: <K k="J" /> punch · hold <K k="K" /> block · <K k="←" /><K k="→" /><K k="↑" /><K k="↓" /> camera</div>
        </div>}
        <div className={'brawl-energy' + (low ? ' low' : '') + (fail ? ' fail' : '') + (useE ? ' use' : '')}>
            <Icon name="bolt" tone={low ? 'berry' : 'sun'} className="brawl-enico" />
            <div className={'brawl-enbar wk-bar wk-bar--lg ' + (low ? 'wk-bar--berry' : 'wk-bar--sky')} data-live="en">
                <i style={{ left: '25%' }} /><i style={{ left: '50%' }} /><i style={{ left: '75%' }} />
                <span className="brawl-ent wk-cap"><b data-live="enN">100</b> / 100</span>
            </div>
        </div>
    </div>;
}

function Abil() {
    const moves = use((s) => s.moves), el = use((s) => s.el), cdn = use((s) => s.cdn), ready = use((s) => s.ultReady), touch = useTouch();
    if (!moves || touch) return null;
    const ult = moves[4];
    return <div className="brawl-abil" style={{ ['--el' as string]: el }}>
        {moves.slice(0, 4).map((m, i) => <div key={i} className={'brawl-abw' + (cdn[i] > 0 ? ' cooling' : '')}>
            <div className="brawl-ab" data-cd={i}>
                <ElIcon raw={m.icon} el={el} className="ic" />
                <div className="cdn wk-cap" data-cdt={i} data-max={m.cd ?? 0}>{cdn[i] > 0 ? cdn[i] + 's' : ''}</div>
                <span className="wk-key">{m.key}</span>
            </div>
            <div className="nm wk-cap">{m.name}</div>
        </div>)}
        {ult && <div className={'brawl-abw ultw' + (ready ? ' ready' : '')}>
            <div className={'brawl-ab ult' + (ready ? ' ready' : '')}><div className="fill" data-live="ult" /><ElIcon raw={ult.icon} el={ready ? 'var(--wk-white)' : el} className="ic" /><span className="wk-key">{ult.key}</span></div>
            <div className="nm wk-cap">{ready ? 'READY!' : ult.name}</div>
        </div>}
    </div>;
}

function Click() {
    const on = use((s) => s.click), watching = use((s) => s.watching);
    if (!on || watching) return null;
    return <div className="brawl-click" onClick={() => brawlActions.lockMouse()}>
        <span className="wk-btn wk-btn--lg wk-btn--sun"><Icon name="mouse" />Click to aim with the mouse</span>
        <small className="wk-plate wk-plate--pill">No mouse? Just play: <K k="J" /> punch · <K k="R" /> lock on · arrow keys turn the camera</small>
    </div>;
}

function Watch() {
    const w = use((s) => s.watch), touch = useTouch();
    if (!w) return null;
    return <div className="brawl-watch wk-plate">
        <div className="brawl-watch-tx">
            <div className="brawl-watch-t"><span className="wk-tag wk-tag--sun"><Icon raw={i_eye} />WATCHING</span> <b className="brawl-watch-g">Wobble Brawl</b> <span className="brawl-who"><Segs s={w.who} /></span>{w.lives !== undefined && w.lives > 0 && <Hearts n={w.lives} max={w.lives} />}</div>
            {!touch && <div className="brawl-watch-k"><K k="←" /><K k="→" /> or <K k="Click" /> switch player · <K k="V" /> <Icon raw={i_cam} tone="flat" /> <b>{w.cam}</b> · drag to look · <K k="Esc" /> menu</div>}
        </div>
        {touch && <div className="brawl-watch-b">
            <button className="brawl-btn wk-btn wk-btn--plate wk-btn--icon" aria-label="Previous fighter" onPointerDown={(e) => { e.stopPropagation(); brawlActions.watchNext(-1); }}><Icon name="caretLeft" /></button>
            <button className="brawl-btn wk-btn wk-btn--sun wk-btn--icon" aria-label="Next fighter" onPointerDown={(e) => { e.stopPropagation(); brawlActions.watchNext(1); }}><Icon name="caretRight" /></button>
            <button className="brawl-btn wk-btn wk-btn--plate wk-btn--icon" aria-label="Camera" onPointerDown={(e) => { e.stopPropagation(); brawlActions.watchCam(); }}><Icon raw={i_cam} /></button>
        </div>}
        <button className="brawl-btn wk-btn wk-btn--berry" onClick={() => brawlActions.leave()}>Leave <Icon name="close" /></button>
    </div>;
}

const Face = ({ r, cls }: { r: ResultRow; cls: string }) => r.thumb ? <img className={cls} src={r.thumb} alt="" /> : <i className={cls + ' is-empty'} />;

/** the top three on glossy blocks: 2nd, 1st, 3rd */
function Podium({ rows }: { rows: ResultRow[] }) {
    if (rows.length < 2) return null;
    const top = [rows[1], rows[0], rows[2]].map((r) => r ? { r, n: rows.indexOf(r) + 1 } : null).filter((x): x is { r: ResultRow; n: number } => !!x);
    return <div className="brawl-podium">
        {top.map(({ r, n }) => <div key={r.idx} className={`brawl-pod brawl-pod${n}` + (r.me ? ' me' : '')} style={{ animationDelay: `${(3 - n) * 90 + 120}ms` }}>
            <div className="brawl-pod-head"><Face r={r} cls="wk-head" />{r.win && <Icon name="crown" tone="sun" className="brawl-crown" />}</div>
            <div className="brawl-pod-nm">{r.name}</div>
            <div className={'brawl-pod-block ' + (r.team === 0 ? 'is-blue' : r.team === 1 ? 'is-red' : 'wk-tone--' + (n === 1 ? 'sun' : n === 2 ? 'sky' : 'tang'))}>
                <b className="wk-num">{n}</b><small><ElIcon raw={r.icon} el={r.el} />{r.champ}</small>
            </div>
        </div>)}
    </div>;
}

function Results() {
    const r = use((s) => s.results), touch = useTouch();
    if (!r) return null;
    const watch = r.cls === 'watch';
    const good = watch || r.title.includes('VICTORY');
    return <div className="brawl-overlay wk-scrim">
        <div className="brawl-res wk-panel wk-drop-in">
            <h2 className={'brawl-sash wk-sash ' + (watch ? 'wk-sash--grape' : good ? 'wk-sash--sun' : 'wk-sash--berry')}>{good && <Icon name="trophy" tone="sun" />}{r.title}</h2>
            <p>{r.sub}</p>
            <Podium rows={r.rows} />
            <div className="brawl-table wk-panel--inset">
                <div className="brawl-row h"><span>#</span><span /><span>Fighter</span><span>Champion</span><span>KOs</span><span>Falls</span><span>Dmg</span></div>
                {r.rows.map((x, i) => (
                    <div key={x.idx} className={'brawl-row' + (x.me ? ' me' : '') + (watch && x.win ? ' win' : '') + (x.team === null ? '' : ' t' + x.team)}>
                        <b className={'brawl-n brawl-n' + Math.min(i + 1, 4)}>{i + 1}</b><Face r={x} cls="wk-head wk-head--sm" />
                        <span className="brawl-rn">{x.name}{watch && x.human && <Icon name="globe" tone="sky" className="brawl-human" />}</span>
                        <span className="brawl-rc"><ElIcon raw={x.icon} el={x.el} />{x.champ}</span><span>{x.kos}</span><span>{x.falls}</span><span>{x.dmg}%</span>
                    </div>
                ))}
            </div>
            <div className="brawl-foot">
                {r.alt && <button className="brawl-btn wk-btn wk-btn--lg wk-btn--paper" onClick={() => brawlActions.alt()}><Icon name={btnIcon(r.alt)} tone="sky" />{r.alt}{!touch && <span className="wk-btn__key">Esc</span>}</button>}
                <button className="brawl-btn solid wk-btn wk-btn--lg wk-btn--sun" onClick={() => brawlActions.main()}><Icon name={btnIcon(r.main)} />{r.main}{r.left !== null && r.left > 0 ? ` (${r.left})` : ''}</button>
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
            const L = brawlLive;
            el.querySelectorAll<HTMLElement>('[data-tag]').forEach((t) => {
                const p = L.tags[Number(t.dataset.tag)];
                if (!p || !p.show) { if (t.style.display !== 'none') t.style.display = 'none'; return; }
                t.style.display = ''; t.style.left = p.x + 'px'; t.style.top = p.y + 'px'; t.style.setProperty('--s', p.s.toFixed(2));
            });
            const lk = el.querySelector<HTMLElement>('.brawl-lockr');
            if (lk) { lk.style.display = L.lockAt.show ? 'block' : 'none'; if (L.lockAt.show) { lk.style.left = L.lockAt.x + 'px'; lk.style.top = L.lockAt.y + 'px'; } }
            const en = el.querySelector<HTMLElement>('[data-live="en"]'); if (en) en.style.setProperty('--v', (L.en / 100).toFixed(3));
            const enN = el.querySelector<HTMLElement>('[data-live="enN"]'); if (enN) { const v = String(Math.floor(L.en)); if (enN.textContent !== v) enN.textContent = v; }
            el.querySelectorAll<HTMLElement>('[data-cd]').forEach((c) => c.style.setProperty('--p', ((L.cd[Number(c.dataset.cd)] ?? 0) * 100).toFixed(1) + '%'));
            // seconds left with one decimal, like 4.2s
            el.querySelectorAll<HTMLElement>('[data-cdt]').forEach((c) => {
                const f = L.cd[Number(c.dataset.cdt)] ?? 0, max = Number(c.dataset.max) || 0;
                const v = f > 0 && max > 0 ? (f * max).toFixed(1) + 's' : '';
                if (c.textContent !== v && max > 0) c.textContent = v;
            });
            const u = el.querySelector<HTMLElement>('[data-live="ult"]'); if (u) u.style.height = L.ult + '%';
            const d = el.querySelector<HTMLElement>('.brawl-dmg'); if (d) d.style.opacity = String(L.dmg);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [root]);
}

export function Hud() {
    const open = use((s) => s.open), top = use((s) => s.top), watching = use((s) => s.watching), cards = use((s) => s.cards), dead = use((s) => s.dead), touch = useTouch();
    const root = useRef<HTMLDivElement>(null);
    useLive(root);
    if (!open) return null;
    return <div ref={root} className={'brawl-hud' + (watching ? ' watching' : '') + (touch ? ' touch' : '')}>
        <div className="brawl-dmg" />
        <div className="brawl-tags">{cards.map((c) => <Tag key={c.idx} c={c} />)}</div>
        {!watching && !dead && <div className="brawl-cross" />}
        <div className="brawl-topbar">
            <Cards />
            <div className="brawl-top wk-plate wk-plate--pill">{watching && <Icon raw={i_eye} tone="sun" />}{top}</div>
        </div>
        <Feed />
        <Msg />
        {!watching && <div className="brawl-lockr" />}
        {!watching && <Left />}
        {!watching && <Abil />}
        <Click />
        <Watch />
        <Results />
    </div>;
}
