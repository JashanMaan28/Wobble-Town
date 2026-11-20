// Wobble Chess's HUD: CAG's Godot UI as it is, in Godot's default theme (Open Sans SemiBold 16, dark translucent
// boxes): the status label top left, one dropdown per tier with Ready and Standard army top right, the piece-card
// strip along the bottom, the hotseat handoff cover and the "Promote to…" choice. The main page draws its own panels
// into chessUi.el, which this puts on screen.

import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import '@fontsource/open-sans/600.css';
import { chessActions, chessStore, chessUi, type ChessHud, type PaletteTier, type PieceCard } from './store';
import './hud.css';

const use = <T,>(f: (s: ChessHud) => T): T => useStore(chessStore, f);

function Picker({ t }: { t: PaletteTier }) {
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const close = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('pointerdown', close, true);
        window.addEventListener('keydown', esc, true);
        return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc, true); };
    }, [open]);
    const shown = t.items.find((i) => i.id === t.shown);
    const all = t.items.every((i) => i.disabled);
    return (
        <div className="chess-opt" ref={root}>
            <button className={'chess-btn chess-optbtn' + (open ? ' is-down' : '')} disabled={all && !open} onClick={() => setOpen(!open)}>
                <span>{shown ? shown.label : t.tier}</span>
                <svg className="chess-arrow" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 L6 8 L9.5 4.5" /></svg>
            </button>
            {open && (
                <div className="chess-popup" role="listbox">
                    <div className="chess-item is-off">{t.tier}</div>
                    {t.items.map((i) => (
                        <div key={i.id} className={'chess-item' + (i.disabled ? ' is-off' : '') + (i.id === t.shown ? ' is-on' : '')} title={i.desc}
                            onClick={() => { if (i.disabled) return; setOpen(false); chessActions.pick(i.id); }}>{i.label}</div>
                    ))}
                </div>
            )}
        </div>
    );
}

function Card({ p }: { p: PieceCard }) {
    return (
        <div className={'chess-panel chess-card' + (p.stone ? ' is-stone' : '')} title={p.desc}>
            <div className="chess-label">{p.name}</div>
            <div className="chess-bar"><div style={{ width: `${(p.maxHp > 0 ? p.hp / p.maxHp : 0) * 100}%` }} /></div>
            <div className="chess-label">HP {p.hp}/{p.maxHp}</div>
            {p.lines.map((l, i) => <div key={i} className="chess-label is-dim">{l}</div>)}
        </div>
    );
}

function HomeUi() {
    const host = useRef<HTMLDivElement>(null);
    const screen = use((s) => s.screen);
    useEffect(() => {
        const el = chessUi.el;
        if (screen !== 'home' || !el || !host.current) return;
        host.current.appendChild(el);
        return () => { el.remove(); };
    }, [screen]);
    return <div className="chess-homehost" ref={host} />;
}

export function Hud() {
    const s = use((x) => x);
    return (
        <div className="chess-hud">
            <HomeUi />
            {s.screen === 'loading' && <div className="chess-loading"><div className="chess-label">Loading...</div></div>}
            {s.screen === 'match' && (
                <>
                    <div className="chess-status chess-label">{s.status}</div>
                    {s.note && <div className="chess-note chess-label">{s.note}</div>}
                    {s.keys && (
                        <div className="chess-keys">
                            <button className="chess-btn" onClick={() => chessActions.newBoard()}>New board</button>
                            <button className="chess-btn" onClick={() => chessActions.mainPage()}>Main page</button>
                        </div>
                    )}
                    {s.palette && (
                        <div className="chess-side">
                            {s.palette.map((t) => <Picker key={t.tier} t={t} />)}
                            {s.ready && <button className="chess-btn chess-ready" disabled={s.ready.disabled} onClick={() => chessActions.ready()}>{s.ready.text}</button>}
                            {s.standardArmy && <button className="chess-btn chess-std" title="Testing: deploy the classic chess set." onClick={() => chessActions.standardArmy()}>Standard army</button>}
                        </div>
                    )}
                    {s.cards && (
                        <div className="chess-panel chess-cards">
                            <div className="chess-cardside chess-label">
                                {s.cards.side}<br />Mana {s.cards.mana}{s.cards.bounties > 0 && <><br />Bounties {s.cards.bounties}</>}
                            </div>
                            <div className="chess-row">{s.cards.pieces.map((p) => <Card key={p.key} p={p} />)}</div>
                        </div>
                    )}
                    {s.promotion && (
                        <div className="chess-center">
                            <div className="chess-panel chess-promo">
                                <div className="chess-label is-mid">Promote to…</div>
                                {s.promotion.map((p) => <button key={p.id} className="chess-btn" title={p.desc} onClick={() => chessActions.promote(p.id)}>{p.name}</button>)}
                            </div>
                        </div>
                    )}
                    {s.handoff && (
                        <div className="chess-handoff" onPointerDown={(e) => { if (e.button === 0) chessActions.handoff(); }}>
                            <div className="chess-label">{s.handoff}</div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
