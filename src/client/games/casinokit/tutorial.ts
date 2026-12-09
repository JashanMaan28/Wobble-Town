// The dealer's tutorial, the same at every casino table: the vote and the steps. Pure (no DOM, no three.js), so it
// can be tested; the HUD pieces are in tutor.tsx.
//
// Seated people press "Teach me". A vote passes when more than half of the seated humans want it (alone: at once);
// bots never vote, and standing up takes your vote back. A passed vote waits for the table's next safe moment
// (between rounds; each game says when), then the dealer gives the lesson one step at a time. Each step stays up
// for a while (longer for more words) and then the next one comes; Next and Stop are votes too (a majority moves
// on or ends it; alone, at once). Back is for someone alone at the table.
//
// The state (TutPub) is plain JSON inside the game's public state, so watchers and late joiners see the lesson and a
// new sim carries on with it. The sim changes it with tutVote() (an action from a player) and tutTick() (the clock);
// both say what happened ('start' / 'end' / 'change'), so the game can stop and start its own clock.
//
// Times are ms on the game's clock (the shared clock at a casino table; Bluff's own).

/** one step of a lesson */
export interface TutStep {
    /** the title on the panel */
    t: string;
    /** what the dealer says out loud (a speech bubble: keep it short) */
    say: string;
    /** the paragraph on the panel */
    p: string;
    /** keys worth knowing in this step: [key, what it does] (shown with a keyboard only) */
    keys?: [string, string][];
    /** a HUD control to light up while this step is showing (its data-tut name) */
    hi?: string;
}

export type Lesson = readonly TutStep[];

/** the tutorial's part of a public state */
export interface TutPub {
    /** the seated people who asked for a tutorial */
    want: string[];
    /** the vote passed: the tutorial starts at the table's next safe moment */
    due: boolean;
    /** the step showing (-1 = no tutorial running) */
    i: number;
    /** when this step moves on by itself */
    dl: number;
    /** how long this step stays up (for the HUD's bar) */
    len: number;
    /** votes to go on, and to stop */
    next: string[];
    stop: string[];
    /** tutorials started so far (a new one is told from its first step) */
    n: number;
    /** the game's countdown that was running when the table stopped for the lesson (ms left; given back after) */
    hold: number;
}

export type TutVote = 'want' | 'next' | 'back' | 'stop';
export const TUT_VOTES: readonly TutVote[] = ['want', 'next', 'back', 'stop'];
/** what just happened: the lesson started, ended, or something else changed (a vote, a new step) */
export type TutEv = 'start' | 'end' | 'change' | null;

/** a step stays up 6 to 14 seconds, longer the more there is to read */
export const STEP_MIN = 6000, STEP_MAX = 14000;
export const stepMs = (s: TutStep): number => Math.round(Math.max(STEP_MIN, Math.min(STEP_MAX, 3000 + (s.t.length + s.p.length) * 50)));
/** a countdown given back after the lesson is never shorter than this (people need a moment to find their place) */
export const RESUME_MS = 6000;

export const noTut = (): TutPub => ({ want: [], due: false, i: -1, dl: 0, len: 0, next: [], stop: [], n: 0, hold: 0 });
export const tutOn = (t: TutPub): boolean => t.i >= 0;
/** more than half of them */
export const majority = (votes: number, people: number): boolean => people > 0 && votes * 2 > people;
export const copyTut = (t: TutPub): TutPub => ({ ...t, want: t.want.slice(), next: t.next.slice(), stop: t.stop.slice() });

const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

function goTo(t: TutPub, lesson: Lesson, i: number, now: number): void {
    t.i = i;
    t.len = stepMs(lesson[i]!);
    t.dl = now + t.len;
    t.next = [];
}

function end(t: TutPub): void {
    t.i = -1; t.dl = 0; t.len = 0; t.next = []; t.stop = []; t.due = false; t.want = [];
}

/**
 * Someone seated votes. `humans` = the ids of the people seated now (no bots). 'want' asks for a tutorial (again: takes
 * it back); 'next' and 'stop' work while one runs (again: take it back); 'back' only for someone alone at the table.
 */
export function tutVote(t: TutPub, lesson: Lesson, id: string, v: TutVote, humans: readonly string[], now: number): TutEv {
    if (!humans.includes(id) || !lesson.length) return null;
    const n = humans.length;
    if (v === 'want') {
        if (tutOn(t) || t.due) return null;
        t.want = toggle(t.want, id);
        if (majority(t.want.length, n)) t.due = true;
        return 'change';
    }
    if (!tutOn(t)) return null;
    if (v === 'back') {
        if (n !== 1 || t.i <= 0) return null;
        goTo(t, lesson, t.i - 1, now);
        return 'change';
    }
    if (v === 'stop') {
        t.stop = toggle(t.stop, id);
        if (majority(t.stop.length, n)) { end(t); return 'end'; }
        return 'change';
    }
    t.next = toggle(t.next, id);
    if (majority(t.next.length, n)) {
        if (t.i + 1 >= lesson.length) { end(t); return 'end'; }
        goTo(t, lesson, t.i + 1, now);
    }
    return 'change';
}

/**
 * The clock, every step of the sim. `humans` = who's seated now (votes of anyone who stood up are dropped, which may
 * pass or fail a vote); `safe` = the table is at a moment the lesson may start (between rounds).
 */
export function tutTick(t: TutPub, lesson: Lesson, humans: readonly string[], now: number, safe: boolean): TutEv {
    let ev: TutEv = null;
    const keep = (l: string[]) => l.filter((id) => humans.includes(id));
    if (t.want.some((id) => !humans.includes(id)) || t.next.some((id) => !humans.includes(id)) || t.stop.some((id) => !humans.includes(id))) {
        t.want = keep(t.want); t.next = keep(t.next); t.stop = keep(t.stop);
        ev = 'change';
    }
    const n = humans.length;
    if (!lesson.length || !n) {
        // nobody left to teach
        if (tutOn(t)) { end(t); return 'end'; }
        if (t.due || t.want.length) { t.due = false; t.want = []; return 'change'; }
        return ev;
    }
    if (tutOn(t)) {
        if (majority(t.stop.length, n)) { end(t); return 'end'; }
        if (majority(t.next.length, n) || now >= t.dl) {
            if (t.i + 1 >= lesson.length) { end(t); return 'end'; }
            goTo(t, lesson, t.i + 1, now);
            return 'change';
        }
        return ev;
    }
    if (!t.due && majority(t.want.length, n)) { t.due = true; ev = 'change'; }
    if (t.due && safe) {
        t.due = false; t.want = []; t.stop = []; t.n++;
        goTo(t, lesson, 0, now);
        return 'start';
    }
    return ev;
}

/** the table can't wait any more (the game ended under it): the lesson stops, a vote waiting is dropped */
export function tutCancel(t: TutPub): TutEv {
    if (tutOn(t)) { end(t); return 'end'; }
    if (t.due || t.want.length) { t.due = false; t.want = []; return 'change'; }
    return null;
}

// ---------- what the HUD shows ----------

/** the tutorial as a HUD draws it */
export interface TutView {
    /** seated humans, and whether I'm one of them (only they vote) */
    people: number;
    seated: boolean;
    /** the vote for a tutorial */
    want: number;
    iWant: boolean;
    due: boolean;
    /** a tutorial is running: which step of how many */
    on: boolean;
    i: number;
    total: number;
    step: TutStep | null;
    dl: number;
    len: number;
    next: number;
    iNext: boolean;
    stop: number;
    iStop: boolean;
    /** which tutorial this is (n) */
    n: number;
}

export const noTutView = (): TutView => ({
    people: 0, seated: false, want: 0, iWant: false, due: false, on: false, i: -1, total: 0, step: null, dl: 0, len: 0, next: 0, iNext: false, stop: 0, iStop: false, n: 0,
});

export function tutView(t: TutPub, lesson: Lesson, humans: readonly string[], me: string): TutView {
    const on = tutOn(t) && t.i < lesson.length;
    return {
        people: humans.length, seated: humans.includes(me), want: t.want.length, iWant: t.want.includes(me), due: t.due,
        on, i: on ? t.i : -1, total: lesson.length, step: on ? lesson[t.i]! : null, dl: t.dl, len: t.len,
        next: t.next.length, iNext: t.next.includes(me), stop: t.stop.length, iStop: t.stop.includes(me), n: t.n,
    };
}

/** a new step to tell (the dealer says its line): the step showing in `now`, if it isn't the one in `before` */
export function newStep(before: TutPub | null | undefined, now: TutPub): number {
    if (!tutOn(now)) return -1;
    if (!before || before.n !== now.n || before.i !== now.i || !tutOn(before)) return now.i;
    return -1;
}

/** the lesson just ended (it was running in `before`, it isn't now) */
export const tutEnded = (before: TutPub | null | undefined, now: TutPub): boolean => !!before && tutOn(before) && !tutOn(now);

// ---------- checking what comes over the network ----------

const isObj = (d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object' && !Array.isArray(d);
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isIds = (l: unknown): l is string[] => Array.isArray(l) && l.length <= 16 && l.every((x) => typeof x === 'string');

export function isTutPub(d: unknown): d is TutPub {
    return isObj(d) && isIds(d.want) && typeof d.due === 'boolean' && Number.isInteger(d.i) && isNum(d.dl) && isNum(d.len)
        && isIds(d.next) && isIds(d.stop) && Number.isInteger(d.n) && isNum(d.hold);
}

export const isTutVote = (v: unknown): v is TutVote => typeof v === 'string' && (TUT_VOTES as readonly string[]).includes(v);
