// One roll, and everything else that changes a Wobble RNG save: crafting, drinking, equipping. Pure functions on a
// plain state object, so the server runs exactly these (server/rng.ts) and the tests can too.
//
// How a roll picks an aura: luck divides every aura's "1 in n". The auras are tried rarest first, each with a
// chance of 1 / (n / luck); the first that comes up is yours. An aura whose n / luck is 1 or less is skipped (luck
// has made it too easy to be worth a try), and if nothing comes up you get the rarest of those skipped ones, or
// the most common aura when none was skipped. So luck pushes the commonest auras out of the way first.

import { AURA, AURAS, RAREST_FIRST, isAura, type Aura } from './auras';
import { BIOMES, nativeOk, type BiomeId } from './biomes';
import { BONUS_LUCK, CHARM, CHARMS, GIFT_EVERY, MAX_POTIONS, MAX_POTION_MS, POTIONS, boostsOf, isBonusRoll, isPotion, type Effects, type PotionId } from './boosts';

/** everything the server keeps about one player's rolling */
export interface RngState {
    /** rolls made, all time */
    rolls: number;
    /** auras I have: id -> how many. An aura stays in here (at 0) once found, so the collection remembers it */
    a: Record<string, number>;
    /** the aura I'm wearing ('' = none) */
    eq: string;
    /** potions in my bag */
    p: Partial<Record<PotionId, number>>;
    /** potions running */
    fx: Effects;
    /** charms I've made */
    ch: string[];
    /** the rarest aura I ever rolled ('' = none yet) */
    best: string;
}

export const newState = (): RngState => ({ rolls: 0, a: {}, eq: '', p: {}, fx: {}, ch: [], best: '' });

const MAX_COUNT = 1_000_000_000;
const int = (v: unknown, hi = MAX_COUNT): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(hi, Math.floor(v))) : 0);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** anything (a row from D1, an old save) made into a valid state */
export function fixState(raw: unknown): RngState {
    const r = obj(raw), s = newState();
    s.rolls = int(r.rolls, Number.MAX_SAFE_INTEGER);
    for (const [id, n] of Object.entries(obj(r.a))) if (isAura(id)) s.a[id] = int(n);
    s.eq = isAura(r.eq) && (s.a[r.eq] ?? 0) > 0 ? r.eq : '';
    for (const [id, n] of Object.entries(obj(r.p))) if (isPotion(id) && int(n, MAX_POTIONS) > 0) s.p[id] = int(n, MAX_POTIONS);
    const fx = obj(r.fx);
    for (const id of ['lucky', 'fortune', 'haste'] as const) { const v = int(fx[id], Number.MAX_SAFE_INTEGER); if (v > 0) s.fx[id] = v; }
    if (int(fx.star, 1) > 0) s.fx.star = 1;
    if (Array.isArray(r.ch)) s.ch = [...new Set(r.ch.filter((c): c is string => typeof c === 'string' && CHARM.has(c)))];
    s.best = isAura(r.best) ? r.best : '';
    return s;
}

/** one aura, for a roll at this luck in this biome (`rng` gives [0, 1)) */
export function pickAura(luck: number, biome: BiomeId, rng: () => number): Aura {
    const L = Math.max(1, luck);
    let skipped: Aura | null = null;
    for (const a of RAREST_FIRST) {
        if (!nativeOk(a.biome, biome)) continue;
        const d = a.n / L;
        if (d <= 1) { skipped ??= a; continue; }
        if (rng() < 1 / d) return a;
    }
    return skipped ?? AURAS[0]!;
}

/** what one roll gave, as the client hears it */
export interface RollResult {
    /** the aura */
    a: string;
    /** the luck it was rolled with (everything included) */
    luck: number;
    /** which roll this was, counting from 1 */
    k: number;
    /** it was a bonus roll (every 7th) */
    bonus?: true;
    /** a Starburst Potion was on it */
    star?: true;
    /** a cosmetic dropped too (a shop item id) */
    drop?: string;
    /** the first of this aura I ever rolled */
    first?: true;
    /** a free potion came with it (every GIFT_EVERY-th roll) */
    gift?: PotionId;
}

/** the luck the next roll will have (without a Starburst), for the HUD */
export function luckNow(s: RngState, biome: BiomeId, now: number): number {
    return boostsOf(s.fx, s.ch, now).luck * BIOMES[biome].luck;
}

/**
 * Roll once: picks the aura, counts it, uses up a waiting Starburst. `drop` (accounts only) says whether a
 * cosmetic dropped at that luck. Changes `s`.
 */
export function rollOnce(s: RngState, biome: BiomeId, now: number, rng: () => number, drop: ((luck: number) => string | null) | null, cheat?: { luck?: number; force?: string }): RollResult {
    const k = s.rolls + 1;
    // (an admin's cheats: extra luck, or the aura this roll must land on)
    let luck = luckNow(s, biome, now) * Math.max(1, cheat?.luck ?? 1);
    const bonus = isBonusRoll(k);
    if (bonus) luck *= BONUS_LUCK;
    // a drop's chance follows luck without the Starburst (that's for auras)
    const dropLuck = luck;
    const star = (s.fx.star ?? 0) > 0;
    if (star) {
        luck *= POTIONS.starburst.once!;
        delete s.fx.star;
    }
    const a = (cheat?.force ? AURA.get(cheat.force) : undefined) ?? pickAura(luck, biome, rng);
    s.rolls = k;
    const first = !(a.id in s.a);
    s.a[a.id] = Math.min(MAX_COUNT, (s.a[a.id] ?? 0) + 1);
    const best = AURA.get(s.best);
    if (!best || a.n > best.n) s.best = a.id;
    const r: RollResult = { a: a.id, luck, k };
    if (bonus) r.bonus = true;
    if (star) r.star = true;
    if (first) r.first = true;
    if (k % GIFT_EVERY === 0 && addPotions(s, 'lucky', 1)) r.gift = 'lucky';
    const d = drop?.(dropLuck);
    if (d) r.drop = d;
    return r;
}

// ---------- admin cheats (server/rng.ts runs these only for admins) ----------

/** put n of an aura in the collection, as if rolled (the best aura follows) */
export function grantAura(s: RngState, id: string, n: number): boolean {
    const a = AURA.get(id);
    if (!a || !(n >= 1)) return false;
    s.a[id] = Math.min(MAX_COUNT, (s.a[id] ?? 0) + Math.floor(n));
    const best = AURA.get(s.best);
    if (!best || a.n > best.n) s.best = id;
    return true;
}

/** put up to n of a potion in the bag (never past MAX_POTIONS). Returns how many went in */
export function grantPotions(s: RngState, id: PotionId, n: number): number {
    const have = s.p[id] ?? 0, put = Math.max(0, Math.min(MAX_POTIONS - have, Math.floor(n)));
    if (put) s.p[id] = have + put;
    return put;
}

/** every charm made, without using up any auras */
export function grantCharms(s: RngState): void {
    for (const c of CHARMS) if (!s.ch.includes(c.id)) s.ch.push(c.id);
}

/** wear an aura I have ('' takes it off). Returns what went wrong, or '' */
export function equip(s: RngState, id: string): string {
    if (id === '') { s.eq = ''; return ''; }
    if (!isAura(id)) return 'There\'s no such aura';
    if ((s.a[id] ?? 0) < 1) return 'You don\'t have that aura';
    s.eq = id;
    return '';
}

/** put potions in my bag (bought). false: the bag can't take that many */
export function addPotions(s: RngState, id: PotionId, n: number): boolean {
    const have = s.p[id] ?? 0;
    if (n < 1 || have + n > MAX_POTIONS) return false;
    s.p[id] = have + n;
    return true;
}

/** drink one potion from my bag. Returns what went wrong, or '' */
export function drink(s: RngState, id: PotionId, now: number): string {
    if ((s.p[id] ?? 0) < 1) return 'You have none of those';
    const P = POTIONS[id];
    if (P.once) {
        if ((s.fx.star ?? 0) >= 1) return 'A Starburst is already waiting on your next roll';
        s.fx.star = 1;
    } else {
        const key = id as 'lucky' | 'fortune' | 'haste';
        const from = Math.max(now, s.fx[key] ?? 0);
        if (from + P.ms! - now > MAX_POTION_MS) return 'That potion is already running as long as it can';
        s.fx[key] = from + P.ms!;
    }
    s.p[id] = (s.p[id] ?? 1) - 1;
    if (!s.p[id]) delete s.p[id];
    return '';
}

/** can I make this charm? Returns what's missing, or '' */
export function canCraft(s: RngState, id: string): string {
    const c = CHARM.get(id);
    if (!c) return 'There\'s no such charm';
    if (s.ch.includes(id)) return 'You already made that';
    if (c.after && !s.ch.includes(c.after)) return `Make the ${CHARM.get(c.after)!.name} first`;
    for (const [aid, n] of Object.entries(c.need)) {
        // the aura I'm wearing can't be used up entirely
        const spare = (s.a[aid] ?? 0) - (s.eq === aid ? 1 : 0);
        if (spare < n) return `You need ${n} ${AURA.get(aid)?.name ?? aid}`;
    }
    return '';
}

/** make a charm, using up its auras. Returns what went wrong, or '' */
export function craft(s: RngState, id: string): string {
    const e = canCraft(s, id);
    if (e) return e;
    for (const [aid, n] of Object.entries(CHARM.get(id)!.need)) s.a[aid] = (s.a[aid] ?? 0) - n;
    s.ch.push(id);
    return '';
}

/** drop potion effects that ran out (keeps the saved state small) */
export function tidy(s: RngState, now: number): void {
    for (const id of ['lucky', 'fortune', 'haste'] as const) if ((s.fx[id] ?? 0) <= now) delete s.fx[id];
}

