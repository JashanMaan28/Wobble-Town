// The sim left mid-game and I'm the new one. The hands lived only on the old sim, so: every player tells me their
// own hand and what they put on the pile this round (a "mine" report), and the rest (the bots' hands, the cards of
// anyone who didn't report) is dealt again at random from the cards nobody holds, with the same counts everyone
// could see. The round, the rank, the claims, whose turn it is, everyone's Jelly Dial and who's out stay as they were.
//
// A report is only a player's word, so: the new sim's own cards come first and stand as they are; a report must fit
// what everyone saw (this game and round, as many cards as that player holds and put down); it can't hold a card the
// new sim holds; and when two reports say the same card, neither is believed: both those players are dealt again at
// random (who sent theirs first doesn't matter). Reports only count when they come in around the takeover (Reports).

import type { Rng } from '../../engine/math';
import { copyTut } from '../casinokit/tutorial';
import { DECK, isOk, newPlayer, shuffled, Table, type PileEntry, type Player, type PubState } from './rules';
import { CS_TURN } from './consts';

/**
 * Does the public state `s` from `from` replace `prev` (which came from `prevFrom`)? Versions count up on one sim's
 * table. A new sim rebuilds the table from the newest state it got, which can be a version or two behind the one I
 * have (the old sim's last news was still on its way to it), so the first news from a new sender always counts.
 */
export function takesOver(prev: Pick<PubState, 'gid' | 'v'>, prevFrom: string, s: Pick<PubState, 'gid' | 'v'>, from: string): boolean {
    return from !== prevFrom || s.gid !== prev.gid || s.v > prev.v;
}

/** what a player knows about their own cards this round */
export interface Report { rd: number; gid: number; h: number[]; p: number[] }

const cardList = (v: unknown): number[] | null =>
    Array.isArray(v) && v.length <= DECK && v.every((c) => Number.isInteger(c) && c >= 0 && c < DECK) ? (v as number[]) : null;

/** how long before I learn I'm the new sim a report may have come in (ms): the room's news can come after theirs */
export const REPORT_EARLY_MS = 5000;

/**
 * The reports a would-be new sim has been sent, by sender, with when each came. Only the ones that came in around
 * the takeover count (`fresh`), and they are dropped once the table is rebuilt: a report sent at any other time is
 * never used.
 */
export class Reports {
    private m = new Map<string, { r: Report; at: number }>();
    put(from: string, r: Report, now: number): void { this.m.set(from, { r, at: now }); }
    delete(id: string): void { this.m.delete(id); }
    clear(): void { this.m.clear(); }
    /** the reports that came in since `since` - REPORT_EARLY_MS */
    fresh(since: number): Map<string, Report> {
        const out = new Map<string, Report>();
        for (const [id, x] of this.m) if (x.at >= since - REPORT_EARLY_MS) out.set(id, x.r);
        return out;
    }
}

/** a "mine" message, checked */
export function readReport(d: Record<string, unknown>): Report | null {
    const h = cardList(d.h), p = cardList(d.p);
    if (!h || !p || typeof d.rd !== 'number' || typeof d.gid !== 'number') return null;
    return { rd: d.rd, gid: d.gid, h, p };
}

/**
 * The reports (by seat) to believe. `first` = the new sim's own seat: its cards come first and stand. Every other
 * report must fit what everyone saw, hold none of the new sim's cards, and share no card with another report.
 */
export function trustedReports(pub: PubState, reports: ReadonlyMap<number, Report>, first = -1): Map<number, Report> {
    const claimsOf = (s: number) => pub.claims.filter(([q]) => q === s).reduce((a, [, n]) => a + n, 0);
    const cards = (r: Report) => [...r.h, ...r.p];
    // this game and round, the right counts, no card twice
    const fits = (s: number, r: Report): boolean => {
        const q = pub.pl[s];
        if (!q || q.bot || r.gid !== pub.gid || r.rd !== pub.rd || r.h.length !== q.n || r.p.length !== claimsOf(s)) return false;
        const all = cards(r);
        return new Set(all).size === all.length;
    };
    const ok = new Map<number, Report>();
    const mine = new Set<number>();
    const own = reports.get(first);
    if (own && fits(first, own)) { ok.set(first, own); for (const c of cards(own)) mine.add(c); }
    const rest = [...reports].filter(([s, r]) => s !== first && fits(s, r) && !cards(r).some((c) => mine.has(c)));
    const said = new Map<number, number>();
    for (const [, r] of rest) for (const c of cards(r)) said.set(c, (said.get(c) ?? 0) + 1);
    for (const [s, r] of rest) if (cards(r).every((c) => said.get(c) === 1)) ok.set(s, r);
    return ok;
}

/**
 * Rebuild the whole table from the last public state and what the players reported.
 * `reports` is by seat; `first` = the new sim's own seat (its report stands, see trustedReports); `elapsed` = seconds
 * since that public state arrived; `gone` = players who left meanwhile.
 */
export function rebuild(pub: PubState, reports: Map<number, Report>, rng: Rng, o: { elapsed: number; resultsFor: number; gone: ReadonlySet<string>; first?: number }): Table {
    const ok = trustedReports(pub, reports, o.first ?? -1);
    const used = new Set<number>([...ok.values()].flatMap((r) => [...r.h, ...r.p]));
    const pool = shuffled(rng).filter((c) => !used.has(c));
    const pl: (Player | null)[] = pub.pl.map((q) => {
        if (!q) return null;
        const p = newPlayer({ s: q.s, id: q.id, nm: q.nm, user: q.user, bot: !!q.bot }, rng);
        p.dk = q.dk; p.out = q.out; p.left = q.left;
        p.hand = ok.get(q.s)?.h.slice() ?? pool.splice(0, q.n);
        return p;
    });
    // the pile, claim by claim: my own cards where I know them, the rest from what's left
    const next = new Map<number, number[]>([...ok].map(([s, r]) => [s, r.p.slice()]));
    const pile: PileEntry[] = pub.claims.map(([s, n]) => {
        const mine = next.get(s);
        return { s, cards: mine ? mine.splice(0, n) : pool.splice(0, n) };
    });
    for (const p of pl) if (p) p.played = pile.filter((q) => q.s === p.s).reduce((a, q) => a + q.cards.filter((c) => isOk(c, pub.rank)).length, 0);
    let tl = pub.tl < 0 ? o.resultsFor : pub.tl - o.elapsed;
    if (pub.ph === 'turn') tl = Math.min(CS_TURN, Math.max(3, tl));
    else if (pub.ph === 'res') tl = o.resultsFor;
    else tl = Math.max(0.2, tl);
    const T = Table.from({
        gid: pub.gid, v: pub.v, rd: pub.rd, rank: pub.rank, turn: pub.turn, must: !!pub.must, pile, ph: pub.ph, tl, lo: pub.lo,
        sp: pub.sp ? { ...pub.sp } : null, winner: pub.win, order: pub.order.slice(), pl,
        // the tutorial goes on where it was, on a clock that has run on meanwhile
        tut: copyTut(pub.tut), ms: pub.ck + Math.max(0, o.elapsed) * 1000,
    }, rng, o.resultsFor);
    const tp = T.d.pl[pub.turn];
    if (tp) tp.botT = 1.2 + rng() * 1.9;
    // everyone gets their hand again (the same cards), and whoever left meanwhile is out
    for (const p of T.players) if (!p.bot && !p.left) T.handDirty.add(p.s);
    for (const p of T.players) if (!p.bot && !p.left && o.gone.has(p.id)) T.leave(p.s);
    T.dirty = true;
    return T;
}
