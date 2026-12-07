// Status effects: putting them on enemies, ticking them down, and the states pay-offs look for.
// Control effects (chill, freeze, stun, knockback) have a cooldown per enemy so they can't lock one forever,
// and bosses take them at BOSS_CONTROL strength.

import type { EffectSpec, EnemyState } from './defs';
import type { Enemy, State, Status } from './state';

export const BOSS_CONTROL = 0.3;
export const FREEZE_CD = 10;
export const STUN_CD = 8;
export const KNOCK_CD = 12;
/** a knocked-back enemy counts as 'knocked' this long (for pay-offs) */
export const KNOCKED_FOR = 1.5;
/** chill hits count toward a freeze within this window */
export const CHILL_WINDOW = 4;
/** a stunned enemy takes this much more damage */
export const STUN_AMP = 0.1;
/** the most damage-over-time effects one enemy carries of each kind */
const MAX_DOTS = 6;

export const newStatus = (): Status => ({
    chillN: 0, chillWin: 0, slowT: 0, slow: 0, frozenT: 0, freezeCd: 0, stunT: 0, stunCd: 0, knockCd: 0, knockedT: 0,
    burns: [], bleeds: [], shockT: 0, detCd: 0, breakT: 0, breakAmt: 0, markT: 0, markAmt: 0,
});

/** is the enemy in this state now? */
export function inState(e: Enemy, s: EnemyState): boolean {
    const st = e.st;
    switch (s) {
        case 'stunned': return st.stunT > 0;
        case 'frozen': return st.frozenT > 0;
        case 'knocked': return st.knockedT > 0;
        case 'chilled': return st.slowT > 0;
        case 'burning': return st.burns.length > 0;
        case 'bleeding': return st.bleeds.length > 0;
        case 'shocked': return st.shockT > 0;
        case 'broken': return st.breakT > 0;
        case 'marked': return st.markT > 0;
    }
}

/** can't move: frozen or stunned */
export const held = (e: Enemy): boolean => e.st.frozenT > 0 || e.st.stunT > 0;

/** how fast it walks now, as a share of its speed */
export function speedShare(e: Enemy): number {
    if (held(e)) return 0;
    return 1 - (e.st.slowT > 0 ? e.st.slow : 0);
}

/**
 * Put one effect on an enemy. `hit` is the damage the hit did (damage over time is sized from it).
 * Returns the kind of visible event it caused, if any.
 */
export function applyEffect(s: State, e: Enemy, fx: EffectSpec, uid: number, src: string, hit: number): 'freeze' | 'stun' | 'knock' | null {
    const st = e.st, ctl = s.rules.noControl ? 0 : e.boss ? BOSS_CONTROL : 1;
    const fire = e.traits.has('fireborn');
    s.report.effects[fx.kind] = (s.report.effects[fx.kind] ?? 0) + 1;
    switch (fx.kind) {
        case 'chill': {
            if (fire || ctl === 0) return null;
            st.slow = Math.max(st.slowT > 0 ? st.slow : 0, fx.slow * ctl);
            st.slowT = Math.max(st.slowT, fx.dur);
            st.chillN = st.chillWin > 0 ? st.chillN + 1 : 1;
            st.chillWin = CHILL_WINDOW;
            if (st.chillN >= fx.freezeAt && st.freezeCd <= 0) {
                st.frozenT = fx.freezeDur * ctl; st.freezeCd = FREEZE_CD; st.chillN = 0;
                s.report.effects.freeze = (s.report.effects.freeze ?? 0) + 1;
                return 'freeze';
            }
            return null;
        }
        case 'stun':
            if (ctl === 0 || st.stunCd > 0 || st.frozenT > 0) return null;
            st.stunT = fx.dur * ctl; st.stunCd = STUN_CD;
            return 'stun';
        case 'knockback':
            if (ctl === 0 || e.boss || st.knockCd > 0) return null;
            e.dist = Math.max(0, e.dist - fx.dist);
            st.knockCd = KNOCK_CD; st.knockedT = KNOCKED_FOR;
            return 'knock';
        case 'burn':
            if (fire) return null;
            addDot(st.burns, uid, src, hit * fx.mult / fx.dur, fx.dur);
            return null;
        case 'bleed':
            addDot(st.bleeds, uid, src, hit * fx.mult / fx.dur, fx.dur);
            return null;
        case 'shock':
            st.shockT = Math.max(st.shockT, fx.dur);
            return null;
        case 'armorBreak':
            st.breakAmt = Math.max(st.breakT > 0 ? st.breakAmt : 0, fx.amount);
            st.breakT = Math.max(st.breakT, fx.dur);
            return null;
        case 'voidMark':
            st.markAmt = Math.max(st.markT > 0 ? st.markAmt : 0, fx.amount);
            st.markT = Math.max(st.markT, fx.dur);
            return null;
    }
}

/** one damage-over-time effect per kind of unit: a second one from the same kind refreshes it (keeping the stronger) */
function addDot(list: Status['burns'], uid: number, src: string, dps: number, t: number): void {
    const old = list.find((d) => d.src === src);
    if (old) { old.dps = Math.max(old.dps, dps); old.t = t; old.uid = uid; return; }
    if (list.length >= MAX_DOTS) {
        let weakest = 0;
        for (let i = 1; i < list.length; i++) if (list[i]!.dps < list[weakest]!.dps) weakest = i;
        if (list[weakest]!.dps >= dps) return;
        list.splice(weakest, 1);
    }
    list.push({ uid, src, dps, t });
}

/** count down every timer on an enemy */
export function tickStatus(st: Status, dt: number): void {
    st.chillWin = Math.max(0, st.chillWin - dt);
    st.slowT = Math.max(0, st.slowT - dt);
    st.frozenT = Math.max(0, st.frozenT - dt);
    st.freezeCd = Math.max(0, st.freezeCd - dt);
    st.stunT = Math.max(0, st.stunT - dt);
    st.stunCd = Math.max(0, st.stunCd - dt);
    st.knockCd = Math.max(0, st.knockCd - dt);
    st.knockedT = Math.max(0, st.knockedT - dt);
    st.shockT = Math.max(0, st.shockT - dt);
    st.detCd = Math.max(0, st.detCd - dt);
    st.breakT = Math.max(0, st.breakT - dt);
    st.markT = Math.max(0, st.markT - dt);
    for (const list of [st.burns, st.bleeds]) {
        for (let i = list.length - 1; i >= 0; i--) { list[i]!.t -= dt; if (list[i]!.t <= 0) list.splice(i, 1); }
    }
}
