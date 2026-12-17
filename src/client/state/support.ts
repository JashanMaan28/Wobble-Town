// Supporters and the New Server Fund, for the UI (the ranks and perks are in shared/support.ts; the server keeps who
// gave what). ui/support/bind.ts keeps this in step with the World; the Supporters screen reads the Wall of Thanks
// over HTTP (loadSupport).

import { createStore } from 'zustand/vanilla';
import type { NetClient } from '../net/types';
import { levelOf, needFor, type FundView, type GameLocks, type PresentGot, type PresentView, type SupEvent, type SupLevel, type SupMe, type SupTag, type SupThanks, type SupportView, type TicketTier, type TicketView } from '../../shared/support';
import type { GameId } from '../../shared/games';
import { adminStore } from '../ui/admin/admin';

/** a moment shown big on screen for a few seconds: a public supporter event, or a fund milestone */
export type SupMomentIn = { k: 'ev'; e: SupEvent } | { k: 'ms'; ms: number; fund: FundView } | { k: 'join'; name: string; sup: SupTag };
export type SupMoment = { id: number; at: number } & SupMomentIn;

export interface SupportState {
    /** the New Server Fund (null until the server says) */
    fund: FundView | null;
    /** the games locked to a rank */
    locks: GameLocks;
    /** Wobble Premium's daily present (null until asked), and what the last one held (shown until closed) */
    present: PresentView | null;
    reveal: PresentGot | null;
    /** my own support (accounts only) */
    me: SupMe | null;
    /** my tag, as everyone sees it */
    mine: SupTag | null;
    /** the Supporters screen's data (the Wall of Thanks), and whether it's loading */
    view: SupportView | null;
    loading: boolean;
    loadErr: string;
    /** a thank-you waiting to be shown to me */
    thanks: SupThanks | null;
    /** moments waiting to be shown, oldest first */
    moments: SupMoment[];
    /** when I last launched fireworks (my own clock), for the countdown on the button */
    fwAt: number;
}

export const supportStore = createStore<SupportState>(() => ({
    fund: null, locks: {}, present: null, reveal: null, me: null, mine: null, view: null, loading: false, loadErr: '', thanks: null, moments: [], fwAt: 0,
}));

let momentId = 0;
/** queue a moment (at most a few wait, so a burst of gifts doesn't keep the screen busy for a minute) */
export function pushMoment(m: SupMomentIn): void {
    const next: SupMoment[] = [...supportStore.getState().moments, { ...m, id: ++momentId, at: Date.now() }];
    supportStore.setState({ moments: next.slice(-4) });
}
export function dropMoment(id: number): void {
    supportStore.setState(s => ({ moments: s.moments.filter(m => m.id !== id) }));
}

/** fetch the Supporters screen's data (anyone; with a login it includes mine) */
export async function loadSupport(net: NetClient): Promise<void> {
    supportStore.setState({ loading: true, loadErr: '' });
    const tok = net.accounts.token;
    const r = await net.accounts.call('support', tok ? { tok } : {});
    if (!r.ok) { supportStore.setState({ loading: false, loadErr: r.e }); return; }
    supportStore.setState(s => ({ loading: false, view: r.v, fund: r.v.fund, me: r.v.me ?? s.me }));
}

/** the rank a card's "Choose" button picked, for the ticket form (null: none yet) */
export const ticketPick = createStore<{ tier: TicketTier | null; n: number }>(() => ({ tier: null, n: 0 }));
export function pickTier(tier: TicketTier): void { ticketPick.setState(s => ({ tier, n: s.n + 1 })); }

/** put a ticket that changed into the screen's list (newest first) */
function keepTicket(t: TicketView): void {
    supportStore.setState(s => s.view ? { view: { ...s.view, tickets: [t, ...s.view.tickets.filter(x => x.id !== t.id)].sort((a, b) => b.id - a.id) } } : {});
}

export interface TicketForm { tier: TicketTier; months: number; for: string; anon: boolean; slot: number; note: string }

/** make a support ticket: '' when it worked, else why not */
export async function makeTicket(net: NetClient, f: TicketForm): Promise<string> {
    const tok = net.accounts.token;
    if (!tok) return 'Log in first';
    const r = await net.accounts.call('supTicket', { tok, tier: f.tier, months: f.months, for: f.for.trim(), anon: f.anon, slot: f.slot, note: f.note.trim() });
    if (!r.ok) return r.e;
    keepTicket(r.t);
    return '';
}

/** pick another time for a waiting ticket, or cancel it: '' when it worked */
export async function changeTicket(net: NetClient, id: number, a: { slot?: number; cancel?: boolean }): Promise<string> {
    const tok = net.accounts.token;
    if (!tok) return 'Log in first';
    const r = await net.accounts.call('supTicketSet', { tok, id, ...a });
    if (!r.ok) return r.e;
    keepTicket(r.t);
    return '';
}

/** the level a game needs that I don't have (0 = I can play it). Admins can always go in, to check on it */
export function lockedFor(g: GameId, s: Pick<SupportState, 'locks' | 'mine'> = supportStore.getState()): SupLevel {
    if (adminStore.getState().on) return 0;
    const need = needFor(s.locks, g);
    return need > levelOf(s.mine) ? need : 0;
}

/** ask where my daily present stands (accounts only; quietly nothing otherwise) */
export async function loadPresent(net: NetClient): Promise<void> {
    const tok = net.accounts.token;
    if (!tok) return;
    try {
        const r = await net.accounts.call('supGift', { tok });
        if (r.ok) supportStore.setState({ present: r.v });
    } catch { /* offline: try again next time */ }
}

/** open today's present: '' when it opened (what it held is in `reveal`), else why not */
export async function openPresent(net: NetClient): Promise<string> {
    const tok = net.accounts.token;
    if (!tok || !net.accounts.current) return 'Make a free account to become a supporter';
    try {
        const r = await net.accounts.call('supGift', { tok, open: true });
        if (!r.ok) { void loadPresent(net); return r.e; }
        supportStore.setState({ present: r.v, reveal: { item: r.item ?? null } });
        if (r.item) await (net.accounts as { refresh?: () => Promise<void> }).refresh?.();
        return '';
    } catch { return 'Couldn\'t reach the server · try again'; }
}
