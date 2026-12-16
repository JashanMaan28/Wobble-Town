// Friends and blocks. As in the old game, your friend list lives with your saved progress (this browser,
// and your account when logged in), not on the server. A friend request is a private message (net.dm)
// that the other player's game answers:
//   { k: 'freq', user, name }   I'd like to be friends
//   { k: 'facc', user, name }   yes
//   { k: 'fdec', user }         no thanks
//   { k: 'frem', user }         I removed you
// Friends are known by their account username (guests can't have friends; the server drops their dms).

import { createStore } from 'zustand/vanilla';
import type { NetClient, Off } from '../../net/types';
import type { Json, PlayerId, PublicPlayer } from '../../../shared/protocol';
import { sessionStore, systemLine } from '../../state/session';
import { toast } from '../../state/hud';
import { track } from '../../analytics';

export const FRIENDS_KEY = 'wobbleTown.friends.v1';
export const BLOCKED_KEY = 'wobbleTown.blocked.v1';

export interface Friend { user: string; name: string; t: number }
export interface FriendRequest { user: string; name: string; at: number }

export interface Social {
    friends: Friend[];
    /** requests to me, by the sender's connection id */
    reqIn: Record<PlayerId, FriendRequest>;
    /** usernames I asked */
    sent: string[];
    /** usernames (or guest names) whose chat, invites and requests I don't want */
    blocked: string[];
}

export const socialStore = createStore<Social>(() => ({ friends: [], reqIn: {}, sent: [], blocked: [] }));

const low = (s: string) => s.toLowerCase();
export const isFriendUser = (s: Social, user: string | undefined): boolean => !!user && s.friends.some((f) => low(f.user) === low(user));
export const isBlockedUser = (s: Social, user: string | undefined): boolean => !!user && s.blocked.includes(low(user));

let net: NetClient | null = null;

function parseList<T>(text: string | null, ok: (v: unknown) => v is T): T[] {
    try { const v = JSON.parse(text ?? '[]'); return Array.isArray(v) ? v.filter(ok) : []; } catch { return []; }
}
const isFriend = (v: unknown): v is Friend => !!v && typeof v === 'object' && typeof (v as Friend).user === 'string' && typeof (v as Friend).name === 'string';

function load(): void {
    if (!net) return;
    const friends = parseList(net.accounts.load(FRIENDS_KEY), isFriend).slice(0, 200);
    const blocked = parseList(net.accounts.load(BLOCKED_KEY), (v): v is string => typeof v === 'string').map(low).slice(0, 500);
    socialStore.setState({ friends, blocked });
}

function saveFriends(friends: Friend[]): void {
    socialStore.setState({ friends });
    net?.accounts.saveKey(FRIENDS_KEY, JSON.stringify(friends));
}

function me(): { user: string; name: string } {
    const m = sessionStore.getState().me;
    return { user: m.user, name: m.name };
}

const playerOf = (id: PlayerId): PublicPlayer | undefined => net?.players.get(id);

/** guests can't have friends (and nobody can friend a guest) */
export function canFriend(): boolean { return !!net?.accounts.current && net.status === 'on'; }

export function addFriend(user: string, name: string): void {
    const s = socialStore.getState();
    const list = s.friends.filter((f) => low(f.user) !== low(user));
    saveFriends([...list, { user, name: name.slice(0, 24), t: Date.now() }]);
}

/** send a friend request (or accept theirs, if they already asked) */
export function friendRequest(id: PlayerId): void {
    const p = playerOf(id);
    if (!p || !net || p.guest) return;
    if (!canFriend()) { toast('Make a free account to add friends', 2200); return; }
    const s = socialStore.getState();
    if (isFriendUser(s, p.user)) return;
    if (s.reqIn[id]) { acceptFriend(id); return; }
    socialStore.setState({ sent: [...s.sent.filter((u) => u !== low(p.user)), low(p.user)] });
    net.dm(id, { k: 'freq', ...me() });
    track('friend_request_sent', { friends: s.friends.length });
    toast(`Friend request sent to ${p.name}`);
}

export function acceptFriend(id: PlayerId): void {
    const s = socialStore.getState(), q = s.reqIn[id];
    if (!q) return;
    const reqIn = { ...s.reqIn }; delete reqIn[id];
    socialStore.setState({ reqIn });
    addFriend(q.user, q.name);
    net?.dm(id, { k: 'facc', ...me() });
    track('friend_added', { friends: socialStore.getState().friends.length });
    systemLine(`You and ${q.name} are now friends`);
}

export function declineFriend(id: PlayerId): void {
    const s = socialStore.getState();
    if (!s.reqIn[id]) return;
    const reqIn = { ...s.reqIn }; delete reqIn[id];
    socialStore.setState({ reqIn });
    net?.dm(id, { k: 'fdec', user: me().user });
    track('friend_request_declined');
}

export function removeFriend(user: string): void {
    const s = socialStore.getState(), f = s.friends.find((x) => low(x.user) === low(user));
    if (!f) return;
    saveFriends(s.friends.filter((x) => x !== f));
    socialStore.setState({ sent: s.sent.filter((u) => u !== low(user)) });
    const p = net ? [...net.players.values()].find((x) => low(x.user) === low(user)) : undefined;
    if (p && net) net.dm(p.id, { k: 'frem', user: me().user });
    track('friend_removed', { friends: s.friends.length - 1 });
    toast(`Removed ${f.name} from your friends`);
}

export function toggleBlock(p: PublicPlayer): void {
    const s = socialStore.getState(), u = low(p.user);
    const on = !s.blocked.includes(u);
    const blocked = on ? [...s.blocked, u] : s.blocked.filter((x) => x !== u);
    socialStore.setState({ blocked });
    net?.accounts.saveKey(BLOCKED_KEY, JSON.stringify(blocked));
    track(on ? 'player_blocked' : 'player_unblocked', { guest: p.guest });
    toast(on ? `Blocked ${p.name} · you won't see their chat or invites` : `Unblocked ${p.name}`);
}

function onDm(from: PlayerId, d: Json): void {
    const p = playerOf(from);
    if (!p || p.guest || !d || typeof d !== 'object' || Array.isArray(d)) return;
    const k = d.k, user = typeof d.user === 'string' ? d.user : '';
    if (typeof k !== 'string' || !k.startsWith('f') || low(user) !== low(p.user)) return;
    const s = socialStore.getState();
    if (k === 'freq') {
        if (isBlockedUser(s, p.user)) return;
        socialStore.setState({ reqIn: { ...s.reqIn, [from]: { user: p.user, name: p.name, at: Date.now() } } });
        // already friends (they lost their list) or I asked them too: say yes straight away
        if (isFriendUser(s, p.user) || s.sent.includes(low(p.user))) { acceptFriend(from); return; }
        systemLine(`${p.name} sent you a friend request · Pause → Friends & Party`);
    } else if (k === 'facc') {
        if (!s.sent.includes(low(p.user)) && !isFriendUser(s, p.user)) return;
        socialStore.setState({ sent: s.sent.filter((u) => u !== low(p.user)) });
        if (!isFriendUser(s, p.user)) { addFriend(p.user, p.name); systemLine(`You and ${p.name} are now friends`); }
    } else if (k === 'fdec') {
        if (!s.sent.includes(low(p.user))) return;
        socialStore.setState({ sent: s.sent.filter((u) => u !== low(p.user)) });
        toast(`${p.name} declined your friend request`);
    } else if (k === 'frem') {
        if (isFriendUser(s, p.user)) saveFriends(s.friends.filter((f) => low(f.user) !== low(p.user)));
    }
}

/** start listening; returns the function that stops it */
export function bindSocial(n: NetClient): Off {
    net = n;
    load();
    const offs: Off[] = [
        n.on('dm', onDm),
        n.on('account', () => { socialStore.setState({ reqIn: {}, sent: [] }); load(); }),
        n.on('welcome', () => {
            socialStore.setState({ reqIn: {} });
            const s = socialStore.getState();
            const on = [...n.players.values()].filter((p) => isFriendUser(s, p.user)).length;
            if (on) systemLine(`${on} friend${on === 1 ? ' is' : 's are'} online`);
        }),
        n.on('join', (p) => {
            const s = socialStore.getState(), f = s.friends.find((x) => low(x.user) === low(p.user));
            if (!f || p.guest) return;
            if (f.name !== p.name) saveFriends(s.friends.map((x) => (x === f ? { ...x, name: p.name } : x)));
            systemLine(`Your friend ${p.name} is online`);
        }),
        n.on('leave', (p) => {
            const s = socialStore.getState();
            if (!s.reqIn[p.id]) return;
            const reqIn = { ...s.reqIn }; delete reqIn[p.id];
            socialStore.setState({ reqIn });
        }),
    ];
    return () => { for (const f of offs) f(); net = null; };
}
