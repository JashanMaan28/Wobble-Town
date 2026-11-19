// Ask to join, as in the old game: when a friend or party member is in a game that has started (or a lobby that's
// full), I can ask them. It's a private message (net.dm) their game answers:
//   { k: 'ask' }     can I join you?
//   { k: 'askok' }   yes: they invite me to their party first, then send this; I take the invite and go where they are
//   { k: 'askno' }   not right now
// Going where they are: next to them in town, into their room (as a player, or waiting for the next round if their
// match is on), or watching the match they watch. Guests can't send dms (the server drops them), so this needs accounts.

import { createStore } from 'zustand/vanilla';
import type { App } from '../../app';
import type { Off } from '../../net/types';
import type { Json, PlayerId, PublicPlayer } from '../../../shared/protocol';
import { GAMES } from '../../../shared/games';
import { dismissInvite, sessionStore, systemLine } from '../../state/session';
import { gameStore } from '../../state/game';
import { toast } from '../../state/hud';
import { joinRoom, watchRoom } from '../flow';
import { goToPlayer } from './actions';
import { isBlockedUser, isFriendUser, socialStore } from './friends';
import { whereOf, type Where } from './where';

/** how long before I can ask the same person again, and how long their pop-up stays */
export const ASK_AGAIN_MS = 30_000;
export const ASK_LIFE_MS = 45_000;

export interface AskState {
    /** people asking to join me, by connection id: when they asked */
    asks: Record<PlayerId, number>;
    /** when I last asked each person */
    asked: Record<PlayerId, number>;
}

export const askStore = createStore<AskState>(() => ({ asks: {}, asked: {} }));

let app: App | null = null;

const playerOf = (id: PlayerId): PublicPlayer | undefined => app?.net.players.get(id);
const dropAsk = (id: PlayerId) => askStore.setState((s) => { const asks = { ...s.asks }; delete asks[id]; return { asks }; });

/** can I ask this player? (a friend or someone in my party, in a game that has started or a lobby that's full) */
export function canAsk(p: PublicPlayer, w: Where): boolean {
    const s = sessionStore.getState();
    if (s.status !== 'on' || !s.you || s.you.guest || p.guest || !w.g) return false;
    if (s.room && s.room.id === w.room) return false;
    const party = !!s.party && s.party.members.includes(p.id);
    if (!party && !isFriendUser(socialStore.getState(), p.user)) return false;
    if (w.kind === 'play' || w.kind === 'wait' || w.kind === 'watch') return true;
    if (w.kind === 'lobby') {
        const r = s.rooms.find((x) => x.id === w.room && x.g === w.g);
        return !!r && r.members.length >= GAMES[w.g].maxPlayers;
    }
    return false;
}

export function askToJoin(id: PlayerId): void {
    const p = playerOf(id);
    if (!app || !p || app.net.status !== 'on') return;
    const t = askStore.getState().asked[id] ?? 0;
    if (Date.now() - t < ASK_AGAIN_MS) { toast('You already asked · give them a moment', 1800); return; }
    askStore.setState((s) => ({ asked: { ...s.asked, [id]: Date.now() } }));
    app.net.dm(id, { k: 'ask' });
    toast(`Asked ${p.name} if you can join them`, 2000);
}

/** yes: put them in my party (if they aren't yet) and tell them to come */
export function letIn(id: PlayerId): void {
    dropAsk(id);
    if (!app) return;
    const party = sessionStore.getState().party;
    if (!party?.members.includes(id)) app.net.party.invite(id);
    app.net.dm(id, { k: 'askok' });
}

export function sayNo(id: PlayerId): void {
    dropAsk(id);
    app?.net.dm(id, { k: 'askno' });
}

/** they said yes: take their party invite, then go where they are */
function follow(id: PlayerId): void {
    if (!app) return;
    const inv = sessionStore.getState().invites.find((i) => i.from === id);
    if (inv) { app.net.party.accept(inv.party); dismissInvite(inv.party); }
    setTimeout(() => {
        const a = app, p = playerOf(id);
        if (!a || !p) return;
        if (gameStore.getState().phase !== 'town') { toast('Leave your game first (Esc → Leave), then join them from Friends & Party', 3000); return; }
        const s = sessionStore.getState(), w = whereOf(id, p, s.rooms);
        if (w.kind === 'town') goToPlayer(a, p);
        else if (w.g && w.room && w.kind === 'watch') watchRoom(a, w.g, w.room);
        else if (w.g && w.room) {
            const r = s.rooms.find((x) => x.id === w.room);
            joinRoom(a, w.g, w.room);
            if (r?.state === 'playing') toast(`They're mid-game: you're in the next ${GAMES[w.g].name} · wait in the lobby`, 4000);
        } else if (w.g) toast(`${p.name} is playing ${GAMES[w.g].name} on their own`, 2600);
    }, 900);
}

function onDm(from: PlayerId, d: Json): void {
    if (!d || typeof d !== 'object' || Array.isArray(d) || typeof d.k !== 'string' || !d.k.startsWith('ask')) return;
    const p = playerOf(from);
    if (!p || p.guest || isBlockedUser(socialStore.getState(), p.user)) return;
    if (d.k === 'ask') {
        askStore.setState((s) => ({ asks: { ...s.asks, [from]: Date.now() } }));
        setTimeout(() => { const t = askStore.getState().asks[from]; if (t && Date.now() - t >= ASK_LIFE_MS) dropAsk(from); }, ASK_LIFE_MS + 50);
    } else if (d.k === 'askok') {
        // only an answer to a question I asked
        if (!askStore.getState().asked[from]) return;
        systemLine(`${p.name} said yes!`);
        follow(from);
    } else if (d.k === 'askno') {
        if (!askStore.getState().asked[from]) return;
        systemLine(`${p.name} can't take you right now`);
    }
}

/** start listening; returns the function that stops it */
export function bindAsk(a: App): Off {
    app = a;
    const offs: Off[] = [
        a.net.on('dm', onDm),
        a.net.on('leave', (p) => { if (askStore.getState().asks[p.id]) dropAsk(p.id); }),
        a.net.on('welcome', () => askStore.setState({ asks: {}, asked: {} })),
    ];
    return () => { for (const f of offs) f(); app = null; };
}
