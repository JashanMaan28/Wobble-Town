// A player who plays Wobble Gum sensibly, in fast-forward: blows and sells on the highest island they've reached,
// buys the next flavour or gum when they can, climbs when their bubble is big enough, spends some of their coins on
// the best egg they can reach (keeping their three best pets), rebirths when they can, and goes through to World 2
// when it opens. Pure maths, no game: balance.test.ts uses it to keep the pace of the game where it should be.

import {
    FLAVORS, GUMS, PUFF, W2, ZONES, bubbleFor, canEnterW2, eggPrice, lastOf, rebirthCoins, rebirthCost, rebirthPuff, rebirthZone, sellValue, worldOf,
} from './data';
import { EGGS, bestPets, petMult, petPuff, rollPet, rollVariant, type PetInst } from './pets';

export interface SimEvent { t: number; what: string }
export interface SimResult {
    events: SimEvent[];
    /** hours until: the top of World 1 the first time, into World 2, the top of World 2 */
    w1Top: number; w2In: number; w2Top: number;
    rebirths: number; eggs: number; coinMult: number; puffMult: number;
}
export interface SimOpts {
    hours: number; seed?: number;
    /** share of income spent on eggs */
    eggShare?: number;
    /** seconds per egg opened (the hatch show) */
    hatchSecs?: number;
    /** eggs per open (1, 3, or 10 with the pass) */
    perOpen?: number;
    luck?: boolean;
    /** how many times likelier shinies, rainbows and cosmics are (1; more, to see what a very lucky player gets) */
    variantBoost?: number;
}

/** walking to the stand and selling, each bubble */
const SELL_WALK = 6;
/** a hop: the jump and the drift across, and the odd miss */
const HOP = 4;

export function simulate(o: SimOpts): SimResult {
    let seed = o.seed ?? 7;
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const eggShare = o.eggShare ?? 0.3, hatchSecs = o.hatchSecs ?? 3.1, perOpen = o.perOpen ?? 3;
    let t = 0, coins = 0, fl = 0, gum = 0, top = 0, reb = 0, w2 = 0 as 0 | 1, eggs = 0, eggBank = 0, nextId = 1;
    let inv: PetInst[] = [], eq: number[] = [];
    const ev: SimEvent[] = [];
    const out: SimResult = { events: ev, w1Top: Infinity, w2In: Infinity, w2Top: Infinity, rebirths: 0, eggs: 0, coinMult: 1, puffMult: 1 };
    const say = (what: string): void => { ev.push({ t: t / 3600, what }); };
    const end = o.hours * 3600;

    for (let guard = 0; guard < 4e5 && t < end; guard++) {
        const cMul = petMult(inv, eq) * rebirthCoins(reb), pMul = petPuff(inv, eq) * rebirthPuff(reb);
        const cap = FLAVORS[fl]!.cap, pw = Math.max(1, Math.floor(GUMS[gum]!.power * pMul));
        const fill = Math.ceil(cap / pw) * PUFF, rate = sellValue(cap, top, cMul) / (fill + SELL_WALK);
        const world = worldOf(top), last = lastOf(world);

        // up to the next island when the bubble can make the hops
        if (top < last && cap >= bubbleFor(ZONES[top]!.rise, world)) {
            t += fill + (ZONES[top]!.clouds + 1) * HOP;
            top++;
            say(`island ${top} ${ZONES[top]!.name}`);
            if (top === W2 - 1 && out.w1Top === Infinity) out.w1Top = t / 3600;
            if (top === ZONES.length - 1 && out.w2Top === Infinity) out.w2Top = t / 3600;
            continue;
        }
        // through to World 2
        if (!w2 && canEnterW2({ top, rebirths: reb, w2 })) {
            w2 = 1; fl = Math.max(fl, W2); gum = Math.max(gum, W2); top = W2; out.w2In = t / 3600;
            say('into World 2'); continue;
        }
        // rebirth
        const rz = rebirthZone(reb, !!w2), rc = rebirthCost(reb, !!w2);
        if (top >= rz && coins >= rc && !(world === 1 && w2 === 0 && reb >= 5 && top < W2 - 1 && top >= rz)) {
            reb++; coins = 0; eggBank = 0;
            fl = gum = top = w2 ? W2 : 0;
            say(`rebirth ${reb}`); continue;
        }
        // the next flavour or gum, whichever is cheaper (World 2's only once it's open)
        const nf = fl + 1 < FLAVORS.length && (fl + 1 !== W2 || w2) ? FLAVORS[fl + 1]! : null;
        const ng = gum + 1 < GUMS.length && (gum + 1 !== W2 || w2) && gum < fl + 1 ? GUMS[gum + 1]! : null;
        const buy = nf && (!ng || nf.price <= ng.price) ? 'f' : ng ? 'g' : null;
        const price = buy === 'f' ? nf!.price : buy === 'g' ? ng!.price : Infinity;
        if (buy && coins >= price) { coins -= price; if (buy === 'f') fl++; else gum++; continue; }
        const goal = Math.min(price, top >= rz ? rc : Infinity);

        // eggs: the best one I can reach, from the coins set aside for them
        let tier = -1;
        for (let k = 0; k < EGGS.length; k++) if (EGGS[k]!.zone <= top && (worldOf(EGGS[k]!.zone) === world)) tier = k;
        const ep = tier >= 0 ? eggPrice(tier) * perOpen : Infinity;
        if (eggBank >= ep) {
            eggBank -= ep; t += hatchSecs; eggs += perOpen;
            for (let n = 0; n < perOpen; n++) {
                const p = rollPet(tier, rnd(), o.luck);
                inv.push({ id: nextId++, k: p.id, s: rollVariant(rnd() / (o.variantBoost ?? 1)) });
            }
            eq = bestPets(inv); inv = inv.filter((p) => eq.includes(p.id));
            continue;
        }
        // earn toward the goal (or toward the next egg)
        const want = Math.min(goal - coins, isFinite(ep) ? (ep - eggBank) / eggShare : Infinity);
        const dt = Math.max(fill + SELL_WALK, Math.min(want / rate, 600));
        if (!isFinite(dt)) break;
        t += dt;
        const got = rate * dt;
        coins += got * (isFinite(ep) ? 1 - eggShare : 1); if (isFinite(ep)) eggBank += got * eggShare;
    }
    out.rebirths = reb; out.eggs = eggs; out.coinMult = petMult(inv, eq); out.puffMult = petPuff(inv, eq);
    return out;
}
