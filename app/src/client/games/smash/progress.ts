// Tasks and the Smash level, as the old game kept them: three tasks at a time (finish one for 100 XP and the next
// takes its place), XP from every match, a level every 500 XP (250 more each level). Saved in this browser.

export const TASKS = [
    { id: 'play', text: 'Play matches', goal: 1 }, { id: 'charge', text: 'Charge hit (hold swing)', goal: 3 }, { id: 'set', text: 'Use set', goal: 3 },
    { id: 'smash', text: 'Smash winners', goal: 2 }, { id: 'power', text: 'Use your power', goal: 3 }, { id: 'win', text: 'Win a match', goal: 1 },
    { id: 'dash', text: 'Dash', goal: 15 }, { id: 'wall', text: 'Win a point off the wall', goal: 1 }, { id: 'ult', text: 'Use your ultimate', goal: 2 },
    { id: 'jump', text: 'Jump smashes', goal: 3 }, { id: 'points', text: 'Score points', goal: 15 }, { id: 'hits', text: 'Hit the shuttle', goal: 40 },
] as const;

export interface Prog { lvl: number; xp: number; next: number; active: { id: string; n: number }[] }

const KEY = 'wobbleTown.smash.prog.v1';
export const fresh = (): Prog => ({ lvl: 1, xp: 0, next: 3, active: [{ id: 'play', n: 0 }, { id: 'charge', n: 0 }, { id: 'set', n: 0 }] });
export const xpNeed = (lvl: number): number => 500 + (lvl - 1) * 250;
export const taskDef = (id: string) => TASKS.find((d) => d.id === id);

/** read it back, or start over when it's missing or broken */
export function parseProg(s: string | null): Prog {
    const P = fresh();
    try {
        const p = JSON.parse(s || 'null') as Prog | null;
        if (p && p.lvl >= 1 && Number.isFinite(p.xp) && Array.isArray(p.active) && p.active.length === 3 && p.active.every((t) => !!taskDef(t.id) && Number.isFinite(t.n))) Object.assign(P, p);
    } catch { /* start over */ }
    return P;
}

export function loadProg(): Prog { try { return parseProg(localStorage.getItem(KEY)); } catch { return fresh(); } }
export function saveProg(p: Prog): void { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* not saved */ } }

/** add XP; returns how many levels it went up */
export function addXp(p: Prog, n: number): number {
    p.xp += n; let ups = 0;
    while (p.xp >= xpNeed(p.lvl)) { p.xp -= xpNeed(p.lvl); p.lvl++; ups++; }
    return ups;
}

/** count toward a task; returns the tasks finished (each already replaced by the next one) */
export function bump(p: Prog, id: string, n = 1): string[] {
    const done: string[] = [];
    for (let i = 0; i < p.active.length; i++) {
        const t = p.active[i]; if (t.id !== id) continue;
        const def = taskDef(id)!;
        t.n = Math.min(def.goal, t.n + n);
        if (t.n >= def.goal) {
            done.push(def.text);
            let tries = 0;
            do { p.next = (p.next + 1) % TASKS.length; tries++; } while (p.active.some((a) => a.id === TASKS[p.next].id) && tries < 20);
            p.active[i] = { id: TASKS[p.next].id, n: 0 };
        }
    }
    return done;
}
