// Things several screens do: start playing from the title, move around town, open a game's lobby.

import type { App } from '../app';
import { clearArrival } from '../town/arrival';
import { systemLine } from '../state/session';
import { gameStore, openLobby, closeLobby } from '../state/game';
import { toast } from '../state/hud';
import { GAMES, type GameId } from '../../shared/games';
import type { Json } from '../../shared/protocol';
import { defaults, gameDef } from '../games/registry';
import { uiStore } from './store';
import { isTouchDevice } from '../engine';
import { keyCap } from './common/keys';

export const TOUR_KEY = 'wobbleTown.tour.v1';

export function tourDone(app: App): boolean {
    let local: string | null = null;
    try { local = localStorage.getItem(TOUR_KEY); } catch { /* private window */ }
    return !!local || !!app.net.accounts.load(TOUR_KEY);
}

export function markTourDone(app: App): void {
    try { localStorage.setItem(TOUR_KEY, 'done'); } catch { /* private window */ }
    app.net.accounts.saveKey(TOUR_KEY, 'done');
}

/** leave the title screen: the town is yours (and the tour, the first time) */
export function play(app: App, opts: { tour?: boolean } = {}): void {
    app.engine.sound.unlock();
    const touch = isTouchDevice();
    uiStore.setState({ title: false, menu: null, chatShown: !touch });
    if (touch) app.engine.input.touch.show(true);
    systemLine(touch
        ? 'Welcome to Wobble Town! Tap the chat button to chat · the menu button pauses · Games to play'
        : `Welcome to Wobble Town! Press ${keyCap('chat')} to chat · Esc to pause · ${keyCap('games')} for games · type /help for emotes`);
    app.engine.canvas.focus({ preventScroll: true });
    if (opts.tour !== false && !tourDone(app)) uiStore.setState({ tour: 0 });
}

/** the spot in town where a game is played (its cabinet, arch or court), if it has one */
export function gameSpot(app: App, g: GameId): { x: number; y: number; z: number } | null {
    const name = GAMES[g].name;
    const it = app.town.interactables.find((i) => i.obj === name);
    return it ? { x: it.x, y: it.y, z: it.z } : null;
}

/** walk... well, hop: put me next to a place (stand up, close menus) */
export function hopTo(app: App, x: number, y: number, z: number, say?: string): void {
    if (gameStore.getState().phase !== 'town') { toast('Leave your game first (Esc → Leave)', 2200); return; }
    const destination = clearArrival(app.town.world, x, Math.max(0.5, y + 0.2), z);
    if (!destination) { toast('No clear space to land there'); return; }
    uiStore.setState({ menu: null, inspect: null });
    app.town.teleport(destination.x, destination.y, destination.z);
    app.engine.sound.spawn();
    if (say) toast(say, 1600);
}

// ---------- lobby choices, remembered per game in this browser ----------
const PREFS_KEY = 'wobbleTown.lobby.v1';
type Prefs = Record<string, { cfg?: Record<string, Json>; pick?: Record<string, Json> }>;
let prefs: Prefs | null = null;
function readPrefs(): Prefs {
    if (prefs) return prefs;
    try { const v = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}'); prefs = v && typeof v === 'object' ? v as Prefs : {}; } catch { prefs = {}; }
    return prefs!;
}
function writePrefs(): void { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs ?? {})); } catch { /* full */ } }

/** my settings for a game (its defaults, then what I picked last time) */
export function myCfg(g: GameId): Record<string, Json> {
    const def = gameDef(g);
    return def ? { ...defaults(def.settings), ...clean(def.settings, readPrefs()[g]?.cfg) } : {};
}
export function myPick(g: GameId): Record<string, Json> {
    const def = gameDef(g);
    return def ? { ...defaults(def.picks), ...clean(def.picks, readPrefs()[g]?.pick) } : {};
}
export function saveChoice(g: GameId, kind: 'cfg' | 'pick', v: Record<string, Json>): void {
    const p = readPrefs();
    p[g] = { ...p[g], [kind]: v };
    writePrefs();
}
/** only keys the game still has, with values still allowed */
function clean(opts: { key: string; type: string; choices?: { value: unknown }[]; min?: number; max?: number }[], v: Record<string, Json> | undefined): Record<string, Json> {
    const out: Record<string, Json> = {};
    if (!v) return out;
    for (const o of opts) {
        const x = v[o.key];
        if (x === undefined) continue;
        if (o.type === 'select' && !o.choices?.some((c) => c.value === x)) continue;
        if (o.type === 'toggle' && typeof x !== 'boolean') continue;
        if (o.type === 'range' && (typeof x !== 'number' || (o.min !== undefined && x < o.min) || (o.max !== undefined && x > o.max))) continue;
        out[o.key] = x;
    }
    return out;
}

/** join a room of a game (an id, or 'new') and show its lobby */
export function joinRoom(app: App, g: GameId, room: string): void {
    if (app.net.status !== 'on') { toast('You\'re offline right now · you can still play solo'); return; }
    uiStore.setState({ menu: null, inspect: null });
    app.net.rooms.join(g, room, myPick(g));
    openLobby(g);
}

export function watchRoom(app: App, g: GameId, room: string): void {
    if (app.net.status !== 'on') return;
    if (gameStore.getState().phase !== 'town') { toast('Leave your game first (Esc → Leave)', 2200); return; }
    uiStore.setState({ menu: null, inspect: null });
    closeLobby();
    app.net.rooms.watch(g, room);
    toast(`Watching ${GAMES[g].name}`, 1600);
}

/** close the lobby panel, leaving the online lobby I'm in (if the match hasn't started) */
export function leaveLobby(app: App): void {
    const r = app.net.rooms.current, g = gameStore.getState().lobby;
    closeLobby();
    if (r && r.g === g && gameStore.getState().phase === 'town') app.net.rooms.leave();
}

export { openLobby };
