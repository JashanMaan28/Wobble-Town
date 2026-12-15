import { describe, expect, it } from 'vitest';
import { parseAdminUsers } from './admins';

describe('ADMIN_USERS', () => {
    it('reads usernames however they were pasted', () => {
        const want = ['wobblebloxowner', 'the_goat_jashan'];
        for (const raw of [
            'wobblebloxowner, the_goat_jashan',
            '"wobblebloxowner, the_goat_jashan"',
            '"wobblebloxowner", "the_goat_jashan"',
            '@WobbleBloxOwner;@The_Goat_Jashan',
            ' wobblebloxowner\n\tthe_goat_jashan​ ',
            '["wobblebloxowner","the_goat_jashan"]',
        ]) expect([...parseAdminUsers(raw)], raw).toEqual(want);
    });

    it('is empty when unset, and skips what can\'t be a username', () => {
        expect(parseAdminUsers(undefined).size).toBe(0);
        expect(parseAdminUsers('').size).toBe(0);
        expect([...parseAdminUsers('ab, okname, waytoolongusername1')]).toEqual(['okname']);
    });
});
