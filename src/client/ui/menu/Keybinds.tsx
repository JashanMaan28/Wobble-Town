// Settings → Keys: every action a player can rebind (engine/keys.ts), with its main key and a spare. Click a key, then
// press the new one (Esc cancels, Backspace empties it); click the key with a mouse button to bind that button. A key
// another action has asks first: swap the two, or take it and leave the other without it. Saved with the settings.

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useStore } from 'zustand';
import { KEY_ACTIONS, KEY_GROUPS, SLOTS, bindableCode, clashes, clearKey, keyLabel, ownerOf, setKey, slotsOf, type KeyMap } from '../../engine/keys';
import { settingsStore, updateSettings } from '../../state/settings';
import { Button, Panel, cx } from '../kit';

const labelOf = (id: string): string => KEY_ACTIONS.find((a) => a.id === id)?.label ?? id;

interface Slot { id: string; slot: number }
interface Ask extends Slot { code: string; other: string }

export function KeybindsPanel() {
    const keys = useStore(settingsStore, (s) => s.keys);
    const [listen, setListen] = useState<Slot | null>(null);
    const [ask, setAsk] = useState<Ask | null>(null);
    const [note, setNote] = useState('');
    // the left click that bound Left click also ends in a click event: that one mustn't start listening again
    const skipClick = useRef(false);
    const save = (k: KeyMap) => updateSettings({ keys: k });
    const shared = clashes(keys);
    const changed = Object.keys(keys).length > 0;

    const pick = (at: Slot, code: string) => {
        setListen(null);
        const other = ownerOf(keys, code, at.id);
        if (other) { setAsk({ ...at, code, other }); setNote(''); return; }
        save(setKey(keys, at.id, at.slot, code).map);
        setNote(`${labelOf(at.id)}: ${keyLabel(code)}`);
    };

    // while listening, the next key binds. Capture phase, so the menu never sees it (Esc cancels here, not the menu).
    useEffect(() => {
        if (!listen) return;
        const down = (e: KeyboardEvent) => {
            e.preventDefault(); e.stopImmediatePropagation();
            if (e.repeat) return;
            if (e.code === 'Escape') { setListen(null); return; }
            if (e.code === 'Backspace' || e.code === 'Delete') { save(clearKey(keys, listen.id, listen.slot)); setListen(null); setNote(`${labelOf(listen.id)}: key removed`); return; }
            if (!bindableCode(e.code)) { setNote(`${e.key || e.code} can't be a key here`); return; }
            pick(listen, e.code);
        };
        const swallow = (e: KeyboardEvent) => { e.stopImmediatePropagation(); };
        // a click anywhere but the waiting key cancels
        const away = (e: MouseEvent) => { if (!(e.target as Element | null)?.closest?.('[data-listening]')) setListen(null); };
        addEventListener('keydown', down, true);
        addEventListener('keyup', swallow, true);
        addEventListener('mousedown', away, true);
        return () => { removeEventListener('keydown', down, true); removeEventListener('keyup', swallow, true); removeEventListener('mousedown', away, true); };
    });

    const slotDown = (at: Slot, e: ReactMouseEvent) => {
        if (!listen || listen.id !== at.id || listen.slot !== at.slot) return;
        e.preventDefault(); e.stopPropagation();
        if (e.button === 0) skipClick.current = true;
        pick(at, 'Mouse' + e.button);
    };
    const slotClick = (at: Slot) => {
        if (skipClick.current) { skipClick.current = false; return; }
        setAsk(null); setNote('');
        setListen(listen && listen.id === at.id && listen.slot === at.slot ? null : at);
    };
    const answer = (mode: 'swap' | 'take' | null) => {
        if (!ask) return;
        setAsk(null);
        if (!mode) return;
        const old = slotsOf(keys, ask.id)[ask.slot]!;
        save(setKey(keys, ask.id, ask.slot, ask.code, mode).map);
        const other = labelOf(ask.other);
        setNote(mode === 'swap' && old ? `Swapped: ${other} is on ${keyLabel(old)} now` : `${other} has no ${keyLabel(ask.code)} now`);
    };
    const reset = () => { save({}); setListen(null); setAsk(null); setNote('Every key is back to its default'); };

    return (
        <Panel ribbon="Keys" icon="keyboard" tone="tang" className="setkeys"
            right={<Button size="sm" tone="paper" icon="refresh" disabled={!changed} onClick={reset}>Reset to defaults</Button>}>
            <p className="setkeys__how">Click a key, then press the new one. Click it with a mouse button to use that button. <b>Esc</b> cancels, <b>Backspace</b> removes it.</p>
            <p className="setkeys__note" role="status" aria-live="polite">{note}</p>
            <div className="setkeys__groups">
                {KEY_GROUPS.map((g) => (
                    <section key={g} className="setkeys__group" aria-label={g}>
                        <h4 className="setkeys__head">{g}</h4>
                        {KEY_ACTIONS.filter((a) => a.group === g).map((a) => {
                            const slots = slotsOf(keys, a.id);
                            const asking = ask?.id === a.id;
                            return (
                                <div key={a.id} className={cx('setkey', asking && 'is-asking')}>
                                    <div className="setkey__text"><span className="setkey__name">{a.label}</span>{a.hint && <small>{a.hint}</small>}</div>
                                    <div className="setkey__slots">
                                        {Array.from({ length: SLOTS }, (_, i) => {
                                            const code = slots[i]!, on = listen?.id === a.id && listen.slot === i;
                                            const also = code ? (shared.get(code) ?? []).filter((x) => x !== a.id) : [];
                                            return (
                                                <button key={i} type="button" data-listening={on ? '' : undefined} data-sfx="off"
                                                    className={cx('setkey__cap', !code && 'is-empty', on && 'is-on', also.length > 0 && 'is-clash', i > 0 && 'is-spare')}
                                                    title={also.length ? `Also ${also.map(labelOf).join(', ')}'s key` : undefined}
                                                    aria-label={`${a.label}, ${i ? 'spare' : 'main'} key: ${code ? keyLabel(code) : 'none'}${on ? '. Press a key' : ''}`}
                                                    onMouseDown={(e) => slotDown({ id: a.id, slot: i }, e)}
                                                    onContextMenu={(e) => { if (on) e.preventDefault(); }}
                                                    onAuxClick={(e) => { if (on) e.preventDefault(); }}
                                                    onClick={() => slotClick({ id: a.id, slot: i })}>
                                                    {on ? 'Press a key…' : code ? keyLabel(code) : i ? '+' : '—'}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {asking && ask && (
                                        <div className="setkey__ask" role="alertdialog" aria-label="That key is taken">
                                            <span><b>{keyLabel(ask.code)}</b> is {labelOf(ask.other)}'s key.</span>
                                            <span className="setkey__btns">
                                                <Button size="sm" tone="leaf" onClick={() => answer('swap')} autoFocus>Swap them</Button>
                                                <Button size="sm" tone="sun" onClick={() => answer('take')}>Take it</Button>
                                                <Button size="sm" tone="paper" onClick={() => answer(null)}>Cancel</Button>
                                            </span>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </section>
                ))}
            </div>
        </Panel>
    );
}
