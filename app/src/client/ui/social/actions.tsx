// The buttons on someone's card (People, Friends, Inspect): friend, party, go to / join / watch, ask to join, block.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { App } from '../../app';
import type { PublicPlayer } from '../../../shared/protocol';
import { sessionStore } from '../../state/session';
import { accountStore } from '../../state/account';
import { toast } from '../../state/hud';
import { useApp } from '../app';
import { hopTo, joinRoom, watchRoom } from '../flow';
import { socialStore, friendRequest, acceptFriend, isFriendUser, isBlockedUser, toggleBlock } from './friends';
import { whereOf } from './where';
import { ASK_AGAIN_MS, askToJoin, askStore, canAsk } from './ask';
import { ui } from '../store';
import { Button, Icon } from '../kit';

/** where another player stands in town, if they're there */
export function playerPos(app: App, id: string): { x: number; y: number; z: number } | null {
    const ch = app.town.remotes.list.get(id)?.ch;
    return ch ? { x: ch.x, y: ch.y, z: ch.z } : null;
}

export function goToPlayer(app: App, p: PublicPlayer): void {
    const at = p.zone === 'town' ? playerPos(app, p.id) : null;
    if (!at) { toast(`${p.name} isn't in town right now`); return; }
    hopTo(app, at.x + 3, at.y, at.z, `Next to ${p.name}`);
}

export function FriendButton({ p }: { p: PublicPlayer }) {
    const social = useStore(socialStore, (s) => s);
    const guest = useStore(accountStore, (s) => s.guest);
    if (guest || p.guest) return null;
    if (isFriendUser(social, p.user)) return <span className="fbtn done wk-tag wk-tag--leaf"><Icon name="check" />Friends</span>;
    if (social.reqIn[p.id]) return <Button size="sm" tone="leaf" icon="star" className="fbtn on" onClick={() => acceptFriend(p.id)}>Accept Friend</Button>;
    if (social.sent.includes(p.user.toLowerCase())) return <span className="fbtn wk-tag"><Icon name="hourglass" />Request Sent</span>;
    return <Button size="sm" tone="leaf" icon="userAdd" className="fbtn" onClick={() => friendRequest(p.id)}>Add Friend</Button>;
}

/** go to them, join their lobby, or watch their match */
export function WhereButton({ p }: { p: PublicPlayer }) {
    const app = useApp();
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const myRoom = useStore(sessionStore, (s) => s.room);
    const w = whereOf(p.id, p, rooms);
    if (w.kind === 'town') return <Button size="sm" tone="sky" icon="pin" className="sbtn" onClick={() => goToPlayer(app, p)} title="Hop over next to them">Go to</Button>;
    if (!w.g || !w.room || myRoom?.id === w.room) return null;
    if (w.kind === 'lobby' || w.kind === 'wait') return <Button size="sm" tone="sun" icon="play" className="sbtn on" onClick={() => joinRoom(app, w.g!, w.room!)}>Join</Button>;
    return <Button size="sm" tone="paper" icon="watch" className="sbtn" onClick={() => watchRoom(app, w.g!, w.room!)}>Watch</Button>;
}

export function InviteButton({ p }: { p: PublicPlayer }) {
    const { net } = useApp();
    const party = useStore(sessionStore, (s) => s.party);
    const guest = useStore(accountStore, (s) => s.guest);
    if (guest || party?.members.includes(p.id)) return null;
    const invited = !!party?.invited.includes(p.id);
    return (
        <Button size="sm" tone="grape" icon="party" className="sbtn party" disabled={invited} onClick={() => { net.party.invite(p.id); toast(`Party invite sent to ${p.name}`); }}>
            {invited ? 'Invited' : 'Invite to Party'}
        </Button>
    );
}

export function BlockButton({ p }: { p: PublicPlayer }) {
    const on = useStore(socialStore, (s) => isBlockedUser(s, p.user));
    return (
        <Button size="sm" square tone={on ? 'berry' : 'paper'} className={'ibtn' + (on ? ' on' : '')} onClick={() => toggleBlock(p)} aria-pressed={on}
            aria-label={on ? `Unblock ${p.name}` : `Block ${p.name}`} title={on ? 'Unblock' : 'Block'}>
            <Icon name="ban" tone={on ? undefined : 'ink'} />
        </Button>
    );
}

/** ask a friend or party member whose game has started if I can join them */
export function AskButton({ p }: { p: PublicPlayer }) {
    const rooms = useStore(sessionStore, (s) => s.rooms);
    useStore(sessionStore, (s) => s.party);
    useStore(sessionStore, (s) => s.room);
    useStore(socialStore, (s) => s.friends);
    const asked = useStore(askStore, (s) => s.asked[p.id] ?? 0);
    const [, tick] = useState(0);
    const left = asked + ASK_AGAIN_MS - Date.now();
    useEffect(() => { if (left <= 0) return; const t = setTimeout(() => tick((x) => x + 1), left + 20); return () => clearTimeout(t); }, [left > 0, asked]);
    const w = whereOf(p.id, p, rooms);
    if (!canAsk(p, w)) return null;
    const waiting = left > 0;
    return (
        <Button size="sm" tone="sun" icon="palm" className="sbtn on ask" onClick={() => askToJoin(p.id)} disabled={waiting}
            title="Ask to join them: if they say yes, you join their party and go where they are">{waiting ? 'Asked…' : 'Ask to join'}</Button>
    );
}

export function InspectButton({ p }: { p: PublicPlayer }) {
    return (
        <Button size="sm" square tone="paper" className="ibtn" onClick={() => ui.inspect(p.id)} aria-label={`Inspect ${p.name}`} title="Inspect">
            <Icon name="search" tone="ink" />
        </Button>
    );
}
