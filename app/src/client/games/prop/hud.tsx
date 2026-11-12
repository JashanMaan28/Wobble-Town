// The Prop Hunt HUD on the Wobble kit (art/refs/ui-hud.png): a score pill at the top centre (the round, the phase
// clock in a cream middle with the phase tag under it, hiders left), your role as a glossy badge with what you are
// beside it, health and score bottom left (a sticker icon on a glossy bar, big outlined numbers), the hint bottom
// centre, the crosshair, hit marker and "Become ..." in the middle, huge outlined banners with spark marks, the
// feed top right, the blind screen for seekers while the hiders hide, name tags over fellow hiders, the aim-lock box
// and taunt markers, the scoreboard (Tab) and the results as cream panels with a sash. Icons are the kit's, never emoji.
// Reads propHud; the bits that move every frame come from propLive in one animation-frame loop.

import { useEffect, useRef, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { svgIcon } from '../../icons';
import { Icon } from '../../icons/Icon';
import { PI } from './icons';
import { propActions, propHud, propLive, type PropHud, type Seg } from './store';
import './hud.css';

const use = <T,>(f: (s: PropHud) => T): T => useStore(propHud, f);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function Segs({ s }: { s: Seg[] }) {
    return <>{s.map((x, i) => {
        if (x.k) return <kbd key={i} className="wk-key wk-key--sm">{x.t}</kbd>;
        const ic = x.ic ? <Icon raw={x.ic} className="prop-sico" /> : null;
        return x.b ? <b key={i}>{ic}{x.t}</b> : x.c ? <i key={i} style={{ color: x.c }}>{ic}{x.t}</i> : <span key={i}>{ic}{x.t}</span>;
    })}</>;
}
const text = (s: Seg[]) => s.map((x) => x.t).join('');

/** the spark marks either side of big lettering */
function Spark({ r }: { r?: boolean }) {
    const d = 'M30 24 L10 9 M33 34 L6 34 M30 44 L10 59';
    return <svg className={'prop-spark' + (r ? ' r' : '')} viewBox="0 0 40 68" aria-hidden="true" focusable="false"><path className="o" d={d} /><path className="f" d={d} /></svg>;
}

/** a banner's colour, from what it says */
function tone(big: string): string {
    if (/FOUND!|DIZZY/.test(big)) return 'berry';
    if (/HIDERS WIN|YOU HIDE|HERE THEY COME|HIDE!/.test(big)) return 'leaf';
    if (/SEEKERS WIN|YOU SEEK|GO!|HUNT IS ON|FOUND ONE/.test(big)) return 'tang';
    if (/WATCHING|SPECTATING/.test(big)) return 'grape';
    return 'white';
}

function Top() {
    const round = use((s) => s.round), phase = use((s) => s.phase), time = use((s) => s.time), hiding = use((s) => s.hiding);
    const name = phase === 'hide' ? 'HIDING' : phase === 'hunt' ? 'HUNT' : phase === 'post' ? 'ROUND OVER' : phase === 'over' ? 'GAME OVER' : 'GET READY';
    const [left, total] = hiding.split(' ')[0]!.split('/');
    return <div className="prop-top">
        <div className="prop-round"><span>{round.replace(/^ROUND /, '')}</span><small>ROUND</small></div>
        <div className={`prop-time ${phase}`}><Icon raw={PI.timer} tone="ink" />{time ? <b>{time}</b> : <b className="none">–</b>}<span className="prop-phase">{name}</span></div>
        <div className="prop-hiding" title={hiding}><Icon raw={PI.hider} /><span className="wk-num">{left}</span><small>/{total}</small></div>
    </div>;
}

function Role() {
    const role = use((s) => s.role), text = use((s) => s.roleText), as = use((s) => s.as), warn = use((s) => s.asWarn), dizzy = use((s) => s.dizzy);
    if (!role) return null;
    const ic = role === 'hider' ? PI.hider : role === 'seeker' ? PI.seeker : text === 'WATCHING' ? PI.watch : PI.spec;
    return <div className="prop-role">
        <span key={role} className={`prop-badge ${role}`}><Icon raw={ic} />{text}</span>
        {as.length > 0 && <span className={'prop-as' + (warn ? ' warn' : '')}><Segs s={as} /></span>}
        {dizzy && <span className="prop-as warn"><Icon raw={PI.dizzy} className="prop-sico" />dizzy</span>}
    </div>;
}

function Left() {
    const role = use((s) => s.role), hp = use((s) => s.hp), max = use((s) => s.hpMax), heart = use((s) => s.heart), score = use((s) => s.score);
    if (!role) return null;
    const k = Math.max(0, Math.min(1, hp / max));
    return <div className={'prop-left wk-plate' + (k < 0.3 ? ' low' : '')}>
        <div className="prop-sc"><span className="wk-label">Score</span><b><Icon raw={PI.star} tone="sun" /><span className="wk-num wk-num--sun">{score}</span></b></div>
        <div className="prop-meter">
            <Icon raw={heart ? PI.heart : PI.box} tone={heart ? 'berry' : 'tang'} className="prop-mico" />
            <div className={'wk-bar wk-bar--lg prop-hpbar' + (k < 0.3 ? ' wk-bar--berry' : heart ? '' : ' wk-bar--tang')} style={{ ['--v' as string]: k } as CSSProperties} />
            <b className="prop-hpn wk-num">{hp}<small> / {max}</small></b>
        </div>
    </div>;
}

function Hint() {
    const hint = use((s) => s.hint), auto = use((s) => s.auto);
    if (!hint.length) return null;
    return <div className="prop-hint">
        <div className="prop-hintt"><Segs s={hint} /></div>
        {auto !== null && <div className={'prop-auto' + (auto <= 5 ? ' warn' : '')}><Icon raw={PI.sound} className="prop-sico" />Auto taunt in <b>{auto}s</b> · taunt yourself for +3</div>}
    </div>;
}

function Middle() {
    const cross = use((s) => s.cross), aim = use((s) => s.aim);
    return <>
        {cross && <div className={'prop-cross ' + cross} />}
        <div className="prop-hit" data-live="hit" />
        {aim.length > 0 && <div className="prop-aim"><Segs s={aim} /></div>}
    </>;
}

function Msg() {
    const m = use((s) => s.msg);
    if (!m) return null;
    const t = text(m.big);
    return <div key={m.key} className={'prop-msg ' + tone(t)}>
        {t && <div className={'prop-msg-b' + (t.length > 18 ? ' long' : '')}><Spark /><b className="wk-num"><Segs s={m.big} /></b><Spark r /></div>}
        {m.small.length > 0 && <div className="prop-msg-s"><Segs s={m.small} /></div>}
    </div>;
}

function Feed() {
    const f = use((s) => s.feed);
    return <div className="prop-feed">{f.map((x) => <div key={x.id}><Segs s={x.segs} /></div>)}</div>;
}

function Floats() {
    const f = use((s) => s.floats);
    return <>{f.map((x) => <div key={x.id} className="prop-float wk-num" style={{ color: x.color }}>{x.ic && <Icon raw={x.ic} />}{x.text}</div>)}</>;
}

function Blind() {
    const n = use((s) => s.blind);
    if (n === null) return null;
    return <div className="prop-blind">
        <div className="prop-blind-t"><Spark /><b className="wk-num wk-num--tang">YOU'RE A SEEKER</b><Spark r /></div>
        <div key={n} className="prop-blind-n wk-num">{n}</div>
        <div className="prop-blind-card wk-panel">
            <div className="wk-sash wk-sash--tang"><Icon raw={PI.hide} />No peeking!</div>
            <div className="prop-blind-s">The hiders are turning into props. The staff room opens when the timer runs out.</div>
            <div className="prop-blind-tip"><b>Tip:</b> props that move, sit in odd places, or don't match their neighbours are suspicious. Hitting a real prop costs you health.</div>
        </div>
    </div>;
}

/** the role column of the scoreboard: a small tag with the role's icon */
function RoleTag({ role }: { role: string }) {
    const ic = role === 'watching' ? PI.spec : role === 'hiding' || role === '?' ? PI.hider : role === 'left' ? PI.leave : PI.seeker;
    const t = role === 'watching' ? 'grape' : role === 'hiding' || role === '?' ? 'leaf' : role === 'left' ? '' : 'tang';
    return <span className={'wk-tag' + (t ? ' wk-tag--' + t : '')}><Icon raw={ic} />{role}</span>;
}

function Board() {
    const rows = use((s) => s.board);
    if (!rows) return null;
    return <div className="prop-board wk-panel">
        <div className="wk-sash wk-sash--sky">Scores</div>
        <div className="prop-bbody">
            <div className="prop-brow h"><span /><span>Player</span><span>Role</span><span>Found</span><span>Score</span></div>
            {rows.map((r) => <div key={r.i} className={'prop-brow' + (r.me ? ' me' : '') + (r.gone ? ' gone' : '')}>
                {r.img ? <img src={r.img} alt="" /> : <i />}<span className="nm">{r.name}</span><span><RoleTag role={r.role} /></span><span>{r.finds}</span><b>{r.score}</b>
            </div>)}
        </div>
    </div>;
}

function Click() {
    const on = use((s) => s.click);
    if (!on) return null;
    return <div className="prop-click" onClick={() => propActions.lockMouse()}>
        <span className="wk-btn wk-btn--sun wk-btn--lg"><Icon raw={PI.click} />Click to look around</span>
        <small><kbd className="wk-key wk-key--sm">Esc</kbd> menu · <kbd className="wk-key wk-key--sm">Tab</kbd> scores</small>
    </div>;
}

function Watch() {
    const w = use((s) => s.watching), touch = use((s) => s.touch);
    if (!w) return null;
    return <div className="prop-watch">
        {touch && <>
            <button className="prop-btn wk-btn wk-btn--plate wk-btn--icon" aria-label="Previous player" onPointerDown={(e) => { e.stopPropagation(); propActions.watchNext(-1); }}><Icon raw={PI.prev} /></button>
            <button className="prop-btn wk-btn wk-btn--plate wk-btn--icon" aria-label="Next player" onPointerDown={(e) => { e.stopPropagation(); propActions.watchNext(1); }}><Icon raw={PI.next} /></button>
        </>}
        <button className="prop-btn wk-btn wk-btn--berry" onClick={() => propActions.leave()}><Icon raw={PI.leave} />Stop watching</button>
    </div>;
}

function Results() {
    const r = use((s) => s.results);
    if (!r) return null;
    const won = r.title.includes('YOU WIN');
    return <div className="prop-overlay">
        <div className="prop-res">
            <h2 className="prop-restitle"><Spark /><b className={'wk-num ' + (won ? 'wk-num--sun' : '')}>{r.title}</b><Spark r /></h2>
            <div className="prop-respanel wk-panel">
                <div className={'wk-sash ' + (won ? 'wk-sash--leaf' : 'wk-sash--sky')}><Icon raw={PI.trophy} />Results</div>
                <p>{r.sub}</p>
                <div className="prop-table">
                    <div className="prop-row h"><span>#</span><span /><span>Player</span><span>Found</span><span>Survived</span><span>Taunts</span><span>Score</span></div>
                    {r.rows.map((x, k) => <div key={x.i} className={'prop-row' + (x.me ? ' me' : '') + (x.gone ? ' gone' : '')}>
                        <b className={'prop-rank r' + (k + 1)}>{k + 1}</b>{x.img ? <img src={x.img} alt="" /> : <i />}<span>{x.name}{x.gone && <em> (left)</em>}</span><span>{x.finds}</span><span>{x.surv}</span><span>{x.taunts}</span><b>{x.score}</b>
                    </div>)}
                </div>
                <div className="prop-foot">
                    {r.alt && <button className="prop-btn wk-btn wk-btn--paper wk-btn--lg" onClick={() => propActions.alt()}><Icon raw={PI.leave} tone="ink" />{r.alt}</button>}
                    <button className="prop-btn solid wk-btn wk-btn--sun wk-btn--lg" onClick={() => propActions.main()}>{r.main}{r.left !== null ? <span className="prop-left-n">{r.left}</span> : null} <kbd className="wk-key wk-key--sm">Enter</kbd></button>
                </div>
            </div>
        </div>
    </div>;
}

const TAG_HIDER = svgIcon(PI.hider), TAG_SEEKER = svgIcon(PI.seeker), MARK = svgIcon(PI.sound);

/** the parts that move every frame: tags, the lock box, taunt markers, hit and hurt flashes */
function Live() {
    const tags = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let raf = 0, key = '', hitV = '', dmgV = '';
        const loop = () => {
            raf = requestAnimationFrame(loop);
            const L = propLive;
            let h = '';
            for (const t of L.tags) h += `<div class="prop-tag${t.cls}" style="left:${t.x.toFixed(0)}px;top:${t.y.toFixed(0)}px">${t.cls.includes('sk') ? TAG_SEEKER : TAG_HIDER}${esc(t.text)}</div>`;
            if (L.lock) h += `<div class="prop-lock" style="left:${L.lock.x.toFixed(0)}px;top:${L.lock.y.toFixed(0)}px;width:${L.lock.size.toFixed(0)}px;height:${L.lock.size.toFixed(0)}px"><small>LOCKED</small></div>`;
            for (const m of L.marks) h += `<div class="prop-mark${m.edge ? ' edge' : ''}" style="left:${m.x.toFixed(0)}px;top:${m.y.toFixed(0)}px;opacity:${m.o.toFixed(2)}"><span>${MARK}</span><small>${esc(m.text)}${m.auto ? ' <i>auto</i>' : ''}</small></div>`;
            if (h !== key && tags.current) { key = h; tags.current.innerHTML = h; }
            const r = root.current; if (!r) return;
            const hv = String(L.hit), dv = L.dmg.toFixed(2);
            if (hv !== hitV) { const hit = r.querySelector<HTMLElement>('[data-live="hit"]'); if (hit) { hit.style.opacity = hv; hitV = hv; } }
            if (dv !== dmgV) { const dmg = r.querySelector<HTMLElement>('[data-live="dmg"]'); if (dmg) { dmg.style.opacity = dv; dmgV = dv; } }
        };
        loop();
        return () => cancelAnimationFrame(raf);
    }, []);
    return <div ref={root} className="prop-live">
        <div className="prop-dmg" data-live="dmg" />
        <div className="prop-tags" ref={tags} />
        <Middle />
    </div>;
}

export function Hud() {
    const on = use((s) => s.on), touch = use((s) => s.touch), watching = use((s) => s.watching), res = use((s) => !!s.results);
    if (!on) return null;
    return <div className={'prop-hud' + (touch ? ' touch' : '') + (watching ? ' watching' : '') + (res ? ' res' : '')}>
        <Live />
        <Top />
        <Role />
        <Feed />
        <Msg />
        <Floats />
        <Left />
        <Hint />
        <Board />
        <Blind />
        <Click />
        <Watch />
        <Results />
    </div>;
}
