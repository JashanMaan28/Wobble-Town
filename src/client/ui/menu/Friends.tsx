// Friends & Party: your party (leader actions), requests and invites, your friends (online first), everyone else.

import { useStore } from 'zustand';
import { sessionStore, dismissInvite } from '../../state/session';
import { accountStore } from '../../state/account';
import { GAMES, MAX_PARTY } from '../../../shared/games';
import { useApp } from '../app';
import { ui } from '../store';
import { socialStore, acceptFriend, declineFriend, removeFriend, isFriendUser } from '../social/friends';
import { whereOf, whereText } from '../social/where';
import { AskButton, goToPlayer, InspectButton, InviteButton, WhereButton } from '../social/actions';
import { joinRoom } from '../flow';
import type { ReactNode } from 'react';
import type { IconName } from '../../icons/core';
import { Button, Dot, Heading, Icon, Note, Panel } from '../kit';
import { SubScreen } from './SubScreen';
import { PersonCard } from './People';

/** a section with nothing in it yet: its icon in a tile of its colour, what it is, what to do */
function Empty({ icon, hue, title, children }: { icon: IconName; hue: 'party' | 'friends'; title: string; children: ReactNode }) {
    return (
        <div className={'fempty fempty--' + hue}>
            <span className="fempty__art" aria-hidden="true"><Icon name={icon} /></span>
            <div className="fempty__text"><b>{title}</b><p>{children}</p></div>
        </div>
    );
}

function Party() {
    const app = useApp();
    const party = useStore(sessionStore, (s) => s.party);
    const myId = useStore(sessionStore, (s) => s.id);
    const players = useStore(sessionStore, (s) => s.players);
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const myRoom = useStore(sessionStore, (s) => s.room);
    const myName = useStore(sessionStore, (s) => s.me.name);
    if (!party || party.members.length < 2) {
        return (
            <>
                <Heading className="sh" icon="party">Party</Heading>
                <Empty icon="party" hue="party" title="You're not in a party">Invite someone below or from People: when the leader opens a game, the party comes along, and you play on the same team.</Empty>
            </>
        );
    }
    const byId = new Map(players.map((p) => [p.id, p]));
    const lead = party.leader === myId;
    const leader = byId.get(party.leader);
    const lw = leader ? whereOf(leader.id, leader, rooms) : null;
    return (
        <Panel className="partybox" ribbon="Your party" icon="party" tone="grape" right={<span className="wk-tag">{party.members.length}/{MAX_PARTY}</span>}>
            <div className="cards">
                {party.members.map((id) => {
                    const mine = id === myId, p = byId.get(id);
                    return (
                        <PersonCard key={id} className="party" av={mine ? app.net.avatarOf(id) : p?.av}
                            name={<>{id === party.leader && <Icon name="crown" tone="sun" />}{mine ? `${myName} (you)` : p?.name ?? 'Player'}</>} sub={mine ? 'you' : p ? whereText(whereOf(id, p, rooms)) : ''}>
                            {!mine && p && <InspectButton p={p} />}
                            {!mine && p && p.zone === 'town' && <Button size="sm" tone="sky" icon="pin" className="sbtn" onClick={() => goToPlayer(app, p)}>Go to</Button>}
                            {!mine && p && <AskButton p={p} />}
                            {!mine && lead && <Button size="sm" tone="paper" icon="crown" className="sbtn" onClick={() => app.net.party.makeLeader(id)}>Make leader</Button>}
                            {!mine && lead && <Button size="sm" tone="berry" className="sbtn warn" onClick={() => app.net.party.kick(id)}>Kick</Button>}
                        </PersonCard>
                    );
                })}
            </div>
            {party.invited.length > 0 && <p className="wk-muted partybox__inv">Invited: {party.invited.map((id) => byId.get(id)?.name ?? 'Player').join(', ')}</p>}
            <div className="sfoot">
                <span>{lead ? <><Icon name="crown" tone="sun" /> You lead: when you open a game lobby, your party comes with you.</> : <>When <b>{leader?.name ?? 'the leader'}</b> opens a game lobby, you go with them.</>}</span>
                {!lead && lw?.g && lw.room && (lw.kind === 'lobby' || lw.kind === 'wait' || lw.kind === 'play') && myRoom?.id !== lw.room && (
                    <Button size="sm" tone="sun" onClick={() => joinRoom(app, lw.g!, lw.room!)}>Join them in {GAMES[lw.g].name}</Button>
                )}
                <Button size="sm" tone="berry" icon="leave" className="sbtn warn" onClick={() => app.net.party.leave()}>Leave party</Button>
            </div>
        </Panel>
    );
}

function Body() {
    const app = useApp();
    const status = useStore(sessionStore, (s) => s.status);
    const players = useStore(sessionStore, (s) => s.players);
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const invites = useStore(sessionStore, (s) => s.invites);
    const party = useStore(sessionStore, (s) => s.party);
    const guest = useStore(accountStore, (s) => s.guest);
    const social = useStore(socialStore, (s) => s);
    if (guest) {
        return <Note icon="lock" tone="sun">Friends and parties need a free account. Guests can't add friends or invite people. <Button size="sm" tone="sun" onClick={() => ui.go('account')}>Make an account</Button></Note>;
    }
    if (status !== 'on') {
        return <Note icon="wifiOff">Friends and parties need the server. {status === 'off' ? 'You\'re offline right now.' : 'Connecting…'} Your friend list is saved with your account: {social.friends.length} friend{social.friends.length === 1 ? '' : 's'}.</Note>;
    }
    const byUser = new Map(players.map((p) => [p.user.toLowerCase(), p]));
    const byId = new Map(players.map((p) => [p.id, p]));
    const friends = social.friends.map((f) => ({ f, p: byUser.get(f.user.toLowerCase()) ?? null }))
        .sort((a, b) => Number(!!b.p) - Number(!!a.p) || a.f.name.localeCompare(b.f.name));
    const reqs = Object.entries(social.reqIn);
    const invs = invites.filter((i) => byId.has(i.from));
    const others = players.filter((p) => !isFriendUser(social, p.user) && !party?.members.includes(p.id));
    return (
        <>
            <Party />
            {(reqs.length > 0 || invs.length > 0) && <Heading className="sh" icon="envelope" count={reqs.length + invs.length}>Requests</Heading>}
            <div className="cards">
                {reqs.map(([id, q]) => (
                    <PersonCard key={'f' + id} av={byId.get(id)?.av} name={q.name} sub="wants to be friends">
                        <Button size="sm" tone="leaf" className="sbtn on" onClick={() => acceptFriend(id)}>Accept</Button>
                        <Button size="sm" tone="paper" className="sbtn" onClick={() => declineFriend(id)}>Decline</Button>
                    </PersonCard>
                ))}
                {invs.map((i) => (
                    <PersonCard key={'p' + i.party} av={byId.get(i.from)?.av} name={byId.get(i.from)!.name} sub={`invited you to their party · ${i.size} in it`}>
                        <Button size="sm" tone="leaf" className="sbtn on" onClick={() => { app.net.party.accept(i.party); dismissInvite(i.party); }}>Join</Button>
                        <Button size="sm" tone="paper" className="sbtn" onClick={() => { app.net.party.decline(i.party); dismissInvite(i.party); }}>No thanks</Button>
                    </PersonCard>
                ))}
            </div>
            <Heading className="sh" icon="star" count={`${friends.filter((x) => x.p).length} online · ${friends.length}`}>Friends</Heading>
            {friends.length === 0 && <Empty icon="star" hue="friends" title="No friends yet">Press Add Friend on someone's card in People, and they show up here whenever they're online.</Empty>}
            <div className="cards">
                {friends.map(({ f, p }) => (
                    <PersonCard key={f.user} className={p ? 'friend' : 'off'} av={p?.av} name={<><Dot tone={p ? 'leaf' : undefined} /> {p?.name ?? f.name}</>}
                        sub={p ? whereText(whereOf(p.id, p, rooms)) : `offline · @${f.user}`}>
                        {p && <InspectButton p={p} />}
                        {p && <WhereButton p={p} />}
                        {p && <AskButton p={p} />}
                        {p && <InviteButton p={p} />}
                        <Button size="sm" tone="paper" className="sbtn warn" onClick={() => removeFriend(f.user)}>Remove</Button>
                    </PersonCard>
                ))}
            </div>
            {others.length > 0 && <Heading className="sh" icon="wave">Online now</Heading>}
            <div className="cards">
                {others.map((p) => (
                    <PersonCard key={p.id} av={p.av} name={p.name} sub={whereText(whereOf(p.id, p, rooms))}>
                        <InviteButton p={p} />
                    </PersonCard>
                ))}
            </div>
        </>
    );
}

export function Friends() {
    return <SubScreen tab="friends"><Body /></SubScreen>;
}
