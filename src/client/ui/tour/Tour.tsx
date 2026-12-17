// The town tour: the first time you play, the camera flies round the town while a card explains each place.
// Skip it any time (Esc or the button); it's remembered, and Pause → Help plays it again.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { App } from '../../app';
import { hudStore, toast } from '../../state/hud';
import { accountStore } from '../../state/account';
import { CASINO_TABLES, GAMES, type GameId } from '../../../shared/games';
import { gameList } from '../../games/registry';
import { useApp } from '../app';
import { uiStore, type TourHi } from '../store';
import { gameSpot, markTourDone, tourDone } from '../flow';
import { FESTIVAL_DASH } from '../../town/trial/course';
import { useEnter } from '../games/bits';
import { gameIcon } from '../games/meta';
import { Button, Icon, Key, cx } from '../kit';
import { track } from '../../analytics';

type V = { x: number; y: number; z: number };
interface Step { at: () => V | null; orbit?: boolean; hi?: TourHi; h: string; p: ReactNode }

const K = ({ k }: { k: string }) => <Key>{k}</Key>;

function steps(app: App, touch: boolean, guest: boolean, short: boolean): Step[] {
    const me = (): V => ({ x: app.town.me.x, y: app.town.me.y, z: app.town.me.z });
    const spot = (g: GameId) => () => gameSpot(app, g);
    const cp = app.town.layout?.checkpoints.obby;
    const shown = new Set<GameId>(['soccer', 'kart', ...CASINO_TABLES]);
    const list: Step[] = [
        { at: me, orbit: true, h: 'Welcome to Wobble Town!', p: short ? 'Explore on foot or jump straight into a game. Here are three things to try first.' : 'Take a look around the island. Skip ahead whenever you’re ready to play.' },
        {
            at: me, orbit: true, h: 'Getting around', p: touch
                ? 'Move with your left thumb and drag on the right to look around. Tap jump each time you land to build up to a spinning third hop.'
                : <><K k="WASD" /> to move, right-drag to look around. Tap <K k="Space" /> each time you land to build up to a spinning third hop.</>,
        },
        { at: me, orbit: true, hi: 'games', h: 'Your phone', p: <>Open your <b>phone</b> at the bottom{touch ? '' : <> or press <K k="P" /></>}. Pick <b>Games</b>{touch ? '' : <> (<K k="G" />)</>} to jump into a match, or <b>Map</b>{touch ? '' : <> (<K k="M" />)</>} to find your way around.</> },
        { at: () => ({ ...FESTIVAL_DASH.gates[0]!, y: me().y }), h: 'Festival Dash', p: <>Find the arch on the northeast side of the plaza. {touch ? 'Tap Race' : <>Press <K k="E" /></>} to start, then chase the orange gates. Your best time stays on this device.</> },
    ];
    if (short) return list;
    list.push(
        { at: spot('soccer'), h: 'The Soccer Arcade', p: <><b>Wobbly Soccer</b> has its own arcade by the sports courts: charge your jump and head the ball in.</> },
        { at: spot('blackjack'), h: 'The Wobble Casino', p: <>Blackjack, Hold'em, roulette, slots, Plinko and Mines under one roof. You play with Gold Chips, earned working jobs around town (you need an account).</> },
        { at: spot('kart'), h: 'The race track', p: <>Walk through the start arch for <b>Wobble Kart</b>: drift through the corners to charge up boosts.</> },
    );
    for (const def of gameList()) {
        const g = def.info.id;
        if (shown.has(g)) continue;
        list.push({ at: spot(g), h: GAMES[g].name, p: <><Icon raw={gameIcon(g)} tone="sun" /> {def.blurb}</> });
    }
    list.push(
        { at: () => (cp ? { x: cp.x, y: cp.y, z: cp.z } : null), h: 'The Obby', p: 'A parkour course over lava, with checkpoints along the way. How far can you get?' },
        { at: me, orbit: true, hi: 'avatar', h: 'Make it yours', p: <>The <b>Locker</b> app on your phone changes your look: hair, hats, shirts and more.</> },
        {
            at: me, orbit: true, hi: 'menu', h: 'The pause menu',
            p: <>{touch ? 'The menu button' : <K k="Esc" />} pauses: people, friends, <b>leaderboards</b>, your account and settings.{guest && <> You're a <b>guest</b> right now: make a free account there to chat, pick a name, add friends and save your progress.</>}</>,
        },
        { at: me, orbit: true, h: 'Have fun!', p: 'That\'s the tour. You can watch it again from Pause → Help. See you around town!' },
    );
    return list.filter((s) => s.at() !== null);
}

export function Tour() {
    const app = useApp();
    const i = useStore(uiStore, (s) => s.tour) ?? 0;
    const touch = useStore(hudStore, (s) => s.touch);
    const guest = useStore(accountStore, (s) => s.guest);
    const [short] = useState(() => !tourDone(app));
    const list = useMemo(() => steps(app, touch, guest, short), [app, touch, guest, short]);
    const S = list[Math.min(i, list.length - 1)]!;
    const cur = useRef(S);
    cur.current = S;
    const t = useRef(0);

    useEffect(() => { t.current = 0; uiStore.setState({ tourHi: S.hi ?? null }); }, [S]);

    // the camera glides to each place, then drifts slowly around it
    useEffect(() => {
        const c0 = app.town.camera.position;
        const pos = { x: c0.x, y: c0.y, z: c0.z };
        const me = app.town.me;
        const look = { x: me.x, y: me.y + 4, z: me.z };
        const give = app.town.takeOver({
            step() { /* stand still */ },
            prompt: () => null,
            camera(dt, _a, cam) {
                t.current += dt;
                const s = cur.current, p = s.at() ?? { x: me.x, y: me.y, z: me.z }, a = t.current * 0.12;
                let want: V, at: V;
                if (s.orbit) { want = { x: p.x + Math.sin(Math.PI + a) * 22, y: p.y + 11, z: p.z + Math.cos(Math.PI + a) * 22 }; at = { x: p.x, y: p.y + 4, z: p.z }; }
                else {
                    // look at the place from the middle of town, a bit above it
                    let dx = -p.x, dz = -p.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
                    if (l < 1) { dx = 0; dz = 1; }
                    const sx = -dz, sz = dx, sw = Math.sin(a) * 10;
                    want = { x: p.x + dx * 46 + sx * sw, y: p.y + 26, z: p.z + dz * 46 + sz * sw }; at = { x: p.x, y: p.y + 5, z: p.z };
                }
                const k = 1 - Math.pow(0.12, dt);
                pos.x += (want.x - pos.x) * k; pos.y += (want.y - pos.y) * k; pos.z += (want.z - pos.z) * k;
                look.x += (at.x - look.x) * k; look.y += (at.y - look.y) * k; look.z += (at.z - look.z) * k;
                cam.position.set(pos.x, pos.y, pos.z);
                cam.lookAt(look.x, look.y, look.z);
            },
        });
        if (document.pointerLockElement) document.exitPointerLock();
        return () => { give(); uiStore.setState({ tourHi: null }); };
    }, [app]);

    const end = (skipped: boolean) => {
        track(skipped ? 'tour_skipped' : 'tour_completed', { step: i, of: list.length });
        markTourDone(app);
        uiStore.setState({ tour: null, tourHi: null });
        toast(skipped ? 'Tour skipped · replay it from Pause → Help' : 'Enjoy Wobble Town!', 2200);
    };
    const last = i >= list.length - 1;
    const next = () => { if (last) end(false); else uiStore.setState({ tour: i + 1 }); };
    useEnter(next);
    return (
        <div id="tourBox" className="wk wk-panel" role="dialog" aria-label="Town tour" aria-live="polite">
            <div className="wk-ribbon wk-ribbon--sun">
                <Icon name="map" />
                <h3 className="tour__h">{S.h}<small className="wk-tag">{Math.min(i, list.length - 1) + 1} / {list.length}</small></h3>
            </div>
            <p key={i} className="tour__p">{S.p}</p>
            <div className="tourbar" aria-hidden="true">{list.map((_, n) => <i key={n} className={cx(n <= i && 'on')} />)}</div>
            <div className="tourbtns">
                {!last && <Button id="tourSkip" tone="paper" size="sm" keyHint="Esc" onClick={() => end(true)}>Skip tour</Button>}
                <span className="tourbtns__gap" />
                {i > 0 && <Button tone="paper" icon="caretLeft" onClick={() => uiStore.setState({ tour: i - 1 })}>Back</Button>}
                <Button id="tourNext" tone="sun" size="lg" keyHint="Enter" onClick={next} autoFocus>{last ? "Let's go!" : 'Next'}{!last && <Icon name="caretRight" />}</Button>
            </div>
        </div>
    );
}

/** Esc during the tour */
export function skipTour(app: App): void {
    track('tour_skipped', { step: uiStore.getState().tour, how: 'esc' });
    markTourDone(app);
    uiStore.setState({ tour: null, tourHi: null });
    toast('Tour skipped · replay it from Pause → Help', 2200);
}
