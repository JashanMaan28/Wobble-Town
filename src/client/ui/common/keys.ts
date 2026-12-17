// The player's keys for hints and the town's menu keys: "Press E" says whatever Interact is bound to now.

import { useStore } from 'zustand';
import { keyCapOf, keysFor } from '../../engine/keys';
import { settingsStore } from '../../state/settings';

/** an action's main key as hints show it ('E', 'Right click', '—' when it has none) */
export const keyCap = (id: string): string => keyCapOf(settingsStore.getState().keys, id);

/** the same, kept up to date in a component */
export const useKeyCap = (id: string): string => useStore(settingsStore, (s) => keyCapOf(s.keys, id));

/** is this key (a KeyboardEvent.code, or 'Mouse2' and so on) one of the action's keys now? */
export const isKeyFor = (id: string, code: string): boolean => keysFor(settingsStore.getState().keys, id).includes(code);

/** the town's hints name the default keys: say the player's own (Settings → Keys) instead */
export function rekey(h: string, cap: (id: string) => string = keyCap): string {
    return h
        .replace(/\bW\/S\b/, `${cap('forward')}/${cap('back')}`)
        .replace(/\bA\/D\b/, `${cap('left')}/${cap('right')}`)
        .replace(/\bH horn\b/, `${cap('horn')} horn`)
        .replace(/\bE (get out|or)\b/, (_, w: string) => `${cap('use')} ${w}`)
        .replace(/\bSpace (to|climb)\b/g, (_, w: string) => `${cap('jump')} ${w}`)
        .replace(/\bShift dive\b/, `${cap('sprint')} dive`)
        .replace(/(^|[!·] )W (to|for)\b/g, (_, pre: string, w: string) => `${pre}${cap('forward')} ${w}`);
}
