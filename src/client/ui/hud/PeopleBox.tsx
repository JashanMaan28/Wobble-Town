// The people box in the top right corner (Tab hides it): you first, then your party, friends and everyone online,
// each with a portrait, marks (crown, party, friend), an admin's badge, a supporter's rank badge and glow, and a status
// dot (in town, in a game, away). Admins, then higher ranks, come first after your party and friends.

import { useStore } from 'zustand';
import { sessionStore } from '../../state/session';
import { hudStore } from '../../state/hud';
import { profileStore } from '../../state/profile';
import type { IconName } from '../../icons/core';
import { socialStore, isFriendUser } from '../social/friends';
import { whereOf, WHERE_ICON } from '../social/where';
import { uiStore, ui } from '../store';
import { Head, Icon, cx } from '../kit';
import { supportStore } from '../../state/support';
import { AdminPill, SupPill, supGlow, supNameColor } from '../support/SupPill';
import { adminStore } from '../admin/admin';
import { levelOf, shownRank } from '../../../shared/support';
import { useKeyCap } from '../common/keys';

/** a supporter's name in their glow colour */
function nameStyle(t: Parameters<typeof supNameColor>[0]): { color: string } | undefined {
    const c = supNameColor(t);
    return c ? { color: c } : undefined;
}

export function PeopleBox() {
    const show = useStore(uiStore, (s) => s.people);
    const touch = useStore(hudStore, (s) => s.touch);
    const players = useStore(sessionStore, (s) => s.players);
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const myName = useStore(sessionStore, (s) => s.me.name);
    const myId = useStore(sessionStore, (s) => s.id);
    const party = useStore(sessionStore, (s) => s.party);
    const status = useStore(sessionStore, (s) => s.status);
    const av = useStore(profileStore, (s) => s.avatar);
    const social = useStore(socialStore, (s) => s);
    const mine = useStore(supportStore, (s) => s.mine);
    const myAdm = useStore(adminStore, (s) => s.on && !!s.state?.you.badge);
    const peopleKey = useKeyCap('players');
    // with nobody else online it stays out of the way: the online pill already says it's just you
    if (!show || touch || status !== 'on' || !players.length) return null;
    const inParty = (id: string) => !!party && party.members.length > 1 && party.members.includes(id);
    const sorted = [...players].sort((a, b) => Number(inParty(b.id)) - Number(inParty(a.id)) || Number(isFriendUser(social, b.user)) - Number(isFriendUser(social, a.user)) || Number(!!b.adm) - Number(!!a.adm) || levelOf(b.sup) - levelOf(a.sup) || a.name.localeCompare(b.name));
    const shown = sorted.slice(0, 6);
    const lead = (id: string | null) => !!id && party?.leader === id && party.members.length > 1;
    return (
        <button type="button" id="players" className="wt-people" onClick={() => ui.openMenu('people')} title={peopleKey === '—' ? 'People' : `People (${peopleKey} hides this)`}>
            <span className={cx('wt-players__row', supGlow(mine)?.className)} style={supGlow(mine)?.style}>
                <Head av={av} size={64} sm />
                <span className={cx('me', myId && inParty(myId) && 'party')}>{lead(myId) && <Icon name="crown" tone="sun" />}{myAdm && <AdminPill size="xs" compact={!!shownRank(mine)} className="wt-players__sup" />}{mine && <SupPill tag={mine} size="xs" className="wt-players__sup" />}<span style={nameStyle(mine)}>{myName}</span></span>
                <i className="wk-dot wk-dot--leaf" aria-hidden="true" />
            </span>
            {shown.map((p) => {
                const w = whereOf(p.id, p, rooms), pt = inParty(p.id), fr = isFriendUser(social, p.user);
                const mark: IconName | null = lead(p.id) && pt ? 'crown' : pt ? 'party' : fr ? 'star' : null;
                return (
                    <span key={p.id} className={cx('wt-players__row', supGlow(p.sup)?.className)} style={supGlow(p.sup)?.style}>
                        <Head av={p.av} size={64} sm />
                        <span className={cx('nm', pt ? 'party' : fr && 'friend')}>{mark && <Icon name={mark} tone={mark === 'party' ? 'grape' : 'sun'} />}{p.adm && <AdminPill size="xs" compact={!!shownRank(p.sup)} className="wt-players__sup" />}{p.sup && <SupPill tag={p.sup} size="xs" className="wt-players__sup" />}<span style={nameStyle(p.sup)}>{p.name}</span></span>
                        {w.afk ? <Icon name="moon" tone="sky" className="wt-players__where" />
                            : w.kind === 'town' ? <i className="wk-dot wk-dot--leaf" aria-hidden="true" />
                            : <Icon name={WHERE_ICON[w.kind]} tone="sun" className="wt-players__where" />}
                    </span>
                );
            })}
            {sorted.length > shown.length && <span className="wt-players__foot"><span className="wt-players__more">+{sorted.length - shown.length} more · see everyone</span></span>}
        </button>
    );
}
