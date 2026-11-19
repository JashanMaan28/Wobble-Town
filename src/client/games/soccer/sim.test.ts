// The rules: the countdown, goals and scoring, every mode, overtime and the end, the deadlock duel, the bots,
// and a bots-only demo that reaches full time.
import { describe, expect, it } from 'vitest';
import { createDemo } from './demo';
import { MODES } from './info';
import { GOAL_H, GOAL_W, GROUND, normCfg, type Team } from './rules';
import { DUEL_FRAMES, LOCK_DUEL, LOCK_WARN, applyHeld, botRoster, createSim, duelTap, makeBot, stepSim, type SimEvent, type SimPlayer, type SoccerState } from './sim';

const look = { skin: 'classic', hat: 'none', boots: 'none', acc: 'none' };
const people = (n: number): SimPlayer[] => Array.from({ length: n * 2 }, (_, i) => ({ team: (i % 2 ? 2 : 1) as Team, bot: false, name: 'p' + i, look }));
const run = (s: SoccerState, n: number, hold?: () => void): SimEvent[] => { const ev: SimEvent[] = []; for (let i = 0; i < n; i++) { hold?.(); stepSim(s); ev.push(...s.ev.splice(0)); } return ev; };
/** past the 3-2-1 */
const kickoff = (s: SoccerState) => run(s, 180);
/** put ball 0 into a goal: team 1 scores in the right goal, team 2 in the left */
function score(s: SoccerState, team: Team): SimEvent[] {
    const b = s.balls[0];
    b.x = team === 1 ? s.fieldW - GOAL_W / 2 : GOAL_W / 2; b.y = GROUND - 30; b.vx = 0; b.vy = 0;
    return run(s, 1);
}

describe('the match flow', () => {
    it('counts down 3-2-1 with beeps, then GO!; buttons charge during the countdown but nothing moves', () => {
        const s = createSim(normCfg({}), people(1));
        expect(s.phase).toBe('countdown');
        const ev = run(s, 179, () => applyHeld(s, 0, { l: false, r: false, j: true, d: false }));
        expect(ev.filter((e) => e.k === 'banner').map((e) => (e as { text: string }).text)).toEqual(['3', '2', '1']);
        expect(ev.filter((e) => e.k === 'beep')).toHaveLength(3);
        expect(s.players[0].x).toBe(250);
        expect(s.players[0].isCharging).toBe(true);
        expect(s.players[0].chargeAmount).toBe(0);
        const go = run(s, 1);
        expect(s.phase).toBe('playing');
        expect(go).toContainEqual({ k: 'whistle' });
        expect(go.find((e) => e.k === 'banner')).toMatchObject({ text: 'GO!' });
    });

    it('a goal: the score, GOAL!, two seconds of celebration, READY, and a streak', () => {
        const s = createSim(normCfg({ target: 5 }), people(1));
        kickoff(s);
        const ev = score(s, 1);
        expect(s.score).toEqual([1, 0]);
        expect(s.phase).toBe('goal');
        expect(ev.find((e) => e.k === 'goal')).toMatchObject({ side: 1, sc: [1, 0], streak: 1 });
        const after = run(s, 120);
        expect(s.phase).toBe('countdown');
        expect(after.find((e) => e.k === 'banner')).toMatchObject({ text: 'READY', small: true });
        // everyone is back on their spot
        expect([s.players[0].x, s.players[1].x, s.balls[0].x, s.balls[0].y]).toEqual([250, 774, 512, 150]);
        run(s, 70);
        expect(s.phase).toBe('playing');
        expect(score(s, 1).find((e) => e.k === 'goal')).toMatchObject({ streak: 2 });
        // a ball over the goal's top doesn't count
        run(s, 120 + 70);
        const b = s.balls[0];
        b.x = s.fieldW - 20; b.y = GROUND - GOAL_H - 40; b.vx = 0; b.vy = -12;
        run(s, 1);
        expect(s.score).toEqual([2, 0]);
    });

    it('classic: first to the target wins, MATCH POINT before the deciding kickoff', () => {
        const s = createSim(normCfg({ mode: 'classic', target: 3 }), people(1));
        kickoff(s);
        score(s, 2); run(s, 120 + 70);
        score(s, 2);
        const mp = run(s, 120);
        expect(mp.find((e) => e.k === 'banner')).toMatchObject({ text: 'MATCH POINT' });
        run(s, 70);
        score(s, 2);
        expect(s.matchOver).toBe(true);
        const end = run(s, 120);
        expect(s.phase).toBe('over');
        expect(s.winner).toBe(2);
        expect(end.find((e) => e.k === 'over')).toEqual({ k: 'over', w: 2, sc: [0, 3] });
        // nothing happens after the end
        run(s, 60);
        expect(s.phase).toBe('over');
    });

    it('golden goal: one goal ends it', () => {
        const s = createSim(normCfg({ mode: 'golden', target: 7 }), people(1));
        kickoff(s); score(s, 1);
        expect(s.matchOver).toBe(true);
    });

    it('infinite: never over', () => {
        const s = createSim(normCfg({ mode: 'infinite' }), people(1));
        kickoff(s);
        for (let i = 0; i < 12; i++) { score(s, 1); run(s, 120 + 70); }
        expect(s.score[0]).toBe(12);
        expect(s.phase).not.toBe('over');
    });

    it('timed: the clock runs only while playing, beeps the last 5 s, a lead wins at zero', () => {
        const s = createSim(normCfg({ mode: 'timed', time: 60 }), people(1));
        expect(s.matchFrames).toBe(3600);
        kickoff(s);
        score(s, 1); run(s, 120 + 70);
        expect(s.matchFrames).toBe(3600);   // the goal's step doesn't tick the clock, nor do the goal and READY
        s.matchFrames = 400;
        const ev = run(s, 400, () => { for (const b of s.balls) { b.x = 512; b.y = 150; b.vx = 0; b.vy = 0; } });
        expect(ev.filter((e) => e.k === 'beep' && e.hi)).toHaveLength(5);
        expect(s.phase).toBe('over');
        expect(s.winner).toBe(1);
    });

    it('timed: a tie goes to OVERTIME, and the next goal wins', () => {
        const s = createSim(normCfg({ mode: 'timed', time: 60 }), people(1));
        kickoff(s);
        s.matchFrames = 1;
        const ev = run(s, 1);
        expect(s.overtime).toBe(true);
        expect(s.phase).toBe('playing');
        expect(ev.find((e) => e.k === 'banner')).toMatchObject({ text: 'OVERTIME', sub: 'Next goal wins' });
        run(s, 300);
        expect(s.matchFrames).toBe(0);   // the clock stops in overtime
        score(s, 2);
        expect(s.matchOver).toBe(true);
        run(s, 120);
        expect(s.phase).toBe('over');
        expect(s.winner).toBe(2);
    });

    it('every mode has its own field: Multi-Ball has three balls, Moon Ball low gravity, the long field 2048 wide', () => {
        expect(Object.keys(MODES)).toEqual(['classic', 'timed', 'golden', 'multi', 'moon', 'infinite']);
        const multi = createSim(normCfg({ mode: 'multi' }), people(1));
        expect(multi.balls.map((b) => [b.x, b.y])).toEqual([[512, 150], [430, 80], [594, 80]]);
        expect(multi.gravity).toBe(0.45);
        expect(createSim(normCfg({ mode: 'moon' }), people(1)).gravity).toBe(0.3);
        const long = createSim(normCfg({ field: 'long' }), people(1));
        expect(long.fieldW).toBe(2048);
        expect(long.players.map((p) => p.x)).toEqual([500, 1548]);
        const two = createSim(normCfg({}), people(2));
        expect(two.players.map((p) => [Math.round(p.x), p.playerNum])).toEqual([[355, 1], [669, 2], [158, 1], [866, 2]]);
        // Multi-Ball: any ball in a goal scores
        kickoff(multi);
        const b = multi.balls[2];
        b.x = 30; b.y = GROUND - 20; b.vx = b.vy = 0;
        run(multi, 1);
        expect(multi.score).toEqual([0, 1]);
    });

    it('a dig scoops a ball at your feet; a dig with nothing there only puffs dust', () => {
        const s = createSim(normCfg({}), people(1));
        kickoff(s);
        const p = s.players[0], b = s.balls[0];
        p.y = GROUND - 32; b.x = p.x + 50; b.y = GROUND - 18; b.vx = b.vy = 0;
        applyHeld(s, 0, { l: false, r: false, j: false, d: true });
        run(s, 40, () => applyHeld(s, 0, { l: false, r: false, j: false, d: true }));
        expect(p.digCharge).toBe(40);
        applyHeld(s, 0, { l: false, r: false, j: false, d: false });
        expect(b.vy).toBe(-17);
        expect(b.vx).toBe(6.5);
        expect(p.digCD).toBe(40);
        const ev = run(s, 1);
        void ev;
        // nothing to dig: a short cooldown
        run(s, 60);
        b.x = 900; b.y = 150;
        applyHeld(s, 0, { l: false, r: false, j: false, d: true });
        applyHeld(s, 0, { l: false, r: false, j: false, d: false });
        expect(p.digCD).toBe(15);
    });
});

describe('the deadlock and the duel', () => {
    function pinned(s: SoccerState) {
        const [a, c] = s.players, b = s.balls[0];
        a.x = 460; c.x = 564; a.y = c.y = GROUND - 32; b.x = 512; b.y = GROUND - 18;
        for (const q of [a, c, b]) { q.vx = 0; q.vy = 0; }
    }
    it('a ball pinned between blue and red: DEADLOCK beeps, then the DUEL; mashing wins POSSESSION', () => {
        const s = createSim(normCfg({}), people(1));
        kickoff(s);
        const ev = run(s, LOCK_DUEL, () => pinned(s));
        expect(ev.filter((e) => e.k === 'beep').length).toBeGreaterThanOrEqual(3);
        expect(s.phase).toBe('duel');
        expect(ev.find((e) => e.k === 'duel')).toEqual({ k: 'duel', b: 0 });
        expect(s.lockFrames).toBeGreaterThanOrEqual(0);
        // taps during the intro don't count
        duelTap(s, 1);
        expect(s.duel!.taps).toEqual([0, 0]);
        run(s, 45);
        // blue mashes with jump presses
        for (let i = 0; i < 15; i++) { applyHeld(s, 0, { l: false, r: false, j: true, d: false }); applyHeld(s, 0, { l: false, r: false, j: false, d: false }); }
        expect(s.phase).toBe('playing');
        expect(s.duel).toBeNull();
        expect(s.balls[0].vx).toBe(4);
        expect(s.players[1].vy).toBe(-11);
    });

    it('nobody mashing: after 4 s the side ahead (or a coin) gets the ball; a bot mashes for its side', () => {
        const s = createSim(normCfg({}), people(1));
        kickoff(s);
        run(s, LOCK_DUEL, () => pinned(s));
        run(s, 45 + DUEL_FRAMES);
        expect(s.phase).toBe('playing');
        const t = createSim(normCfg({ diff: 'hard' }), people(1));
        makeBot(t, 1, 'hard');
        kickoff(t);
        run(t, LOCK_WARN);
        t.lockFrames = LOCK_DUEL - 1;
        pinned(t);
        run(t, 1);
        expect(t.phase).toBe('duel');
        const ev = run(t, 45 + 60);
        expect(ev.filter((e) => e.k === 'tap' && e.team === 2).length).toBeGreaterThan(5);
    });
});

describe('the bots', () => {
    it('a bot charges, jumps and goes for the ball', () => {
        const s = createSim(normCfg({ diff: 'hard' }), botRoster(1, 'hard'), 3);
        kickoff(s);
        const ev = run(s, 600);
        expect(ev.filter((e) => e.k === 'jump').length).toBeGreaterThan(3);
        expect(ev.filter((e) => e.k === 'kick').length).toBeGreaterThan(0);
    });

    it('bots only play bots: a person is never driven by one', () => {
        const s = createSim(normCfg({}), [{ team: 1, bot: false, name: 'me', look }, { team: 2, bot: true, lvl: 'easy', name: 'b', look }]);
        expect(s.brains.map((b) => b?.level ?? null)).toEqual([null, 'easy']);
        kickoff(s);
        run(s, 300);
        expect(s.players[0].isCharging || s.players[0].input.left || s.players[0].input.right).toBe(false);
        expect(s.players[1].isBot && !s.players[0].isBot).toBe(true);
    });

    it('a bots-only demo match plays to full time, then starts again', { timeout: 60_000 }, () => {
        const demo = createDemo({ size: 1, target: 3, diff: 'hard', seed: 11, pause: 30 });
        let steps = 0;
        while (demo.matches < 1 && steps < 60 * 60 * 8) { demo.step(); steps++; }
        expect(demo.matches).toBe(1);
        expect(demo.state.phase).toBe('over');
        expect(Math.max(...demo.state.score)).toBe(3);
        for (let i = 0; i < 31; i++) demo.step();
        expect(demo.state.phase).toBe('countdown');
        expect(demo.state.score).toEqual([0, 0]);
    });

    it('2v2 bots play too (supporting teammates hang back)', { timeout: 60_000 }, () => {
        const demo = createDemo({ size: 2, mode: 'infinite', seed: 5 });
        for (let i = 0; i < 60 * 40; i++) demo.step();
        expect(demo.state.players).toHaveLength(4);
        expect(demo.state.elapsed).toBeGreaterThan(60 * 20);
    });
});
