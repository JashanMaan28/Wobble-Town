import { describe, expect, it } from 'vitest';
import { SHOP, SHOP_ITEMS, premiumIn, stripUnowned } from './shop';

describe('the shop list', () => {
    it('has unique ids, names and sensible prices', () => {
        expect(SHOP.size).toBe(SHOP_ITEMS.length);
        for (const it of SHOP_ITEMS) {
            expect(it.name.length).toBeGreaterThan(2);
            expect(Number.isInteger(it.price) && it.price > 0).toBe(true);
        }
    });
});

describe('stripUnowned', () => {
    const av = { name: 'a', user: 'a', hat: 'dreadcowl', back: 'phoenixwings', neck: 'scarf', pkg: 'none' };
    it('takes off shop items not owned, and keeps free ones', () => {
        expect(stripUnowned(av, [])).toMatchObject({ hat: 'none', back: 'none', neck: 'scarf' });
        expect(stripUnowned(av, null)).toMatchObject({ hat: 'none', back: 'none' });
        expect(stripUnowned(av, ['dreadcowl'])).toMatchObject({ hat: 'dreadcowl', back: 'none' });
    });
    it('hands back the same look when nothing changes', () => {
        expect(stripUnowned(av, new Set(['dreadcowl', 'phoenixwings']))).toBe(av);
        expect(premiumIn(av)).toEqual(['dreadcowl', 'phoenixwings']);
    });
    it('ignores an item worn in the wrong slot', () => {
        expect(stripUnowned({ hat: 'phoenixwings' }, [])).toEqual({ hat: 'phoenixwings' });
    });
});
