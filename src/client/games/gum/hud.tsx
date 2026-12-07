// The Wobble Gum HUD: coins, the bubble meter, what the next island takes, the sell button at a stand, and the
// shop (flavours hold more, gum blows faster, islands you've reached). Built from the Wobble kit; icons, never emoji.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { Icon } from '../../icons/Icon';
import i_up from '@phosphor-icons/core/fill/arrow-fat-up-fill.svg?raw';
import i_gum from '@phosphor-icons/core/fill/balloon-fill.svg?raw';
import { FLAVORS, GUMS, ZONES, short } from './data';
import i_paw from '@phosphor-icons/core/fill/paw-print-fill.svg?raw';
import { CAPSULES, MAX_EQUIPPED, PETS, RARITY, RARITY_ORDER, multText, oneIn, petById, rank, type Pet } from './pets';
import { gumActions, gumHud, type GumHud, type ShopTab } from './store';
import './hud.css';

const use = <T,>(f: (s: GumHud) => T): T => useStore(gumHud, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

function Purse() {
    const coins = use((s) => s.coins), gain = use((s) => s.gain), others = use((s) => s.others), mult = use((s) => s.mult);
    return <div className="gum-purse">
        <div className="gum-coins wk-plate"><Icon name="coins" tone="sun" /><b className="wk-num">{short(coins)}</b>
            {gain && <span key={gain.id} className="gum-gain">{gain.text}</span>}
        </div>
        {mult > 1 && <span className="gum-mult wk-tag wk-tag--sun"><Icon raw={i_paw} />{multText(mult)} coins</span>}
        {others > 0 && <span className="gum-others wk-tag"><Icon name="people" />{others + 1} here</span>}
    </div>;
}

function Where() {
    const zone = use((s) => s.zone), next = use((s) => s.next), bubble = use((s) => s.bubble);
    const Z = ZONES[zone]!;
    return <div className="gum-where">
        <div className="gum-zone wk-plate"><b>{Z.name}</b><span>Island {zone + 1} of {ZONES.length} · sells ×{Z.mult}</span></div>
        {next && <div className={'gum-next wk-plate' + (bubble >= next.need ? ' is-ready' : '')}>
            <Icon raw={i_up} />
            {bubble >= next.need ? <span>Ready! Jump from the glowing pad to <b>{next.name}</b></span>
                : next.fits ? <span><b>{next.name}</b> needs a bubble of <b>{short(next.need)}</b></span>
                    : <span><b>{next.name}</b> needs a bubble of <b>{short(next.need)}</b> · buy a bigger flavour</span>}
        </div>}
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

function Side() {
    const sell = use((s) => s.sell), bubble = use((s) => s.bubble), touch = useTouch();
    return <div className="gum-side">
        {sell && <button type="button" className={'wk-btn wk-btn--sun gum-sell' + (bubble > 0 ? ' wk-pulse' : '')} onClick={() => gumActions.sell()}>
            <Icon name="coins" />{bubble > 0 ? <>Sell for {short(sell.value)}</> : <>Sell stand ×{sell.mult}</>}{!touch && <kbd className="wk-key wk-key--sm">E</kbd>}
        </button>}
        <button type="button" className="wk-btn wk-btn--sm gum-shopbtn" onClick={() => gumActions.shop('flavors')}><Icon name="store" />Shop{!touch && <kbd className="wk-key wk-key--sm">B</kbd>}</button>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--grape gum-petbtn" onClick={() => gumActions.pets(true)}><Icon raw={i_paw} />Pets{!touch && <kbd className="wk-key wk-key--sm">P</kbd>}</button>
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

function Shop() {
    const tab = use((s) => s.shop), coins = use((s) => s.coins), flavor = use((s) => s.flavor), gum = use((s) => s.gum), top = use((s) => s.top), zone = use((s) => s.zone);
    if (!tab) return null;
    const tabs: [ShopTab, string][] = [['flavors', 'Flavours'], ['gum', 'Gum'], ['zones', 'Islands']];
    return <div className="gum-overlay" onClick={(e) => { if (e.target === e.currentTarget) gumActions.shop(null); }}>
        <div className="gum-shop wk-panel wk-pop-in" role="dialog" aria-label="Gum shop">
            <div className="gum-shop__head">
                <div className="wk-tabs">{tabs.map(([k, label]) => <button key={k} type="button" className={'wk-tab' + (tab === k ? ' is-on' : '')} onClick={() => gumActions.shop(k)}>{label}</button>)}</div>
                <span className="gum-shop__coins"><Icon name="coins" tone="sun" /><b>{short(coins)}</b></span>
                <button type="button" className="wk-btn wk-btn--berry wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => gumActions.shop(null)}><Icon name="close" /></button>
            </div>
            <p className="gum-shop__note">{tab === 'flavors' ? 'A flavour is how big your bubble can get. Bigger bubbles sell for more and jump higher.'
                : tab === 'gum' ? 'Better gum adds more to your bubble with every puff.'
                    : 'Hop straight to any island you have reached. Higher islands pay more for bubbles.'}</p>
            <div className="gum-list wk-scroll">
                {tab === 'flavors' && FLAVORS.map((f, i) => <Row key={i} col={f.col} name={f.name} sub={`Holds ${short(f.cap)}`} price={f.price}
                    state={i <= flavor ? 'own' : i === flavor + 1 ? 'buy' : 'locked'} label={i === flavor ? 'Using' : undefined} can={coins >= f.price} act={() => gumActions.buyFlavor(i)} />)}
                {tab === 'gum' && GUMS.map((g, i) => <Row key={i} name={g.name} sub={`+${short(g.power)} a puff`} price={g.price}
                    state={i <= gum ? 'own' : i === gum + 1 ? 'buy' : 'locked'} label={i === gum ? 'Using' : undefined} can={coins >= g.price} act={() => gumActions.buyGum(i)} />)}
                {tab === 'zones' && ZONES.map((z, i) => <Row key={i} col={z.top} name={z.name} sub={`Sells ×${z.mult} · ${z.y} studs up`}
                    state={i === zone ? 'own' : i <= top ? 'buy' : 'locked'} label={i === zone ? 'You are here' : i <= top ? 'Go' : 'Not reached'} can act={() => gumActions.warp(i)} />)}
            </div>
        </div>
    </div>;
}

/** a pet's face, drawn from its colours and the kind of ears it has; `hidden` = not found yet */
function PetFace({ pet, hidden }: { pet: Pet; hidden?: boolean }) {
    const a = hidden ? '#5c6390' : pet.col, b = hidden ? '#454b78' : pet.col2, ink = '#1d2350', L = pet.look;
    const st = { fill: b, stroke: ink, strokeWidth: 2.5, strokeLinejoin: 'round' as const };
    return <svg className="gum-face" viewBox="0 0 48 48" aria-hidden="true">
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
        <rect x="8" y="12" width="32" height="30" rx="10" fill={a} stroke={ink} strokeWidth="2.5" />
        {L === 'blob' && <path d="M14 13 Q24 2 34 13 Z" fill={a} stroke={ink} strokeWidth="2.5" />}
        <rect x="15" y="29" width="18" height="10" rx="5" fill={b} />
        {hidden ? <text x="24" y="33" textAnchor="middle" fontSize="20" fontWeight="900" fill="#c9d0f2">?</text> : <>
            <circle cx="17.5" cy="24" r="3.4" fill={ink} /><circle cx="30.5" cy="24" r="3.4" fill={ink} />
            <circle cx="18.6" cy="22.8" r="1.2" fill="#fff" /><circle cx="31.6" cy="22.8" r="1.2" fill="#fff" />
            <path d="M21 32 Q24 35 27 32" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" />
        </>}
    </svg>;
}

function Pets() {
    const open = use((s) => s.petsOpen), coins = use((s) => s.coins), pets = use((s) => s.pets), eq = use((s) => s.eq), top = use((s) => s.top), mult = use((s) => s.mult), rolls = use((s) => s.rolls);
    const [odds, setOdds] = useState(false);
    if (!open) return null;
    const found = PETS.filter((p) => pets[p.id]).length;
    const shown = [...PETS].sort((a, b) => (pets[b.id] ? 1 : 0) - (pets[a.id] ? 1 : 0) || b.bonus - a.bonus);
    return <div className="gum-overlay" onClick={(e) => { if (e.target === e.currentTarget) gumActions.pets(false); }}>
        <div className="gum-shop gum-pets wk-panel wk-pop-in" role="dialog" aria-label="Pets">
            <div className="gum-shop__head">
                <h2 className="gum-pets__title"><Icon raw={i_paw} />Pets</h2>
                <span className="wk-tag wk-tag--sun">{multText(mult)} coins</span>
                <span className="gum-shop__coins"><Icon name="coins" tone="sun" /><b>{short(coins)}</b></span>
                <button type="button" className="wk-btn wk-btn--berry wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => gumActions.pets(false)}><Icon name="close" /></button>
            </div>
            <div className="gum-list wk-scroll">
                <div className="gum-caps">
                    {CAPSULES.map((c, t) => {
                        const locked = top < c.zone;
                        return <div key={t} className={'gum-cap' + (locked ? ' is-locked' : '')} style={{ '--cap': c.col } as React.CSSProperties}>
                            <span className="gum-ball"><i /></span>
                            <b>{c.name}</b>
                            {locked ? <span className="gum-lock"><Icon name="lock" />Reach {ZONES[c.zone]!.name}</span> : <>
                                <button type="button" className={'wk-btn wk-btn--sm ' + (coins >= c.price ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => gumActions.summon(t, 1)}><Icon name="coins" />{short(c.price)}</button>
                                <button type="button" className={'wk-btn wk-btn--sm ' + (coins >= c.price * 10 ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => gumActions.summon(t, 10)}>×10 · {short(c.price * 10)}</button>
                            </>}
                        </div>;
                    })}
                </div>
                <div className="gum-pets__bar">
                    <span>Found <b>{found}</b> of {PETS.length} · {short(rolls)} summons · up to {MAX_EQUIPPED} come with you</span>
                    <button type="button" className="wk-btn wk-btn--sm wk-btn--paper" onClick={() => setOdds(!odds)}>{odds ? 'Hide chances' : 'Chances'}</button>
                </div>
                {odds && <div className="gum-odds">{[...RARITY_ORDER].reverse().map((k) => <span key={k} className="gum-rar" style={{ '--rar': RARITY[k].col } as React.CSSProperties}>{RARITY[k].name} · {oneIn(k)}</span>)}</div>}
                <div className="gum-grid">
                    {shown.map((p) => {
                        const n = pets[p.id] ?? 0, on = eq.includes(p.id), hidden = !n && rank(p.rarity) >= 5;
                        return <button key={p.id} type="button" disabled={!n} className={'gum-pet' + (on ? ' is-on' : '') + (n ? '' : ' is-missing') + (p.rarity === 'secret' ? ' is-secret' : '')} style={{ '--rar': RARITY[p.rarity].col } as React.CSSProperties}
                            onClick={() => gumActions.equip(p.id)} title={n ? (on ? 'Leave at home' : 'Take along') : 'Not found yet'}>
                            <PetFace pet={p} hidden={!n} />
                            <b>{hidden ? '???' : p.name}</b>
                            <span className="gum-rar">{RARITY[p.rarity].name}</span>
                            <span className="gum-pet__bonus">{hidden ? oneIn(p.rarity) : `+${multText(p.bonus).slice(1)}× coins`}</span>
                            {n > 1 && <i className="gum-pet__n">×{n}</i>}
                            {on && <i className="gum-pet__on"><Icon name="check" /></i>}
                        </button>;
                    })}
                </div>
            </div>
        </div>
    </div>;
}

/** a summon: the capsule rattles, pops, and the pets come out (the rarest with rays behind it) */
function RevealCard() {
    const r = use((s) => s.reveal), coins = use((s) => s.coins);
    const [phase, setPhase] = useState<'shake' | 'show'>('shake');
    useEffect(() => {
        if (!r) return;
        setPhase('shake');
        const t = setTimeout(() => setPhase('show'), 900);
        return () => clearTimeout(t);
    }, [r?.id]);
    useEffect(() => {
        if (!r || phase !== 'show') return;
        const key = (e: KeyboardEvent): void => { if (e.code === 'Enter' || e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); gumActions.closeReveal(); } };
        window.addEventListener('keydown', key, true);
        return () => window.removeEventListener('keydown', key, true);
    }, [r?.id, phase]);
    if (!r) return null;
    const C = CAPSULES[r.tier]!, best = petById(r.items[r.best]!.pet)!, R = RARITY[best.rarity], n = r.items.length, big = rank(best.rarity);
    return <div className={'gum-overlay gum-reveal is-' + phase + ' is-r' + big} style={{ '--rar': R.col, '--cap': C.col } as React.CSSProperties}>
        {phase === 'shake' ? <span className="gum-ball gum-ball--big"><i /></span> : <div key={r.id} className="gum-reveal__in">
            <div className="gum-rays" />
            {n === 1 ? <div className="gum-won">
                <PetFace pet={best} />
                {r.items[0]!.isNew && <i className="gum-new">NEW!</i>}
            </div> : <div className="gum-won-grid">
                {r.items.map((it, i) => { const p = petById(it.pet)!; return <div key={i} className={'gum-mini' + (i === r.best ? ' is-best' : '')} style={{ '--rar': RARITY[p.rarity].col, animationDelay: `${i * 70}ms` } as React.CSSProperties}>
                    <PetFace pet={p} />{it.isNew && <i className="gum-new">NEW</i>}
                </div>; })}
            </div>}
            <span className="gum-rar gum-rar--big">{R.name}</span>
            <h2 className="gum-reveal__name">{best.name}</h2>
            <p className="gum-reveal__sub">{oneIn(best.rarity)} · +{multText(best.bonus).slice(1)}× coins</p>
            <div className="gum-reveal__btns">
                <button type="button" className="wk-btn wk-btn--leaf" onClick={() => gumActions.closeReveal()}>Nice!</button>
                <button type="button" className={'wk-btn ' + (coins >= C.price * n ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => { gumActions.closeReveal(); gumActions.summon(r.tier, n); }}><Icon name="repeat" />Again · {short(C.price * n)}</button>
            </div>
        </div>}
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
        <Shop />
        <Pets />
        <RevealCard />
    </div>;
}
