import { describe, expect, it } from 'vitest';
import { SHOP, SHOP_ITEMS, pickItem, premiumIn, premiumPickIn, stripPick, stripUnowned } from './shop';

describe('the shop list', () => {
    it('has unique ids, names and sensible prices', () => {
        expect(SHOP.size).toBe(SHOP_ITEMS.length);
        for (const it of SHOP_ITEMS) {
            expect(it.name.length).toBeGreaterThan(2);
            expect(Number.isInteger(it.price) && it.price > 0).toBe(true);
        }
    });
    it('sells the five Wobble Gum passes for 1000 Wobux each, and they are never worn', () => {
        const passes = SHOP_ITEMS.filter((i) => i.slot === 'gumpass');
        expect(passes.map((p) => p.id).sort()).toEqual(['gum_auto', 'gum_fast', 'gum_luck', 'gum_trash', 'gum_x10']);
        for (const p of passes) expect(p.price).toBe(1000);
        expect(stripUnowned({ hat: 'gum_fast' }, [])).toEqual({ hat: 'gum_fast' });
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

describe('minigame cosmetics (premium soccer skins)', () => {
    it('sells the Kraken (epic, 5000 Wobux) and Mr. Sigma (legendary, 100000 Wobux) as soccer skins, never worn on the avatar', () => {
        expect(SHOP.get('soccer_kraken')).toEqual({ id: 'soccer_kraken', slot: 'soccerskin', name: 'Kraken', price: 5000, tier: 'epic' });
        expect(SHOP.get('soccer_sigma')).toEqual({ id: 'soccer_sigma', slot: 'soccerskin', name: 'Mr. Sigma', price: 100000, tier: 'legendary' });
        expect(stripUnowned({ hat: 'soccer_kraken' }, [])).toEqual({ hat: 'soccer_kraken' });
    });
    it('knows which lobby choices are sold: only in their own game and key', () => {
        expect(pickItem('soccer', 'skin', 'soccer_kraken')?.id).toBe('soccer_kraken');
        expect(pickItem('soccer', 'hat', 'soccer_kraken')).toBeUndefined();
        expect(pickItem('smash', 'skin', 'soccer_kraken')).toBeUndefined();
        expect(pickItem('soccer', 'skin', 'classic')).toBeUndefined();
        expect(pickItem('soccer', 'skin', 'fedora')).toBeUndefined();   // an avatar item isn't a soccer skin
        expect(premiumPickIn('soccer', { skin: 'soccer_kraken', hat: 'crown' })).toBe(true);
        expect(premiumPickIn('soccer', { skin: 'gold' })).toBe(false);
        expect(premiumPickIn('soccer', null)).toBe(false);
        expect(premiumPickIn('soccer', ['soccer_kraken'])).toBe(false);
    });
    it('swaps an unowned premium skin for the default, and leaves the rest alone', () => {
        const pick = { skin: 'soccer_kraken', hat: 'crown', boots: 'none', acc: 'none' };
        expect(stripPick('soccer', pick, null)).toEqual({ ...pick, skin: 'classic' });
        expect(stripPick('soccer', pick, ['fedora'])).toEqual({ ...pick, skin: 'classic' });
        expect(stripPick('soccer', pick, ['soccer_kraken'])).toBe(pick);
        expect(stripPick('soccer', pick, new Set(['soccer_kraken']))).toBe(pick);
        expect(stripPick('smash', pick, null)).toBe(pick);
        const free = { skin: 'gold' };
        expect(stripPick('soccer', free, null)).toBe(free);
        expect(stripPick('soccer', 'x', null)).toBe('x');
    });
});
