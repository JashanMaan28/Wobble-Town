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

/** names: "BigAss", "xx_shit_xx", "F U C K" are all caught (split on spaces, _, -, . and capital letters) */
export function nameIsBad(name: unknown): boolean {
    const s = String(name || '');
    if (strongIn(norm(s))) return true;
    const toks = s.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[\s_\-.]+/);
    for (const t of toks) if (t && wordBad(t)) return true;
    const n = norm(s);
    return WORDSET.has(n) || SQ_WORDS.has(squash(n));
}

/** a bad name is swapped for a harmless one */
export function cleanName(name: string, fallback?: string): string {
    return nameIsBad(name) ? (fallback || 'Wobbler' + (100 + Math.floor(Math.random() * 900))) : name;
}
