// The shapes the simulation works with: a fighter, a move in progress, an aim, one tick's input, a hit, and the
// effects and sounds the simulation asks for (fx.ts draws them; tests pass a version that does nothing).

import type * as THREE from 'three';
import type { ChampId, Element } from './info';
import type { HitNumbers } from './rules';
import type { InterpBuffer } from './netcode';

export type V3 = THREE.Vector3;

/** the pose a move holds the arms and legs in */
export type Anim = 'cast' | 'punchR' | 'punchL' | 'kick' | 'raise' | 'slam' | 'uppercut' | 'dash' | 'hover';

/** a move in progress: it owns the fighter until `dur` runs out (or a hit cancels it) */
export interface Act {
    t: number; dur: number; anim: Anim;
    /** how much of your walking speed you keep */
    mv: number;
    /** a punch (another punch can follow late in it) */
    m1?: boolean;
    /** the move steers the velocity itself */
    lockVel?: boolean;
    lockYaw?: boolean;
    noGrav?: boolean;
    armor?: boolean;
    tick?(f: Fighter, dt: number, a: Act): void;
    onEnd?(): void;
    onCancel?(f: Fighter): void;
}

/** where an attack goes: dir = 3D unit vector, flat = horizontal unit vector, tgt = who (or null), point = a ground point */
export interface Aim { dir: V3; flat: V3; tgt: Fighter | null; point: V3 }

/** one tick of what a fighter wants to do */
export interface Inp {
    wish: V3;
    jump: boolean; dash: boolean; m1: boolean;
    /** an ability 0..3, or -1 */
    ab: number;
    ult: boolean; block: boolean; sprint: boolean;
    aim: () => Aim;
    /** the player faces where the camera looks (shift-lock style) */
    face?: number;
}

export interface HitSpec extends HitNumbers {
    freeze?: number; slow?: number; unblock?: boolean; pull?: number;
    /** the push direction (else away from `from`) */
    dir?: V3 | null;
}

export interface Move {
    name: string; icon: string; desc: string;
    /** cooldown in seconds */
    cd?: number;
    /** a movement move (bots don't use it to chase someone who's off the stage) */
    mob?: boolean;
    /** the distance range bots use it from */
    ai: [number, number];
    run(B: BrawlApi, f: Fighter, A: Aim): void;
}

export interface Champ {
    id: ChampId; name: string; el: Element; icon: string; role: string;
    speed: number; weight: number;
    /** the move bots use to get back to the stage */
    rec: number;
    m1Speed?: number; m1Dmg?: number; jump?: number;
    moves: Move[];
    ult: Move;
}

export interface BotMind {
    t: number; tgt: Fighter | null; strafe: number; blockT: number; wander: number;
    face: V3 | null;
}

export interface Fighter {
    /** the place in the roster (and in every message) */
    idx: number;
    id: string;
    name: string;
    C: Champ;
    /** the element colour */
    el: string;
    team: number;
    /** its ring and stock colour */
    color: string;
    human: boolean;
    skill: number;
    /** the one I control */
    me: boolean;
    /** on my side (team modes) */
    ally: boolean;
    /** simulated on this computer (mine, or a bot while I'm the sim) */
    local: boolean;
    /** who simulates it: the player, or the sim for bots */
    owner: string;
    pos: V3; vel: V3; yaw: number;
    /** where it was at the last step (drawing blends between) */
    prev: V3; prevYaw: number;
    ground: boolean; jumps: number; airDashes: number;
    en: number; enT: number; enFail: number; jumpCD: number; sprinting: boolean;
    pct: number; stocks: number; cds: number[]; ult: number; ultLock: number;
    act: Act | null;
    stun: number; inv: number; block: boolean; gbreak: number;
    dashCD: number; dashT: number; dashDir: V3; m1CD: number;
    slowT: number; freezeT: number; armorT: number; fadeT: number;
    dead: boolean; out: boolean; outAt: number; respawnT: number;
    kos: number; falls: number; dealt: number;
    lastHit: Fighter | null; lastHitT: number;
    combo: number; comboT: number; tumble: number; hitT: number;
    /** when this game last pushed this (remote) fighter, so pushes aren't sent every tick */
    pushT: number;
    ai: BotMind;
    nbuf: InterpBuffer;
    /** the last state message said it's out (sent once) */
    sentOut: boolean;
}

export type SndKind = 'hit' | 'heavy' | 'block' | 'swing' | 'ko' | 'fire' | 'ice' | 'volt' | 'wind' | 'shadow' | 'earth' | 'jump' | 'dash' | 'ult' | 'beep' | 'go';

/** a bit of coloured text for the kill feed and the big messages */
export interface Seg { t: string; c?: string }

/** something drawn that a move moves around (a tornado, a projectile) */
export interface FxHandle {
    readonly position: V3;
    readonly rotation: THREE.Euler;
    lookAt(v: V3): void;
    rotateX(a: number): void;
    dispose(): void;
}

export type ProjKind = 'orb' | 'shard' | 'crescent' | 'boulder';

/** the effects the simulation asks for */
export interface Fx {
    /** one glowing particle: colour `hex` brightened k times */
    particle(p: V3, v: V3, life: number, size: number, hex: string, k: number, grav?: number, drag?: number): void;
    burst(p: V3, hex: string, n: number, spd: number, size?: number, life?: number, grav?: number, k?: number): void;
    ring(pos: V3, hex: string, r1: number, dur?: number, k?: number): void;
    blast(pos: V3, hex: string, r1: number, dur?: number, k?: number): void;
    pillar(pos: V3, hex: string, h: number, r: number, dur?: number, k?: number): void;
    bolt(a: V3, b: V3, hex: string, dur?: number, w?: number): void;
    projectile(kind: ProjKind, color: string, size: number): FxHandle;
    /** Glacier Spike: one spike bursting out of the ground */
    spike(c: V3): void;
    /** Blizzard: the storm column round a fighter */
    storm(f: Fighter, life: number): void;
    /** Tornado: three spinning cones */
    tornado(): FxHandle;
    /** Hurricane: rings sucking in round a fighter */
    hurricane(f: Fighter, life: number): void;
    /** Void Grab: the chain from the caster to the hook */
    chain(from: () => V3, to: () => V3, life: number): void;
    /** Storm Call: a flashing ring on a target */
    mark(t: Fighter, life: number): void;
    /** Eclipse: the dark dome */
    eclipse(c: V3, life: number): void;
    /** a KO: the beam pointing back at the stage */
    koBeam(p: V3, center: V3, color: string): void;
}

/** what the champions' moves use from the simulation */
export interface BrawlApi {
    readonly fx: Fx;
    readonly t: number;
    snd(kind: SndKind, pos?: V3): void;
    shakeAt(v: number): void;
    act(f: Fighter, dur: number, anim: Anim, mv?: number, extra?: Partial<Act>): Act;
    after(f: Fighter | null, t: number, fn: () => void, keep?: boolean): void;
    enemies(f: Fighter): Fighter[];
    hitSphere(f: Fighter, c: V3, r: number, s: HitSpec, set?: Set<Fighter> | null): number;
    hitAround(f: Fighter, c: V3, r: number, s: HitSpec, set?: Set<Fighter> | null, hUp?: number, hDown?: number): number;
    applyHit(a: Fighter, t: Fighter, s: HitSpec, from: V3): boolean;
    push(a: Fighter, t: Fighter, v: V3, stun?: number, add?: boolean): void;
    shoot(f: Fighter, A: Aim, s: ProjSpec): Proj;
    platTop(p: V3): number | null;
    unstick(f: Fighter): void;
}

export interface ProjSpec extends HitSpec {
    kind: ProjKind;
    color: string;
    trail?: string;
    size?: number;
    speed: number;
    r: number;
    life: number;
    aoe?: number;
    pierce?: boolean;
    /** homing strength toward `tgt` */
    home?: number;
    tgt?: Fighter | null;
    grav?: number;
    /** runs the projectile itself (the tornado); returns true to end it */
    custom?(p: Proj, dt: number): boolean;
    onEnd?(p: Proj): void;
}

export interface Proj extends ProjSpec {
    f: Fighter;
    m: FxHandle;
    pos: V3;
    vel: V3;
    t: number;
    hit: Set<Fighter>;
    /** the tornado's hit timer */
    tick?: number;
}
