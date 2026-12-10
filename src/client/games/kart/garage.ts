// Your garage: kart coins, the cars you own and the one you drive. Kept with ctx.save('garage') (on the account when
// logged in, in the browser for a guest), as JSON. Also what a race pays. Pure: no three.js, no DOM.

import { CARS, STARTER, carById, isCarId, type CarId } from './cars';

export interface Garage {
    coins: number;
    owned: CarId[];
    /** the car you drive */
    car: CarId;
    /** every coin you ever won (for fun on the garage screen) */
    earned: number;
}

export const SAVE_KEY = 'garage';
const MAX_COINS = 9_999_999;

export const newGarage = (): Garage => ({ coins: 0, owned: [STARTER], car: STARTER, earned: 0 });

const int = (v: unknown, max = MAX_COINS): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);

/** read a saved garage (anything broken or missing falls back to a fresh one; the starter is always owned) */
export function parseGarage(text: string | null | undefined): Garage {
    if (!text) return newGarage();
    let o: unknown;
    try { o = JSON.parse(text); } catch { return newGarage(); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return newGarage();
    const r = o as Record<string, unknown>;
    const owned: CarId[] = [STARTER];
    if (Array.isArray(r.owned)) for (const id of r.owned) if (isCarId(id) && !owned.includes(id)) owned.push(id);
    owned.sort((a, b) => carById(a).price - carById(b).price);
    const car = isCarId(r.car) && owned.includes(r.car) ? r.car : STARTER;
    return { coins: int(r.coins), owned, car, earned: int(r.earned, 1e12) };
}

export const saveGarage = (g: Garage): string => JSON.stringify({ v: 1, coins: g.coins, owned: g.owned, car: g.car, earned: g.earned });

export const owns = (g: Garage, id: CarId): boolean => g.owned.includes(id);

/** the car you race in: the lobby's pick if you own it ('garage' or anything else = the garage's choice) */
export function resolveCar(g: Garage, pick: unknown): CarId {
    if (isCarId(pick) && owns(g, pick)) return pick;
    return owns(g, g.car) ? g.car : STARTER;
}

export type BuyResult = { ok: true; g: Garage } | { ok: false; g: Garage; why: 'owned' | 'coins' | 'unknown' };

/** buy a car (and start driving it) */
export function buyCar(g: Garage, id: string): BuyResult {
    if (!isCarId(id)) return { ok: false, g, why: 'unknown' };
    if (owns(g, id)) return { ok: false, g, why: 'owned' };
    const c = carById(id);
    if (g.coins < c.price) return { ok: false, g, why: 'coins' };
    const owned = [...g.owned, id].sort((a, b) => carById(a).price - carById(b).price);
    return { ok: true, g: { ...g, coins: g.coins - c.price, owned, car: id } };
}

/** drive a car you own (one you don't own changes nothing) */
export function selectCar(g: Garage, id: string): Garage {
    return isCarId(id) && owns(g, id) ? { ...g, car: id } : g;
}

export function addCoins(g: Garage, n: number): Garage {
    const add = int(n);
    return add ? { ...g, coins: Math.min(MAX_COINS, g.coins + add), earned: g.earned + add } : g;
}

/** the cheapest car you don't own yet (null: you have them all) */
export const nextCar = (g: Garage): CarId | null => CARS.find((c) => !owns(g, c.id))?.id ?? null;

// ---------- what a race pays ----------

export interface RaceForPay {
    /** the lap's length, in metres */
    lapLen: number;
    laps: number;
    /** where you finished (1 = first) */
    place: number;
    /** how many karts were racing */
    racers: number;
    /** how many people were racing, you included (1 = you against bots) */
    humans: number;
    diff: 'easy' | 'normal' | 'hard';
}

/** coins per kilometre raced, before the place, the field, the difficulty and the bots-only cut */
export const PAY_PER_KM = 10;
/** racing only bots pays this share (so it isn't farmed too fast); racing people pays it all */
export const SOLO_SHARE = 0.4;
export const DIFF_PAY = { easy: 0.7, normal: 1, hard: 1.3 } as const;

/** your share by place: 1st all of it, 2nd 75%, 3rd 60%, then down to a quarter for last */
export function placeShare(place: number, racers: number): number {
    if (place <= 1) return 1;
    if (place === 2) return 0.75;
    if (place === 3) return 0.6;
    const n = Math.max(4, racers);
    return 0.5 - 0.25 * Math.min(1, (place - 4) / Math.max(1, n - 4));
}

/**
 * coins for finishing a race:
 *   10 per km raced (lap length × laps) × place share × field (60% with 2 karts up to 100% with 8)
 *   × difficulty (easy 0.7, normal 1, hard 1.3) × 0.4 if everyone else was a bot.  At least 1.
 */
export function raceEarnings(r: RaceForPay): number {
    const km = Math.max(0, r.lapLen) / 1000 * Math.max(1, r.laps);
    const field = 0.6 + 0.4 * Math.min(1, Math.max(0, r.racers - 2) / 6);
    const mode = r.humans > 1 ? 1 : SOLO_SHARE;
    const coins = PAY_PER_KM * km * placeShare(r.place, r.racers) * field * (DIFF_PAY[r.diff] ?? 1) * mode;
    return Math.max(1, Math.round(coins));
}
