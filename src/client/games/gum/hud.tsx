// The Wobble Gum HUD: coins, the bubble meter, what the next island takes, the sell button at a stand, and the
// shop (flavors hold more, gum blows faster, islands you've reached), pets (levels, enchants bought with gems, fusing up
// to divine) and trading. Built from the Wobble kit; icons, never emoji.

import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { Icon } from '../../icons/Icon';
import i_up from '@phosphor-icons/core/fill/arrow-fat-up-fill.svg?raw';
import i_gum from '@phosphor-icons/core/fill/balloon-fill.svg?raw';
import {
    FLAVORS, GUMS, PATH_HINT, W2, W2_REBIRTHS, W3, W3_REBIRTHS, ZONES, eggPrice, firstOf, lastOf, openWorld, rebirthCoins, rebirthCost, rebirthPuff, rebirthZone, short, worldOf,
    type PathKind, type WorldN,
} from './data';
import i_gem from '@phosphor-icons/core/fill/sketch-logo-fill.svg?raw';
import i_egg from '@phosphor-icons/core/fill/egg-fill.svg?raw';
import i_paw from '@phosphor-icons/core/fill/paw-print-fill.svg?raw';
import i_star from '@phosphor-icons/core/fill/star-four-fill.svg?raw';
import {
    ENCHANTS, ENCHANT_TIERS, EGGS, FUSE, GUM_PASSES, MAX_EQUIPPED, MAX_LEVEL, PETS, RARITY, RARITY_ORDER, ROMAN, SLOT_PRICES, TOP_HATCH, TOP_VARIANT, VARIANTS, chances,
    eggPets, enchantCoinMult, enchantCost, enchantGemBonus, enchantInfo, enchantName, enchantXpMult, fusable, instBubble, instCoins, multText, oneIn, pct, petById, rank, readCode, readEnchant, secretOf, variantName,
    variantOdds, premiumPets, xpToNext, type Pet, type PetInst, type Variant,
} from './pets';
import { eggAnchor, gumActions, gumHud, type GumHud, type PetsTab, type ShopTab } from './store';
import { accountStore } from '../../state/account';
import { eventStore, eventView } from '../../state/events';
import { eventLive, leftText } from '../../../shared/events';
import { PREMIUM_EGGS, premiumLocked, type PremiumEgg } from '../../../shared/premium';
import { theApp } from '../../ui/app';
import './hud.css';

/** 0.04 as 0.04, 13.2 as 13.2, 1500 as 1.5K */
const short1 = (v: number): string => (v >= 1000 ? short(v) : String(Math.round(v * 100) / 100));
const use = <T,>(f: (s: GumHud) => T): T => useStore(gumHud, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);
const hasPass = (passes: string[], id: string): boolean => passes.includes(id);

function Purse() {
    const coins = use((s) => s.coins), gain = use((s) => s.gain), others = use((s) => s.players.length), mult = use((s) => s.boost), puff = use((s) => s.puff), rebirths = use((s) => s.rebirths);
    const gems = use((s) => s.gems), gemGain = use((s) => s.gemGain), gemBoost = use((s) => s.gemBoost);
    return <div className="gum-purse">
        <div className="gum-wallet"><div className="gum-coins wk-plate"><Icon name="coins" tone="sun" /><b className="wk-num">{short(coins)}</b>
            {gain && <span key={gain.id} className="gum-gain">{gain.text}</span>}
        </div>
        <div className="gum-gems wk-plate" title={`Gems: they lie about on every island, and enchant pets${gemBoost ? ` · your pets add +${Math.round(gemBoost * 100)}% to each` : ''}`}>
            <Icon raw={i_gem} /><b className="wk-num">{short(gems)}</b>
            {gemGain && <span key={gemGain.id} className="gum-gain gum-gain--gem">{gemGain.text}</span>}
        </div></div>
        {mult > 1 && <span className="gum-mult wk-tag wk-tag--sun"><Icon name="coins" />{multText(mult)} coins</span>}
        {puff > 1 && <span className="gum-mult wk-tag wk-tag--sky"><Icon raw={i_gum} />{multText(puff)} bubble</span>}
        {rebirths > 0 && <span className="gum-mult wk-tag wk-tag--grape"><Icon name="repeat" />Rebirth {rebirths}</span>}
        {others > 0 && <span className="gum-others wk-tag"><Icon name="people" />{others + 1} here</span>}
    </div>;
}

function Where() {
    const zone = use((s) => s.zone), next = use((s) => s.next), bubble = use((s) => s.bubble), portal = use((s) => s.portal), gust = use((s) => s.gust);
    const Z = ZONES[zone]!, w = worldOf(zone), n = zone - firstOf(w) + 1, of = lastOf(w) - firstOf(w) + 1;
    // "Storm clouds blink out" (World 1's are all plain cloud hops, so it says nothing there)
    const how = next && next.path !== 'clouds' ? PATH_HINT[next.path as PathKind].charAt(0) + PATH_HINT[next.path as PathKind].slice(1).toLowerCase() : '';
    return <div className="gum-where">
        <div className={'gum-zone wk-plate' + (w >= 2 ? ' is-w' + w : '')}><b>{Z.name}</b><span>World {w} · island {n} of {of} · sells ×{short(Z.mult)}</span></div>
        {next && <div className={'gum-next wk-plate' + (bubble >= next.need ? ' is-ready' : '')}>
            <Icon raw={i_up} />
            {bubble >= next.need ? <span>Ready! From the glowing pad up to <b>{next.name}</b></span>
                : <span>Up to <b>{next.name}</b> takes a bubble of <b>{short(next.need)}</b>{!next.fits && <> · buy a bigger flavor</>}</span>}
        </div>}
        {how && <div className="gum-how wk-tag">{how}</div>}
        {portal && <div className={'gum-next wk-plate' + (portal.open ? ' is-ready' : '')}>
            <Icon name="star" />
            {portal.open ? <span>The portal to <b>World {portal.to}</b> is open: walk into it</span> : <span><b>World {portal.to}</b> opens at rebirth {portal.need} · you have {portal.rebirths}</span>}
        </div>}
        {gust !== 0 && <div className="gum-gust wk-tag wk-tag--sky">Gust!</div>}
    </div>;
}

function Meter() {
    const bubble = use((s) => s.bubble), cap = use((s) => s.cap), flavor = use((s) => s.flavor), jump = use((s) => s.jump), touch = useTouch();
    const f = FLAVORS[flavor]!;
    return <div className="gum-meter wk-plate">
        <div className="gum-meter__top"><span className="gum-dot" style={{ background: f.col }} /><b>{f.name}</b><span className="gum-meter__n wk-num">{short(bubble)} / {short(cap)}</span></div>
        <div className="wk-bar wk-bar--lg" style={{ '--v': cap ? bubble / cap : 0, '--fill': f.col, '--fill-d': f.col } as React.CSSProperties} />
        <div className="gum-meter__sub">
            <span><Icon raw={i_up} />Jump {jump} studs</span>
            {!touch && <span>Hold <kbd className="wk-key wk-key--sm">F</kbd> or click to blow</span>}
        </div>
    </div>;
}

/** standing at a premium egg's stand: the way into the shop's Premium tab */
function PremNearBtn({ id, touch }: { id: string; touch: boolean }) {
    const E = PREMIUM_EGGS.find((e) => e.id === id);
    if (!E) return null;
    return <button type="button" className="wk-btn gum-prembtn wk-pulse" style={{ '--egg': E.col, '--egg2': E.col2 } as React.CSSProperties} onClick={() => gumActions.shop('premium')}>
        <Icon raw={i_egg} />{E.name}{!touch && <kbd className="wk-key wk-key--sm">E</kbd>}</button>;
}

function Side() {
    const sell = use((s) => s.sell), bubble = use((s) => s.bubble), elevOn = use((s) => s.elevOn), premNear = use((s) => s.premNear), touch = useTouch();
    return <div className="gum-side">
        {sell && <button type="button" className={'wk-btn wk-btn--sun gum-sell' + (bubble > 0 ? ' wk-pulse' : '')} onClick={() => gumActions.sell()}>
            <Icon name="coins" />{bubble > 0 ? <>Sell for {short(sell.value)}</> : <>Sell stand ×{sell.mult}</>}{!touch && <kbd className="wk-key wk-key--sm">E</kbd>}
        </button>}
        {premNear && <PremNearBtn id={premNear} touch={touch} />}
        <button type="button" className="wk-btn wk-btn--sm gum-shopbtn" onClick={() => gumActions.shop('flavors')}><Icon name="store" />Shop{!touch && <kbd className="wk-key wk-key--sm">B</kbd>}</button>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--grape gum-petbtn" onClick={() => gumActions.pets('pets')}><Icon raw={i_paw} />Pets{!touch && <kbd className="wk-key wk-key--sm">P</kbd>}</button>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--sun" onClick={() => gumActions.shop('passes')}><Icon name="star" />Passes</button>
        <button type="button" className={'wk-btn wk-btn--sm ' + (elevOn ? 'wk-btn--sky' : 'wk-btn--paper')} aria-pressed={elevOn} onClick={() => gumActions.elev()}><Icon raw={i_up} />Height{!touch && <kbd className="wk-key wk-key--sm">L</kbd>}</button>
    </div>;
}

function Msg() {
    const msg = use((s) => s.msg);
    const [show, setShow] = useState(false);
    useEffect(() => { if (!msg) return; setShow(true); const t = setTimeout(() => setShow(false), 3600); return () => clearTimeout(t); }, [msg]);
    if (!msg || !show) return null;
    return <div key={msg.id} className="gum-msg wk-toast">{msg.text}</div>;
}

function Row(p: { col?: string; name: string; sub: string; state: 'own' | 'buy' | 'locked'; price?: number; can?: boolean; label?: string; act?: () => void }) {
    return <div className={'gum-row is-' + p.state}>
        {p.col ? <span className="gum-dot gum-dot--lg" style={{ background: p.col }} /> : <span className="gum-dot gum-dot--lg gum-dot--ico"><Icon raw={i_gum} /></span>}
        <div className="gum-row__txt"><b>{p.name}</b><span>{p.sub}</span></div>
        {p.state === 'own' ? <span className="wk-tag wk-tag--leaf"><Icon name="check" />{p.label ?? 'Owned'}</span>
            : p.state === 'buy' ? <button type="button" className={'wk-btn wk-btn--sm ' + (p.can ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={p.act}><Icon name="coins" />{p.label ?? short(p.price ?? 0)}</button>
                : <span className="gum-lock"><Icon name="lock" />{p.price !== undefined ? short(p.price) : p.label}</span>}
    </div>;
}

/** the Wobble Gum passes, bought with Wobux on your account; they last for good */
function Passes() {
    const owned = use((s) => s.passes), acct = useStore(accountStore, (s) => s.acct);
    const [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null);
    const wobux = acct?.wobux ?? 0;
    const buy = async (id: string): Promise<void> => {
        setBusy(id); setErr(null);
        const e = await theApp().buy(id);
        setBusy(null); if (e) setErr(e);
    };
    return <>
        <div className="gum-pets__bar"><span>Passes are yours for good, on every visit.</span><span className="gum-wobux"><Icon name="coins" tone="grape" /><b>{wobux.toLocaleString('en-US')}</b> Wobux</span></div>
        {!acct && <p className="gum-empty">Passes are bought with Wobux and kept on your account. Make a free account from the menu to get them.</p>}
        {err && <p className="gum-err">{err}</p>}
        {GUM_PASSES.map((P) => {
            const has = hasPass(owned, P.id), price = 1000;
            return <div key={P.id} className={'gum-row gum-pass' + (has ? ' is-own' : '')}>
                <span className="gum-dot gum-dot--lg gum-dot--ico gum-dot--pass"><Icon name={P.icon} /></span>
                <div className="gum-row__txt"><b>{P.name}</b><span>{P.what}</span></div>
                {has ? <span className="wk-tag wk-tag--leaf"><Icon name="check" />Owned</span>
                    : <button type="button" disabled={!acct || !!busy} className={'wk-btn wk-btn--sm ' + (acct && wobux >= price ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => void buy(P.id)}>
                        {busy === P.id ? 'Buying…' : <><Icon name="coins" />{price.toLocaleString('en-US')} Wobux</>}</button>}
            </div>;
        })}
    </>;
}

/** odds as "45%" or, under one percent, "1 in 2,000" */
const oddsText = (p: number): string => p >= 0.01 ? pct(p) : `1 in ${Math.round(1 / p).toLocaleString('en-US')}`;

/** the shop's Premium tab: the premium eggs on sale (shared/premium.ts), each with its pets, its odds, the time left
 *  and its price in Wobux. The server rolls what hatches. */
function Premium() {
    const acct = useStore(accountStore, (s) => s.acct), ev = useStore(eventStore, (s) => s);
    const wait = use((s) => s.premWait);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
    const wobux = acct?.wobux ?? 0, at = now + ev.skew;
    const live = PREMIUM_EGGS.map((E) => ({ E, v: eventView(E.event, ev) })).filter(({ v }) => eventLive(v, at));
    return <>
        <div className="gum-pets__bar"><span>Pets from premium eggs are yours for good, and trade and fuse like any other.</span><span className="gum-wobux"><Icon name="coins" tone="grape" /><b>{wobux.toLocaleString('en-US')}</b> Wobux</span></div>
        {!acct && <p className="gum-empty">Premium eggs are bought with Wobux on your account. Make a free account from the menu to get them.</p>}
        {wait > 0 && <p className="gum-err">{wait} premium pet{wait > 1 ? 's are' : ' is'} waiting for room in your storage. Release some, or buy more room (P).</p>}
        {!ev.ready ? <p className="gum-empty">Checking what's on sale…</p>
            : live.length === 0 ? <p className="gum-empty">No premium eggs are on sale right now. Look out for the next event!</p>
                : live.map(({ E, v }) => <PremiumCard key={E.id} E={E} left={leftText(v!.end - at)} signedIn={!!acct} wobux={wobux} />)}
    </>;
}

function PremiumCard({ E, left, signedIn, wobux }: { E: PremiumEgg; left: string; signedIn: boolean; wobux: number }) {
    const w2 = use((s) => s.w2), top = use((s) => s.top), rebirths = use((s) => s.rebirths), seen = use((s) => s.seen), busy = use((s) => s.premBusy || !!s.hatch);
    const [err, setErr] = useState<string | null>(null);
    const lock = premiumLocked(E, { w2: !!w2, top, rebirths }), pets = premiumPets(E.id);
    const buy = async (n: number): Promise<void> => { setErr(null); const e = await gumActions.buyPremium(E.id, n); if (e) setErr(e); };
    return <div className={'gum-prem' + (lock ? ' is-locked' : '')} style={{ '--egg': E.col, '--egg2': E.col2 } as React.CSSProperties}>
        <div className="gum-prem__head">
            <span className="gum-prem__egg" aria-hidden="true"><i /></span>
            <div className="gum-prem__txt"><b>{E.name}</b><span>World {E.world} · {E.price} Wobux each</span></div>
            <span className="gum-prem__left" title="Time left"><Icon name="timer" />{left}</span>
        </div>
        <div className="gum-prem__pets">{pets.map((p) => {
            const known = seen.includes(p.id), R = RARITY[p.rarity];
            return <div key={p.id} className={'gum-epet' + (p.rarity === 'secret' ? ' is-secret' : '')} style={{ '--rar': R.col } as React.CSSProperties}
                title={`${known ? p.name : '???'} · ${R.name} · ${multText(1 + p.coins)} coins`}>
                <PetFace pet={p} hidden={!known} />
                <span className="gum-epet__p">{oddsText(E.odds[p.rarity as keyof PremiumEgg['odds']])}</span>
            </div>;
        })}</div>
        {err && <p className="gum-err">{err}</p>}
        <div className="gum-prem__foot">
            {lock ? <span className="gum-lock"><Icon name="lock" />{lock}</span>
                : E.counts.map((n) => {
                    const cost = E.price * n, can = signedIn && wobux >= cost;
                    return <button key={n} type="button" disabled={!signedIn || busy} className={'wk-btn wk-btn--sm ' + (can ? 'wk-btn--leaf' : 'wk-btn--paper')} onClick={() => void buy(n)}>
                        {busy ? 'Hatching…' : <>{n === 1 ? 'Hatch' : `×${n}`}<span className="gum-prem__cost"><Icon name="coins" />{cost.toLocaleString('en-US')}</span></>}
                    </button>;
                })}
        </div>
    </div>;
}

/** a list split by world: each world's part only once it's open */
function WorldHead({ w, open }: { w: WorldN; open: boolean }) {
    const need = w === 3 ? W3_REBIRTHS : W2_REBIRTHS, at = ZONES[(w === 3 ? W3 : W2) - 1]!.name;
    return <div className={'gum-whead' + (w >= 2 ? ' is-w' + w : '')}><b>World {w}</b>{!open && <span><Icon name="lock" />Rebirth {need} and the portal on {at}</span>}</div>;
}

function Shop() {
    const tab = use((s) => s.shop), coins = use((s) => s.coins), flavor = use((s) => s.flavor), gum = use((s) => s.gum), top = use((s) => s.top), zone = use((s) => s.zone), rebirths = use((s) => s.rebirths), w2 = use((s) => s.w2), w3 = use((s) => s.w3), puff = use((s) => s.puff);
    if (!tab) return null;
    const tabs: [ShopTab, string][] = [['flavors', 'Flavors'], ['gum', 'Gum'], ['zones', 'Islands'], ['rebirth', 'Rebirth'], ['passes', 'Passes'], ['premium', 'Premium']];
    const ow = openWorld({ w2, w3 }), rz = rebirthZone(rebirths, ow), rc = rebirthCost(rebirths, ow), canRebirth = top >= rz && coins >= rc;
    // the rows of the furthest world open (the flavors and gum of the ones before are behind you by then)
    const first = firstOf(ow), last = lastOf(ow), nextW = ow < 3 ? (ow + 1) as WorldN : null;
    const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i).filter((i) => i >= first && i <= last);
    return <div className="gum-overlay" onClick={(e) => { if (e.target === e.currentTarget) gumActions.shop(null); }}>
        <div className="gum-shop wk-panel wk-pop-in" role="dialog" aria-label="Gum shop">
            <div className="gum-shop__head">
                <b className="gum-shop__title">Shop</b>
                <span className="gum-shop__coins"><Icon name="coins" tone="sun" /><b>{short(coins)}</b></span>
                <button type="button" className="wk-btn wk-btn--berry wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => gumActions.shop(null)}><Icon name="close" /></button>
            </div>
            {/* a fixed grid of equal cells (two rows of three when narrow), so the tabs never run off the panel */}
            <div className="wk-tabs gum-shop__tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k}
                className={'wk-tab' + (tab === k ? ' is-on' : '') + (k === 'premium' ? ' gum-tab--prem' : '')} onClick={() => gumActions.shop(k)}>{label}</button>)}</div>
            <p className="gum-shop__note">{tab === 'flavors' ? 'A flavor is how big your bubble can get. Bigger bubbles sell for more and jump higher.'
                : tab === 'gum' ? 'Better gum adds more to your bubble with every puff. Pets and rebirths multiply it.'
                    : tab === 'zones' ? 'Hop straight to any island you have reached. Higher islands pay more for bubbles.'
                        : tab === 'passes' ? 'Passes make hatching faster, luckier and hands-free.'
                        : tab === 'premium' ? 'Premium eggs are bought with Wobux and on sale for a limited time. Their pets are the best of their world.'
                            : 'A rebirth starts the climb again, stronger. Your pets stay with you.'}</p>
            <div className="gum-list wk-scroll">
                {tab === 'flavors' && <><WorldHead w={ow} open />{range(FLAVORS.length).map((i) => { const f = FLAVORS[i]!; return <Row key={i} col={f.col} name={f.name} sub={`Holds ${short(f.cap)}`} price={f.price}
                    state={i <= flavor ? 'own' : i === flavor + 1 ? 'buy' : 'locked'} label={i === flavor ? 'Using' : undefined} can={coins >= f.price} act={() => gumActions.buyFlavor(i)} />; })}
                    {nextW && <WorldHead w={nextW} open={false} />}</>}
                {tab === 'gum' && <><WorldHead w={ow} open />{range(GUMS.length).map((i) => { const g = GUMS[i]!; return <Row key={i} name={g.name} sub={`+${short(Math.floor(g.power * puff))} a puff`} price={g.price}
                    state={i <= gum ? 'own' : i === gum + 1 ? 'buy' : 'locked'} label={i === gum ? 'Using' : undefined} can={coins >= g.price} act={() => gumActions.buyGum(i)} />; })}
                    {nextW && <WorldHead w={nextW} open={false} />}</>}
                {tab === 'zones' && ([1, 2, 3] as const).map((w) => <div key={w} className="gum-list">
                    <WorldHead w={w} open={w <= ow} />
                    {w <= ow && ZONES.map((z, i) => ({ z, i })).filter(({ i }) => worldOf(i) === w).map(({ z, i }) => {
                        const reached = i <= top || w < ow;
                        return <Row key={i} col={z.top} name={z.name} sub={`Sells ×${short(z.mult)} · ${short(z.y)} studs up`}
                            state={i === zone ? 'own' : reached ? 'buy' : 'locked'} label={i === zone ? 'You are here' : reached ? 'Go' : 'Not reached'} can act={() => gumActions.warp(i)} />;
                    })}
                </div>)}
                {tab === 'passes' && <Passes />}
                {tab === 'premium' && <Premium />}
                {tab === 'rebirth' && <div className="gum-rebirth">
                    <b className="gum-rebirth__n">Rebirth {rebirths + 1}</b>
                    <ul>
                        <li><Icon name="check" tone="leaf" />Coins <b>×{rebirthCoins(rebirths + 1)}</b> for good (now ×{rebirthCoins(rebirths)})</li>
                        <li><Icon name="check" tone="leaf" />Every puff <b>×{rebirthPuff(rebirths + 1)}</b> for good (now ×{rebirthPuff(rebirths)})</li>
                        <li><Icon name="check" tone="leaf" />You keep every pet (their levels and enchants too), your gems, your pet storage{ow > 1 ? ` and World ${ow === 3 ? '2 and 3' : '2'}` : ''}</li>
                        <li><Icon name="warning" tone="tang" />Coins, flavor, gum and islands start over{ow > 1 ? ` from ${ZONES[first]!.name}` : ''}</li>
                        {ow === 1 && rebirths < W2_REBIRTHS && <li><Icon name="star" tone="grape" />Rebirth {W2_REBIRTHS} opens the portal to World 2</li>}
                        {ow === 2 && rebirths < W3_REBIRTHS && <li><Icon name="star" tone="grape" />Rebirth {W3_REBIRTHS} opens the portal to World 3</li>}
                    </ul>
                    <p className={top >= rz ? 'is-ok' : ''}>{top >= rz ? 'Reached' : 'Reach'} <b>{ZONES[rz]!.name}</b> (world {worldOf(rz)}, island {rz - firstOf(worldOf(rz)) + 1})</p>
                    <p className={coins >= rc ? 'is-ok' : ''}>Costs <b>{short(rc)}</b> coins</p>
                    <button type="button" className={'wk-btn wk-btn--lg ' + (canRebirth ? 'wk-btn--grape wk-pulse' : 'wk-btn--paper')} onClick={() => gumActions.rebirth()}><Icon name="repeat" />Rebirth</button>
                </div>}
            </div>
        </div>
    </div>;
}

/** a variant's class on cards, faces and the hatch caption */
const VCLS = ['', ' is-shiny', ' is-rainbow', ' is-cosmic', ' is-void', ' is-celestial', ' is-divine'] as const;
/** a colour taken part of the way to another (#rrggbb) */
function mix(a: string, b: string, t: number): string {
    const n = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
    return '#' + [0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * t).toString(16).padStart(2, '0')).join('');
}
const NIGHT = '#140f3a';
/** the sparkles on a face: gold for a shiny, every colour for a rainbow, white and violet stars for a cosmic, embers for a
 *  void, ice-blue stars for a celestial, gold for a divine */
const SPARK: Record<Exclude<Variant, 0>, [string, string]> = {
    1: ['#fff7c2', '#ffffff'], 2: ['#ff5fd2', '#5c9dff'], 3: ['#ffffff', '#b197fc'], 4: ['#ff4d8d', '#be4bdb'], 5: ['#ffffff', '#4dd4ff'], 6: ['#ffe066', '#fff9db'],
};
/** what a face is washed toward, cosmic and up: the night sky, the void, pale ice, gold */
const WASH: Partial<Record<Variant, [string, number]>> = { 3: [NIGHT, 0.65], 4: ['#14000c', 0.72], 5: ['#e7f5ff', 0.45], 6: ['#ffd43b', 0.5] };

/** a pet's face, drawn from its colours and the kind of ears it has; `hidden` = not found yet; `v` its variant */
function PetFace({ pet, hidden, v = 0 }: { pet: Pet; hidden?: boolean; v?: Variant }) {
    // a cosmic one has gone dark as the night sky (a void one darker still, a celestial pale, a divine gold)
    const W = WASH[v], dim = (c: string): string => (W ? mix(c, W[0], W[1]) : c);
    const a = hidden ? '#1d2350' : dim(pet.col), b = hidden ? '#1d2350' : dim(pet.col2), ink = '#1d2350', L = pet.look;
    const st = { fill: b, stroke: ink, strokeWidth: 2.5, strokeLinejoin: 'round' as const };
    if (L === 'hex' || L === 'window' || L === 'crab') return <CyberFace look={L} a={a} b={b} hidden={hidden} v={v} />;
    return <svg className={'gum-face' + VCLS[v]} viewBox="0 0 48 48" aria-hidden="true">
        {L === 'floppy' && <><rect x="3" y="16" width="9" height="20" rx="4" {...st} /><rect x="36" y="16" width="9" height="20" rx="4" {...st} /></>}
        {L === 'pointy' && <><path d="M8 20 L12 4 L22 14 Z" {...st} /><path d="M40 20 L36 4 L26 14 Z" {...st} /></>}
        {L === 'long' && <><rect x="12" y="1" width="8" height="20" rx="4" {...st} /><rect x="28" y="1" width="8" height="20" rx="4" {...st} /></>}
        {L === 'round' && <><circle cx="11" cy="12" r="7" {...st} /><circle cx="37" cy="12" r="7" {...st} /></>}
        {L === 'wings' && <><path d="M10 26 L1 12 L3 32 Z" {...st} /><path d="M38 26 L47 12 L45 32 Z" {...st} /></>}
        {L === 'fins' && <><path d="M8 30 L1 36 L8 40 Z" {...st} /><path d="M40 30 L47 36 L40 40 Z" {...st} /></>}
        {L === 'antlers' && <><path d="M14 14 L10 3 M12 8 L5 6" fill="none" stroke={b} strokeWidth="4" strokeLinecap="round" /><path d="M34 14 L38 3 M36 8 L43 6" fill="none" stroke={b} strokeWidth="4" strokeLinecap="round" /></>}
        {L === 'mane' && <circle cx="24" cy="26" r="21" {...st} />}
        {L === 'horn' && <path d="M24 0 L20 14 L28 14 Z" {...st} />}
        {L === 'crown' && <path d="M12 14 L10 2 L18 9 L24 1 L30 9 L38 2 L36 14 Z" {...st} />}
        {L === 'shell' && <path d="M24 2 C38 2 46 14 44 30 L36 30 C36 18 31 12 24 12 Z M24 6 L24 12 M33 6 L30 13 M40 13 L35 17" {...st} />}
        {L === 'tentacles' && <><path d="M10 38 Q4 44 8 47 M18 40 Q16 47 20 47 M30 40 Q32 47 28 47 M38 38 Q44 44 40 47" fill="none" stroke={b} strokeWidth="4" strokeLinecap="round" /></>}
        {L === 'gear' && <><circle cx="24" cy="24" r="22" fill="none" stroke={b} strokeWidth="6" strokeDasharray="6 5" /><circle cx="24" cy="5" r="3.5" {...st} /></>}
        {L === 'star' && <path d="M24 0 L28 10 L39 6 L33 15 L44 18 L33 20 L36 29 L24 22 L12 29 L15 20 L4 18 L15 15 L9 6 L20 10 Z" {...st} />}
        <rect x="8" y="12" width="32" height="30" rx="10" fill={a} stroke={ink} strokeWidth="2.5" />
        {L === 'blob' && <path d="M14 13 Q24 2 34 13 Z" fill={a} stroke={ink} strokeWidth="2.5" />}
        <rect x="15" y="29" width="18" height="10" rx="5" fill={b} />
        {hidden ? <text x="24" y="34" textAnchor="middle" fontSize="20" fontWeight="900" fill="#5c6390">?</text> : <>
            <circle cx="17.5" cy="24" r="3.4" fill={ink} /><circle cx="30.5" cy="24" r="3.4" fill={ink} />
            <circle cx="18.6" cy="22.8" r="1.2" fill="#fff" /><circle cx="31.6" cy="22.8" r="1.2" fill="#fff" />
            <path d="M21 32 Q24 35 27 32" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" />
        </>}
        {v >= 3 && !hidden && <g fill={v === 4 ? '#ff8cc6' : v === 6 ? '#fff9db' : '#fff'}>{[[13, 17, 0.9], [35, 16, 0.7], [24, 15, 0.6], [12, 37, 0.7], [37, 36, 0.9]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}</g>}
        {v > 0 && <><path d="M41 2 l1.6 4.4 4.4 1.6 -4.4 1.6 -1.6 4.4 -1.6 -4.4 -4.4 -1.6 4.4 -1.6z" fill={SPARK[v as Exclude<Variant, 0>][0]} stroke={ink} strokeWidth="1.5" /><path d="M6 34 l1 2.8 2.8 1 -2.8 1 -1 2.8 -1 -2.8 -2.8 -1 2.8 -1z" fill={SPARK[v as Exclude<Variant, 0>][1]} stroke={ink} strokeWidth="1.2" /></>}
        {v >= 2 && <path d="M4 4 l0.8 2.2 2.2 0.8 -2.2 0.8 -0.8 2.2 -0.8 -2.2 -2.2 -0.8 2.2 -0.8z" fill={v === 2 ? '#8ce04a' : v === 6 ? '#ffffff' : '#ffd43b'} stroke={ink} strokeWidth="1" />}
        {v === 6 && !hidden && <path d="M15 10 L17 4 L21 8 L24 2 L27 8 L31 4 L33 10 Z" fill="#ffe066" stroke={ink} strokeWidth="1.5" strokeLinejoin="round" />}
    </svg>;
}

/** the cyber pets' faces: a glowing core, a four-pane window, a pixel crab (cyberMesh.ts draws them in the world) */
function CyberFace({ look, a, b, hidden, v }: { look: 'hex' | 'window' | 'crab'; a: string; b: string; hidden?: boolean; v: Variant }) {
    const ink = '#1d2350', g = hidden ? '#1d2350' : '#40c057', lit = hidden ? '#5c6390' : b;
    const cubes = !hidden && <g fill={g} stroke={ink} strokeWidth="1">{[[3, 6, 4], [41, 4, 3.5], [42, 38, 4], [2, 40, 3]].map(([x, y, s], i) => <rect key={i} x={x} y={y} width={s} height={s} />)}</g>;
    const q = hidden && <text x="24" y="31" textAnchor="middle" fontSize="18" fontWeight="900" fill="#5c6390">?</text>;
    return <svg className={'gum-face' + VCLS[v]} viewBox="0 0 48 48" aria-hidden="true">
        {look === 'hex' && <>
            <path d="M24 3 L42 13.5 L42 34.5 L24 45 L6 34.5 L6 13.5 Z" fill={hidden ? ink : a} stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
            <g fill="none" stroke={lit} strokeWidth="2" strokeLinejoin="round">
                <path d="M24 9 L35 28 L13 28 Z" /><path d="M24 9 L13 28 L9 16 Z" /><path d="M24 9 L39 16 L35 28 Z" /><path d="M13 28 L24 40 L35 28" />
            </g>
            {!hidden && <><rect x="18" y="19" width="4" height="5" fill="#fff" /><rect x="26" y="19" width="4" height="5" fill="#fff" /></>}
        </>}
        {look === 'window' && <>
            <g transform="rotate(-8 24 24)" stroke={ink} strokeWidth="2" strokeLinejoin="round">
                <path d="M7 9 Q14 7 22 9 L22 22 Q14 20 7 22 Z" fill={hidden ? ink : '#3bc9db'} />
                <path d="M26 9 Q33 7 41 9 L41 22 Q33 20 26 22 Z" fill={hidden ? ink : '#4dabf7'} />
                <path d="M7 26 Q14 24 22 26 L22 39 Q14 37 7 39 Z" fill={hidden ? ink : '#9775fa'} />
                <path d="M26 26 Q33 24 41 26 L41 39 Q33 37 26 39 Z" fill={hidden ? ink : '#40c057'} />
                <rect x="9" y="20.5" width="30" height="7" rx="2" fill={hidden ? '#5c6390' : a} />
            </g>
            {!hidden && <><rect x="16" y="23" width="5" height="2.2" fill="#e7f5ff" /><rect x="27" y="22" width="5" height="2.2" fill="#e7f5ff" /></>}
        </>}
        {look === 'crab' && <g stroke={ink} strokeWidth="2" strokeLinejoin="miter">
            <rect x="9" y="12" width="30" height="20" fill={hidden ? ink : a} />
            <rect x="3" y="20" width="6" height="7" fill={hidden ? ink : a} /><rect x="39" y="20" width="6" height="7" fill={hidden ? ink : a} />
            {[11, 17, 27, 33].map((x) => <rect key={x} x={x} y="32" width="4" height="8" fill={hidden ? ink : a} />)}
            {!hidden && <><rect x="15" y="17" width="4" height="5" fill={b} stroke="none" /><rect x="29" y="17" width="4" height="5" fill={b} stroke="none" /></>}
        </g>}
        {cubes}{q}
    </svg>;
}

/** one pet I own, as a card: `mark` is the tick or cross in its corner; its level along the bottom, its enchant under
 *  its name */
function PetCard(p: { k: string; s: Variant; lv?: number; xp?: number; e?: string; on?: boolean; mark?: 'check' | 'close' | null; note?: string; act?: () => void; small?: boolean }) {
    const pet = petById(p.k)!, R = RARITY[pet.rarity], lv = p.lv ?? 0, en = readEnchant(p.e);
    return <button type="button" disabled={!p.act} className={'gum-pet' + (p.on ? ' is-on' : '') + VCLS[p.s] + (pet.rarity === 'secret' ? ' is-secret' : '') + (p.small ? ' is-small' : '')} style={{ '--rar': R.col } as React.CSSProperties} onClick={p.act}>
        <PetFace pet={pet} v={p.s} />
        <span className={'gum-pet__lv' + (lv >= MAX_LEVEL ? ' is-max' : '')} title={lv >= MAX_LEVEL ? 'The top level' : `Level ${lv} · ${Math.floor(p.xp ?? 0)} / ${xpToNext(lv)} to the next`}>
            Lv {lv}{!p.small && lv < MAX_LEVEL && <i style={{ '--v': Math.min(1, (p.xp ?? 0) / xpToNext(lv)) } as React.CSSProperties} />}</span>
        <b>{variantName(p.s, pet.name)}</b>
        {en && <span className="gum-ench" style={{ '--ench': enchantInfo(en.kind).col } as React.CSSProperties} title={enchantInfo(en.kind).what(en.tier)}><Icon raw={i_gem} />{enchantName(p.e)}</span>}
        {!p.small ? <span className={'gum-rar' + (p.s ? ' gum-rar--v' + p.s : '')}>{p.s ? VARIANTS[p.s]!.name + ' · ' : ''}{R.name}</span> : p.s > 0 && <span className={'gum-rar gum-rar--v' + p.s}>{VARIANTS[p.s]!.name}</span>}
        {p.note ? <span className="gum-pet__bonus">{p.note}</span> : <span className="gum-pet__bonus"><span><Icon name="coins" />+{short1(instCoins(p))}×</span><span><Icon raw={i_gum} />+{short1(instBubble(p))}×</span></span>}
        {p.mark && <i className={'gum-pet__on' + (p.mark === 'close' ? ' is-x' : '')}><Icon name={p.mark} /></i>}
    </button>;
}

function Inventory() {
    const inv = use((s) => s.inv), eq = use((s) => s.eq), seen = use((s) => s.seen), max = use((s) => s.maxPets), slots = use((s) => s.slots), coins = use((s) => s.coins), rolls = use((s) => s.rolls), luck = use((s) => hasPass(s.passes, 'gum_luck'));
    const busy = use((s) => s.trade?.mine), gems = use((s) => s.gems);
    const [mode, setMode] = useState<'equip' | 'release' | 'enchant'>('equip');
    const [odds, setOdds] = useState(false);
    const sorted = [...inv].sort((a, b) => (eq.includes(b.id) ? 1 : 0) - (eq.includes(a.id) ? 1 : 0) || instCoins(b) - instCoins(a));
    const fuse = fusable(inv, busy ?? []), price = SLOT_PRICES[slots];
    // how many of each variant I have
    const tally = VARIANTS.map((_, v) => v as Variant).filter((v) => v > 0).map((v) => [v, inv.filter((p) => p.s === v).length] as const).filter(([, n]) => n > 0);
    return <>
        <div className="gum-pets__bar">
            <span><b>{inv.length}</b> / {max} pets · found <b>{seen.length}</b> of {PETS.length} kinds · {short(rolls)} eggs opened
                {tally.map(([v, n]) => <span key={v} className={'gum-rar gum-rar--v' + v + ' gum-tally'}>{n} {VARIANTS[v]!.name}</span>)}</span>
            {price !== undefined && <button type="button" className={'wk-btn wk-btn--sm ' + (coins >= price ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => gumActions.buySlots()}>+10 room · {short(price)}</button>}
        </div>
        <div className="gum-pets__bar">
            <span>{mode === 'equip' ? `Tap a pet to take it along (up to ${MAX_EQUIPPED}). They level up as you blow.` : mode === 'release' ? 'Tap a pet to let it go for good'
                : <>Tap a pet to roll it a new enchant · you have <b className="gum-gemn"><Icon raw={i_gem} />{short(gems)}</b></>}</span>
            <span className="gum-pets__btns">
                <button type="button" className="wk-btn wk-btn--sm wk-btn--leaf" onClick={() => gumActions.equipBest()}>Best</button>
                <button type="button" className={'wk-btn wk-btn--sm ' + (mode === 'enchant' ? 'wk-btn--sky' : 'wk-btn--paper')} onClick={() => setMode(mode === 'enchant' ? 'equip' : 'enchant')}><Icon raw={i_gem} />{mode === 'enchant' ? 'Done' : 'Enchant'}</button>
                <button type="button" className={'wk-btn wk-btn--sm ' + (mode === 'release' ? 'wk-btn--berry' : 'wk-btn--paper')} onClick={() => setMode(mode === 'release' ? 'equip' : 'release')}><Icon name="trash" />{mode === 'release' ? 'Done' : 'Release'}</button>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--paper" onClick={() => setOdds(!odds)}>Chances</button>
            </span>
        </div>
        {odds && <div className="gum-odds">{[...RARITY_ORDER].reverse().map((k) => <span key={k} className="gum-rar" style={{ '--rar': RARITY[k].col } as React.CSSProperties}>{RARITY[k].name} · {oneIn(k, luck)}</span>)}{luck && <span className="wk-tag wk-tag--grape"><Icon name="star" />Extra Luck</span>}{VARIANTS.map((_, v) => v as Variant).filter((v) => v > 0).map((v) => <span key={v} className={'gum-rar gum-rar--v' + v}>{VARIANTS[v]!.name} · {variantOdds(v)} · ×{VARIANTS[v]!.bonus}</span>)}</div>}
        {mode === 'enchant' && <div className="gum-odds gum-enchants">
            {ENCHANTS.map((x) => <span key={x.kind} className="gum-ench" style={{ '--ench': x.col } as React.CSSProperties} title={x.what(5)}><Icon raw={i_gem} />{x.name} · {ENCH_RANGE[x.kind]} · {pct(x.w)} of rolls</span>)}
            <span className="gum-ench-tiers">{ENCHANT_TIERS.map((p, t) => <span key={t}>{ROMAN[t + 1]} {pct(p)}</span>)}</span>
            <span className="gum-ench-note">A roll replaces the enchant a pet has. It costs more for later worlds' pets.</span>
        </div>}
        {fuse.length > 0 && <div className="gum-fuse">
            <span><Icon raw={i_star} />{FUSE} of a kind fuse up a step ({VARIANTS.slice(1).map((V, i) => <span key={i}>{i ? ', ' : ''}<b>{V.name.toLowerCase()}</b> ×{V.bonus}</span>)}); the new one keeps the best level and enchant of the five:</span>
            {fuse.map(({ k, s: v }) => <button key={v + k} type="button" className={'wk-btn wk-btn--sm wk-pulse gum-fusebtn gum-fusebtn--v' + (v + 1) + (v ? '' : ' wk-btn--sun')} onClick={() => gumActions.fuse(k, v)}>{variantName((v + 1) as Variant, petById(k)!.name)}</button>)}
        </div>}
        {inv.length === 0 ? <p className="gum-empty">No pets yet. Eggs stand on some islands: walk up to one and press E. The first is here on Gum Meadow.</p>
            : <div className="gum-grid">{sorted.map((p) => <PetCard key={p.id} {...p} on={eq.includes(p.id)} mark={mode === 'release' ? 'close' : eq.includes(p.id) ? 'check' : null}
                note={mode === 'enchant' ? enchantNote(p, gems) : undefined}
                act={() => (mode === 'release' ? gumActions.release(p.id) : mode === 'enchant' ? gumActions.enchant(p.id) : gumActions.equip(p.id))} />)}</div>}
    </>;
}

/** what each enchant does, from tier I to V */
const ENCH_RANGE: Record<string, string> = {
    c: `its coins ×${enchantCoinMult(1)} to ×${enchantCoinMult(5)}`, b: `its bubble ×${enchantCoinMult(1)} to ×${enchantCoinMult(5)}`,
    g: `+${Math.round(enchantGemBonus(1) * 100)}% to +${Math.round(enchantGemBonus(5) * 100)}% gems`, x: `learns ×${enchantXpMult(1)} to ×${enchantXpMult(5)} as fast`,
};
/** a pet's card in enchant mode: what a roll costs it */
const enchantNote = (p: PetInst, gems: number): string => { const c = enchantCost(p.k); return gems >= c ? `Roll · ${c} gems` : `${c} gems (${c - gems} more)`; };

function TradeTab() {
    const T = use((s) => s.trade), players = use((s) => s.players), inv = use((s) => s.inv);
    if (!T) return <>
        <p className="gum-shop__note">Swap pets with someone in this world. Both of you pick pets, both press Ready, and they change hands.</p>
        {players.length === 0 ? <p className="gum-empty">Nobody else is here. Trading needs an online world with a friend in it.</p>
            : <div className="gum-players">{players.map((p) => <div key={p.id} className="gum-row"><div className="gum-row__txt"><b>{p.name}</b></div>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--sky" onClick={() => gumActions.tradeAsk(p.id)}>Trade</button></div>)}</div>}
    </>;
    if (T.phase === 'commit') return <div className="gum-empty">Swapping pets with <b>{T.name}</b>…</div>;
    if (T.phase !== 'open') return <div className="gum-empty">
        {T.phase === 'out' ? <>Waiting for <b>{T.name}</b> to answer…</> : <><b>{T.name}</b> wants to trade pets with you.</>}
        <div className="gum-pets__btns" style={{ justifyContent: 'center', marginTop: 10 }}>
            {T.phase === 'in' && <button type="button" className="wk-btn wk-btn--leaf" onClick={() => gumActions.tradeAnswer(true)}>Trade</button>}
            <button type="button" className="wk-btn wk-btn--berry" onClick={() => (T.phase === 'in' ? gumActions.tradeAnswer(false) : gumActions.tradeCancel())}>{T.phase === 'in' ? 'No thanks' : 'Cancel'}</button>
        </div>
    </div>;
    const mine = T.mine.map((id) => inv.find((p) => p.id === id)).filter((p) => !!p);
    const rest = inv.filter((p) => !T.mine.includes(p.id)).sort((a, b) => instCoins(b) - instCoins(a));
    return <>
        <div className="gum-table">
            <div className={'gum-tside' + (T.ready ? ' is-ready' : '')}>
                <b>You give {T.ready && <span className="wk-tag wk-tag--leaf">Ready</span>}</b>
                <div className="gum-tgrid">{mine.length ? mine.map((p) => <PetCard key={p.id} {...p} small mark="close" act={() => gumActions.tradeToggle(p.id)} />) : <span className="gum-tnone">Tap your pets below</span>}</div>
            </div>
            <div className={'gum-tside' + (T.theirReady ? ' is-ready' : '')}>
                <b>{T.name} gives {T.theirReady && <span className="wk-tag wk-tag--leaf">Ready</span>}</b>
                <div className="gum-tgrid">{T.theirs.length ? T.theirs.map((c, i) => { const p = readCode(c); return p ? <PetCard key={i} {...p} small /> : null; }) : <span className="gum-tnone">Nothing yet</span>}</div>
            </div>
        </div>
        <div className="gum-pets__bar">
            <span>{T.ready ? (T.theirReady ? 'Swapping…' : `Waiting for ${T.name}`) : 'Changing anything un-readies you both'}</span>
            <span className="gum-pets__btns">
                <button type="button" className={'wk-btn wk-btn--sm ' + (T.ready ? 'wk-btn--paper' : 'wk-btn--leaf')} onClick={() => gumActions.tradeReady(!T.ready)}>{T.ready ? 'Not ready' : 'Ready'}</button>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--berry" onClick={() => gumActions.tradeCancel()}>Cancel</button>
            </span>
        </div>
        <div className="gum-grid">{rest.map((p) => <PetCard key={p.id} {...p} act={() => gumActions.tradeToggle(p.id)} />)}</div>
    </>;
}

function Pets() {
    const tab = use((s) => s.petsOpen), coins = use((s) => s.coins), boost = use((s) => s.boost), asking = use((s) => s.trade?.phase === 'in'), gems = use((s) => s.gems);
    if (!tab) return null;
    const tabs: [PetsTab, string][] = [['pets', 'My pets'], ['trade', 'Trade']];
    return <div className="gum-overlay" onClick={(e) => { if (e.target === e.currentTarget) gumActions.pets(null); }}>
        <div className="gum-shop gum-pets wk-panel wk-pop-in" role="dialog" aria-label="Pets">
            <div className="gum-shop__head">
                <div className="wk-tabs">{tabs.map(([k, label]) => <button key={k} type="button" className={'wk-tab' + (tab === k ? ' is-on' : '')} onClick={() => gumActions.pets(k)}>{label}{k === 'trade' && asking && <i className="gum-dotnew" />}</button>)}</div>
                <span className="wk-tag wk-tag--sun">{multText(boost)} coins</span>
                <span className="gum-shop__coins gum-shop__gems"><Icon raw={i_gem} /><b>{short(gems)}</b></span>
                <span className="gum-shop__coins"><Icon name="coins" tone="sun" /><b>{short(coins)}</b></span>
                <button type="button" className="wk-btn wk-btn--berry wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => gumActions.pets(null)}><Icon name="close" /></button>
            </div>
            <div className="gum-list wk-scroll">{tab === 'pets' ? <Inventory /> : <TradeTab />}</div>
        </div>
    </div>;
}

/** someone asks to trade while the pets screen is shut */
function TradeAsk() {
    const T = use((s) => s.trade), open = use((s) => s.petsOpen === 'trade');
    if (!T || T.phase !== 'in' || open) return null;
    return <div className="gum-ask wk-panel wk-drop-in" role="alertdialog" aria-label="Trade request">
        <span><b>{T.name}</b> wants to trade pets</span>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--leaf" onClick={() => gumActions.tradeAnswer(true)}>Trade</button>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--berry" onClick={() => gumActions.tradeAnswer(false)}>No</button>
    </div>;
}

/** what just came out of the egg: a caption under the pets hanging in the air (the show itself is in the world) */
function HatchCaption() {
    const h = use((s) => s.hatch), touch = useTouch();
    if (!h) return null;
    const top = h.items[h.best]!, best = readCode(top.code)!, pet = petById(best.k)!, R = RARITY[pet.rarity], big = top.gone ? 0 : rank(pet.rarity) + best.s;
    return <div key={h.id} className={'gum-hatch is-r' + Math.min(6, big) + VCLS[best.s]} style={{ '--rar': R.col } as React.CSSProperties}>
        {h.items.length > 1 && <div className="gum-hatch__row">{h.items.map((it, i) => { const c = readCode(it.code)!, p = petById(c.k)!; return <span key={i} className={'gum-mini' + (i === h.best ? ' is-best' : '') + (it.gone ? ' is-gone' : '')} style={{ '--rar': RARITY[p.rarity].col } as React.CSSProperties}>
            <PetFace pet={p} v={c.s} />{it.gone ? <i className="gum-bin"><Icon name="trash" /></i> : it.isNew && <i className="gum-new">NEW</i>}</span>; })}</div>}
        <span className={'gum-rar gum-rar--big' + (best.s ? ' gum-rar--v' + best.s : '')}>{best.s ? VARIANTS[best.s]!.name + ' ' : ''}{R.name}</span>
        <h2 className="gum-reveal__name">{variantName(best.s, pet.name)}{h.items[h.best]!.isNew && <i className="gum-new gum-new--in">NEW!</i>}</h2>
        <p className="gum-reveal__sub">{top.gone ? 'Thrown away (Auto Pet Delete)' : <>{oneIn(pet.rarity)}{best.s ? ` · ${VARIANTS[best.s]!.name.toLowerCase()} ${variantOdds(best.s)}` : ''} · +{short1(instCoins(best))}× coins · +{short1(instBubble(best))}× bubble</>}</p>
        <p className="gum-hatch__hint">{touch ? 'Tap Hatch to open another' : <>Hold <kbd className="wk-key wk-key--sm">E</kbd> to keep hatching</>}</p>
    </div>;
}

/** walking up to an egg: what's in it and how likely each is (unseen ones are shadows), the bin for Auto Pet Delete,
 *  and the buttons. It floats over the egg in the world. */
function EggCard() {
    const egg = use((s) => s.egg), hatching = use((s) => !!s.hatch), coins = use((s) => s.coins), seen = use((s) => s.seen), passes = use((s) => s.passes), auto = use((s) => s.auto), trash = use((s) => s.trash), menu = use((s) => !!s.shop || !!s.petsOpen), touch = useTouch();
    const ref = useRef<HTMLDivElement>(null);
    // follow the egg on screen without re-rendering
    useEffect(() => {
        let raf = 0;
        const step = (): void => {
            const el = ref.current;
            const box = el?.parentElement;
            if (el && box) {
                // over the egg, but kept on screen
                const w = el.offsetWidth, h = el.offsetHeight, W = box.clientWidth;
                // a narrow screen has no room beside the buttons: it sits just above the bubble meter
                const meter = W < 720 ? box.querySelector<HTMLElement>('.gum-meter') : null;
                const ax = meter ? W / 2 : eggAnchor.x, ay = meter ? meter.offsetTop - 6 : eggAnchor.y;
                const x = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, ax)), y = Math.max(h + 6, ay);
                el.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h)}px)`;
                el.style.visibility = eggAnchor.on || meter ? 'visible' : 'hidden';
            }
            raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [egg]);
    if (!egg || hatching || menu) return null;
    const E = EGGS[egg.tier]!, price = eggPrice(egg.tier), luck = hasPass(passes, 'gum_luck'), bin = hasPass(passes, 'gum_trash'), x10 = hasPass(passes, 'gum_x10'), autoP = hasPass(passes, 'gum_auto');
    const c = chances(luck), pets = [...eggPets(egg.tier), secretOf(E.world)];
    const key = (k: string) => !touch && <kbd className="wk-key wk-key--sm">{k}</kbd>;
    return <div ref={ref} className="gum-eggcard">
        <div className="gum-eggcard__card wk-panel" style={{ '--egg': E.col, '--egg2': E.col2 } as React.CSSProperties}>
            <b className="gum-eggcard__name"><Icon raw={i_egg} />{E.name}{luck && <span className="wk-tag wk-tag--grape"><Icon name="star" />Luck</span>}</b>
            <div className="gum-eggcard__pets">{pets.map((p) => {
                const known = seen.includes(p.id), binned = trash.includes(p.id), R = RARITY[p.rarity];
                return <div key={p.id} className={'gum-epet' + (binned ? ' is-binned' : '') + (p.rarity === 'secret' ? ' is-secret' : '')} style={{ '--rar': R.col } as React.CSSProperties} title={known ? `${p.name} · ${R.name}` : `??? · ${R.name}`}>
                    <PetFace pet={p} hidden={!known} />
                    <span className="gum-epet__p">{pct(c[p.rarity])}</span>
                    {bin && p.rarity !== 'secret' && <button type="button" className={'gum-epet__bin' + (binned ? ' is-on' : '')} aria-label={(binned ? 'Keep ' : 'Throw away ') + (known ? p.name : 'this pet')} aria-pressed={binned} onClick={() => gumActions.trash(p.id)}><Icon name="trash" /></button>}
                </div>;
            })}</div>
            <div className="gum-eggcard__vars">{VARIANTS.map((_, v) => v as Variant).filter((v) => v > 0 && v <= TOP_HATCH).map((v) => <span key={v} className={'gum-rar gum-rar--v' + v}>{VARIANTS[v]!.name} {variantOdds(v)}</span>)}</div>
            {!bin && trash.length === 0 && <span className="gum-eggcard__tip">Auto Pet Delete (a pass) adds a bin to each pet</span>}
        </div>
        <div className="gum-eggcard__price"><Icon name="coins" tone="sun" /><b>{short(price)}</b></div>
        <div className="gum-eggcard__btns">
            <button type="button" className={'wk-btn wk-btn--sm ' + (coins >= price ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => gumActions.hatch(1)}>Hatch{key('E')}</button>
            <button type="button" className={'wk-btn wk-btn--sm ' + (coins >= price * 3 ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => gumActions.hatch(3)}>×3{key('R')}</button>
            <button type="button" className={'wk-btn wk-btn--sm ' + (!x10 ? 'wk-btn--paper' : coins >= price * 10 ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => gumActions.hatch(10)}>{!x10 && <Icon name="lock" />}×10{key('T')}</button>
            <button type="button" aria-pressed={auto} className={'wk-btn wk-btn--sm ' + (auto ? 'wk-btn--leaf wk-pulse' : 'wk-btn--paper')} onClick={() => gumActions.auto()}>{!autoP && <Icon name="lock" />}Auto{key('Q')}</button>
        </div>
    </div>;
}

/** how high I am in this world, and where its islands are on the way up */
function Elevation() {
    const e = use((s) => s.elev), on = use((s) => s.elevOn);
    if (!e || !on) return null;
    const lo = e.marks[0]?.y ?? 0, span = Math.max(1, e.top - lo), at = (y: number): number => Math.max(0, Math.min(1, (y - lo) / span)) * 100;
    const next = e.marks.find((m) => m.y > e.y + 2);
    return <div className="gum-elev wk-plate" aria-label={`Height ${e.y} studs`}>
        <span className="gum-elev__w">World {e.world}</span>
        <div className="gum-elev__bar">
            {e.marks.map((m) => <span key={m.i} className={'gum-elev__mark' + (m.reached ? ' is-reached' : '') + (m.here ? ' is-here' : '')} style={{ bottom: at(m.y) + '%', '--c': m.col } as React.CSSProperties}>
                <i /><em>{m.name}</em></span>)}
            <span className="gum-elev__me" style={{ bottom: at(e.y) + '%' }}><Icon name="people" /></span>
        </div>
        <span className="gum-elev__y"><b className="wk-num">{short(Math.max(0, e.y - lo))}</b> studs</span>
        {next && <span className="gum-elev__next">{short(next.y - e.y)} to {next.name}</span>}
    </div>;
}

export function Hud() {
    const on = use((s) => s.on);
    if (!on) return null;
    return <div className="gum-hud">
        <Purse />
        <Where />
        <Msg />
        <Side />
        <Meter />
        <Elevation />
        <EggCard />
        <HatchCaption />
        <Shop />
        <Pets />
        <TradeAsk />
    </div>;
}
