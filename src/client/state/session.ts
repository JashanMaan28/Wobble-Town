// What the UI needs to know about the online session: connection, players, rooms, party, chat.
// The net layer writes it through bindNetToStores(); React reads it with useStore(sessionStore, ...).

import { createStore } from 'zustand/vanilla';
import type { PartyView, PlayerId, PublicPlayer, RoomSummary, RoomView, YouInfo } from '../../shared/protocol';
import type { SupTag } from '../../shared/support';
import type { LinkState, NetClient, NetStatus, Off } from '../net/types';
import { setAccount } from './account';
import { profileStore } from './profile';

export interface ChatLine {
    id: number;
    /** who said it; null for a system line */
    from: PlayerId | null;
    name: string;
    text: string;
    /** 'support': a supporter moment (a join message, a new rank, a gift, the fund), drawn in gold */
    kind: 'chat' | 'party' | 'system' | 'support';
    at: number;
    /** the speaker's supporter rank when they said it (or, on a 'support' line, whose moment it is) */
    sup?: SupTag;
    /** the speaker was an admin showing the admin badge when they said it */
    adm?: true;
}

export interface PartyInvite { from: PlayerId; party: string; size: number; at: number }

/** who I am, as everyone else sees me: the one place every screen reads my own name from */
export interface Me { name: string; user: string }

export interface Session {
    status: NetStatus;
    /**
     * my name and username. app.ts sets it whenever my look or name changes (the server's welcome, a rename, logging
     * in or out, a new look), so it is right even when `you` from the server is a step behind (a fresh account
     * carries its guest name until the game swaps it for the username).
     */
    me: Me;
    id: PlayerId | null;
    you: YouInfo | null;
    /** everyone else online */
    players: PublicPlayer[];
    rooms: RoomSummary[];
    /** the room I'm in, as member, waiting or watcher */
    room: RoomView | null;
    isHost: boolean;
    isSim: boolean;
    isWatching: boolean;
    party: PartyView | null;
    invites: PartyInvite[];
    /** my links to the others in my room */
    links: Record<PlayerId, LinkState>;
    chat: ChatLine[];
    motd: string;
    announce: { text: string; until: number } | null;
    /** the last party or room request that failed */
    error: { text: string; at: number } | null;
    ping: number;
}

export const MAX_CHAT_LINES = 100;

const myAvatar = (): Me => { const a = profileStore.getState().avatar; return { name: a.name, user: a.user }; };

const initial = (): Session => ({
    me: myAvatar(), status: 'off', id: null, you: null, players: [], rooms: [], room: null, isHost: false, isSim: false, isWatching: false,
    party: null, invites: [], links: {}, chat: [], motd: '', announce: null, error: null, ping: 0,
});

export const sessionStore = createStore<Session>(initial);

let lineId = 0;

/** my name changed (app.ts calls this): `you` follows, so nothing shows the old one */
export function setMe(name: string, user: string): void {
    const s = sessionStore.getState();
    if (s.me.name === name && s.me.user === user && (!s.you || (s.you.name === name && s.you.user === user))) return;
    sessionStore.setState({ me: { name, user }, you: s.you ? { ...s.you, name, user } : null });
}

/** anyone's name by connection id: mine from `me`, everyone else's from the player list */
export function nameOf(id: PlayerId | null | undefined, s: Session = sessionStore.getState()): string {
    if (!id) return 'Player';
    if (id === s.id) return s.me.name;
    return s.players.find(p => p.id === id)?.name ?? 'Player';
}

/** add a line to the chat log (the oldest lines go past MAX_CHAT_LINES) */
export function pushChat(line: Omit<ChatLine, 'id' | 'at'> & { at?: number }): void {
    const chat = [...sessionStore.getState().chat, { at: Date.now(), ...line, id: ++lineId }];
    if (chat.length > MAX_CHAT_LINES) chat.splice(0, chat.length - MAX_CHAT_LINES);
    sessionStore.setState({ chat });
}

export function systemLine(text: string): void {
    pushChat({ from: null, name: '', text, kind: 'system' });
}

export function dismissInvite(party: string): void {
    sessionStore.setState(s => ({ invites: s.invites.filter(i => i.party !== party) }));
}

/** keep the stores in step with the net client; returns the function that stops it */
export function bindNetToStores(net: NetClient): Off {
    const offs: Off[] = [];
    let meshOff: Off | null = null;
    let announceTimer: ReturnType<typeof setTimeout> | null = null;

    // copies: the net client updates its player objects in place, React wants new ones
    const list = () => [...net.players.values()].map(p => ({ ...p }));
    const players = () => sessionStore.setState({ players: list() });
    const roomFlags = () => ({ room: net.rooms.current, isHost: net.rooms.isHost, isSim: net.rooms.isSim, isWatching: net.rooms.isWatching });
    const watchMesh = () => {
        meshOff?.();
        meshOff = null;
        const mesh = net.rooms.mesh;
        const links: Record<PlayerId, LinkState> = {};
        if (mesh) {
            for (const [id, s] of mesh.links) links[id] = s;
            meshOff = mesh.on('link', (id, s) => {
                const next = { ...sessionStore.getState().links };
                if (s === 'closed') delete next[id]; else next[id] = s;
                sessionStore.setState({ links: next });
            });
        }
        sessionStore.setState({ links });
    };

    const all = () => {
        sessionStore.setState({
            status: net.status, id: net.id, you: net.you, players: list(), rooms: [...net.rooms.list],
            ...roomFlags(), party: net.party.current, motd: net.motd, ping: net.ping,
        });
        watchMesh();
        setAccount(net.accounts.current);
    };
    all();

    offs.push(
        net.on('status', status => {
            sessionStore.setState({ status, ping: net.ping, id: net.id });
            if (status !== 'on') sessionStore.setState({ players: [], links: {} });
        }),
        net.on('welcome', () => { all(); }),
        net.on('join', p => {
            players();
            if (net.status === 'on') systemLine(`${p.name} joined`);
        }),
        net.on('leave', p => {
            players();
            if (net.status === 'on') systemLine(`${p.name} left`);
        }),
        net.on('player', players),
        net.on('chat', (from, text, party) => { const p = net.players.get(from), sup = p?.sup; pushChat({ from, name: net.nameOf(from), text, kind: party ? 'party' : 'chat', ...(sup ? { sup } : {}), ...(p?.adm ? { adm: true as const } : {}) }); }),
        net.on('system', text => systemLine(text)),
        net.on('clearChat', () => sessionStore.setState({ chat: [] })),
        net.on('announce', (text, secs) => {
            if (announceTimer) clearTimeout(announceTimer);
            const ms = Math.max(1, secs) * 1000;
            sessionStore.setState({ announce: { text, until: Date.now() + ms } });
            announceTimer = setTimeout(() => { announceTimer = null; sessionStore.setState({ announce: null }); }, ms);
        }),
        net.on('rooms', list => sessionStore.setState({ rooms: [...list] })),
        net.on('room', () => { sessionStore.setState(roomFlags()); watchMesh(); }),
        net.on('party', p => sessionStore.setState(s => ({ party: p, invites: p ? s.invites.filter(i => i.party !== p.id) : s.invites }))),
        net.on('partyInvite', (from, party, size) => sessionStore.setState(s => ({
            invites: [...s.invites.filter(i => i.party !== party), { from, party, size, at: Date.now() }].slice(-10),
        }))),
        net.on('error', text => sessionStore.setState({ error: { text, at: Date.now() } })),
        net.on('renamed', () => sessionStore.setState({ you: net.you })),
        net.on('kicked', (banned, reason) => systemLine(`${banned ? 'You were banned' : 'You were kicked'}${reason ? ' · ' + reason : ''}`)),
        net.on('account', acct => setAccount(acct)),
    );
    // the round trip changes quietly (no event): refresh it now and then
    const pingTimer = setInterval(() => {
        if (sessionStore.getState().ping !== net.ping) sessionStore.setState({ ping: net.ping });
    }, 5000);

    return () => {
        for (const f of offs) f();
        meshOff?.();
        if (announceTimer) clearTimeout(announceTimer);
        clearInterval(pingTimer);
    };
}

export function resetSession(): void {
    sessionStore.setState(initial());
}
