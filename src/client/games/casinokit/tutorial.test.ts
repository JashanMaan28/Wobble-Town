import { describe, expect, it } from 'vitest';
import {
    isTutPub, majority, newStep, noTut, STEP_MAX, STEP_MIN, stepMs, tutEnded, tutOn, tutTick, tutView, tutVote, type Lesson, type TutPub,
} from './tutorial';

const L: Lesson = [
    { t: 'One', say: 'Hi!', p: 'The first step.' },
    { t: 'Two', say: 'Then...', p: 'A much longer step with plenty more words in it, so it stays up for a while longer than the first one does. '.repeat(3) },
    { t: 'Three', say: 'Done!', p: 'The last step.' },
];

/** a tutorial that has started (alone, at time 0) */
function started(humans = ['a']): TutPub {
    const t = noTut();
    for (const id of humans) tutVote(t, L, id, 'want', humans, 0);
    expect(tutTick(t, L, humans, 0, true)).toBe('start');
    return t;
}

describe('the vote', () => {
    it('more than half of the seated people', () => {
        expect(majority(1, 1)).toBe(true);
        expect(majority(1, 2)).toBe(false);
        expect(majority(2, 2)).toBe(true);
        expect(majority(2, 3)).toBe(true);
        expect(majority(2, 4)).toBe(false);
        expect(majority(3, 4)).toBe(true);
        expect(majority(0, 0)).toBe(false);
    });

    it('alone: it passes at once, and starts at the next safe moment', () => {
        const t = noTut();
        expect(tutVote(t, L, 'a', 'want', ['a'], 0)).toBe('change');
        expect(t.due).toBe(true);
        expect(tutTick(t, L, ['a'], 10, false)).toBe(null);   // mid-round: it waits
        expect(tutOn(t)).toBe(false);
        expect(tutTick(t, L, ['a'], 20, true)).toBe('start');
        expect(t).toMatchObject({ i: 0, due: false, want: [], n: 1, dl: 20 + stepMs(L[0]!) });
    });

    it('with three people it takes two; a second press takes a vote back', () => {
        const t = noTut(), H = ['a', 'b', 'c'];
        tutVote(t, L, 'a', 'want', H, 0);
        expect(t.due).toBe(false);
        tutVote(t, L, 'a', 'want', H, 0);
        expect(t.want).toEqual([]);
        tutVote(t, L, 'a', 'want', H, 0);
        tutVote(t, L, 'b', 'want', H, 0);
        expect(t.due).toBe(true);
    });

    it('bots and people who aren\'t seated can\'t vote', () => {
        const t = noTut();
        expect(tutVote(t, L, 'bot1', 'want', ['a'], 0)).toBe(null);
        expect(tutVote(t, L, 'watcher', 'want', ['a', 'b'], 0)).toBe(null);
        expect(t.want).toEqual([]);
    });

    it('standing up takes your vote back (and the others may then be enough)', () => {
        const t = noTut();
        tutVote(t, L, 'a', 'want', ['a', 'b', 'c'], 0);
        expect(tutTick(t, L, ['b', 'c'], 0, false)).toBe('change');
        expect(t.want).toEqual([]);
        tutVote(t, L, 'b', 'want', ['b', 'c'], 0);
        expect(t.due).toBe(false);
        tutTick(t, L, ['b'], 0, false);   // c stood up: b alone wants it
        expect(t.due).toBe(true);
    });

    it('everyone left: no tutorial', () => {
        const t = noTut();
        tutVote(t, L, 'a', 'want', ['a'], 0);
        tutTick(t, L, [], 0, true);
        expect(t.due).toBe(false);
        expect(tutOn(t)).toBe(false);
    });
});

describe('the steps', () => {
    it('last 6 to 14 seconds, longer for more words', () => {
        expect(stepMs(L[0]!)).toBe(STEP_MIN);
        expect(stepMs(L[1]!)).toBe(STEP_MAX);
        const mid = stepMs({ t: 'Mid', say: '', p: 'x'.repeat(100) });
        expect(mid).toBeGreaterThan(STEP_MIN);
        expect(mid).toBeLessThan(STEP_MAX);
    });

    it('move on by themselves on the clock, and the lesson ends after the last', () => {
        const t = started();
        expect(tutTick(t, L, ['a'], t.dl - 1, false)).toBe(null);
        expect(tutTick(t, L, ['a'], t.dl, false)).toBe('change');
        expect(t.i).toBe(1);
        tutTick(t, L, ['a'], t.dl, false);
        expect(t.i).toBe(2);
        expect(tutTick(t, L, ['a'], t.dl, false)).toBe('end');
        expect(tutOn(t)).toBe(false);
        expect(t.n).toBe(1);
    });

    it('alone: Next, Back and Stop act at once', () => {
        const t = started();
        expect(tutVote(t, L, 'a', 'back', ['a'], 5)).toBe(null);   // nothing before the first
        tutVote(t, L, 'a', 'next', ['a'], 5);
        expect(t).toMatchObject({ i: 1, next: [], dl: 5 + stepMs(L[1]!) });
        tutVote(t, L, 'a', 'back', ['a'], 6);
        expect(t.i).toBe(0);
        expect(tutVote(t, L, 'a', 'stop', ['a'], 7)).toBe('end');
        expect(tutOn(t)).toBe(false);
    });

    it('Next on the last step ends it', () => {
        const t = started();
        tutVote(t, L, 'a', 'next', ['a'], 0);
        tutVote(t, L, 'a', 'next', ['a'], 0);
        expect(tutVote(t, L, 'a', 'next', ['a'], 0)).toBe('end');
    });

    it('with several people Next and Stop need a majority; Back is for someone alone', () => {
        const H = ['a', 'b', 'c'], t = started(H);
        tutVote(t, L, 'a', 'next', H, 1);
        expect(t.i).toBe(0);
        expect(t.next).toEqual(['a']);
        tutVote(t, L, 'b', 'next', H, 2);
        expect(t.i).toBe(1);
        expect(t.next).toEqual([]);                    // a fresh vote for each step
        expect(tutVote(t, L, 'a', 'back', H, 3)).toBe(null);
        tutVote(t, L, 'c', 'stop', H, 3);
        expect(tutOn(t)).toBe(true);
        tutTick(t, L, ['a', 'c'], 4, false);           // b stands up: c is one of two, not enough
        expect(tutOn(t)).toBe(true);
        expect(tutVote(t, L, 'a', 'stop', ['a', 'c'], 5)).toBe('end');
    });

    it('a vote for the lesson can\'t be made while one runs', () => {
        const t = started();
        expect(tutVote(t, L, 'a', 'want', ['a'], 0)).toBe(null);
    });
});

describe('the HUD and the network', () => {
    it('tells each new step once, and the end', () => {
        const t = started();
        const a = structuredClone(t);
        expect(newStep(null, t)).toBe(0);
        expect(newStep(a, t)).toBe(-1);
        tutVote(t, L, 'a', 'next', ['a'], 0);
        expect(newStep(a, t)).toBe(1);
        const b = structuredClone(t);
        tutVote(t, L, 'a', 'stop', ['a'], 0);
        expect(tutEnded(b, t)).toBe(true);
        expect(tutEnded(t, t)).toBe(false);
    });

    it('a view: who wants it, which step', () => {
        const t = noTut();
        tutVote(t, L, 'a', 'want', ['a', 'b', 'c'], 0);
        expect(tutView(t, L, ['a', 'b', 'c'], 'a')).toMatchObject({ people: 3, seated: true, want: 1, iWant: true, on: false, step: null });
        expect(tutView(t, L, ['a', 'b', 'c'], 'zed')).toMatchObject({ seated: false, iWant: false });
        const s = started();
        expect(tutView(s, L, ['a'], 'a')).toMatchObject({ on: true, i: 0, total: 3, step: L[0] });
    });

    it('checks what comes over the network', () => {
        expect(isTutPub(noTut())).toBe(true);
        expect(isTutPub(started())).toBe(true);
        expect(isTutPub({ ...noTut(), want: [1] })).toBe(false);
        expect(isTutPub({ ...noTut(), i: 0.5 })).toBe(false);
        expect(isTutPub(null)).toBe(false);
        expect(isTutPub(JSON.parse(JSON.stringify(started())))).toBe(true);
    });
});
