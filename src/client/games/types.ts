// What a minigame is. One folder per game under games/<id>/:
//
//   def.ts      the definition: name, lobby settings, picks, and a lazy load(). Small: it's in the main bundle.
//   index.ts    the module load() returns: buildRoster() and create(). Its own chunk, fetched on first play.
//   hud.tsx     (optional) the React HUD, exported from index.ts as `Hud`. Reads the game's own store.
//
// A match is written once and runs four ways: alone against bots (no net), online as the sim
// (runs bots, rounds, score), online as a player, and as a watcher. Game logic never imports React.

import type { ComponentType } from 'react';
import type { Engine, Scene, AvatarConfig } from '../engine';
import type { TownScene } from '../town/town';
import type { Mesh, NetClient } from '../net/types';
import type { GameInfo } from '../../shared/games';
import type { Json, PlayerId, RoomView } from '../../shared/protocol';

// ---------- lobby options: the lobby UI draws these, so games don't write lobby screens ----------
export interface Choice {
    value: string | number | boolean;
    label: string;
    /**
     * shown with the choice. One of: the raw SVG text of an icon (see src/client/icons), the address of a
     * picture ('/art/...', 'data:...'), or a colour ('#rrggbb', drawn as a swatch). Never an emoji.
     */
    icon?: string;
    hint?: string;
    /** sold in the Wobux shop: this choice's shop item id (src/shared/shop.ts). Locked in the lobby until bought. */
    item?: string;
}

export interface OptionDef {
    key: string;
    label: string;
    /** 'select' = one of `choices`; 'toggle' = on/off; 'range' = a number from min to max */
    type: 'select' | 'toggle' | 'range';
    choices?: Choice[];
    min?: number; max?: number; step?: number;
    default: string | number | boolean;
    hint?: string;
    /** hide it unless this says so (e.g. team size only in team modes) */
    when?: (values: Record<string, Json>) => boolean;
}

export interface MinigameDef {
    info: GameInfo;
    /**
     * the game's icon for menus: the raw SVG text of one icon, imported in def.ts like
     * `import icon from '@phosphor-icons/core/fill/flag-checkered-fill.svg?raw'` (see src/client/icons). Never an emoji.
     */
    icon: string;
    /** the picture on the game's card in the game-select screen: an address such as '/art/kart.webp' (files in public/art) */
    art?: string;
    /** the colour family of the game's card and headers */
    tone?: 'sun' | 'sky' | 'leaf' | 'berry' | 'grape' | 'tang';
    /** one line for the games menu */
    blurb: string;
    /** how to play, shown in the lobby: [what, keyboard + mouse, touch] */
    controls: [string, string, string][];
    /** the host's settings (cfg) */
    settings: OptionDef[];
    /** each player's own choice (champion, kart colour, agent) */
    picks: OptionDef[];
    /** true = played inside the town (you stay visible to people walking by, and your zone stays 'town') */
    inTown?: boolean;
    /** false = needs other people; no solo play against bots */
    solo?: boolean;
    /** runs once at startup: add this game's spot to the town (a cabinet, a court, a table) */
    addToTown?(town: TownScene, open: () => void): void;
    load(): Promise<MinigameModule>;
}

// ---------- the roster: who is in the match, decided by the host when it starts ----------
export interface RosterEntry {
    /** a player's connection id, or 'bot1', 'bot2'... */
    id: string;
    name: string;
    bot: boolean;
    team?: number;
    pick?: Json;
    av?: Json;
    [k: string]: Json | undefined;
}

export interface LobbyPlayer {
    id: PlayerId;
    name: string;
    pick: Record<string, Json>;
    /** people with the same party id want to be on the same team */
    party: string | null;
    av: AvatarConfig;
}

export interface MinigameModule {
    /** who plays, on which team, and which bots fill the rest. Must be the same for everyone, so use only its arguments. */
    buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[];
    create(ctx: MatchContext): Match;
    /** drawn over the game while the match runs */
    Hud?: ComponentType;
}

export interface MatchContext {
    engine: Engine;
    /** for games played inside the town (town.takeOver) and for sounds, effects and avatars of bystanders */
    town: TownScene;
    /** null when playing alone */
    net: NetClient | null;
    /** everyone in the room, connected to everyone; null when playing alone */
    mesh: Mesh | null;
    room: RoomView | null;
    /** my id in the roster */
    me: string;
    roster: RosterEntry[];
    cfg: Record<string, Json>;
    seed: number;
    /** true = I'm only watching: draw everything, send nothing, control nothing */
    watching: boolean;
    /** do I run the bots, rounds and score right now? Always true alone. Can change mid-match (see Match.onSimChange). */
    isSim(): boolean;
    /** who simulates the match right now (my own id when playing alone) */
    simId(): string;
    /** the people watching this match right now */
    watchers(): string[];
    myAvatar: AvatarConfig;
    nameOf(id: string): string;
    avatarOf(id: string): AvatarConfig;
    /** the match is over for everyone (sim only, or alone). `res` is whatever the game wants to hand its own onEnd. */
    end(res?: Json): void;
    /** I'm leaving by myself; everyone else plays on */
    leave(): void;
    /** add to my account's stats (wins, kills, mins...). Ignored for guests. */
    stats(add: Record<string, number>): void;
    /**
     * Keep this game's own progress (tasks, a level, unlocks): saved on the account when logged in, in this
     * browser for a guest. Works alone and online. Keys are short names; values are text (JSON.stringify).
     */
    save(key: string, value: string): void;
    load(key: string): string | null;
}

export interface Match {
    /** the game's own scene, or null when it plays inside the town through town.takeOver() */
    scene: Scene | null;
    /** the scene is active (or the takeover should begin): start the countdown */
    start(): void;
    /** someone left the match */
    onPeerLeft?(id: string): void;
    /** the player who simulates the match changed (the old one left). `mine` = it's me now: take over the bots and the rules. */
    onSimChange?(sim: string, mine: boolean): void;
    /** sim only: a watcher arrived. Send them what they need to draw the match from here (mesh.send(..., { to: id })). */
    onWatcher?(id: string): void;
    /** free everything. The runner switches back to the town afterwards. */
    dispose(): void;
    /**
     * Admin powers for this match: the admin panel's Powers tab lists them while you play (only admins see it).
     * Read again every time the panel draws, so a list can change with the match (a new round, another phase).
     * They act on your own game: alone everything works; online, things the sim owns (bots, score, rounds)
     * only change when you're the sim, so leave those out (or say so in `hint`) when `!ctx.isSim()`.
     */
    cheats?(): Cheat[];
}

/** one admin power in a match (see Match.cheats) */
export interface Cheat {
    /** stable and unique within the game, like 'god' or 'ammo' */
    id: string;
    /** a few words on the button, like 'God mode' */
    label: string;
    /** one line on what it does */
    hint?: string;
    /** a toggle: whether it's on now. Leave it out for a one-off button. */
    on?: () => boolean;
    /** toggles flip; buttons just act */
    act(): void;
}
