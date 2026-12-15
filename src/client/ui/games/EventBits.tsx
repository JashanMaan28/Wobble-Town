// A game's timed event (shared/events.ts) in Game Select: a mark on its tile, and a note in its booth with the time
// left. Both show only while an event for that game is on.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { GameId } from '../../../shared/games';
import { leftText } from '../../../shared/events';
import { eventStore, liveEvent } from '../../state/events';
import { Icon } from '../kit';

/** the event on for a game, and the time left (it re-renders every 30 seconds while one is on) */
export function useLiveEvent(game: GameId) {
    const s = useStore(eventStore, (st) => st);
    const [now, setNow] = useState(() => Date.now());
    const live = liveEvent(game, s, now + s.skew);
    useEffect(() => {
        if (!live) return;
        const t = setInterval(() => setNow(Date.now()), 30_000);
        return () => clearInterval(t);
    }, [!!live]);   // eslint-disable-line react-hooks/exhaustive-deps
    return live ? { ...live, left: leftText(live.v.end - now - s.skew) } : null;
}

const themeVars = (T: { bg: string; bg2: string; ink: string; glow: string }) =>
    ({ '--ev-bg': T.bg, '--ev-bg2': T.bg2, '--ev-ink': T.ink, '--ev-glow': T.glow } as React.CSSProperties);

/** the ribbon on a game's card */
export function EventRibbon({ game }: { game: GameId }) {
    const live = useLiveEvent(game);
    if (!live) return null;
    return <span className="gp-mark gp-mark--event" style={themeVars(live.ev.theme)} title={`${live.ev.name} · ends in ${live.left}`}>
        <Icon name="bolt" />Event<em>{live.left}</em>
    </span>;
}

/** the strip in a game's panel */
export function EventStrip({ game }: { game: GameId }) {
    const live = useLiveEvent(game);
    if (!live) return null;
    return <div className="gp-event" style={themeVars(live.ev.theme)} role="note">
        <span className="gp-event__ico" aria-hidden="true"><Icon name="bolt" /></span>
        <div className="gp-event__txt"><b>{live.ev.name}</b><span>{live.ev.tagline}</span></div>
        <span className="gp-event__left"><Icon name="timer" />{live.left}</span>
    </div>;
}
