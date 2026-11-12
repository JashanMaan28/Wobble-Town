import { describe, expect, it } from 'vitest';
import type { Avatar } from '../../../shared/protocol';
import { DEFAULT_AVATAR, FACES, HAIRS, fixAvatar, randomAvatar, type AvatarConfig } from './items';
import { seededRng } from '../math';

describe('fixAvatar', () => {
    it('fills a missing avatar with the default look and a random user name', () => {
        const a = fixAvatar(null);
        expect({ ...a, user: '' }).toEqual(DEFAULT_AVATAR);
        expect(a.user).toMatch(/^Wobbler\d{4}$/);
    });

    it('keeps valid fields and replaces bad ones', () => {
        const a = fixAvatar({ name: 'Bob', user: 'bob_99', hair: 'mohawk', hat: 'sombrero', face: 'nope', skin: 'red', shirt: { style: 'cape', color: '#123456' }, pants: { style: 'shorts' }, back: 42 });
        expect(a.name).toBe('Bob');
        expect(a.user).toBe('bob_99');
        expect(a.hair).toBe('mohawk');
        expect(a.hat).toBe('none');
        expect(a.face).toBe('smile');
        expect(a.skin).toBe(DEFAULT_AVATAR.skin);
        expect(a.shirt).toEqual({ style: 'tee', color: '#123456', color2: DEFAULT_AVATAR.shirt.color2, sleeves: 'short' });
        expect(a.pants.style).toBe('shorts');
        expect(a.back).toBe('none');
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
