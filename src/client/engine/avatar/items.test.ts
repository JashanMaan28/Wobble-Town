import { describe, expect, it } from 'vitest';
import type { Avatar } from '../../../shared/protocol';
import { BACKS, DEFAULT_AVATAR, FACEACCS, FACES, HAIRS, HATS, MODEL_BACKS, MODEL_FACEACC, MODEL_HAIRS, MODEL_HATS, MODEL_NECKS, MODEL_SHOULDERS, NECKS, NICE, SHOULDERS, fixAvatar, randomAvatar, type AvatarConfig } from './items';
import { seededRng } from '../math';

describe('fixAvatar', () => {
    it('fills a missing avatar with the default look and a random user name', () => {
        const a = fixAvatar(null);
        expect({ ...a, user: '' }).toEqual(DEFAULT_AVATAR);
        expect(a.user).toMatch(/^Wobbler\d{4}$/);
    });

    it('keeps valid fields and replaces bad ones', () => {
        const a = fixAvatar({ name: 'Bob', user: 'bob_99', hair: 'spiky', hat: 'sombrero', face: 'nope', skin: 'red', shirt: { style: 'cape', color: '#123456' }, pants: { style: 'shorts' }, back: 42 });
        expect(a.name).toBe('Bob');
        expect(a.user).toBe('bob_99');
        expect(a.hair).toBe('spiky');
        expect(a.hat).toBe('none');
        expect(a.face).toBe('smile');
        expect(a.skin).toBe(DEFAULT_AVATAR.skin);
        expect(a.shirt).toEqual({ style: 'tee', color: '#123456', color2: DEFAULT_AVATAR.shirt.color2, sleeves: 'short' });
        expect(a.pants.style).toBe('shorts');
        expect(a.back).toBe('none');
    });

    it('keeps shop items and packages it knows', () => {
        const a = fixAvatar({ hat: 'dreadcowl', back: 'phoenixwings', pkg: 'mecha' });
        expect([a.hat, a.back, a.pkg]).toEqual(['dreadcowl', 'phoenixwings', 'mecha']);
        expect(fixAvatar({ pkg: 'nope' }).pkg).toBe('none');
    });

    it('drops items that no longer exist and keeps older saves without the extras', () => {
        const a = fixAvatar({ hair: 'mohawk', hat: 'sombrero9', back: 'wings', faceAcc: 'eyepatch9', neck: 42 });
        expect(a.hair).toBe(DEFAULT_AVATAR.hair);
        expect(a.hat).toBe('none');
        expect(a.back).toBe('none');
        expect(a.faceAcc).toBe('none');
        expect(a.neck).toBe('none');
        expect(a.shoulder).toBe('none');
        expect(a.accColor).toBe(DEFAULT_AVATAR.accColor);
    });

    it('cuts long names and rejects odd user names', () => {
        const a = fixAvatar({ name: 'x'.repeat(50), user: 'no spaces allowed' });
        expect(a.name.length).toBe(20);
        expect(a.user).toMatch(/^Wobbler\d{4}$/);
    });

    it('leaves a random avatar as it is', () => {
        const rng = seededRng(7);
        for (let i = 0; i < 50; i++) {
            const r = randomAvatar('Bot ' + i, rng);
            expect(fixAvatar(r)).toEqual(r);
            expect(HAIRS).toContain(r.hair);
            expect(FACES).toContain(r.face);
        }
    });

    it('is assignable to the protocol Avatar', () => {
        const a: AvatarConfig = randomAvatar('X');
        const wire: Avatar = a;
        expect(JSON.parse(JSON.stringify(wire))).toEqual(a);
    });
});

describe('Blender-made items', () => {
    it('have one display name each, with no id shared by two kinds of item', () => {
        const ids = [...MODEL_HAIRS, ...MODEL_HATS, ...MODEL_FACEACC, ...MODEL_NECKS, ...MODEL_SHOULDERS, ...MODEL_BACKS];
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('are in the item lists, have names, and survive fixAvatar', () => {
        for (const [list, all, key] of [[MODEL_HAIRS, HAIRS, 'hair'], [MODEL_HATS, HATS, 'hat'], [MODEL_FACEACC, FACEACCS, 'faceAcc'], [MODEL_NECKS, NECKS, 'neck'], [MODEL_SHOULDERS, SHOULDERS, 'shoulder'], [MODEL_BACKS, BACKS, 'back']] as const) {
            for (const id of list) {
                expect(all).toContain(id);
                expect(NICE[id]).toBeTruthy();
                expect(fixAvatar({ [key]: id })[key]).toBe(id);
            }
        }
    });
});
