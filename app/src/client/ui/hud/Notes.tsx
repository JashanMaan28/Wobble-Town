// Pop-up notices at the top: friend requests, party invites and "can I join you?", with their answers right there.

import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { dismissInvite, sessionStore } from '../../state/session';
import type { Avatar } from '../../../shared/protocol';
import type { IconName } from '../../icons/core';
import { socialStore, acceptFriend, declineFriend, isBlockedUser, isFriendUser } from '../social/friends';
import { useApp } from '../app';
import { askStore, letIn, sayNo } from '../social/ask';
import { Button, Head, Icon, cx } from '../kit';

const LIFE = 60_000;

function Note({ kind, av, icon, tone, children, yes, no, onYes, onNo }: {
    kind?: string; av?: Avatar | null; icon: IconName; tone: 'sun' | 'grape' | 'leaf'; children: ReactNode; yes: string; no: string; onYes: () => void; onNo: () => void;
}) {
    return (
        <div className={cx('socnote wk-panel', kind)} role="alert">
            <div className="socnote__who">
                <span className="socnote__head"><Head av={av} size={64} /><span className={cx('socnote__icon', `wk-tone--${tone}`)} aria-hidden="true"><Icon name={icon} /></span></span>
                <div className="socnote__text">{children}</div>
            </div>
            <div className="snb">
                <Button tone="paper" size="sm" onClick={onNo}>{no}</Button>
                <Button tone="leaf" size="sm" icon="check" onClick={onYes}>{yes}</Button>
            </div>
        </div>
    );
}

export function Notes() {
    const { net } = useApp();
    const invites = useStore(sessionStore, (s) => s.invites);
    const players = useStore(sessionStore, (s) => s.players);
    const social = useStore(socialStore, (s) => s);
    const asks = useStore(askStore, (s) => s.asks);
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 5000); return () => clearInterval(t); }, []);
    const now = Date.now();
    const byId = new Map(players.map((p) => [p.id, p]));
    const reqs = Object.entries(social.reqIn).filter(([, q]) => now - q.at < LIFE);
    const invs = invites.filter((i) => now - i.at < LIFE && byId.has(i.from) && !isBlockedUser(social, byId.get(i.from)!.user));
    const asking = Object.keys(asks).filter((id) => byId.has(id));
    if (!reqs.length && !invs.length && !asking.length) return null;
    const star = (user: string) => (isFriendUser(social, user) ? <> <Icon name="star" tone="sun" className="socnote__star" /></> : null);
    return (
        <div id="socNotes" className="wk" aria-live="polite">
            {asking.map((id) => {
                const p = byId.get(id)!;
                return <Note key={'a' + id} kind="ask" av={p.av} icon="palm" tone="sun" yes="Let them in" no="No thanks" onYes={() => letIn(id)} onNo={() => sayNo(id)}><b>{p.name}</b> wants to join you{star(p.user)}</Note>;
            })}
            {reqs.map(([id, q]) => (
                <Note key={'f' + id} av={byId.get(id)?.av} icon="star" tone="leaf" yes="Accept" no="Decline" onYes={() => acceptFriend(id)} onNo={() => declineFriend(id)}><b>{q.name}</b> wants to be friends</Note>
            ))}
            {invs.map((i) => {
                const p = byId.get(i.from)!;
                return (
                    <Note key={'p' + i.party} av={p.av} icon="party" tone="grape" yes="Join" no="No thanks"
                        onYes={() => { net.party.accept(i.party); dismissInvite(i.party); }} onNo={() => { net.party.decline(i.party); dismissInvite(i.party); }}>
                        <b>{p.name}</b> invited you to their party{star(p.user)}
                    </Note>
                );
            })}
        </div>
    );
}
