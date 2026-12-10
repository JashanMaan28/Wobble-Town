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
    it('catches names that dodge the lists: missing letters, sound-alikes, l for i, words run together', () => {
        // names people really used to get past the old filter
        for (const n of ['ADOIF_HTLR', 'pusy niga', 'bigblackcock', 'niglet_warrior', 'chicklydiklyniga', 'pusyclat', 'pusyniger', 'niger69', 'siggernex67',
            'nig3rlikecp', 'netenyahu sex toy', 'slot eyes', 'blck niger', 'blackbootybich',
            'n1gg4', 'NiqqaBoy', 'nlgger', 'd1ckhead', 'Adolf_Hitler', 'h1tl3r', 'p0rnstar', 'biiitch', 'fuk_u', 'sh1tl0rd', 'c0ck', 'kunt', 'slant_eye']) expect(nameIsBad(n), n).toBe(true);
    });
    it('still lets everyday names and words through', () => {
        for (const n of ['Knight_Rider', 'TigerKing', 'PeacockPro', 'GrapeJuice', 'SpicyNoodle', 'Nigel', 'minigamer', 'CocktailParty', 'EssexBoy', 'Dictionary', 'Analyst',
            'BiggerBoss', 'TriggerHappy', 'cookie', 'rapper', 'kicker', 'shoes', 'ashtray', 'crisis', 'appendix', 'enigma', 'boastful', 'Dixie', 'Nikki', 'Monika', 'Ashton',
            'Annalise', 'Inigo', 'Anushka', 'snickers', 'Hitchcock', 'raccoon', 'Dickens', 'scrapbook', 'therapist', 'Lilly', 'Alice', 'Isla', 'Kickflip', 'Spike']) expect(nameIsBad(n), n).toBe(false);
    });
    it('cleanName swaps a bad name for a Wobbler one or the fallback', () => {
        expect(cleanName('Sam')).toBe('Sam');
        expect(cleanName('shitface')).toMatch(/^Wobbler\d{3}$/);
        expect(cleanName('shitface', 'Bob')).toBe('Bob');
    });
});
