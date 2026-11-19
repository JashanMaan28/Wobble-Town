import { describe, expect, it } from 'vitest';
import { cleanName, cleanText, nameIsBad, textIsBad } from './filter';

describe('cleanText', () => {
    it('keeps clean text as it is', () => {
        for (const t of ['hello there', 'what a class assist', 'cocktail party', 'hi  :)  ']) expect(cleanText(t)).toBe(t);
    });
    it('hides whole bad words with the same number of #', () => {
        expect(cleanText('you ass')).toBe('you ###');
        expect(cleanText('oh damn it')).toBe('oh #### it');
    });
    it('catches strong words inside longer words, leetspeak, accents and stretching', () => {
        expect(cleanText('xxfuckxx')).toBe('########');
        expect(cleanText('sh1t')).toBe('####');
        expect(cleanText('fuuuuck off')).toBe('####### off');
        expect(cleanText('shït')).toBe('####');
        expect(cleanText('@ss')).toBe('###');
    });
    it('catches spaced-out letters and split phrases', () => {
        expect(cleanText('f u c k you')).toBe('# # # # you');
        expect(cleanText('go kill your self')).toBe('go #### #### ####');
        expect(cleanText('k y s')).toBe('# # #');
    });
    it('textIsBad tells whether anything changed', () => {
        expect(textIsBad('hello')).toBe(false);
        expect(textIsBad('shit')).toBe(true);
    });
});

describe('names', () => {
    it('catches bad names however they are written', () => {
        for (const n of ['BigAss', 'xx_shit_xx', 'F U C K', 'b1tch', 'Dick']) expect(nameIsBad(n)).toBe(true);
    });
    it('lets normal names through', () => {
        for (const n of ['Wobbler1234', 'Cassie', 'class_act', 'Hello', 'Dickens', '']) expect(nameIsBad(n)).toBe(false);
    });
    it('cleanName swaps a bad name for a Wobbler one or the fallback', () => {
        expect(cleanName('Sam')).toBe('Sam');
        expect(cleanName('shitface')).toMatch(/^Wobbler\d{3}$/);
        expect(cleanName('shitface', 'Bob')).toBe('Bob');
    });
});
