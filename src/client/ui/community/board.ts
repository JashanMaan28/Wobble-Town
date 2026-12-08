// The Community Center's data on this side: the ads, the ideas up for a vote, what I voted for, and how many of my
// ideas are waiting for an admin. Fetched from the accounts API when the screen opens (and kept a little while), and
// changed in place when I vote or drop an idea in the box.

import { createStore } from 'zustand/vanilla';
import type { BoardView } from '../../../shared/api';
import type { NetClient } from '../../net/types';
import type { CommunitySection } from '../../town/community';
import { ui } from '../store';

export interface CommunityState {
    /** which part of the screen is showing */
    section: CommunitySection;
    board: BoardView | null;
    /** why the board didn't load */
    err: string | null;
    loading: boolean;
    /** when it last loaded, and for whom (a log-in or log-out changes my votes) */
    at: number;
    who: string;
    /** ids with a vote on its way to the server */
    busy: number[];
}

export const communityStore = createStore<CommunityState>(() => ({ section: 'news', board: null, err: null, loading: false, at: 0, who: '', busy: [] }));

/** how long a loaded board is good for */
const FRESH = 20_000;

/** open the Community Center screen at a section (the building's suggestion box, idea board, news board) */
export function openCommunity(section: CommunitySection): void {
    communityStore.setState({ section });
    ui.openMenu('community');
}

/** load the board (unless it's fresh and for the same player; force skips that) */
export async function loadBoard(net: NetClient, who: string, force = false): Promise<void> {
    const s = communityStore.getState();
    if (s.loading) return;
    if (!force && s.board && s.who === who && Date.now() - s.at < FRESH) return;
    communityStore.setState({ loading: true, err: null });
    const tok = net.accounts.token;
    const r = await net.accounts.call('board', tok ? { tok } : {});
    if (r.ok) communityStore.setState({ board: { ads: r.ads, open: r.open, voted: r.voted, pending: r.pending }, err: null, loading: false, at: Date.now(), who });
    else communityStore.setState({ err: r.e, loading: false });
}

/** vote for an idea, or take the vote back; the count shown is the server's. Returns an error to show, or null. */
export async function castVote(net: NetClient, id: number, on: boolean): Promise<string | null> {
    const tok = net.accounts.token;
    if (!tok) return 'Make an account to vote';
    if (communityStore.getState().busy.includes(id)) return null;
    communityStore.setState((s) => ({ busy: [...s.busy, id] }));
    const r = await net.accounts.call('vote', { tok, id, on });
    communityStore.setState((s) => {
        const busy = s.busy.filter((x) => x !== id);
        if (!s.board) return { busy };
        if (!r.ok) return r.e === 'That suggestion is gone' ? { busy, board: { ...s.board, open: s.board.open.filter((x) => x.id !== id), voted: s.board.voted.filter((x) => x !== id) } } : { busy };
        const voted = r.on ? (s.board.voted.includes(id) ? s.board.voted : [...s.board.voted, id]) : s.board.voted.filter((x) => x !== id);
        return { busy, board: { ...s.board, voted, open: s.board.open.map((x) => (x.id === id ? { ...x, votes: r.votes } : x)) } };
    });
    return r.ok ? null : r.e;
}

/** drop an idea in the suggestion box. Returns an error to show, or null. */
export async function sendSuggestion(net: NetClient, text: string): Promise<string | null> {
    const tok = net.accounts.token;
    if (!tok) return 'Make an account to use the suggestion box';
    const r = await net.accounts.call('suggest', { tok, text });
    if (!r.ok) return r.e;
    communityStore.setState((s) => (s.board ? { board: { ...s.board, pending: r.pending } } : {}));
    return null;
}
