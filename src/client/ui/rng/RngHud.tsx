// Wobble RNG on the HUD: the roll bar (the reel, Roll, Auto, Quick, the luck and the weather, and the way into the
// aura storage, potions, charms and the index), a rare roll's moment across the screen, and a banner when anyone in
// town rolls something legendary or rarer. The rolling itself is in state/rng.ts; the server decides every roll.

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { AURA, AURAS, oddsText, shortOdds, tierRank, type Aura } from '../../../shared/rng/auras';
import { BIOMES } from '../../../shared/rng/biomes';
import { boostsOf } from '../../../shared/rng/boosts';
import type { RollResult } from '../../../shared/rng/roll';
import { SHOP } from '../../../shared/shop';
import { useApp } from '../app';
import { Button } from '../kit/Button';
import { cx } from '../kit/cx';
import { bonusIn, closeRng, myLuck, myRollMs, openRng, rngStore, rollNow, serverNow, setAuto, type Reel } from '../../state/rng';
import { trialStore } from '../../town/trial/store';
import { AuraName, auraVars, fmtLeft, fmtLuck } from './names';
import { quipOf } from './quips';
import { RngCut } from './RngCut';
import { reelTicker, rollPress, uiTap, uiToggle } from './sfx';
import type { Sound } from '../../engine/sound';
import './rng.css';

const hash = (seed: number): number => Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
const COMMONS = AURAS.filter((a) => a.n < 300);
/** a cheap weighted pick for the reel: mostly common names, now and then a rarer one to tease (only ones you've found:
 * the Index keeps the rest a secret, so the reel does too) */
function teaser(seed: number, found: Record<string, number | undefined>): Aura {
    const x = hash(seed);
    const rarer = x < 0.82 ? null : AURAS.filter((a) => a.n >= 300 && (x < 0.97 ? a.n < 50_000 : true) && found[a.id] !== undefined);
    const pool = rarer?.length ? rarer : COMMONS;
    return pool[Math.floor((x * 997) % pool.length)]!;
}

/** the reel: names flicking past, slowing, then landing (now and then a near miss: something big flashes past just
 * before it settles on a common one) */
function ReelView({ reel, last, found, sound }: { reel: Reel | null; last: RollResult | null; found: Record<string, number | undefined>; sound: Sound }) {
    const [, force] = useState(0);
    useEffect(() => {
        if (!reel) return;
        let raf = 0;
        const sfx = reelTicker(sound, reel);
        const go = () => { force((n) => n + 1); sfx(); raf = requestAnimationFrame(go); };
        raf = requestAnimationFrame(go);
        return () => cancelAnimationFrame(raf);
    }, [reel, sound]);
    const la = last ? AURA.get(last.a) : undefined;
    if (!reel) {
        return (
            <>
                <div className={cx('rng-reel', la && `is-${la.tier}`)} key={'i' + (last?.k ?? 0)}>
                    {la ? <><AuraName a={la} /><span className="rng-reel__odds">{oddsText(la.n)}</span></> : <span className="rng-reel__idle">Press Roll</span>}
                </div>
                {last && la && <div className="rng-dock__quip" key={last.k}>{quipOf(last, la.tier).line}</div>}
            </>
        );
    }
    const a = AURA.get(reel.r.a)!;
    const p = Math.min(1, (Date.now() - reel.t0) / reel.dur);
    // flicks slow down as it goes: the step index grows like sqrt of time
    const step = Math.floor(Math.sqrt(p) * 16);
    const landed = p >= 0.92 || reel.dur < 300;
    // a near miss on about one common roll in five
    const nearMiss = !landed && step === 14 && tierRank(a.tier) < tierRank('rare') && hash(reel.t0 * 0.37) < 0.2;
    const tease = nearMiss ? AURAS.filter((x) => x.n >= 1000 && found[x.id] !== undefined) : [];
    const shown = landed ? a : nearMiss && tease.length ? tease[Math.floor(hash(reel.t0) * tease.length)]! : teaser(reel.t0 + step, found);
    return (
        <>
            <div className={cx('rng-reel', 'is-spinning', landed && 'is-landed', landed && `is-${a.tier}`)} key={landed ? 'l' : step}>
                {nearMiss && !tease.length ? <span className="rng-name rng-name--secret">???</span> : <AuraName a={shown} />}
                <span className="rng-reel__odds">{landed ? oddsText(a.n) : nearMiss && !tease.length ? '1 in ?' : shortOdds(shown.n)}</span>
            </div>
            <div className="rng-dock__quip is-wait" aria-hidden="true">…</div>
        </>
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
        const off = app.engine.input.onPress('rngRoll', () => { const ph = trialStore.getState().phase; if (ph !== 'idle' && ph !== 'near') return; const st = rngStore.getState(); if (st.tok + 0.15 >= 1 && !st.pending) rollPress(app.engine.sound); rollNow(); });
        const unbind = app.engine.input.pushBindings({ rngRoll: ['KeyR'] });
        return () => { off(); unbind(); };
    }, [dock, app]);
    if (!dock) return null;
    const now = serverNow();
    const s = view?.s;
    const luck = myLuck(view, biome?.b, now);
    const cheat = view?.cheat;
    const speed = s ? boostsOf(s.fx, s.ch, now).speed : 1;
    const ready = tok + 0.15 >= 1 && !pending;
    const frac = Math.min(1, tok % 1 || (tok >= 1 ? 1 : 0));
    const bonus = s ? bonusIn(s.rolls) : 10;
    const B = biome ? BIOMES[biome.b] : null;
    const star = (s?.fx.star ?? 0) > 0;
    return (
        <div className="wk rng-dock" role="region" aria-label="Wobble RNG">
            <div className="rng-dock__top">
                {B && <span className="rng-chip" style={{ '--c': B.col } as CSSProperties} title={B.line}>{B.name}{biome!.b !== 'calm' && <small>{fmtLeft(biome!.until - now)}</small>}</span>}
                <span className="rng-chip" title="Your luck now (potions, charms and the weather)">Luck {fmtLuck(luck)}{star && <b className="rng-star" title="A Starburst is waiting on your next roll">★</b>}</span>
                {speed > 1.001 && <span className="rng-chip" title="Your roll speed">Speed ×{Math.round(speed * 100) / 100}</span>}
                {cheat && <span className="rng-chip" style={{ '--c': '#ffc233' } as CSSProperties} title="Admin cheats are on (Powers tab)">Admin{cheat.fast ? ' · fast' : ''}{cheat.rig ? ' · rigged' : ''}</span>}
                <span className={cx('rng-chip', bonus === 1 && 'is-hot')} title="Every 7th roll has ×1.7 luck">{bonus === 1 ? 'Bonus roll!' : `Bonus in ${bonus}`}</span>
                <Button size="sm" square tone="plate" aria-label="Close Wobble RNG" title="Close" onClick={closeRng} className="rng-dock__x">×</Button>
            </div>
            <ReelView reel={reel} last={last} found={s?.a ?? {}} sound={app.engine.sound} />
            <div className="rng-dock__row">
                <button type="button" className={cx('rng-roll', ready && 'is-ready')} style={{ '--p': frac } as CSSProperties} onClick={() => { rollPress(app.engine.sound); rollNow(); }} disabled={!ready} aria-label="Roll (R)">
                    <span className="rng-roll__ring" aria-hidden="true" />
                    <span className="rng-roll__label">Roll</span>
                    <span className="rng-roll__key wt-keyhint" aria-hidden="true">R</span>
                </button>
                <div className="rng-dock__toggles">
                    <Button size="sm" tone={auto ? 'leaf' : 'plate'} on={auto} onClick={() => { uiToggle(app.engine.sound, !auto); setAuto(!auto); }} title="Roll by itself (stops a while after you go away)">Auto</Button>
                    <Button size="sm" tone={quick ? 'sky' : 'plate'} on={quick} onClick={() => { uiToggle(app.engine.sound, !quick); rngStore.setState({ quick: !quick }); }} title="Skip the reel for anything below Rare">Quick</Button>
                </div>
            </div>
            <div className="rng-dock__row rng-dock__menu">
                <Button size="sm" tone="grape" onClick={() => { uiTap(app.engine.sound); openRng('auras'); }}>Auras</Button>
                <Button size="sm" tone="sun" onClick={() => { uiTap(app.engine.sound); openRng('potions'); }} badge={s ? Object.values(s.p).reduce((a, n) => a + (n ?? 0), 0) || null : null}>Potions</Button>
                <Button size="sm" tone="sky" onClick={() => { uiTap(app.engine.sound); openRng('charms'); }}>Charms</Button>
                <Button size="sm" tone="paper" onClick={() => { uiTap(app.engine.sound); openRng('index'); }}>Index</Button>
            </div>
            <div className="rng-dock__foot">{s ? `${s.rolls.toLocaleString('en-US')} rolls · ${(myRollMs() / 1000).toFixed(1)} s each` : 'Connecting…'}{view?.guest && ' · guest: rolls aren\'t kept'}</div>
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
