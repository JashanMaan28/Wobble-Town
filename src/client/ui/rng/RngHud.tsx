// Wobble RNG on the HUD: the roll bar (the reel, Roll, Auto, Quick, the luck and the weather, and the way into the
// aura storage, potions, charms and the index), a rare roll's moment across the screen, and a banner when anyone in
// town rolls something legendary or rarer. The rolling itself is in state/rng.ts; the server decides every roll.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { AURA, AURAS, TIERS, oddsText, shortOdds, tierRank, type Aura } from '../../../shared/rng/auras';
import { BIOMES } from '../../../shared/rng/biomes';
import { boostsOf } from '../../../shared/rng/boosts';
import { luckNow } from '../../../shared/rng/roll';
import { SHOP } from '../../../shared/shop';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { cx } from '../kit/cx';
import { bonusIn, closeRng, myRollMs, openRng, rngStore, rollNow, serverNow, setAuto, type Reel } from '../../state/rng';
import { trialStore } from '../../town/trial/store';
import './rng.css';

/** an aura's name in its colours (rainbow ones cycle) */
export function AuraName({ a, big, className }: { a: Aura; big?: boolean; className?: string }) {
    return <span className={cx('rng-name', big && 'rng-name--big', a.rainbow && 'is-rainbow', className)} style={auraVars(a)}>{a.name}</span>;
}

/** the CSS colours for an aura: the brighter of its two for text on the dark HUD */
export function auraVars(a: Aura): CSSProperties {
    const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255); };
    const c = lum(a.col) >= 70 ? a.col : a.col2;
    return { '--c': c, '--c2': a.col2, '--t': TIERS[a.tier].col } as CSSProperties;
}

export const fmtLuck = (l: number): string => `×${l >= 100 ? Math.round(l).toLocaleString('en-US') : (Math.round(l * 100) / 100).toString()}`;
export const fmtLeft = (ms: number): string => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** a cheap weighted pick for the reel: mostly common names, now and then a rare one to tease */
function teaser(seed: number): Aura {
    const x = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
    const pool = x < 0.82 ? AURAS.filter((a) => a.n < 300) : x < 0.97 ? AURAS.filter((a) => a.n >= 300 && a.n < 50_000) : AURAS.filter((a) => a.n >= 50_000);
    return pool[Math.floor((x * 997) % pool.length)]!;
}

/** the reel: names flicking past, slowing, then landing (with a near miss just before a common one sometimes) */
function ReelView({ reel, last }: { reel: Reel | null; last: Aura | null }) {
    const [, force] = useState(0);
    useEffect(() => {
        if (!reel) return;
        let raf = 0;
        const go = () => { force((n) => n + 1); raf = requestAnimationFrame(go); };
        raf = requestAnimationFrame(go);
        return () => cancelAnimationFrame(raf);
    }, [reel]);
    if (!reel) {
        return (
            <div className="rng-reel">
                {last ? <><AuraName a={last} /><span className="rng-reel__odds">{oddsText(last.n)}</span></> : <span className="rng-reel__idle">Press Roll</span>}
            </div>
        );
    }
    const a = AURA.get(reel.r.a)!;
    const p = Math.min(1, (Date.now() - reel.t0) / reel.dur);
    // flicks slow down as it goes: the step index grows like sqrt of time
    const step = Math.floor(Math.sqrt(p) * 16);
    const landed = p >= 0.92 || reel.dur < 300;
    const nearMiss = !landed && step === 14 && tierRank(a.tier) < tierRank('rare');
    const shown = landed ? a : nearMiss ? AURAS.find((x) => x.id === 'stardust')! : teaser(reel.t0 + step);
    return (
        <div className={cx('rng-reel', 'is-spinning', landed && 'is-landed')} key={landed ? 'l' : step}>
            <AuraName a={shown} />
            <span className="rng-reel__odds">{landed ? oddsText(a.n) : shortOdds(shown.n)}</span>
        </div>
    );
}

/** the roll bar */
export function RngDock() {
    const app = useApp();
    const dock = useStore(rngStore, (s) => s.dock);
    const view = useStore(rngStore, (s) => s.view);
    const reel = useStore(rngStore, (s) => s.reel);
    const last = useStore(rngStore, (s) => s.last);
    const auto = useStore(rngStore, (s) => s.auto);
    const quick = useStore(rngStore, (s) => s.quick);
    const tok = useStore(rngStore, (s) => s.tok);
    const biome = useStore(rngStore, (s) => s.biome);
    const pending = useStore(rngStore, (s) => s.pending);
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
    // R rolls (when nothing else has the keys)
    useEffect(() => {
        if (!dock) return;
        // (R is also the Festival Dash's retry: not while a race is on)
        const off = app.engine.input.onPress('rngRoll', () => { const ph = trialStore.getState().phase; if (ph === 'idle' || ph === 'near') rollNow(); });
        const unbind = app.engine.input.pushBindings({ rngRoll: ['KeyR'] });
        return () => { off(); unbind(); };
    }, [dock, app]);
    if (!dock) return null;
    const now = serverNow();
    const s = view?.s;
    const luck = s && biome ? luckNow(s, biome.b, now) : 1;
    const speed = s ? boostsOf(s.fx, s.ch, now).speed : 1;
    const ready = tok + 0.15 >= 1 && !pending;
    const frac = Math.min(1, tok % 1 || (tok >= 1 ? 1 : 0));
    const bonus = s ? bonusIn(s.rolls) : 10;
    const B = biome ? BIOMES[biome.b] : null;
    const lastA = last ? AURA.get(last.a) ?? null : null;
    const star = (s?.fx.star ?? 0) > 0;
    return (
        <div className="wk rng-dock" role="region" aria-label="Wobble RNG">
            <div className="rng-dock__top">
                {B && <span className="rng-chip" style={{ '--c': B.col } as CSSProperties} title={B.line}>{B.name}{biome!.b !== 'calm' && <small>{fmtLeft(biome!.until - now)}</small>}</span>}
                <span className="rng-chip" title="Your luck now (potions, charms and the weather)">Luck {fmtLuck(luck)}{star && <b className="rng-star" title="A Starburst is waiting on your next roll">★</b>}</span>
                {speed > 1.001 && <span className="rng-chip" title="Your roll speed">Speed ×{Math.round(speed * 100) / 100}</span>}
                <span className={cx('rng-chip', bonus === 1 && 'is-hot')} title="Every 10th roll has double luck">{bonus === 1 ? 'Bonus roll!' : `Bonus in ${bonus}`}</span>
                <Button size="sm" square tone="plate" aria-label="Close Wobble RNG" title="Close" onClick={closeRng} className="rng-dock__x">×</Button>
            </div>
            <ReelView reel={reel} last={lastA} />
            <div className="rng-dock__row">
                <button type="button" className={cx('rng-roll', ready && 'is-ready')} style={{ '--p': frac } as CSSProperties} onClick={rollNow} disabled={!ready} aria-label="Roll (R)">
                    <span className="rng-roll__ring" aria-hidden="true" />
                    <span className="rng-roll__label">Roll</span>
                    <span className="rng-roll__key wt-keyhint" aria-hidden="true">R</span>
                </button>
                <div className="rng-dock__toggles">
                    <Button size="sm" tone={auto ? 'leaf' : 'plate'} on={auto} onClick={() => setAuto(!auto)} title="Roll by itself (stops a while after you go away)">Auto</Button>
                    <Button size="sm" tone={quick ? 'sky' : 'plate'} on={quick} onClick={() => rngStore.setState({ quick: !quick })} title="Skip the reel for anything below Rare">Quick</Button>
                </div>
            </div>
            <div className="rng-dock__row rng-dock__menu">
                <Button size="sm" tone="grape" onClick={() => openRng('auras')}>Auras</Button>
                <Button size="sm" tone="sun" onClick={() => openRng('potions')} badge={s ? Object.values(s.p).reduce((a, n) => a + (n ?? 0), 0) || null : null}>Potions</Button>
                <Button size="sm" tone="sky" onClick={() => openRng('charms')}>Charms</Button>
                <Button size="sm" tone="paper" onClick={() => openRng('index')}>Index</Button>
            </div>
            <div className="rng-dock__foot">{s ? `${s.rolls.toLocaleString('en-US')} rolls · ${(myRollMs() / 1000).toFixed(1)} s each` : 'Connecting…'}{view?.guest && ' · guest: rolls aren\'t kept'}</div>
        </div>
    );
}

/** a rare roll's moment: bigger the rarer it is */
export function RngCut() {
    const app = useApp();
    const cut = useStore(rngStore, (s) => s.cut);
    const played = useRef(0);
    useEffect(() => {
        if (!cut || played.current === cut.t0) return;
        played.current = cut.t0;
        const a = AURA.get(cut.r.a)!, level = TIERS[a.tier].cut, S = app.engine.sound;
        // a little fanfare, rising with the tier
        const notes = [523, 659, 784, 1047, 1319, 1568].slice(0, 2 + level);
        notes.forEach((f, i) => setTimeout(() => S.tone(f, 0.18 + level * 0.03, 'triangle', 0.05 + level * 0.01), i * (120 + level * 30)));
    }, [cut, app]);
    if (!cut) return null;
    const a = AURA.get(cut.r.a)!, t = TIERS[a.tier], level = t.cut;
    const drop = cut.r.drop ? SHOP.get(cut.r.drop) : null;
    return (
        // (keyed by the roll, so a moment right after another starts from the beginning)
        <div key={cut.t0} className={cx('rng-cut', `rng-cut--${level}`, a.tier === 'impossible' && 'rng-cut--impossible')} style={{ ...auraVars(a), '--ms': `${cut.ms}ms` } as CSSProperties} aria-live="polite">
            {level >= 3 && <div className="rng-cut__rays" aria-hidden="true" />}
            {level >= 4 && <div className="rng-cut__stars" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>}
            <div className="rng-cut__card">
                {level >= 2 && <div className="rng-cut__tier">{a.tier === 'impossible' ? 'IMPOSSIBLE' : t.name}{cut.r.first && <span className="rng-cut__new">NEW</span>}</div>}
                <AuraName a={a} big />
                <div className="rng-cut__odds">{oddsText(a.n)}</div>
                {level >= 3 && <div className="rng-cut__line">“{a.line}”</div>}
                <div className="rng-cut__luck">Luck {fmtLuck(cut.r.luck)}{cut.r.bonus && ' · bonus roll'}{cut.r.star && ' · Starburst'}</div>
                {drop && <div className="rng-cut__drop">…and you found <b>{drop.name}</b>!</div>}
            </div>
        </div>
    );
}

/** a banner across the top when anyone rolls legendary or rarer */
export function RngBanner() {
    const banner = useStore(rngStore, (s) => s.banner);
    useEffect(() => {
        if (!banner) return;
        const id = banner.id, t = setTimeout(() => { if (rngStore.getState().banner?.id === id) rngStore.setState({ banner: null }); }, 6500);
        return () => clearTimeout(t);
    }, [banner]);
    const a = useMemo(() => (banner ? AURA.get(banner.a) ?? null : null), [banner]);
    if (!banner || !a) return null;
    return (
        <div className="rng-banner" style={auraVars(a)} key={banner.id}>
            <b>{banner.me ? 'You' : banner.name}</b> rolled <AuraName a={a} /> <span className="rng-banner__odds">{oddsText(a.n)}</span>
            <span className="rng-banner__luck">luck {fmtLuck(banner.luck)}{banner.star && ' ★'}</span>
            {banner.drop && <span className="rng-banner__drop">+ {SHOP.get(banner.drop)?.name}</span>}
        </div>
    );
}

/** everything Wobble RNG puts on the town HUD */
export function RngHud() {
    return (<><RngDock /><RngCut /><RngBanner /></>);
}
