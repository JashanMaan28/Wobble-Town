import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, KEY_ACTIONS, bindableCode, clashes, cleanKeys, clearKey, keyCapOf, keyLabel, keysFor, ownerOf, setKey, slotsOf } from './keys';
import { rekey } from '../ui/common/keys';

describe('keybinds', () => {
    it('start on the defaults, with nothing saved and no clashes', () => {
        expect(keysFor({}, 'use')).toEqual(['KeyE']);
        expect(slotsOf({}, 'jump')).toEqual(['Space', '']);
        expect(keysFor({}, 'mouse2')).toEqual(['Mouse2']);
        expect(clashes({}).size).toBe(0);
        // every action Settings lists has a default
        for (const a of KEY_ACTIONS) expect(DEFAULT_BINDINGS[a.id], a.id).toBeDefined();
    });

    it('a free key just binds, and right click can become K', () => {
        const { map, other } = setKey({}, 'mouse2', 0, 'KeyK');
        expect(other).toBeNull();
        expect(keysFor(map, 'mouse2')).toEqual(['KeyK']);
        expect(ownerOf(map, 'Mouse2')).toBe('camDrag');   // right-drag still turns the camera
        expect(keyCapOf(map, 'mouse2')).toBe('K');
    });

    it('a key another action has: swap gives it the old key, take leaves it without', () => {
        const swap = setKey({}, 'jump', 0, 'KeyE', 'swap');
        expect(swap.other).toBe('use');
        expect(keysFor(swap.map, 'jump')).toEqual(['KeyE']);
        expect(keysFor(swap.map, 'use')).toEqual(['Space']);
        const take = setKey({}, 'jump', 0, 'KeyE', 'take');
        expect(keysFor(take.map, 'use')).toEqual([]);
        expect(keyCapOf(take.map, 'use')).toBe('—');
        expect(clashes(swap.map).size + clashes(take.map).size).toBe(0);
    });

    it('a spare slot works, and the same key in both slots moves instead of doubling', () => {
        const m = setKey({}, 'use', 1, 'KeyF').map;
        expect(keysFor(m, 'use')).toEqual(['KeyE', 'KeyF']);
        const moved = setKey(m, 'use', 0, 'KeyF').map;
        expect(slotsOf(moved, 'use')).toEqual(['KeyF', 'KeyE']);
    });

    it('only saves what differs from the defaults', () => {
        const m = setKey({}, 'use', 0, 'KeyF').map;
        expect(Object.keys(m)).toEqual(['use']);
        expect(setKey(m, 'use', 0, 'KeyE').map).toEqual({});
        expect(clearKey({}, 'jump', 0)).toEqual({ jump: ['', ''] });
    });

    it('never binds Escape, Backspace or nonsense', () => {
        for (const c of ['Escape', 'Backspace', 'Delete', 'MetaLeft', '', 'Mouse9', 'KeyAA']) expect(bindableCode(c), c).toBe(false);
        for (const c of ['KeyK', 'Mouse4', 'F5', 'Numpad1', 'ShiftLeft', 'Quote']) expect(bindableCode(c), c).toBe(true);
        expect(setKey({}, 'jump', 0, 'Escape').map).toEqual({});
        expect(setKey({}, 'nope', 0, 'KeyK').map).toEqual({});
    });

    it('cleans a saved map', () => {
        expect(cleanKeys({ use: ['KeyF', 'Escape', 'KeyG'], nope: ['KeyK'], jump: 'Space', chat: ['Slash', 'Enter'] })).toEqual({ use: ['KeyF', ''] });
        expect(cleanKeys({ use: ['KeyF', 'KeyF'] })).toEqual({ use: ['KeyF', ''] });
        expect(cleanKeys(null)).toEqual({});
        expect(cleanKeys([1, 2])).toEqual({});
    });

    it('finds clashes a hand-edited save can have', () => {
        const c = clashes(cleanKeys({ jump: ['KeyE', ''] }));
        expect(c.get('KeyE')).toEqual(['jump', 'use']);
    });

    it('names keys the way hints show them', () => {
        expect(keyLabel('KeyE')).toBe('E');
        expect(keyLabel('Digit3')).toBe('3');
        expect(keyLabel('Mouse2')).toBe('Right click');
        expect(keyLabel('ShiftLeft')).toBe('Shift');
        expect(keyLabel('Slash')).toBe('/');
        expect(keyLabel('Numpad5')).toBe('Num 5');
    });

    it('puts the player\'s keys into the town\'s hints', () => {
        const cap = (id: string) => keyCapOf(setKey(setKey({}, 'use', 0, 'KeyF').map, 'forward', 0, 'KeyZ').map, id);
        expect(rekey('W/S drive · A/D steer · H horn · E get out', cap)).toBe('Z/S drive · A/D steer · H horn · F get out');
        expect(rekey('Riding along · E or Space to get out', cap)).toBe('Riding along · F or Space to get out');
        expect(rekey('W to speed up · take off at 70 mph', cap)).toBe('Z to speed up · take off at 70 mph');
        expect(rekey('STALL! W for more speed', cap)).toBe('STALL! Z for more speed');
        expect(rekey('Space to lift off!', (id) => (id === 'jump' ? 'J' : '?'))).toBe('J to lift off!');
    });
});
