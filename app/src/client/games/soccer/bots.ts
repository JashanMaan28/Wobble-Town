// The old game's BOTS: CPU opponents and 2v2 teammates. A bot plans by running the real physics (the same Actor
// step and collision) 150 frames ahead for every lean and charge (and dig), scores each outcome and picks the
// best; then it presses the same buttons a player would. Difficulty is just numbers.

import { DIG_MAX, applyDig, canDig, copyActor, grounded, makeActor, releaseJump, resolveCollision, updateActor, type Actor, type Phys } from './physics';
import { GOAL_H, GOAL_W, GROUND, type Diff, type Team } from './rules';

export const AI_LEVELS: Record<Diff, { react: number; noise: number; blunder: number; charges: number[] }> = {
    easy: { react: 40, noise: 500, blunder: 0.3, charges: [1, 15, 30, 45, 60] },
    normal: { react: 16, noise: 150, blunder: 0.08, charges: [1, 5, 10, 15, 20, 26, 32, 40, 48, 56, 60] },
    hard: { react: 3, noise: 12, blunder: 0, charges: [1, 4, 8, 12, 16, 20, 25, 30, 36, 42, 48, 54, 60] },
};
export const AI_HORIZON = 150;

/** what a bot is doing (not sent over the network: a new sim starts its bots afresh) */
export interface Brain { level: Diff; charging: boolean; digging: boolean; frames: number; target: number; lean: number; cooldown: number }

export const newBrain = (level: Diff): Brain => ({ level, charging: false, digging: false, frames: 0, target: 0, lean: 0, cooldown: 20 });
export function resetBrain(b: Brain): void { b.charging = false; b.digging = false; b.frames = 0; b.target = 0; b.lean = 0; b.cooldown = 20; }

/** which team a ball just scored for: 1 (right goal), 2 (left goal) or 0 */
export function scoredFor(b: Actor, fieldW: number): 0 | Team {
    if (b.y <= GROUND - GOAL_H) return 0;
    if (b.x < GOAL_W) return 2;
    if (b.x > fieldW - GOAL_W) return 1;
    return 0;
}

// the look-ahead's own bodies, reused
const look = { me: makeActor(0, 0, 32, true, 2), others: [makeActor(0, 0, 32, true, 1), makeActor(0, 0, 32, true, 1), makeActor(0, 0, 32, true, 1)], ball: makeActor(0, 0, 18, false) };

export interface PlanResult { result: number; touched: boolean; f: number; ballX: number; meX: number }

/** run the real physics ahead: charge `n` frames leaning `lean` (0 = stand still), or dig at frame `digN` */
export function simulatePlan(w: Phys, tms: number, players: readonly Actor[], p: Actor, ball: Actor, lean: number, n: number, digN = -1): PlanResult {
    const me = look.me, b = look.ball;
    copyActor(me, p); copyActor(b, ball);
    const os: Actor[] = [];
    for (const q of players) {
        if (q === p) continue;
        const o = look.others[os.length];
        if (!o) break;
        copyActor(o, q);
        os.push(o);
    }
    me.isCharging = n > 0;
    let result = 0, touched = false, f = 0;
    for (; f < AI_HORIZON; f++) {
        if (digN >= 0 && f === digN && canDig(me, b)) { applyDig(b, p.playerNum === 1 ? 1 : -1, digN / DIG_MAX); touched = true; }
        if (n > 0 && f === n) releaseJump(me);
        const leanNow = f <= n ? lean : 0;
        me.input.left = leanNow < 0;
        me.input.right = leanNow > 0;
        for (const o of os) updateActor(o, w, tms);
        updateActor(me, w, tms); updateActor(b, w, tms);
        for (const o of os) resolveCollision(o, b);
        if (resolveCollision(me, b) > 0) touched = true;
        for (const o of os) resolveCollision(o, me);
        const g = scoredFor(b, w.fieldW);
        if (g) { result = g === p.playerNum ? 1 : -1; break; }
    }
    return { result, touched, f, ballX: b.x, meX: me.x };
}

export function scorePlan(r: PlanResult, ball: Actor, team: Team, support: boolean, fieldW: number): number {
    const dir = team === 1 ? 1 : -1;   // attacking direction
    let s = 0;
    if (r.result === 1) s += 2000 - r.f * 5;           // we score
    else if (r.result === -1) s -= 3000 - r.f * 5;     // own goal / conceded
    s += (r.ballX - ball.x) * dir * 1.2;                // ball pushed toward their goal
    // stay goal-side of the ball; a supporting teammate hangs further back
    const back = support ? 220 : 60;
    const want = Math.max(40, Math.min(fieldW - 40, r.ballX - dir * back));
    s -= Math.abs(r.meX - want) * 0.5;
    if ((r.meX - r.ballX) * dir > 10) s -= 120;
    if (r.touched) s += support ? 10 : 40;
    return s;
}

/** the buttons a bot presses (the sim's own, so they obey the same rules as a player's) */
export interface BotHands {
    press(): void;
    release(): void;
    digStart(): void;
    digRelease(): void;
    /** can players act right now (the old controlsLive) */
    live(): boolean;
    rand(): number;
}

/** one step of a bot's thinking, the old Bot.think */
export function think(B: Brain, p: Actor, w: Phys, tms: number, players: readonly Actor[], balls: readonly Actor[], hands: BotHands): void {
    const L = AI_LEVELS[B.level] ?? AI_LEVELS.normal;
    if (B.digging) {
        p.input.left = p.input.right = false;
        if (!p.digCharging) { B.digging = false; return; }
        if (++B.frames >= B.target) { hands.digRelease(); B.digging = false; B.cooldown = Math.max(6, L.react); }
        return;
    }
    if (B.charging) {
        p.input.left = B.lean < 0;
        p.input.right = B.lean > 0;
        if (!p.isCharging) { B.charging = false; return; }
        B.frames++;
        if (B.frames >= B.target) {
            hands.release();
            B.charging = false;
            B.lean = 0;
            B.cooldown = Math.round(L.react * (0.5 + hands.rand()));
        }
        return;
    }
    p.input.left = false;
    p.input.right = false;
    if (!grounded(p) || !hands.live()) return;
    if (B.cooldown > 0) { B.cooldown--; return; }

    const team = p.playerNum, ownGoalX = team === 1 ? 0 : w.fieldW;
    // the most dangerous ball: close to our goal, then to us
    let ball = balls[0], best = Infinity;
    for (const bl of balls) {
        const s = Math.hypot(bl.x - p.x, bl.y - p.y) + Math.abs(bl.x - ownGoalX) * 0.5;
        if (s < best) { best = s; ball = bl; }
    }
    // in 2v2, whoever is further from the ball plays support
    const myD = Math.hypot(ball.x - p.x, ball.y - p.y);
    const support = players.some((q) => q !== p && q.playerNum === team && Math.hypot(ball.x - q.x, ball.y - q.y) < myD - 20);

    const start = (lean: number, frames: number) => {
        B.lean = lean; B.target = Math.max(1, Math.min(60, frames)); B.frames = 0; B.charging = true;
        p.input.left = lean < 0; p.input.right = lean > 0;
        hands.press();
    };
    if (hands.rand() < L.blunder) { start([-1, 0, 1][(hands.rand() * 3) | 0], L.charges[(hands.rand() * L.charges.length) | 0]); return; }

    const noise = () => (hands.rand() * 2 - 1) * L.noise;
    const plan = (lean: number, n: number, dig = -1) => scorePlan(simulatePlan(w, tms, players, p, ball, lean, n, dig), ball, team, support, w.fieldW) + noise();
    let bestScore = plan(0, 0), bestLean = 0, bestN = 0, bestDig = -1;
    if (p.digCD === 0 && canDig(p, ball)) {
        for (const dn of [1, 20, DIG_MAX]) { const sc = plan(0, 0, dn); if (sc > bestScore) { bestScore = sc; bestDig = dn; } }
    }
    for (const lean of [-1, 0, 1]) for (const n of L.charges) {
        const sc = plan(lean, n);
        if (sc > bestScore) { bestScore = sc; bestLean = lean; bestN = n; bestDig = -1; }
    }
    if (bestDig >= 0) { hands.digStart(); B.digging = true; B.frames = 0; B.target = bestDig; }
    else if (bestN > 0) start(bestLean, bestN);
    else B.cooldown = Math.max(6, L.react);
}
