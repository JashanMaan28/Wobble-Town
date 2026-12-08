// The Wobble Gum HUD: coins, the bubble meter, what the next island takes, the sell button at a stand, and the
// shop (flavours hold more, gum blows faster, islands you've reached). Built from the Wobble kit; icons, never emoji.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { Icon } from '../../icons/Icon';
import i_up from '@phosphor-icons/core/fill/arrow-fat-up-fill.svg?raw';
import i_gum from '@phosphor-icons/core/fill/balloon-fill.svg?raw';
import { FLAVORS, GUMS, ZONES, rebirthCoins, rebirthCost, rebirthPuff, rebirthZone, short } from './data';
import i_egg from '@phosphor-icons/core/fill/egg-fill.svg?raw';
import i_paw from '@phosphor-icons/core/fill/paw-print-fill.svg?raw';
import i_star from '@phosphor-icons/core/fill/star-four-fill.svg?raw';
import { EGGS, FUSE, MAX_EQUIPPED, PETS, RARITY, RARITY_ORDER, SHINY_BONUS, SLOT_PRICES, fusable, instBonus, multText, oneIn, petById, rank, readCode, type Pet } from './pets';
import { gumActions, gumHud, type GumHud, type PetsTab, type ShopTab } from './store';
import './hud.css';

const use = <T,>(f: (s: GumHud) => T): T => useStore(gumHud, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);

function Purse() {
    const coins = use((s) => s.coins), gain = use((s) => s.gain), others = use((s) => s.players.length), mult = use((s) => s.boost), rebirths = use((s) => s.rebirths);
    return <div className="gum-purse">
        <div className="gum-coins wk-plate"><Icon name="coins" tone="sun" /><b className="wk-num">{short(coins)}</b>
            {gain && <span key={gain.id} className="gum-gain">{gain.text}</span>}
        </div>
        {mult > 1 && <span className="gum-mult wk-tag wk-tag--sun"><Icon raw={i_paw} />{multText(mult)} coins</span>}
        {rebirths > 0 && <span className="gum-mult wk-tag wk-tag--grape"><Icon name="repeat" />Rebirth {rebirths}</span>}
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
            {bubble >= next.need ? <span>Ready! Hop the clouds from the glowing pad to <b>{next.name}</b></span>
                : next.fits ? <span>Cloud hops to <b>{next.name}</b> need a bubble of <b>{short(next.need)}</b></span>
                    : <span>Cloud hops to <b>{next.name}</b> need a bubble of <b>{short(next.need)}</b> · buy a bigger flavour</span>}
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
    const sell = use((s) => s.sell), bubble = use((s) => s.bubble), egg = use((s) => s.egg), hatching = use((s) => !!s.hatch), coins = use((s) => s.coins), touch = useTouch();
    const E = egg ? EGGS[egg.tier]! : null;
    return <div className="gum-side">
        {E && !hatching && <div className="gum-eggbtns">
            <button type="button" className={'wk-btn gum-sell ' + (coins >= E.price ? 'wk-btn--sun wk-pulse' : 'wk-btn--paper')} onClick={() => gumActions.hatch(1)}><Icon raw={i_egg} />Hatch · {short(E.price)}{!touch && <kbd className="wk-key wk-key--sm">E</kbd>}</button>
            <button type="button" className={'wk-btn wk-btn--sm ' + (coins >= E.price * 3 ? 'wk-btn--grape' : 'wk-btn--paper')} onClick={() => gumActions.hatch(3)}>×3 · {short(E.price * 3)}{!touch && <kbd className="wk-key wk-key--sm">R</kbd>}</button>
        </div>}
        {sell && <button type="button" className={'wk-btn wk-btn--sun gum-sell' + (bubble > 0 ? ' wk-pulse' : '')} onClick={() => gumActions.sell()}>
            <Icon name="coins" />{bubble > 0 ? <>Sell for {short(sell.value)}</> : <>Sell stand ×{sell.mult}</>}{!touch && <kbd className="wk-key wk-key--sm">E</kbd>}
        </button>}
        <button type="button" className="wk-btn wk-btn--sm gum-shopbtn" onClick={() => gumActions.shop('flavors')}><Icon name="store" />Shop{!touch && <kbd className="wk-key wk-key--sm">B</kbd>}</button>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--grape gum-petbtn" onClick={() => gumActions.pets('pets')}><Icon raw={i_paw} />Pets{!touch && <kbd className="wk-key wk-key--sm">P</kbd>}</button>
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
    const tab = use((s) => s.shop), coins = use((s) => s.coins), flavor = use((s) => s.flavor), gum = use((s) => s.gum), top = use((s) => s.top), zone = use((s) => s.zone), rebirths = use((s) => s.rebirths);
    if (!tab) return null;
    const tabs: [ShopTab, string][] = [['flavors', 'Flavours'], ['gum', 'Gum'], ['zones', 'Islands'], ['rebirth', 'Rebirth']];
    const rz = rebirthZone(rebirths), rc = rebirthCost(rebirths), canRebirth = top >= rz && coins >= rc;
    return <div className="gum-overlay" onClick={(e) => { if (e.target === e.currentTarget) gumActions.shop(null); }}>
        <div className="gum-shop wk-panel wk-pop-in" role="dialog" aria-label="Gum shop">
            <div className="gum-shop__head">
                <div className="wk-tabs">{tabs.map(([k, label]) => <button key={k} type="button" className={'wk-tab' + (tab === k ? ' is-on' : '')} onClick={() => gumActions.shop(k)}>{label}</button>)}</div>
                <span className="gum-shop__coins"><Icon name="coins" tone="sun" /><b>{short(coins)}</b></span>
                <button type="button" className="wk-btn wk-btn--berry wk-btn--icon wk-btn--sm" aria-label="Close" onClick={() => gumActions.shop(null)}><Icon name="close" /></button>
            </div>
            <p className="gum-shop__note">{tab === 'flavors' ? 'A flavour is how big your bubble can get. Bigger bubbles sell for more and jump higher.'
                : tab === 'gum' ? 'Better gum adds more to your bubble with every puff.'
                    : tab === 'zones' ? 'Hop straight to any island you have reached. Higher islands pay more for bubbles.'
                        : 'A rebirth starts the climb again, stronger. Your pets stay with you.'}</p>
            <div className="gum-list wk-scroll">
                {tab === 'flavors' && FLAVORS.map((f, i) => <Row key={i} col={f.col} name={f.name} sub={`Holds ${short(f.cap)}`} price={f.price}
                    state={i <= flavor ? 'own' : i === flavor + 1 ? 'buy' : 'locked'} label={i === flavor ? 'Using' : undefined} can={coins >= f.price} act={() => gumActions.buyFlavor(i)} />)}
                {tab === 'gum' && GUMS.map((g, i) => <Row key={i} name={g.name} sub={`+${short(Math.floor(g.power * rebirthPuff(rebirths)))} a puff`} price={g.price}
                    state={i <= gum ? 'own' : i === gum + 1 ? 'buy' : 'locked'} label={i === gum ? 'Using' : undefined} can={coins >= g.price} act={() => gumActions.buyGum(i)} />)}
                {tab === 'zones' && ZONES.map((z, i) => <Row key={i} col={z.top} name={z.name} sub={`Sells ×${z.mult} · ${z.y} studs up`}
                    state={i === zone ? 'own' : i <= top ? 'buy' : 'locked'} label={i === zone ? 'You are here' : i <= top ? 'Go' : 'Not reached'} can act={() => gumActions.warp(i)} />)}
                {tab === 'rebirth' && <div className="gum-rebirth">
                    <b className="gum-rebirth__n">Rebirth {rebirths + 1}</b>
                    <ul>
                        <li><Icon name="check" tone="leaf" />Coins <b>×{rebirthCoins(rebirths + 1)}</b> for good (now ×{rebirthCoins(rebirths)})</li>
                        <li><Icon name="check" tone="leaf" />Every puff <b>×{rebirthPuff(rebirths + 1)}</b> for good (now ×{rebirthPuff(rebirths)})</li>
                        <li><Icon name="check" tone="leaf" />You keep every pet and your pet storage</li>
                        <li><Icon name="warning" tone="tang" />Coins, flavour, gum and islands start over</li>
                    </ul>
                    <p className={top >= rz ? 'is-ok' : ''}>{top >= rz ? 'Reached' : 'Reach'} <b>{ZONES[rz]!.name}</b> (island {rz + 1})</p>
                    <p className={coins >= rc ? 'is-ok' : ''}>Costs <b>{short(rc)}</b> coins</p>
                    <button type="button" className={'wk-btn wk-btn--lg ' + (canRebirth ? 'wk-btn--grape wk-pulse' : 'wk-btn--paper')} onClick={() => gumActions.rebirth()}><Icon name="repeat" />Rebirth</button>
                </div>}
            </div>
        </div>
    </div>;
}

/** a pet's face, drawn from its colours and the kind of ears it has; `hidden` = not found yet */
function PetFace({ pet, hidden, shiny }: { pet: Pet; hidden?: boolean; shiny?: boolean }) {
    const a = hidden ? '#5c6390' : pet.col, b = hidden ? '#454b78' : pet.col2, ink = '#1d2350', L = pet.look;
    const st = { fill: b, stroke: ink, strokeWidth: 2.5, strokeLinejoin: 'round' as const };
    return <svg className={'gum-face' + (shiny ? ' is-shiny' : '')} viewBox="0 0 48 48" aria-hidden="true">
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
        {shiny && <><path d="M41 2 l1.6 4.4 4.4 1.6 -4.4 1.6 -1.6 4.4 -1.6 -4.4 -4.4 -1.6 4.4 -1.6z" fill="#fff7c2" stroke={ink} strokeWidth="1.5" /><path d="M6 34 l1 2.8 2.8 1 -2.8 1 -1 2.8 -1 -2.8 -2.8 -1 2.8 -1z" fill="#fff" stroke={ink} strokeWidth="1.2" /></>}
    </svg>;
}

/** one pet I own, as a card: `mark` is the tick or cross in its corner */
function PetCard(p: { k: string; s: 0 | 1; on?: boolean; mark?: 'check' | 'close' | null; note?: string; act?: () => void; small?: boolean }) {
    const pet = petById(p.k)!, R = RARITY[pet.rarity];
    return <button type="button" disabled={!p.act} className={'gum-pet' + (p.on ? ' is-on' : '') + (p.s ? ' is-shiny' : '') + (pet.rarity === 'secret' ? ' is-secret' : '') + (p.small ? ' is-small' : '')} style={{ '--rar': R.col } as React.CSSProperties} onClick={p.act}>
        <PetFace pet={pet} shiny={!!p.s} />
        <b>{p.s ? 'Shiny ' : ''}{pet.name}</b>
        {!p.small && <span className="gum-rar">{R.name}</span>}
        <span className="gum-pet__bonus">{p.note ?? `+${multText(instBonus(p)).slice(1)}× coins`}</span>
        {p.mark && <i className={'gum-pet__on' + (p.mark === 'close' ? ' is-x' : '')}><Icon name={p.mark} /></i>}
    </button>;
}

function Inventory() {
    const inv = use((s) => s.inv), eq = use((s) => s.eq), seen = use((s) => s.seen), max = use((s) => s.maxPets), slots = use((s) => s.slots), coins = use((s) => s.coins), rolls = use((s) => s.rolls);
    const [mode, setMode] = useState<'equip' | 'release'>('equip');
    const [odds, setOdds] = useState(false);
    const sorted = [...inv].sort((a, b) => (eq.includes(b.id) ? 1 : 0) - (eq.includes(a.id) ? 1 : 0) || instBonus(b) - instBonus(a));
    const fuse = fusable(inv), price = SLOT_PRICES[slots];
    return <>
        <div className="gum-pets__bar">
            <span><b>{inv.length}</b> / {max} pets · found <b>{seen.length}</b> of {PETS.length} kinds · {short(rolls)} eggs opened</span>
            {price !== undefined && <button type="button" className={'wk-btn wk-btn--sm ' + (coins >= price ? 'wk-btn--sun' : 'wk-btn--paper')} onClick={() => gumActions.buySlots()}>+10 room · {short(price)}</button>}
        </div>
        <div className="gum-pets__bar">
            <span>{mode === 'equip' ? `Tap a pet to take it along (up to ${MAX_EQUIPPED})` : 'Tap a pet to let it go for good'}</span>
            <span className="gum-pets__btns">
                <button type="button" className="wk-btn wk-btn--sm wk-btn--leaf" onClick={() => gumActions.equipBest()}>Best</button>
                <button type="button" className={'wk-btn wk-btn--sm ' + (mode === 'release' ? 'wk-btn--berry' : 'wk-btn--paper')} onClick={() => setMode(mode === 'release' ? 'equip' : 'release')}><Icon name="trash" />{mode === 'release' ? 'Done' : 'Release'}</button>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--paper" onClick={() => setOdds(!odds)}>Chances</button>
            </span>
        </div>
        {odds && <div className="gum-odds">{[...RARITY_ORDER].reverse().map((k) => <span key={k} className="gum-rar" style={{ '--rar': RARITY[k].col } as React.CSSProperties}>{RARITY[k].name} · {oneIn(k)}</span>)}<span className="gum-rar gum-rar--shiny">Shiny · 1 in 100</span></div>}
        {fuse.length > 0 && <div className="gum-fuse">
            <span><Icon raw={i_star} />{FUSE} of a kind fuse into a <b>shiny</b> (×{SHINY_BONUS} as strong):</span>
            {fuse.map((k) => <button key={k} type="button" className="wk-btn wk-btn--sm wk-btn--sun wk-pulse" onClick={() => gumActions.fuse(k)}>Shiny {petById(k)!.name}</button>)}
        </div>}
        {inv.length === 0 ? <p className="gum-empty">No pets yet. Eggs stand on some islands: walk up to one and press E. The first is here on Gum Meadow.</p>
            : <div className="gum-grid">{sorted.map((p) => <PetCard key={p.id} k={p.k} s={p.s} on={eq.includes(p.id)} mark={mode === 'release' ? 'close' : eq.includes(p.id) ? 'check' : null}
                act={() => (mode === 'release' ? gumActions.release(p.id) : gumActions.equip(p.id))} />)}</div>}
    </>;
}

function TradeTab() {
    const T = use((s) => s.trade), players = use((s) => s.players), inv = use((s) => s.inv);
    if (!T) return <>
        <p className="gum-shop__note">Swap pets with someone in this world. Both of you pick pets, both press Ready, and they change hands.</p>
        {players.length === 0 ? <p className="gum-empty">Nobody else is here. Trading needs an online world with a friend in it.</p>
            : <div className="gum-players">{players.map((p) => <div key={p.id} className="gum-row"><div className="gum-row__txt"><b>{p.name}</b></div>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--sky" onClick={() => gumActions.tradeAsk(p.id)}>Trade</button></div>)}</div>}
    </>;
    if (T.phase !== 'open') return <div className="gum-empty">
        {T.phase === 'out' ? <>Waiting for <b>{T.name}</b> to answer…</> : <><b>{T.name}</b> wants to trade pets with you.</>}
        <div className="gum-pets__btns" style={{ justifyContent: 'center', marginTop: 10 }}>
            {T.phase === 'in' && <button type="button" className="wk-btn wk-btn--leaf" onClick={() => gumActions.tradeAnswer(true)}>Trade</button>}
            <button type="button" className="wk-btn wk-btn--berry" onClick={() => (T.phase === 'in' ? gumActions.tradeAnswer(false) : gumActions.tradeCancel())}>{T.phase === 'in' ? 'No thanks' : 'Cancel'}</button>
        </div>
    </div>;
    const mine = T.mine.map((id) => inv.find((p) => p.id === id)).filter((p) => !!p);
    const rest = inv.filter((p) => !T.mine.includes(p.id)).sort((a, b) => instBonus(b) - instBonus(a));
    return <>
        <div className="gum-table">
            <div className={'gum-tside' + (T.ready ? ' is-ready' : '')}>
                <b>You give {T.ready && <span className="wk-tag wk-tag--leaf">Ready</span>}</b>
                <div className="gum-tgrid">{mine.length ? mine.map((p) => <PetCard key={p.id} k={p.k} s={p.s} small mark="close" act={() => gumActions.tradeToggle(p.id)} />) : <span className="gum-tnone">Tap your pets below</span>}</div>
            </div>
            <div className={'gum-tside' + (T.theirReady ? ' is-ready' : '')}>
                <b>{T.name} gives {T.theirReady && <span className="wk-tag wk-tag--leaf">Ready</span>}</b>
                <div className="gum-tgrid">{T.theirs.length ? T.theirs.map((c, i) => { const p = readCode(c); return p ? <PetCard key={i} k={p.k} s={p.s} small /> : null; }) : <span className="gum-tnone">Nothing yet</span>}</div>
            </div>
        </div>
        <div className="gum-pets__bar">
            <span>{T.ready ? (T.theirReady ? 'Swapping…' : `Waiting for ${T.name}`) : 'Changing anything un-readies you both'}</span>
            <span className="gum-pets__btns">
                <button type="button" className={'wk-btn wk-btn--sm ' + (T.ready ? 'wk-btn--paper' : 'wk-btn--leaf')} onClick={() => gumActions.tradeReady(!T.ready)}>{T.ready ? 'Not ready' : 'Ready'}</button>
                <button type="button" className="wk-btn wk-btn--sm wk-btn--berry" onClick={() => gumActions.tradeCancel()}>Cancel</button>
            </span>
        </div>
        <div className="gum-grid">{rest.map((p) => <PetCard key={p.id} k={p.k} s={p.s} act={() => gumActions.tradeToggle(p.id)} />)}</div>
    </>;
}

function Pets() {
    const tab = use((s) => s.petsOpen), coins = use((s) => s.coins), boost = use((s) => s.boost), asking = use((s) => s.trade?.phase === 'in');
    if (!tab) return null;
    const tabs: [PetsTab, string][] = [['pets', 'My pets'], ['trade', 'Trade']];
    return <div className="gum-overlay" onClick={(e) => { if (e.target === e.currentTarget) gumActions.pets(null); }}>
        <div className="gum-shop gum-pets wk-panel wk-pop-in" role="dialog" aria-label="Pets">
            <div className="gum-shop__head">
                <div className="wk-tabs">{tabs.map(([k, label]) => <button key={k} type="button" className={'wk-tab' + (tab === k ? ' is-on' : '')} onClick={() => gumActions.pets(k)}>{label}{k === 'trade' && asking && <i className="gum-dotnew" />}</button>)}</div>
                <span className="wk-tag wk-tag--sun">{multText(boost)} coins</span>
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
    return <div className="gum-ask wk-panel wk-drop-in">
        <span><b>{T.name}</b> wants to trade pets</span>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--leaf" onClick={() => gumActions.tradeAnswer(true)}>Trade</button>
        <button type="button" className="wk-btn wk-btn--sm wk-btn--berry" onClick={() => gumActions.tradeAnswer(false)}>No</button>
    </div>;
}

/** what just came out of the egg: a caption under the pets hanging in the air (the show itself is in the world) */
function HatchCaption() {
    const h = use((s) => s.hatch), touch = useTouch();
    if (!h) return null;
    const best = readCode(h.items[h.best]!.code)!, pet = petById(best.k)!, R = RARITY[pet.rarity], big = rank(pet.rarity) + (best.s ? 1 : 0);
    return <div key={h.id} className={'gum-hatch is-r' + Math.min(6, big) + (best.s ? ' is-shiny' : '')} style={{ '--rar': R.col } as React.CSSProperties}>
        {h.items.length > 1 && <div className="gum-hatch__row">{h.items.map((it, i) => { const c = readCode(it.code)!, p = petById(c.k)!; return <span key={i} className={'gum-mini' + (i === h.best ? ' is-best' : '')} style={{ '--rar': RARITY[p.rarity].col } as React.CSSProperties}>
            <PetFace pet={p} shiny={!!c.s} />{it.isNew && <i className="gum-new">NEW</i>}</span>; })}</div>}
        <span className="gum-rar gum-rar--big">{best.s ? 'Shiny ' : ''}{R.name}</span>
        <h2 className="gum-reveal__name">{best.s ? 'Shiny ' : ''}{pet.name}{h.items[h.best]!.isNew && <i className="gum-new gum-new--in">NEW!</i>}</h2>
        <p className="gum-reveal__sub">{oneIn(pet.rarity)}{best.s ? ' · shiny 1 in 100' : ''} · +{multText(instBonus(best)).slice(1)}× coins</p>
        <p className="gum-hatch__hint">{touch ? 'Tap Hatch to open another' : <>Hold <kbd className="wk-key wk-key--sm">E</kbd> to keep hatching</>}</p>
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
        <HatchCaption />
        <TradeAsk />
        <Shop />
        <Pets />
    </div>;
}
