// Keybinds: the built-in actions' default keys, which of them a player may rebind (Settings → Keys), and the pure
// rules for changing them. No DOM here, so it runs in tests.
//
// A key is a KeyboardEvent.code ('KeyE', 'Space', 'ShiftLeft') or a mouse button as 'Mouse0' (left), 'Mouse1'
// (middle), 'Mouse2' (right), 'Mouse3'/'Mouse4' (the side buttons). The engine's Input treats both the same way, so
// "right click" can become K and Jump can become a side button.
//
// A player's keybinds are saved with the other settings as a KeyMap: for each action they changed, its two slots
// (the main key and a spare, '' for an empty slot). Actions left alone aren't in it, so a new default reaches them.

export type KeyMap = Record<string, string[]>;

/** every built-in action's default keys (the engine binds these; minigames add their own with Input.bind) */
export const DEFAULT_BINDINGS: Record<string, string[]> = {
    forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA'], right: ['KeyD'],
    turnLeft: ['ArrowLeft'], turnRight: ['ArrowRight'],
    jump: ['Space'], use: ['KeyE'], sprint: ['ShiftLeft', 'ShiftRight'], shiftLock: ['ControlLeft', 'ControlRight'],
    zoomIn: ['KeyI'], zoomOut: ['KeyO'],
    emote1: ['Digit1'], emote2: ['Digit2'], emote3: ['Digit3'], emote4: ['Digit4'], emote5: ['Digit5'],
    chat: ['Slash', 'Enter'], menu: ['Escape'], players: ['Tab'], horn: ['KeyH'],
    // the mouse buttons as actions: games read 'mouse0' (left: fire, punch, swing) and 'mouse2' (right: aim, block)
    mouse0: ['Mouse0'], mouse1: ['Mouse1'], mouse2: ['Mouse2'], mouse3: ['Mouse3'], mouse4: ['Mouse4'],
    // hold to turn the camera by moving the mouse (left-drag too, when that setting is on)
    camDrag: ['Mouse2'],
    // the town's menus (ui/wiring.ts reads these)
    games: ['KeyG'], phone: ['KeyP'], map: ['KeyM'],
};

export type KeyGroup = 'Move' | 'Camera' | 'Actions' | 'Menus';

export interface KeyAction {
    id: string;
    label: string;
    group: KeyGroup;
    /** a few words on where it's used */
    hint?: string;
}

/** the actions a player can rebind, in the order Settings lists them */
export const KEY_ACTIONS: readonly KeyAction[] = [
    { id: 'forward', label: 'Walk forward', group: 'Move' },
    { id: 'back', label: 'Walk back', group: 'Move' },
    { id: 'left', label: 'Walk left', group: 'Move' },
    { id: 'right', label: 'Walk right', group: 'Move' },
    { id: 'jump', label: 'Jump', group: 'Move' },
    { id: 'sprint', label: 'Sprint', group: 'Move' },
    { id: 'camDrag', label: 'Turn camera', group: 'Camera', hint: 'Hold and move the mouse' },
    { id: 'turnLeft', label: 'Turn camera left', group: 'Camera' },
    { id: 'turnRight', label: 'Turn camera right', group: 'Camera' },
    { id: 'zoomIn', label: 'Zoom in', group: 'Camera' },
    { id: 'zoomOut', label: 'Zoom out', group: 'Camera' },
    { id: 'shiftLock', label: 'Shift Lock', group: 'Camera', hint: 'Lock the mouse and face forward' },
    { id: 'use', label: 'Interact', group: 'Actions', hint: 'Doors, seats, shops, games' },
    { id: 'mouse0', label: 'Main action', group: 'Actions', hint: 'Fire, punch, swing, paint' },
    { id: 'mouse2', label: 'Second action', group: 'Actions', hint: 'Aim, block, set' },
    { id: 'horn', label: 'Car horn', group: 'Actions' },
    { id: 'emote1', label: 'Wave', group: 'Actions', hint: 'Emote' },
    { id: 'emote2', label: 'Dance', group: 'Actions', hint: 'Emote' },
    { id: 'emote3', label: 'Cheer', group: 'Actions', hint: 'Emote' },
    { id: 'emote4', label: 'Point', group: 'Actions', hint: 'Emote' },
    { id: 'emote5', label: 'Laugh', group: 'Actions', hint: 'Emote' },
    { id: 'chat', label: 'Chat', group: 'Menus' },
    { id: 'games', label: 'Games', group: 'Menus' },
    { id: 'phone', label: 'Phone', group: 'Menus' },
    { id: 'map', label: 'Map', group: 'Menus' },
    { id: 'players', label: 'People list', group: 'Menus', hint: 'Show or hide it' },
];

export const KEY_GROUPS: readonly KeyGroup[] = ['Move', 'Camera', 'Actions', 'Menus'];

const ACTION_IDS = new Set(KEY_ACTIONS.map((a) => a.id));
export const isKeyAction = (id: string): boolean => ACTION_IDS.has(id);

/** how many keys each action can have: a main one and a spare */
export const SLOTS = 2;

const CODE_RE = /^(Key[A-Z]|Digit[0-9]|Numpad[A-Za-z0-9]+|F([1-9]|1[0-9]|2[0-4])|Arrow(Up|Down|Left|Right)|Mouse[0-4]|Space|Enter|Tab|Insert|Home|End|PageUp|PageDown|CapsLock|(Shift|Control|Alt)(Left|Right)|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash|IntlRo|IntlYen|ContextMenu)$/;

/** a key a player may bind (Escape opens the menu and Backspace/Delete clear a key, so those never bind) */
export const bindableCode = (code: unknown): code is string => typeof code === 'string' && CODE_RE.test(code);

/** an action's two slots, as the player has them now ('' = empty) */
export function slotsOf(map: KeyMap, id: string): string[] {
    const s = (map[id] ?? DEFAULT_BINDINGS[id] ?? []).slice(0, SLOTS);
    while (s.length < SLOTS) s.push('');
    return s;
}

/** an action's keys now (no empty slots) */
export const keysFor = (map: KeyMap, id: string): string[] => slotsOf(map, id).filter(Boolean);

/** Turn camera is held while the mouse moves, so it shares its key with anything (right click: drag, and aim) */
const SHARES = 'camDrag';
/** can these two actions have the same key? */
const canShare = (a: string, b: string): boolean => a === SHARES || b === SHARES;

/** the action that has this key now and can't share it with `except` (null: it's free for `except`) */
export function ownerOf(map: KeyMap, code: string, except?: string): string | null {
    for (const a of KEY_ACTIONS) if (a.id !== except && !(except && canShare(a.id, except)) && slotsOf(map, a.id).includes(code)) return a.id;
    return null;
}

/** every key two or more actions share that they shouldn't (only a hand-edited save or an old one can have these) */
export function clashes(map: KeyMap): Map<string, string[]> {
    const by = new Map<string, string[]>();
    for (const a of KEY_ACTIONS) if (a.id !== SHARES) for (const c of keysFor(map, a.id)) by.set(c, [...(by.get(c) ?? []), a.id]);
    for (const [c, ids] of by) if (ids.length < 2) by.delete(c);
    return by;
}

/** drop actions that are back to their defaults, so they follow any new default */
function tidy(map: KeyMap): KeyMap {
    const out: KeyMap = {};
    for (const a of KEY_ACTIONS) {
        const s = map[a.id];
        if (!s) continue;
        const def = slotsOf({}, a.id);
        if (s.length === def.length && s.every((c, i) => c === def[i])) continue;
        out[a.id] = s.slice();
    }
    return out;
}

/**
 * Put `code` in one of an action's slots. If another action has that key: `swap` gives it the key this slot had
 * (or nothing, if the slot was empty); `take` just takes the key away from it. Returns the new map and the action
 * that lost the key (null if nobody had it).
 */
export function setKey(map: KeyMap, id: string, slot: number, code: string, mode: 'swap' | 'take' = 'swap'): { map: KeyMap; other: string | null } {
    if (!isKeyAction(id) || slot < 0 || slot >= SLOTS || !bindableCode(code)) return { map, other: null };
    const next: KeyMap = { ...map };
    const mine = slotsOf(next, id), old = mine[slot]!;
    if (old === code) return { map, other: null };
    let other: string | null = null;
    for (const a of KEY_ACTIONS) {
        if (a.id === id || canShare(a.id, id)) continue;
        const s = slotsOf(next, a.id), i = s.indexOf(code);
        if (i < 0) continue;
        other ??= a.id;
        // a swap never gives it a key it already has in its other slot
        s[i] = mode === 'swap' && !s.includes(old) ? old : '';
        next[a.id] = s;
    }
    // the same key in this action's other slot moves over
    const j = mine.indexOf(code);
    if (j >= 0) mine[j] = mode === 'swap' ? old : '';
    mine[slot] = code;
    next[id] = mine;
    return { map: tidy(next), other };
}

/** empty one of an action's slots */
export function clearKey(map: KeyMap, id: string, slot: number): KeyMap {
    if (!isKeyAction(id) || slot < 0 || slot >= SLOTS) return map;
    const s = slotsOf(map, id);
    s[slot] = '';
    return tidy({ ...map, [id]: s });
}

/** a saved KeyMap, checked: only actions there are, only keys that bind, two slots each */
export function cleanKeys(raw: unknown): KeyMap {
    const out: KeyMap = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!isKeyAction(id) || !Array.isArray(v)) continue;
        const s = v.slice(0, SLOTS).map((c) => (bindableCode(c) ? c : ''));
        while (s.length < SLOTS) s.push('');
        if (s[0] && s[0] === s[1]) s[1] = '';
        out[id] = s;
    }
    return tidy(out);
}

const NAMED: Record<string, string> = {
    Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', IntlBackslash: '\\', CapsLock: 'Caps',
    ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Alt', AltRight: 'Right Alt',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'Page Up', PageDown: 'Page Down', ContextMenu: 'Menu',
    Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', Escape: 'Esc',
};

/** what a key is called on screen: 'E', 'Space', 'Right click' */
export function keyLabel(code: string): string {
    if (!code) return '';
    if (NAMED[code]) return NAMED[code]!;
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
    return code;
}

/** an action's main key as it shows in hints ('—' when it has none) */
export function keyCapOf(map: KeyMap, id: string): string {
    const k = keysFor(map, id)[0];
    return k ? keyLabel(k) : '—';
}
