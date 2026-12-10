// Word filter for chat and names. The server runs it on everything players send; the client uses the
// same file so offline chat and the name editor match.
//
// Two lists:
//   STRONG: caught anywhere, even inside a longer word or a name ("xXbadwordXx"). Only words that are
//           (almost) never part of an innocent word go here.
//   WORDS:  caught only as a whole word (so "class", "assist", "hello", "cocktail" stay fine).
// Before checking, text is lower-cased, look-alike characters are mapped back to letters (sh1t, @ss, $),
// accents are dropped, and stretched letters are squashed ("fuuuuck"). Spaced-out words ("f u c k") are caught too.

const STRONG = ['fuck', 'fuk', 'fck', 'phuck', 'fvck', 'shit', 'shyt', 'cunt', 'nigger', 'nigga', 'niggr', 'faggot', 'fagot', 'bitch', 'biatch', 'whore', 'slut',
    'retard', 'penis', 'vagina', 'porn', 'dildo', 'pussy', 'twat', 'jizz', 'asshole', 'arsehole', 'bastard', 'motherf', 'blowjob', 'handjob', 'cumshot',
    'molest', 'hitler', 'nazi', 'dickhead', 'bollock', 'tranny', 'testicle', 'erection', 'orgasm', 'masturb', 'ejacul', 'clitor', 'scrotum', 'kkk',
    'shithead', 'dumbass', 'jackass', 'dipshit', 'bullshit', 'goddamn', 'nutsack', 'ballsack', 'titties', 'boobies', 'hentai', 'onlyfans', 'sexy', 'nudes', 'pedophil', 'paedophil'];
const WORDS = ['ass', 'asses', 'arse', 'dick', 'dicks', 'cock', 'cocks', 'cum', 'cumming', 'tit', 'tits', 'titty', 'hoe', 'hoes', 'fag', 'fags', 'rape', 'raped', 'raping', 'rapes',
    'sex', 'sexual', 'kys', 'damn', 'damned', 'crap', 'crappy', 'piss', 'pissed', 'pissing', 'prick', 'pricks', 'boob', 'boobs', 'coon', 'coons', 'spic', 'spics', 'chink', 'chinks', 'kike', 'gook',
    'wetback', 'pedo', 'pedos', 'slag', 'skank', 'thot', 'tard', 'nonce', 'hell', 'wtf', 'stfu', 'omfg', 'fml', 'nude', 'naked', 'anal', 'anus', 'butthole', 'douche', 'douchebag',
    'bellend', 'bugger', 'wank', 'wanker', 'wankers', 'wanking', 'horny', 'boner', 'boners', 'rapist', 'rapists', 'killyourself'];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't', '+': 't', '8': 'b', '9': 'g', '6': 'g', '2': 'z', '€': 'e', '(': 'c', '<': 'c', '¡': 'i' };

/** letters only, look-alikes mapped back */
function norm(s: string): string {
    s = String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
    let o = '';
    for (const c of s) { const m = LEET[c] ?? c; if (m >= 'a' && m <= 'z') o += m; }
    return o;
}
const squash = (s: string): string => s.replace(/(.)\1+/g, '$1');
const hasDouble = (w: string): boolean => /(.)\1/.test(w);
const WORDSET = new Set(WORDS);
/** safe to compare squashed (no "as" from "ass") */
const SQ_WORDS = new Set(WORDS.filter(w => !hasDouble(w) && w.length > 3));

/** does this run of letters contain a strong word? (patterns without double letters are also checked squashed: "fuuuck") */
function strongIn(n: string): boolean {
    if (!n) return false;
    const sq = squash(n);
    for (const w of STRONG) { if (n.includes(w)) return true; if (!hasDouble(w) && sq.includes(w)) return true; }
    return false;
}
function wordBad(tok: string): boolean {
    const n = norm(tok); if (!n) return false;
    if (WORDSET.has(n) || (n.endsWith('s') && WORDSET.has(n.slice(0, -1)))) return true;
    const sq = squash(n); if (SQ_WORDS.has(sq)) return true;
    return strongIn(n);
}

/** chat: bad words become ### (same length), the rest of the message stays */
export function cleanText(text: string): string {
    text = String(text);
    const parts = text.split(/(\s+)/);   // words and the spaces between them
    const bad: boolean[] = new Array(parts.length).fill(false);
    for (let i = 0; i < parts.length; i += 2) if (parts[i] && wordBad(parts[i]!)) bad[i] = true;
    // spaced-out letters: "f u c k", "s.h.i.t" across tokens
    for (let i = 0; i < parts.length; i += 2) {
        let j = i, s = '';
        while (j < parts.length && norm(parts[j]!).length === 1) { s += norm(parts[j]!); j += 2; }
        if (j - i >= 6 && (strongIn(s) || WORDSET.has(s))) for (let k = i; k < j; k += 2) bad[k] = true;
    }
    // a bad phrase split over 2-3 words: "kill your self", "k y s"
    for (let i = 0; i < parts.length; i += 2) for (let n = 2; n <= 3; n++) {
        if (i + (n - 1) * 2 >= parts.length) break;
        let s = ''; for (let k = 0; k < n; k++) s += norm(parts[i + k * 2]!);
        if (/^kil+(yo)?u?rsel(f|ves)$/.test(s) || s === 'kys') for (let k = 0; k < n; k++) bad[i + k * 2] = true;
    }
    return parts.map((p, i) => bad[i] ? '#'.repeat(Math.max(1, p.length)) : p).join('');
}
export const textIsBad = (text: string): boolean => cleanText(text) !== String(text);

// ---------- names: a stricter check ----------
// People dodge the lists above with missing letters ("pusy", "htlr", "bich"), sound-alikes ("dikly", "niqqa"),
// a swapped first letter ("sigger"), l for i ("adoIf") and words run together ("bigblackcock"). So a name is
// also checked for these roots anywhere in it, in several spellings at once: as written, with repeated letters
// squashed, with ck and q read as k, and with l read as i. Innocent words that contain a root
// (night, peacock, grape, Sussex, dictionary...) are taken out first. Tested against 270,000 English words
// and 50,000 first names (filter.test.ts lists the names it must catch).

/** caught anywhere in a name. A root with a double letter is only matched unsquashed ("igger" mustn't match "tiger"). */
const NAME_ROOTS = [
    // the n-word and its dodges
    'nig', 'niqqa', 'nikka', 'nibba', 'igger', 'igga', 'negro', 'neger', 'kneegrow', 'nogger', 'nagger', 'nigr',
    // other slurs
    'chink', 'sliteye', 'slanteye', 'sloteye', 'slanty', 'gook', 'spic', 'kike', 'coon', 'wetback', 'beaner', 'tranny', 'faggot', 'fag', 'dyke', 'retard',
    // hate
    'hitler', 'hitla', 'htlr', 'adolf', 'nazi', 'kkk', 'swastika', 'holocaust', 'terroris', 'jihad', 'kys', 'killyourself', 'suicide',
    // sexual
    'sex', 'seks', 'secks', 'porn', 'pusy', 'pussi', 'pussc', 'cock', 'dick', 'dik', 'penis', 'vagina', 'vagine', 'clit', 'dildo', 'cumshot', 'cumslut', 'cumdump', 'cummy', 'jizz', 'sperm',
    'boob', 'tits', 'titty', 'titti', 'nude', 'naked', 'horny', 'anal', 'anus', 'butthole', 'rape', 'rapist', 'molest', 'pedo', 'pedophil', 'grope', 'orgasm',
    'hentai', 'onlyfans', 'nsfw', 'milf', 'slut', 'whore', 'stripper', 'bbc', 'bdsm', 'fetish', 'kinky', 'blowjob', 'handjob', 'nutsack', 'ballsack', 'testic', 'scrotum', 'condom', 'vibrator',
    // swearing
    'fuck', 'fuk', 'fck', 'fvck', 'shit', 'shyt', 'bitch', 'bich', 'btch', 'biatch', 'bytch', 'cunt', 'kunt', 'twat', 'wank', 'bastard', 'asshole', 'arsehole', 'motherf', 'wtf', 'damn', 'crap', 'piss',
];
/** innocent words that contain a root, taken out before checking */
const NAME_SAFE = [
    'night', 'knight', 'inigo', 'enigma', 'anais', 'annal', 'anush', 'aspic', 'swank', 'poorn', 'nigel', 'nigiri', 'benign', 'minig', 'unig', 'nnigan', 'denigr', 'anigh', 'cornig', 'crinig', 'nigell', 'snigg',
    'bigger', 'digger', 'trigger', 'jigger', 'rigger', 'tigger', 'chigger', 'figger', 'ligger', 'swigger',
    'montenegr', 'peacock', 'cockpit', 'cocktail', 'cockatoo', 'cockatiel', 'cockroach', 'hancock', 'woodcock', 'shuttlecock', 'cockney', 'cockle', 'hitchcock', 'babcock', 'gamecock', 'stopcock', 'weathercock',
    'coke', 'cokes', 'koko', 'kokum', 'dickens', 'dickinson', 'dickson', 'dickey', 'dict', 'dike', 'dikdik', 'benedik', 'dixon',
    'sussex', 'essex', 'sextet', 'sexton', 'sextant', 'middlesex', 'unisex',
    'grape', 'drape', 'trape', 'scrape', 'crape', 'rapeseed', 'therap', 'rapper', 'wrapp', 'trapp', 'scrapp', 'frapp', 'camerap', 'parapet', 'rapeut', 'canal', 'banal', 'analy', 'analo', 'analg', 'analc', 'analec', 'analem', 'analep', 'analit', 'janus', 'manus', 'uranus', 'anusha', 'shanus',
    'spice', 'spicy', 'spici', 'conspic', 'despic', 'auspic', 'raccoon', 'cocoon', 'tycoon', 'coonhound', 'scoot', 'pedometer', 'torpedo', 'pedon', 'pediat',
    'cucumber', 'circum', 'document', 'accum', 'scum', 'cumin', 'cumul', 'incum', 'cumber', 'cumbria', 'succum', 'vacum', 'cummings',
    'shiitake', 'shitake', 'fagin', 'faggio', 'dyker', 'heilong', 'heiled', 'isisz', 'kinkajou', 'hoesch', 'stfuz', 'title', 'titan', 'titmouse',
    'scrap', 'crapp', 'pissarro', 'damnation', 'wankel', 'bbcu', 'erected', 'erection', 'erectile', 'perfect', 'adolfo',
    'semenov', 'naked', 'penister', 'penin', 'penid', 'peniel', 'happens', 'opening', 'openi',
];
/** roots also checked with l and i read as the same letter (the rest would catch too many innocent words) */
const L_OR_I = new Set(['nig', 'nigr', 'igger', 'igga', 'niqqa', 'nikka', 'nibba', 'bitch', 'bich', 'shit', 'dick', 'dik', 'tits', 'titty', 'penis', 'pussi']);
/** roots also checked sound-alike: ck and q as k */
const SOUND = new Set(['dick', 'dik', 'fuk', 'kunt', 'nikka', 'niqqa']);
const phon = (s: string): string => s.replace(/ck/g, 'k').replace(/q/g, 'k');
const lAsI = (s: string): string => s.replace(/l/g, 'i');
/** the spellings a name is checked in: as written, sound-alike, l as i, and both. l-as-i only for roots with an l or in L_OR_I. */
const SPELLINGS: ((s: string) => string)[] = [(s) => s, phon, lAsI, (s) => lAsI(phon(s))];
const PREPPED = SPELLINGS.map((f, i) => ({
    f,
    roots: NAME_ROOTS.filter((r) => (i % 2 === 0 || SOUND.has(r)) && (i < 2 || r.includes('l') || L_OR_I.has(r))).map((r) => f(r)),
    // a safe word's squashed form too (so "biiigger" stays fine), unless squashing leaves it too short to be safe
    safe: [...new Set(NAME_SAFE.flatMap((w) => squash(f(w)).length >= 4 ? [f(w), squash(f(w))] : [f(w)]))].sort((a, b) => b.length - a.length),
}));
const unsafe = (t: string, safe: string[]): string => { for (const w of safe) if (t.includes(w)) t = t.split(w).join('-'); return t; };

/** does a run of letters (already through norm()) hold a root in any of its spellings? */
function nameRootIn(n: string): boolean {
    if (!n) return false;
    for (const { f, roots, safe } of PREPPED) {
        const t = unsafe(f(n), safe), sq = unsafe(squash(f(n)), safe);
        for (const r of roots) if (t.includes(r) || (!hasDouble(r) && sq.includes(r))) return true;
    }
    return false;
}

/** names: "BigAss", "xx_shit_xx", "F U C K", "pusy_niga", "ADOIF_HTLR" are all caught (split on spaces, _, -, . and capital letters) */
export function nameIsBad(name: unknown): boolean {
    const s = String(name || '');
    if (strongIn(norm(s)) || nameRootIn(norm(s))) return true;
    const toks = s.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[\s_\-.]+/);
    for (const t of toks) if (t && wordBad(t)) return true;
    const n = norm(s);
    return WORDSET.has(n) || SQ_WORDS.has(squash(n));
}

/** a bad name is swapped for a harmless one */
export function cleanName(name: string, fallback?: string): string {
    return nameIsBad(name) ? (fallback || 'Wobbler' + (100 + Math.floor(Math.random() * 900))) : name;
}
