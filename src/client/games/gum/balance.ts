// A player who plays Wobble Gum sensibly, in fast-forward: blows and sells on the highest island they've reached,
// buys the next flavor or gum when they can, climbs when their bubble is big enough, spends some of their coins on
// the best egg they can reach (keeping their three best pets), rebirths when they can, and goes through to the next
// world when it opens. Their pets learn from every puff (levels), and they pick up the gems lying on the island they
// play on and spend them enchanting the pets they take along. Pure maths, no game: balance.test.ts uses it to keep the
// pace of the game where it should be.

import {
    FLAVORS, GEMS_PER_ISLE, GEM_BACK, BIG_GEM, BIG_GEM_ODDS, GUMS, PUFF, W2, W2_REBIRTHS, W3, W3_REBIRTHS, ZONES, bubbleFor, canEnterW2, canEnterW3, eggPrice, gemValue, lastOf, openWorld, rebirthCoins,
    rebirthCost, rebirthPuff, rebirthZone, sellValue, worldOf, firstOf,
} from './data';
import {
    EGGS, XP_PER_PUFF, addXp, bestPets, enchantCost, instXp, petMult, petPuff, readEnchant, rollEnchant, rollPet, rollVariant, gemBonus, type PetInst,
} from './pets';

export interface SimEvent { t: number; what: string }
export interface SimResult {
    events: SimEvent[];
    /** hours until: the top of World 1 the first time, into World 2, the top of World 2, into World 3, the top of World 3 */
    w1Top: number; w2In: number; w2Top: number; w3In: number; w3Top: number;
    rebirths: number; eggs: number; coinMult: number; puffMult: number;
    /** the levels of the pets walking along at the end, gems picked up, and enchant rolls */
    levels: number[]; gems: number; enchants: number;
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
    /** pets don't learn and nobody enchants: the game as it was before levels and gems */
    noLevels?: boolean;
    /** of the gems lying about, the share this player picks up (they're busy blowing) */
    gemShare?: number;
}

/** walking to the stand and selling, each bubble */
const SELL_WALK = 6;
/** a hop: the jump and the drift across, and the odd miss */
const HOP = 4;

export function simulate(o: SimOpts): SimResult {
    let seed = o.seed ?? 7;
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const eggShare = o.eggShare ?? 0.3, hatchSecs = o.hatchSecs ?? 3.1, perOpen = o.perOpen ?? 3, gemShare = o.gemShare ?? 0.4;
    let t = 0, coins = 0, fl = 0, gum = 0, top = 0, reb = 0, w2 = 0 as 0 | 1, w3 = 0 as 0 | 1, eggs = 0, eggBank = 0, nextId = 1, gems = 0, gemsGot = 0, rolls = 0;
    let inv: PetInst[] = [], eq: number[] = [];
    const ev: SimEvent[] = [];
    const out: SimResult = { events: ev, w1Top: Infinity, w2In: Infinity, w2Top: Infinity, w3In: Infinity, w3Top: Infinity, rebirths: 0, eggs: 0, coinMult: 1, puffMult: 1, levels: [], gems: 0, enchants: 0 };
    const say = (what: string): void => { ev.push({ t: t / 3600, what }); };
    const end = o.hours * 3600;
    // the average gem lying about is worth this many small ones (a big one now and then)
    const gemAvg = 1 + (BIG_GEM - 1) / BIG_GEM_ODDS;

    for (let guard = 0; guard < 6e5 && t < end; guard++) {
        const cMul = petMult(inv, eq) * rebirthCoins(reb), pMul = petPuff(inv, eq) * rebirthPuff(reb);
        const cap = FLAVORS[fl]!.cap, pw = Math.max(1, Math.floor(GUMS[gum]!.power * pMul)), puffs = Math.ceil(cap / pw);
        const fill = puffs * PUFF, rate = sellValue(cap, top, cMul) / (fill + SELL_WALK);
        const world = worldOf(top), last = lastOf(world);

        // up to the next island when the bubble can make the hops
        // off a bounce pad a jump goes twice as high, so the bubble only has to make half of each hop
        const hop = ZONES[top]!.path === 'bounce' ? ZONES[top]!.rise / 2 : ZONES[top]!.rise;
        if (top < last && cap >= bubbleFor(hop, world)) {
            t += fill + (ZONES[top]!.clouds + 1) * HOP;
            top++;
            say(`island ${top} ${ZONES[top]!.name}`);
            if (top === W2 - 1 && out.w1Top === Infinity) out.w1Top = t / 3600;
            if (top === W3 - 1 && out.w2Top === Infinity) out.w2Top = t / 3600;
            if (top === ZONES.length - 1 && out.w3Top === Infinity) out.w3Top = t / 3600;
            continue;
        }
        // through to World 2, or World 3
        if (!w2 && canEnterW2({ top, rebirths: reb, w2 })) {
            w2 = 1; fl = Math.max(fl, W2); gum = Math.max(gum, W2); top = W2; out.w2In = t / 3600;
            say('into World 2'); continue;
        }
        if (w2 && !w3 && canEnterW3({ top, rebirths: reb, w2, w3 })) {
            w3 = 1; fl = Math.max(fl, W3); gum = Math.max(gum, W3); top = W3; out.w3In = t / 3600;
            say('into World 3'); continue;
        }
        // rebirth (but not while the next world's door is a few islands away and only the rebirths are missing)
        const ow = openWorld({ w2, w3 }), rz = rebirthZone(reb, ow), rc = rebirthCost(reb, ow);
        const holdOn = (world === 1 && !w2 && reb >= W2_REBIRTHS && top < W2 - 1) || (world === 2 && !w3 && reb >= W3_REBIRTHS && top < W3 - 1);
        if (top >= rz && coins >= rc && !holdOn) {
            reb++; coins = 0; eggBank = 0;
            fl = gum = top = firstOf(ow);
            say(`rebirth ${reb}`); continue;
        }
        // the next flavor or gum, whichever is cheaper (a later world's only once it's open)
        const shut = (i: number): boolean => (i === W2 && !w2) || (i === W3 && !w3);
        const nf = fl + 1 < FLAVORS.length && !shut(fl + 1) ? FLAVORS[fl + 1]! : null;
        const ng = gum + 1 < GUMS.length && !shut(gum + 1) && gum < fl + 1 ? GUMS[gum + 1]! : null;
        const buy = nf && (!ng || nf.price <= ng.price) ? 'f' : ng ? 'g' : null;
        const price = buy === 'f' ? nf!.price : buy === 'g' ? ng!.price : Infinity;
        if (buy && coins >= price) { coins -= price; if (buy === 'f') fl++; else gum++; continue; }
        const goal = Math.min(price, top >= rz ? rc : Infinity);

        // eggs: the best one I can reach, from the coins set aside for them
        let tier = -1;
        for (let k = 0; k < EGGS.length; k++) if (EGGS[k]!.zone <= top && worldOf(EGGS[k]!.zone) === world) tier = k;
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
        // enchants: a roll on a pet walking with me that has no good one yet
        if (!o.noLevels) {
            const want = inv.filter((p) => eq.includes(p.id)).find((p) => { const e = readEnchant(p.e); return !e || !(e.kind === 'c' || e.kind === 'b') || e.tier < 3; });
            if (want && gems >= enchantCost(want.k)) {
                gems -= enchantCost(want.k); rolls++; t += 2;
                want.e = rollEnchant(rnd(), rnd());
                eq = bestPets(inv);
                continue;
            }
        }
        // earn toward the goal (or toward the next egg)
        const wantC = Math.min(goal - coins, isFinite(ep) ? (ep - eggBank) / eggShare : Infinity);
        const dt = Math.max(fill + SELL_WALK, Math.min(wantC / rate, 600));
        if (!isFinite(dt)) break;
        t += dt;
        const got = rate * dt;
        coins += got * (isFinite(ep) ? 1 - eggShare : 1); if (isFinite(ep)) eggBank += got * eggShare;
        if (!o.noLevels) {
            // every puff teaches the pets along; gems come back on the island while I blow
            const n = dt / (fill + SELL_WALK) * puffs * XP_PER_PUFF;
            for (const p of inv) if (eq.includes(p.id)) addXp(p, n * instXp(p));
            const g = dt / GEM_BACK * GEMS_PER_ISLE * gemShare * gemAvg * gemValue(top) * (1 + gemBonus(inv, eq));
            gems += g; gemsGot += g;
            eq = bestPets(inv);
        }
    }
    out.rebirths = reb; out.eggs = eggs; out.coinMult = petMult(inv, eq); out.puffMult = petPuff(inv, eq);
    out.levels = inv.filter((p) => eq.includes(p.id)).map((p) => p.lv ?? 0); out.gems = Math.floor(gemsGot); out.enchants = rolls;
    return out;
}
