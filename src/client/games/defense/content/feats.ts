// Feats: three goals per act, each earned once for gems. An act lists them as short specs ("maxUnits:3");
// `featOf` turns a spec into its name, description and check. Add a template by adding a case.

import type { School } from '../core/defs';
import type { Catalog, MatchReport } from '../core/state';

/** what a feat looks at: the match report and this player's part in it */
export interface FeatCtx {
    report: MatchReport;
    me: string;
    /** Heat curses on the match */
    heat: number;
    catalog: Catalog;
}

export interface FeatDef { spec: string; name: string; desc: string; check(c: FeatCtx): boolean }

export const FEAT_GEMS = 25;

function used(c: FeatCtx): string[] { return c.report.players[c.me]?.units ?? []; }
function all(c: FeatCtx, f: (school: School, rarity: string) => boolean): boolean {
    return used(c).every((id) => { const d = c.catalog.unit(id); return !d || f(d.school, d.rarity); });
}

export function featOf(spec: string): FeatDef {
    const [kind, arg = ''] = spec.split(':');
    const n = Number(arg);
    const win = (f: (c: FeatCtx) => boolean) => (c: FeatCtx) => c.report.won && f(c);
    switch (kind) {
        case 'noLeaks': return { spec, name: 'Untouched', desc: 'Win without a single leak', check: win((c) => c.report.leaks === 0) };
        case 'maxUnits': return { spec, name: `Only ${n}`, desc: `Win placing at most ${n} different units`, check: win((c) => used(c).length <= n) };
        case 'noFarms': return { spec, name: 'No Allowance', desc: 'Win without placing a farm', check: win((c) => (c.report.players[c.me]?.farms ?? 0) === 0) };
        case 'onlyRares': return { spec, name: 'Humble Roots', desc: 'Win placing only Rare units', check: win((c) => all(c, (_s, r) => r === 'rare')) };
        case 'onlyPhys': return { spec, name: 'Steel Only', desc: 'Win placing only Physical units (farms allowed)', check: win((c) => all(c, (s) => s !== 'magic')) };
        case 'onlyMagic': return { spec, name: 'Spellbound', desc: 'Win placing only Magic units (farms allowed)', check: win((c) => all(c, (s) => s !== 'phys')) };
        case 'maxPlaced': return { spec, name: 'Few and Mighty', desc: `Win with at most ${n} units placed at once`, check: win((c) => (c.report.players[c.me]?.maxPlaced ?? 0) <= n) };
        case 'heat': return { spec, name: `Heat ${n}`, desc: `Win with at least ${n} Heat curses`, check: win((c) => c.heat >= n) };
        case 'skips': return { spec, name: 'In a Hurry', desc: `Win after skipping at least ${n} waves`, check: win((c) => c.report.skips >= n) };
        case 'withUnit': return { spec, name: 'Guest Star', desc: `Win with ${arg} placed`, check: win((c) => used(c).includes(arg)) };
        default: throw new Error(`unknown feat ${spec}`);
    }
}
