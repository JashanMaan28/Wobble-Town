// People: everyone online as cards (your party first, then friends), where they are, and what you can do with them.

import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { sessionStore } from '../../state/session';
import { accountStore } from '../../state/account';
import { profileStore } from '../../state/profile';
import type { Avatar, PublicPlayer } from '../../../shared/protocol';
import { socialStore, isFriendUser } from '../social/friends';
import { whereOf, whereText, WHERE_ICON } from '../social/where';
import { AskButton, BlockButton, FriendButton, InspectButton, InviteButton, WhereButton } from '../social/actions';
import { ui } from '../store';
import { Box, Button, Head, Icon, Note, Tag, cx } from '../kit';
import { SubScreen } from './SubScreen';

/** a person's card: their head and name (press it to inspect them), then their buttons */
export function PersonCard({ className, av, name, sub, marks, onPick, pickLabel, children }: {
    className?: string; av: Avatar | null | undefined; name: ReactNode; sub: ReactNode; marks?: ReactNode; onPick?: () => void; pickLabel?: string; children?: ReactNode;
}) {
    const who = (
        <>
            <Head av={av} size={96} />
            <span className="nm"><b>{name}</b><span>{sub}</span>{marks}</span>
        </>
    );
    return (
        <Box className={cx('prow', className)}>
            {onPick ? <button type="button" className="pick" onClick={onPick} title={pickLabel}>{who}</button> : <div className="pick">{who}</div>}
            {children && <div className="pbtns">{children}</div>}
        </Box>
    );
}

/** @user and where they are, with its icon */
export function Where({ p, rooms }: { p: PublicPlayer; rooms: Parameters<typeof whereOf>[2] }) {
    const w = whereOf(p.id, p, rooms);
    return <>@{p.user} · <Icon name={w.afk ? 'moon' : WHERE_ICON[w.kind]} tone="flat" className="wt-where__icon" />{whereText(w)}</>;
}

function Person({ p, party, friend }: { p: PublicPlayer; party: boolean; friend: boolean }) {
    const rooms = useStore(sessionStore, (s) => s.rooms);
    return (
        <PersonCard className={party ? 'party' : friend ? 'friend' : ''} av={p.av} onPick={() => ui.inspect(p.id)} pickLabel={`Inspect ${p.name}`}
            name={<>{party ? <Icon name="party" tone="grape" /> : friend ? <Icon name="star" tone="sun" /> : null}{p.name}{p.guest && <Tag tone="sun" className="mguest">Guest</Tag>}</>}
            sub={<Where p={p} rooms={rooms} />}>
            <InspectButton p={p} />
            <WhereButton p={p} />
            <AskButton p={p} />
            <InviteButton p={p} />
            <FriendButton p={p} />
            <BlockButton p={p} />
        </PersonCard>
    );
}

export function People() {
    const players = useStore(sessionStore, (s) => s.players);
    const status = useStore(sessionStore, (s) => s.status);
    const party = useStore(sessionStore, (s) => s.party);
    const guest = useStore(accountStore, (s) => s.guest);
    const av = useStore(profileStore, (s) => s.avatar);
    const me = useStore(sessionStore, (s) => s.me);
    const social = useStore(socialStore, (s) => s);
    const inParty = (id: string) => !!party && party.members.length > 1 && party.members.includes(id);
    const list = [...players].sort((a, b) => Number(inParty(b.id)) - Number(inParty(a.id)) || Number(isFriendUser(social, b.user)) - Number(isFriendUser(social, a.user)) || a.name.localeCompare(b.name));
    return (
        <SubScreen tab="people" right={status === 'on' ? <Tag tone="leaf">{players.length + 1} online</Tag> : undefined}>
            {status !== 'on' ? (
                <Note icon="wifiOff">{status === 'off' ? 'You\'re offline. Other players show up here when you\'re connected.' : 'Connecting to the server…'}</Note>
            ) : guest ? (
                <Note icon="lock" tone="sun">You're a guest: you can see everyone, but friends and parties need a free account. <Button size="sm" tone="sun" onClick={() => ui.go('account')}>Make an account</Button></Note>
            ) : list.length === 0 ? <Note icon="wave">Nobody else is online right now. Invite your friends to join!</Note> : null}
            <div className="cards">
                <PersonCard className="me" av={av} name={`${me.name} (you)`} sub={`@${me.user}`} />
                {list.map((p) => <Person key={p.id} p={p} party={inParty(p.id)} friend={isFriendUser(social, p.user)} />)}
            </div>
        </SubScreen>
    );
}
