// Paint & Seek's hand-tuned numbers, carried over from the old game unchanged. No three.js here.

/** the building is laid out in map units and built 1.35x bigger (wider rooms, taller walls to climb) */
export const S = 1.35;
/** wall height and doorway height (map units) */
export const WH = 22;
export const DOORH = 12;
/** the walls' x and z lines (map units): a 3 x 3 grid of rooms */
export const XS = [-96, -32, 32, 96] as const;
export const ZS = [-80, -25, 30, 85] as const;

export const RB = ['#ff4b4b', '#ff9f1c', '#ffd60a', '#5bd75b', '#2ec4f1', '#3a6bff', '#9b5de5', '#ff5fb4'] as const;
export const CONF = ['#ff006e', '#fb5607', '#ffbe0b', '#8338ec', '#3a86ff', '#06d6a0', '#ffffff'] as const;

export type PoseId = 'stand' | 'wall' | 'tpose' | 'up' | 'star' | 'kneel' | 'ball' | 'sit' | 'lie' | 'lieF';
export const POSES: readonly (readonly [PoseId, string])[] = [['stand', 'Stand'], ['wall', 'Wall flat'], ['tpose', 'Arms out'], ['up', 'Arms up'], ['star', 'Star'], ['kneel', 'Kneel'], ['ball', 'Ball'], ['sit', 'Sit'], ['lie', 'Lie on back'], ['lieF', 'Lie face down']];
export interface PoseT { aLx?: number; aRx?: number; aLz?: number; aRz?: number; lLx?: number; lRx?: number; lLz?: number; lRz?: number; hx?: number; bx?: number; by?: number; bz?: number }
export const PT: Record<PoseId, PoseT> = {
    stand: {}, wall: { aLz: 0.03, aRz: -0.03 }, tpose: { aLz: 1.57, aRz: -1.57 }, up: { aLz: 2.95, aRz: -2.95 },
    star: { aLz: 2.3, aRz: -2.3, lLz: 0.38, lRz: -0.38 },
    kneel: { by: -2, lLx: 1.57, lRx: 1.57, aLx: -0.35, aRx: -0.35, bx: 0.12 },
    ball: { by: -1.5, bx: 0.2, bz: -1.4, lLx: -2.3, lRx: -2.3, aLx: -1.4, aRx: -1.4, aLz: 0.08, aRz: -0.08, hx: 0.3 },   // knees to chest, centred over the feet, above the floor
    sit: { by: -2, lLx: -1.57, lRx: -1.57, aLx: -0.25, aRx: -0.25 },
    lie: { bx: -Math.PI / 2, by: 0.5, bz: 2.65, aLz: 0.05, aRz: -0.05 },
    lieF: { bx: Math.PI / 2, by: 0.5, bz: -2.65, aLz: 0.05, aRz: -0.05 },
};
export const poseIndex = (p: PoseId): number => POSES.findIndex((x) => x[0] === p);
export const poseAt = (i: number): PoseId | null => POSES[i]?.[0] ?? null;

/** what one click in the mirror paints: a round brush (radius in studs), one side of the part you click, or that whole part */
export const TOOLS: readonly (readonly [string, number])[] = [['Small', 0.45], ['Medium', 0.75], ['Big', 1.1], ['Side', 0], ['Part', 0]];
export const TOOL_SIDE = 3, TOOL_PART = 4;
/** the tool a hider starts each round with: the whole part, so one click does a lot */
export const TOOL_START = TOOL_PART;
/** body parts the quick buttons (and keys 1 to 5) paint in one go: name, parts, and whether hair, hats and back things come too */
export const GROUPS: readonly (readonly [string, readonly number[], boolean])[] = [['Head', [0], true], ['Torso', [1], false], ['Arms', [2, 3], false], ['Legs', [4, 5], false], ['All', [0, 1, 2, 3, 4, 5], true]];
export const PRESET = ['#ffffff', '#c9ccd1', '#6c757d', '#1b1b1b', '#ff4b4b', '#d62828', '#ff9f1c', '#ffd60a', '#5bd75b', '#2d6a4f', '#2ec4f1', '#3a6bff', '#1b263b', '#9b5de5', '#ff5fb4', '#bc6c25'] as const;

// hider body types: s = overall size, t / a / l = torso / arm / leg scale (x, y, z), h = head scale
export type BodyId = 'small' | 'tiny' | 'normal' | 'big' | 'round' | 'boxy' | 'slim' | 'flat';
export interface BodyType { n: string; s: number; t: [number, number, number]; a: [number, number, number]; l: [number, number, number]; h: [number, number, number]; H: number; R: number }
type BodyDef = { n: string; s: number; t?: [number, number, number]; a?: [number, number, number]; l?: [number, number, number]; h?: [number, number, number] };
const BODY_DEFS: Record<BodyId, BodyDef> = {
    small: { n: 'Small', s: 0.72 }, tiny: { n: 'Tiny', s: 0.5 }, normal: { n: 'Normal', s: 1 }, big: { n: 'Big', s: 1.25 },
    round: { n: 'Round', s: 0.8, t: [1.75, 1.25, 1.75], a: [1, 0.7, 1], l: [1.1, 0.6, 1.1], h: [0.9, 0.9, 0.9] },
    boxy: { n: 'Boxy', s: 0.8, t: [1.7, 1.7, 1.7], a: [0.9, 0.6, 0.9], l: [1.1, 0.5, 1.1], h: [0.75, 0.75, 0.75] },
    slim: { n: 'Slim', s: 0.85, t: [0.6, 1.35, 0.6], a: [0.55, 1.25, 0.55], l: [0.6, 1.3, 0.6], h: [0.8, 0.8, 0.8] },
    flat: { n: 'Flat', s: 0.9, t: [1.6, 1.3, 0.3], a: [0.8, 1, 0.3], l: [0.9, 1, 0.3], h: [1, 1, 0.45] },
};
export const BODIES: readonly BodyId[] = ['small', 'tiny', 'normal', 'big', 'round', 'boxy', 'slim', 'flat'];
const clampN = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** every body type with its height and collision radius (studs) worked out */
export const BODY: Record<BodyId, BodyType> = Object.fromEntries(BODIES.map((k) => {
    const B = BODY_DEFS[k], t = B.t ?? [1, 1, 1], a = B.a ?? [1, 1, 1], l = B.l ?? [1, 1, 1], h = B.h ?? [1, 1, 1];
    const H = (2 * l[1] + 2 * t[1] + 1.36 * h[1]) * B.s, R = clampN(Math.max(t[0] + a[0] * 0.5, t[2] * 0.5) * B.s * 0.66, 0.35, 1.4);
    return [k, { n: B.n, s: B.s, t, a, l, h, H, R }];
})) as Record<BodyId, BodyType>;
export const isBody = (v: unknown): v is BodyId => typeof v === 'string' && (BODIES as readonly string[]).includes(v);

// ---------- paint cells: 8x8 on each side of each body part, plus one colour for hair, hats and back things ----------
export const G = 8;
export const FC = G * G;
export const PC = 6 * FC;
export const NC = 6 * PC + 1;
export const ACC = 6 * PC;
/** each part's size (head, torso, arms, legs) */
export const DIM: readonly (readonly [number, number, number])[] = [[1.3, 1.3, 1.3], [2, 2, 1], [1, 2, 1], [1, 2, 1], [1, 2, 1], [1, 2, 1]];
/** each side's normal (the order of a box's faces: +x, -x, +y, -y, +z, -z) */
export const FN: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export const PARTN = ['Head', 'Torso', 'Left arm', 'Right arm', 'Left leg', 'Right leg'] as const;
/** each side's name, in FN's order */
export const SIDEN = ['left side', 'right side', 'top', 'bottom', 'front', 'back'] as const;

/** how close a seeker has to be (eye to the spot clicked) */
export const TAGR = 12;

export const LIGHT = { top: '#4ea3ee', bot: '#e3f3ff', gnd: '#a7b39a', fog: '#dcefff', near: 420, far: 1500, sun: '#fff8ec', sunInt: 2.1, elev: 1.2, az: 0.65, hemiSky: '#ffffff', hemiGnd: '#d8d1c4', hemi: 1.15, env: 0.8, exposure: 1.0, stars: 0 } as const;

export type Diff = 'easy' | 'normal' | 'hard';
export const DIFF: Record<Diff, { notice: number; err: number; gran: number; miss: number; speed: number }> = {
    easy: { notice: 0.45, err: 0.22, gran: 4, miss: 0.25, speed: 0.72 },
    normal: { notice: 0.85, err: 0.08, gran: 2, miss: 0.12, speed: 0.82 },
    hard: { notice: 1.35, err: 0.025, gran: 1, miss: 0.05, speed: 0.92 },
};

/** where hiders and seekers start a round (map units, round the atrium; the seekers in the booth) */
export const HSP: readonly (readonly [number, number])[] = [[-12, -12], [12, -12], [-12, 17], [12, 17], [-17, -4], [17, -4], [-17, 10], [17, 10], [-5, -15], [5, -15], [-5, 20], [5, 20]];
export const SSP: readonly (readonly [number, number])[] = [[-3.5, 0.5], [3.5, 0.5], [-3.5, 5], [3.5, 5]];

// ---------- scoring and timing ----------
export const SCORE = {
    /** a seeker's find, and a find by someone who was a hider this round */
    find: 100, findFound: 60,
    /** clicking scenery */
    miss: 10,
    /** a hider who lasts the whole round */
    survive: 75,
} as const;
/** seconds of wait after a miss, after a tag, and after a tag that was too far */
export const MISS_CD = 2, TAG_CD = 0.6, FAR_CD = 0.4;
/** the intro and the reveal (seconds) */
export const INTRO_T = 4, REVEAL_T = 6.5;
/** online: how long the results stay up before everyone goes back to the lobby */
export const RESULTS_FOR = 20;
/** most people in one match (humans and bots) */
export const MAX_ENTS = 12;
