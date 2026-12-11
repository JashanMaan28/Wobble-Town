// The live board's rules (CH 4): which matches are on, in what order, how long they've been running.
// No three.js and no DOM, so it can be tested.

import type { GameId } from '../../../shared/games';
import type { PlayerId, RoomSummary } from '../../../shared/protocol';
import strike from '@phosphor-icons/core/fill/crosshair-fill.svg?raw';
import kart from '@phosphor-icons/core/fill/flag-checkered-fill.svg?raw';
import brawl from '@phosphor-icons/core/fill/boxing-glove-fill.svg?raw';
import prop from '@phosphor-icons/core/fill/armchair-fill.svg?raw';
import camo from '@phosphor-icons/core/fill/palette-fill.svg?raw';
import smash from '@phosphor-icons/core/fill/racquet-fill.svg?raw';
import wings from '@phosphor-icons/core/fill/airplane-tilt-fill.svg?raw';
import beds from '@phosphor-icons/core/fill/bed-fill.svg?raw';
import soccer from '@phosphor-icons/core/fill/soccer-ball-fill.svg?raw';
import cards from '@phosphor-icons/core/fill/cards-fill.svg?raw';
import chess from '@phosphor-icons/core/fill/castle-turret-fill.svg?raw';
import gum from '@phosphor-icons/core/fill/balloon-fill.svg?raw';
import defense from '@phosphor-icons/core/fill/shield-chevron-fill.svg?raw';
import blackjack from '@phosphor-icons/core/fill/spade-fill.svg?raw';
import poker from '@phosphor-icons/core/fill/club-fill.svg?raw';
import roulette from '@phosphor-icons/core/fill/poker-chip-fill.svg?raw';
import tower from '@phosphor-icons/core/fill/stairs-fill.svg?raw';
import wilds from '@phosphor-icons/core/fill/cube-fill.svg?raw';

/** the games the board shows, with their icons (raw SVG from the icon set, see src/client/icons) */
export const LIVE_ICON: Partial<Record<GameId, string>> = { kart, prop, camo, smash, beds, soccer, cards, chess, gum, defense, blackjack, poker, roulette, tower, wilds };

export interface LiveMatch {
    g: GameId; room: string; members: PlayerId[]; watchers: number;
    /** when it started (server clock, ms) */
    at: number;
    /** I'm playing in it */
    mine: boolean;
}

/** every match people are playing right now: the biggest first, then the longest running */
export function liveMatches(rooms: readonly RoomSummary[], me: PlayerId | null, out: LiveMatch[] = []): LiveMatch[] {
    out.length = 0;
    for (const r of rooms) {
        if (r.state !== 'playing' || !r.members.length || !(r.g in LIVE_ICON)) continue;
        out.push({ g: r.g, room: r.id, members: r.members, watchers: r.watchers || 0, at: r.at || 0, mine: !!me && r.members.includes(me) });
    }
    return out.sort((a, b) => b.members.length - a.members.length || a.at - b.at);
}

/** how long a match has been on, as 3:07 */
export function matchAge(nowMs: number, at: number): string {
    const s = Math.max(0, Math.floor((nowMs - (at || nowMs)) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** what changed on the board (to redraw the buttons only when it did) */
export const liveKey = (L: readonly LiveMatch[], sel: number, on: boolean): string =>
    (on ? '1' : '0') + sel + L.map((r) => `${r.g}.${r.room}.${r.members.length}.${r.watchers}.${r.mine ? 1 : 0}`).join('|');
