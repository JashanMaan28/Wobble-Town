// Jobs around town: the way to earn Gold Chips, the casino's money (shared/casino/bank.ts), and Wobble Pass XP.
// A shift is a few stops in town, in order: the World picks them (server/world.ts jobs), the browser shows a beam over
// the next one, and each stop counts when the World sees you standing there. The last stop pays.
//
// The spots are on the plaza and the promenade, worked out from the town builder (client/town/build.ts): the plaza's
// four paths and the sidewalk outside the ring road (litter), its twelve barrel planters (watering), and the front of
// places all over town (parcels).

/** the plaza's middle and the ring road (the same as client/town/layout.ts PLAZA and RING) */
const PLAZA = { x: 28, z: 130 } as const, RING = { outer: 108, walk: 116 } as const;

export const JOB_IDS = ['sweeper', 'gardener', 'courier'] as const;
export type JobId = (typeof JOB_IDS)[number];
export const isJobId = (v: unknown): v is JobId => typeof v === 'string' && (JOB_IDS as readonly string[]).includes(v);

/** a stop: where (x, z), how close counts (r), and what it's called (parcels go to a place by name) */
export interface JobSpot { x: number; z: number; r: number; name?: string }

export interface JobDef {
    id: JobId;
    title: string;
    /** one line on the board */
    blurb: string;
    /** what to do at each stop, said in the tracker */
    verb: string;
    /** stops in a shift */
    stops: number;
    /** what a shift pays: chips (in cents) and Wobble Pass XP */
    chips: number;
    xp: number;
    /** colour of its beam and card */
    color: string;
    icon: string;
}

export const JOBS: Record<JobId, JobDef> = {
    sweeper: { id: 'sweeper', title: 'Street Sweeper', blurb: 'Pick up litter on the plaza and round the ring road', verb: 'Pick up the litter', stops: 5, chips: 4000, xp: 60, color: '#5fd3b0', icon: 'broom' },
    gardener: { id: 'gardener', title: 'Plaza Gardener', blurb: 'Water the barrel planters round the fountain', verb: 'Water the planter', stops: 4, chips: 4500, xp: 60, color: '#7ee36b', icon: 'drop' },
    courier: { id: 'courier', title: 'Wobble Post Courier', blurb: 'Deliver parcels to places all over town', verb: 'Deliver the parcel', stops: 3, chips: 7500, xp: 90, color: '#ffb547', icon: 'box' },
};

/** shifts an account can be paid for in a day (UTC) */
export const JOB_SHIFTS_DAY = 12;
/** the shortest time between two stops that counts (ms) */
export const JOB_STEP_MS = 1200;
/** how fast anyone can get from stop to stop, at most (units a second: a car flat out) */
export const JOB_TOP_SPEED = 45;
/** the World's slack on "standing there" (its view of you lags a little) */
export const JOB_SLACK = 3;

const CX = PLAZA.x, CZ = PLAZA.z;
const round1 = (v: number) => Math.round(v * 10) / 10;

/** litter: along the plaza's four paths, and on the sidewalk outside the ring road between its lamps */
const LITTER: JobSpot[] = [
    ...([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).flatMap(([dx, dz]) => [36, 47, 58, 69].map((r, i) => ({ x: round1(CX + dx * r + dz * (i % 2 ? 3 : -3)), z: round1(CZ + dz * r + dx * (i % 2 ? 3 : -3)), r: 3 }))),
    ...Array.from({ length: 12 }, (_, i) => { const a = (i / 12 + 1 / 48 + 1 / 24) * Math.PI * 2, r = (RING.outer + RING.walk) / 2; return { x: round1(CX + Math.cos(a) * r), z: round1(CZ + Math.sin(a) * r), r: 3 }; }),
];

/** the plaza's barrel planters: a pair where each path meets the bench ring, one on each diagonal (build.ts) */
const PLANTERS: JobSpot[] = [
    ...([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).flatMap(([dx, dz]) => [-1, 1].map((s) => ({ x: round1(CX + dx * 30.5 + dz * s * 9.2), z: round1(CZ + dz * 30.5 + dx * s * 9.2), r: 3.6 }))),
    ...Array.from({ length: 4 }, (_, k) => { const a = Math.PI / 4 + k * Math.PI / 2; return { x: round1(CX + Math.cos(a) * 27), z: round1(CZ + Math.sin(a) * 27), r: 4 }; }),
];

/** parcels: the front of places all over town (generous, since they're big) */
const ADDRESSES: JobSpot[] = [
    { x: 0, z: -2, r: 7, name: 'the Community Center' },
    { x: -5, z: 97, r: 6, name: 'the Lucky Shrine' },
    { x: 56, z: 154, r: 6, name: 'the gumball machine' },
    { x: 57, z: 101, r: 6, name: 'the pagoda gate' },
    { x: -6, z: 166, r: 6, name: 'the chess garden' },
    { x: 5, z: 268, r: 8, name: 'the Soccer Arcade' },
    { x: 90, z: 275, r: 8, name: 'the Smash court' },
    { x: -105, z: 273, r: 9, name: 'the Kart start line' },
    { x: 68, z: 130, r: 6, name: 'the spawn pad' },
    { x: 20, z: 2, r: 7, name: 'the fund banner' },
];

export const JOB_SPOTS: Record<JobId, readonly JobSpot[]> = { sweeper: LITTER, gardener: PLANTERS, courier: ADDRESSES };

/**
 * Somewhere open to stand, anywhere in town (rnd in [0, 1)): along one of the plaza's four paths, round the ring road's
 * sidewalk, or in front of a landmark (the parcel addresses, from the Community Center to the Kart start line). For a
 * Wobux rain to drop coins all over town on ground you can walk to, never inside a building or in the fountain.
 */
export function townSpot(rnd: () => number): { x: number; z: number } {
    const k = rnd();
    if (k < 0.3) {   // a plaza path, past the fountain's ring, either side of its middle
        const [dx, dz] = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)[Math.floor(rnd() * 4)]!;
        const r = 34 + rnd() * 42, side = (rnd() * 2 - 1) * 2.5;
        return { x: round1(CX + dx * r + dz * side), z: round1(CZ + dz * r + dx * side) };
    }
    if (k < 0.65) {   // the ring road's sidewalk, all the way round
        const a = rnd() * Math.PI * 2, r = RING.outer + 1.5 + rnd() * (RING.walk - RING.outer - 3);
        return { x: round1(CX + Math.cos(a) * r), z: round1(CZ + Math.sin(a) * r) };
    }
    // in front of a landmark, somewhere on its patch
    const s = ADDRESSES[Math.floor(rnd() * ADDRESSES.length)]!, a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * s.r;
    return { x: round1(s.x + Math.cos(a) * r), z: round1(s.z + Math.sin(a) * r) };
}

/** the job board: on the path east of the spawn pad, facing the path (+z) */
export const JOB_BOARD = { x: CX + 54, z: CZ - 9.5 } as const;

/** pick a shift's stops: `n` different spots, each not right next to the one before (rnd in [0, 1)) */
export function pickStops(j: JobId, rnd: () => number): JobSpot[] {
    const all = [...JOB_SPOTS[j]], n = JOBS[j].stops, out: JobSpot[] = [];
    let guard = 200;
    while (out.length < n && all.length && guard-- > 0) {
        const i = Math.floor(rnd() * all.length), s = all[i]!, last = out[out.length - 1];
        if (last && Math.hypot(s.x - last.x, s.z - last.z) < 12 && all.length > n - out.length) continue;
        out.push(s); all.splice(i, 1);
    }
    return out;
}

/** "GC 40" for a job's pay */
export const jobChips = (j: JobId): number => JOBS[j].chips / 100;

/** what the World says about my shift */
export interface JobShift {
    j: JobId;
    stops: JobSpot[];
    /** the stop I'm on (stops.length: done) */
    i: number;
}
