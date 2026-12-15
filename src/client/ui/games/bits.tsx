// Lobby pieces: the how-to-play list (key caps, or the buttons on a phone) and Enter to start.

import { useEffect } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import type { MinigameDef } from '../../games/types';
import { Icon, Key } from '../kit';
import { Section } from './LobbyFrame';

/** "W/S" as two key caps; anything longer ("Hold right mouse") as one wide cap */
const keyCaps = (k: string) => (k.length <= 16 && k.includes('/') ? k.split('/').map((x) => x.trim()).filter(Boolean).map((x) => <Key key={x} wide={x.length > 5}>{x}</Key>) : <Key wide>{k}</Key>);

/** how to play: what to do, and the keys (or the buttons on a phone); a row with no keys is a tip */
export function Controls({ def }: { def: MinigameDef }) {
    const touch = useStore(hudStore, (s) => s.touch);
    if (!def.controls.length) return null;
    return (
        <Section className="controls" title="How to play" icon="joystick">
            <div className="ctlgrid">
                {def.controls.map(([what, keys, tap]) => {
                    const k = touch ? tap : keys;
                    return k
                        ? <div key={what} className="ctlrow"><span>{what}</span><span className="ctlrow__keys">{keyCaps(k)}</span></div>
                        : <div key={what} className="ctlrow ctlrow--tip"><Icon name="bulb" /><span>{what}</span></div>;
                })}
            </div>
        </Section>
    );
}

/** Enter starts (unless a text field or a button has focus: then it's theirs) */
export function useEnter(fn: () => void): void {
    useEffect(() => {
        const on = (e: KeyboardEvent) => {
            if (e.key !== 'Enter' || e.repeat) return;
            const a = document.activeElement as HTMLElement | null;
            if (a && (a.tagName === 'INPUT' || a.tagName === 'BUTTON' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;
            e.preventDefault();
            fn();
        };
        addEventListener('keydown', on);
        return () => removeEventListener('keydown', on);
    });
}
