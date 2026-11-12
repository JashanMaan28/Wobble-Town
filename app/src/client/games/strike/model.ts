// The shapes the match is made of: fighters (you, other players, bots), their guns, the round, the Core, and
// the things abilities leave in the world. Plain data; sim.ts moves it.

import type * as THREE from 'three';
import type { Body } from '../../engine/body';
import type { AgentId } from './info';
import type { NetState } from './netcode';
import type { InterpBuffer } from './netcode';
import type { Slot } from './weapons';

export type V3 = THREE.Vector3;
export type Side = 'atk' | 'def' | 'ffa';

/** a fighter's gun handling: which slot, reloading, recoil, aiming down sights, planting */
export interface WS {
    cur: Slot; last: Slot;
    reloadT: number; cool: number; switchT: number;
    ads: number; adsHeld: boolean; firing: boolean; clicked: number;
    shots: number; rp: number; ry: number; sinceShot: number;
    swingT: number; swingHit: boolean; spin: number;
    useT: number; useAct: 'plant' | 'defuse' | null;
    walk: boolean;
    /** a fixed random phase for the sideways spray pattern */
    rseed: number;
    /** a reload starts this long after the magazine runs dry (the old 220 ms timeout) */
    autoReload: number;
}

export interface Fighter {
    idx: number;
    id: string;
    name: string;
    human: boolean;
    team: number;
    agent: AgentId;
    /** who runs it: its player, or the sim for bots */
    owner: string;
    /** this game runs it (moves it, applies hits to it) */
    local: boolean;
    me: boolean;
    body: Body;
    pos: V3;
    vel: V3;
    yaw: number;
    /** how far up it aims (radians, + = up) */
    elev: number;
    crouch: boolean;
    hp: number; shield: number; credits: number;
    lo: { primary: string | null; secondary: string | null };
    mag: { primary: number; secondary: number };
    res: { primary: number; secondary: number };
    ab: { C: number; Q: number; E: number };
    ult: number;
    eCharge: number; cTC: number; cTQ: number; ultT: number;
    buffT: number; slowT: number; stunT: number; blindT: number; nearT: number; revealT: number; revealTeam: number;
    tagT: number; lockT: number; dashT: number; dashDir: V3; healT: number; healZ: boolean; ff: number;
    akills: number; adeaths: number; aassists: number;
    /** who hurt it and when (for assists) */
    dmgBy: Map<number, number>;
    lastDmgT: number;
    dead: boolean; deadT: number; gone: boolean;
    ws: WS;
    /** a remote fighter just respawned for a new round: ignore 'dead' in states sent before its game knew */
    guardT: number;
    /** the yaw to face when it spawns (the camera's, for you) */
    spawnYaw: number;
    stepT: number;
    /** this jump is still going up (stairs don't eat it) */
    jumped: boolean;
    // other people's fighters: what their game says
    nbuf: InterpBuffer;
    /** using (planting / defusing) on its own screen */
    netUsing: boolean;
    /** a watcher has seen a state for it */
    seen: boolean;
    /** the last state applied (for the watcher's snapshot) */
    last: NetState | null;
}

export interface Round {
    n: number;
    phase: 'buy' | 'live' | 'planted' | 'end';
    t: number;
    ot: boolean;
    win?: number;
}

export type CoreState = 'none' | 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';
export interface Core {
    state: CoreState;
    carrier: Fighter | null;
    pos: V3 | null;
    site: string;
    /** a defuser got halfway (they keep it if they come back) */
    half: { team: number } | null;
    defusing: Fighter | null;
    beepT: number;
}

export type EntKind = 'proj' | 'smoke' | 'zone' | 'dev' | 'wall';
export type ZoneKind = 'fire' | 'slow' | 'heal' | 'zap' | 'stun' | 'scout' | 'sweep' | 'grid';
export type DevKind = 'alarm' | 'mine' | 'turret';

/** something an ability left in the world: a thrown thing, a smoke, a zone on the ground, a gadget, a wall */
export interface Ent {
    id: string;
    type: EntKind;
    owner: Fighter;
    p: V3;
    t: number;
    dead: boolean;
    life?: number;
    // thrown things
    v?: V3; col?: string; grav?: number; fuse?: number; land?: boolean; bounce?: number; stick?: boolean; stuck?: boolean; big?: boolean;
    end?: (p: V3) => void;
    // smokes (and fire walls): they block sight
    smoke?: number; grow?: number;
    // zones
    kind?: ZoneKind | DevKind;
    r?: number; dps?: number; wall?: boolean; ab?: string;
    acc?: Map<Fighter, number>; pulses?: number; done?: boolean;
    // gadgets and walls that can be shot
    hp?: number; maxHp?: number; box?: [V3, V3];
    armed?: boolean; trig?: boolean; trigT?: number;
    cool?: number; scanT?: number; tgt?: Fighter | null; headYaw?: number; boxH?: number;
    /** Mira's wall: its collision box */
    solid?: import('../../engine/world').Solid;
    /** the wall runs along x */
    alongX?: boolean;
    /** pulses the effect layer still has to show (rings) */
    rings?: number;
}

export type SndKind = 'gun' | 'swing' | 'hitTick' | 'hitHead' | 'killDing' | 'hurt' | 'reload' | 'empty' | 'boom' | 'nadeBeep' | 'fstep' | 'step' | 'coreBeep' | 'coreBeepHi' | 'buy' | 'abil' | 'flashPop' | 'hornWin' | 'hornLose' | 'click' | 'pop' | 'spawn' | 'die' | 'win' | 'jump' | 'land';

/** a coloured piece of text */
export interface Seg { t: string; c?: string; k?: boolean }

export interface FeedEntry { k: string; kt: number; v: string; vt: number; w: string; head: boolean; t: number; mine: boolean }
