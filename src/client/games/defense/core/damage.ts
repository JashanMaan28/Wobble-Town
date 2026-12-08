// How much a hit does. The stacking rules from the plan, in one place:
//
//   damage = base × own × (1 + ally buffs, cap +60%) × (1 + enemy amplifiers, cap +50%) × matchup × (1 + pay-offs) × shape
//
// Inside a bucket bonuses add; buckets multiply. `own` is the unit's level, stars, trait and mastery (stats.ts).

import type { Element, Shape } from './defs';
import { STUN_AMP, inState } from './effects';
import type { Dot, Enemy, Placed } from './state';

export const MAX_BUFF = 0.6;
export const MAX_AMP = 0.5;
/** armored enemies take this share from circle and full-range splash */
export const ARMORED_SPLASH = 0.5;
/** Frostborn: fire does double, everything else a little less. Fireborn: frost does half. */
export const FROSTBORN_FIRE = 2, FROSTBORN_OTHER = 0.75, FIREBORN_FROST = 0.5;

/** the element counter: only enemies with an element care */
export function matchup(e: Enemy, el: Element): number {
    if (e.traits.has('frostborn')) return el === 'fire' ? FROSTBORN_FIRE : FROSTBORN_OTHER;
    if (e.traits.has('fireborn') && el === 'frost') return FIREBORN_FROST;
    return 1;
}

/** what makes this enemy take more: stunned, armor broken (Physical only), void marked */
export function amplifiers(e: Enemy, physical: boolean): number {
    let a = 0;
    if (e.st.stunT > 0) a += STUN_AMP;
    if (physical && e.st.breakT > 0) a += e.st.breakAmt;
    if (e.st.markT > 0) a += e.st.markAmt;
    return Math.min(MAX_AMP, a);
}

/** the unit's pay-offs that apply to this enemy, added up */
export function payoffBonus(u: Placed, e: Enemy): number {
    let b = 0;
    for (const p of u.stats.payoffs) {
        if (p.kind === 'vsState' && p.states.some((st) => inState(e, st))) b += p.bonus;
        else if (p.kind === 'vsTrait' && e.traits.has(p.trait)) b += p.bonus;
    }
    const own = u.load.bonus;
    if (e.boss && own.vsBoss) b += own.vsBoss;
    if (own.execute && e.hp < e.max * own.execute.below) b += own.execute.bonus;
    return b;
}

/** one hit from unit `u` on enemy `e` */
export function hitDamage(u: Placed, e: Enemy, shape: Shape): number {
    const st = u.stats;
    let base = st.damage;
    for (const { m, spec } of st.mechs) if (m.hitBonus) base += m.hitBonus(u, spec);
    let d = base * st.own;
    d *= 1 + Math.min(MAX_BUFF, u.buff.damage);
    d *= 1 + amplifiers(e, u.def.school === 'phys');
    d *= matchup(e, u.def.element);
    d *= 1 + payoffBonus(u, e);
    if (e.traits.has('armored') && (shape.kind === 'circle' || shape.kind === 'full')) d *= ARMORED_SPLASH;
    return d;
}

/** a damage-over-time effect's damage this step */
export function dotDamage(e: Enemy, dot: Dot, kind: 'burn' | 'bleed', burnAmp: number, dt: number): number {
    let d = dot.dps * dt * (1 + amplifiers(e, false));
    if (kind === 'burn') d *= matchup(e, 'fire') * (1 + burnAmp);
    return d;
}

/** take HP off an enemy and remember who did it (for takedowns and the damage meter) */
export function hurt(e: Enemy, amount: number, u: Placed | undefined): void {
    if (amount <= 0 || e.dead || e.hp <= 0) return;
    const dealt = Math.min(e.hp, amount);
    e.hp -= amount;
    if (u) {
        if (!e.hitBy.includes(u.uid)) { e.hitBy.push(u.uid); if (e.hitBy.length > 12) e.hitBy.shift(); }
        u.dealt += dealt;
        e.lastBy = u.uid;
    }
}
