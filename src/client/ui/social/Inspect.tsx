// Inspect someone: their look turning on a stage, their name and where they are, the buttons (go to / join / watch,
// ask to join, party, friend, block), what they wear, and "Try on this outfit", which copies their look onto me and
// keeps my own name.

import { useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import { sessionStore } from '../../state/session';
import { toast } from '../../state/hud';
import { track } from '../../analytics';
import { fixAvatar, NICE, type AvatarConfig } from '../../engine';
import { useApp } from '../app';
import { Preview } from '../common/Preview';
import { uiStore, ui } from '../store';
import type { IconName } from '../../icons/core';
import { Button, Icon, Panel, Screen, Tag } from '../kit';
import { AskButton, BlockButton, FriendButton, InviteButton, WhereButton } from './actions';
import { whereOf, whereText, WHERE_ICON } from './where';

const nice = (id: string) => NICE[id] ?? id;

/** what they wear, as the old panel listed it */
function wearing(c: AvatarConfig): [IconName, string, string][] {
    const out: [IconName, string, string][] = [['emote', 'Face', nice(c.face)], ['scissors', 'Hair', nice(c.hair)], ['cap', 'Hat', nice(c.hat)], ['shirt', 'Shirt', nice(c.shirt.style)], ['pants', 'Pants', nice(c.pants.style)], ['backpack', 'Back', nice(c.back)]];
    const extras = [c.faceAcc, c.neck, c.shoulder].filter((x) => x !== 'none').map(nice);
    if (extras.length) out.push(['sparkle', 'Extras', extras.join(', ')]);
    return out;
}

export function Inspect() {
    const app = useApp();
    const id = useStore(uiStore, (s) => s.inspect)!;
    const p = useStore(sessionStore, (s) => s.players.find((x) => x.id === id) ?? null);
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const me = useStore(sessionStore, (s) => s.me);
    const avKey = JSON.stringify(p?.av ?? null);
    const cfg = useMemo(() => fixAvatar(JSON.parse(avKey)), [avKey]);
    const close = () => ui.inspect(null);
    // they went offline: nothing left to look at
    useEffect(() => { if (!p) { ui.inspect(null); if (id) toast('They left', 1400); } }, [p, id]);
    if (!p) return null;
    const tryOn = () => {
        const mine = { ...fixAvatar(JSON.parse(avKey)), name: me.name, user: me.user };
        app.setAvatar(mine);
        app.engine.sound.pop();
        track('outfit_copied');
        toast('Outfit copied!');
        close();
    };
    const foot = (
        <>
            <Button id="inTry" tone="grape" size="lg" icon="shirt" onClick={tryOn}>Try on this outfit</Button>
            <Button id="inClose" tone="sun" size="lg" icon="check" onClick={close}>Close</Button>
        </>
    );
    return (
        <Screen className="panel inspect" label={`Inspect ${p.name}`} title="Inspect" icon="search" onBack={close} foot={foot}>
            <div className="inspect__grid">
                <div className="edstage">
                    <Preview cfg={cfg} label={`${p.name}'s avatar, drag to spin`} />
                </div>
                <div className="inspect__side">
                    <Panel className="inspect__who">
                        <h2 id="inName" className="inspect__name">{p.name}{p.guest && <Tag tone="sun" className="mguest">Guest</Tag>} <small>@{p.user}</small></h2>
                        <div className="inwhere"><Icon name={WHERE_ICON[whereOf(p.id, p, rooms).kind]} tone="flat" />{whereText(whereOf(p.id, p, rooms))}</div>
                        <div className="pbtns">
                            <WhereButton p={p} />
                            <AskButton p={p} />
                            <InviteButton p={p} />
                            <FriendButton p={p} />
                            <BlockButton p={p} />
                        </div>
                    </Panel>
                    <Panel ribbon="Wearing" icon="locker" tone="grape">
                        <div id="inItems">{wearing(cfg).map(([i, k, v]) => <div className="kv" key={k}><Icon name={i} tone="grape" /><span>{k}</span><b>{v}</b></div>)}</div>
                    </Panel>
                </div>
            </div>
        </Screen>
    );
}
