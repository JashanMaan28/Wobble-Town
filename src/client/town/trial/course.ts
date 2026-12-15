// The Festival Dash: an optional footrace round the plaza, the pure parts (no three.js, no DOM).
//
// The course is a loop of gates. Each gate is a line across the way you run (from its middle, `half` studs to
// either side) with a direction: you pass it by crossing that line going forward, low enough to count. The first
// gate is the start and finish arch; the run ends when you cross it again after every other gate in order.
//
// The loop: the arch stands on the plaza's north-east promenade (behind the spawn pad, out of the view you spawn
// with). It runs west along the promenade to the north crossing, down the north path, round the inside of the
// fountain past its benches, out along the long straight west path, then all the way round the south and east of
// the promenade and back under the arch. The two paths and the promenade arcs are wide and clear: room to keep a
// skip chain going (move.ts Footwork).
//
// Angles here are measured in the ground plane with x = PLAZA.x + r cos a, z = PLAZA.z + r sin a (a = 0 is east,
// toward the spawn pad; -90 is north, toward the shops).

import { PLAZA } from '../layout';

export interface Gate {
    /** the middle of the gate on the ground */
    x: number; z: number;
    /** the way you go through it (unit length) */
    nx: number; nz: number;
    /** half its width, studs */
    half: number;
    /** what to call it on the HUD */
    label: string;
    /** on the promenade: the guide line from here to the next promenade gate follows the ring at this radius */
    arc?: number;
}

export interface Course {
    id: string;
    name: string;
    /** gates[0] is the start and finish line; the rest in the order you take them */
    gates: readonly Gate[];
    /** where a run starts you: just behind the start line, facing through it */
    start: { x: number; z: number; yaw: number };
    /** the run is called off if you go further than this from `centre` */
    bounds: { x: number; z: number; r: number };
    /** the run is called off after this long (s) */
    limit: number;
}

/** a gate counts this far above the ground at its middle (a skip chain's third hop tops out about 9.5 up) */
export const GATE_TOP = 14;
/** a little forgiveness at a gate's ends (a body is 1 stud round) */
export const GATE_SLACK = 1;

const D = Math.PI / 180;
const polar = (deg: number, r: number) => ({ x: PLAZA.x + Math.cos(deg * D) * r, z: PLAZA.z + Math.sin(deg * D) * r });

interface GateSpec { at: { x: number; z: number }; half: number; label: string; dir?: { x: number; z: number }; arc?: number }

/**
 * Turn a list of gate positions into gates. Each gate faces along the line from the gate before it to the gate
 * after it (so a gate on a bend is square to the bend), unless a direction is given.
 */
export function makeGates(specs: readonly GateSpec[]): Gate[] {
    const n = specs.length;
    return specs.map((g, i) => {
        let dx: number, dz: number;
        if (g.dir) { dx = g.dir.x; dz = g.dir.z; }
        else {
            const a = specs[(i - 1 + n) % n]!.at, b = specs[(i + 1) % n]!.at;
            dx = b.x - a.x; dz = b.z - a.z;
        }
        const l = Math.hypot(dx, dz) || 1;
        const gate: Gate = { x: g.at.x, z: g.at.z, nx: dx / l, nz: dz / l, half: g.half, label: g.label };
        if (g.arc) gate.arc = g.arc;
        return gate;
    });
}

/** the way round the promenade at angle a, running toward smaller angles (north from the east, and so on) */
const along = (deg: number) => ({ x: Math.sin(deg * D), z: -Math.cos(deg * D) });

const START_A = -45, START_R = 80.8;
/** the promenade gates sit a little outside its middle, so the straight line between two of them clears the garland
 * posts where the paths meet the promenade */
const PROM = 82;
/** the middle of the promenade, where the guide chevrons run between its gates */
const PROM_MID = 80.6;

export const FESTIVAL_DASH: Course = (() => {
    const gates = makeGates([
        { at: polar(START_A, START_R), half: 4.4, label: 'Start', dir: along(START_A), arc: PROM_MID },
        { at: polar(-90, PROM), half: 5, label: 'North crossing', arc: PROM_MID },
        { at: polar(-90, 46), half: 6, label: 'North path' },
        { at: polar(-112, 19), half: 4.5, label: 'Fountain' },
        { at: polar(180, 19), half: 4.5, label: 'Fountain west' },
        { at: polar(180, PROM), half: 5, label: 'West crossing', arc: PROM_MID },
        { at: polar(135, PROM), half: 5, label: 'South-west', arc: PROM_MID },
        { at: polar(90, PROM), half: 5, label: 'South crossing', arc: PROM_MID },
        { at: polar(45, PROM), half: 5, label: 'South-east', arc: PROM_MID },
        { at: polar(0, PROM), half: 5, label: 'East crossing', arc: PROM_MID },
    ]);
    const s = gates[0]!, back = 3.2;
    return {
        id: 'festival-dash',
        name: 'Festival Dash',
        gates,
        // the camera looks along (-sin yaw, -cos yaw): face along the start gate's direction
        start: { x: s.x - s.nx * back, z: s.z - s.nz * back, yaw: Math.atan2(-s.nx, -s.nz) },
        bounds: { x: PLAZA.x, z: PLAZA.z, r: 124 },
        limit: 180,
    };
})();

/**
 * Did going from (ax, az) to (bx, bz) cross the gate forward? `y` is the height above the ground there.
 * Touching the line counts once (crossing from behind it, or from on it, to in front of it).
 */
export function crossedGate(g: Gate, ax: number, az: number, bx: number, bz: number, y = 0): boolean {
    return gateCross(g, ax, az, bx, bz, y) >= 0;
}

/** like crossedGate, but how far along the move (0..1) the line was crossed, or -1 if it wasn't */
export function gateCross(g: Gate, ax: number, az: number, bx: number, bz: number, y = 0): number {
    if (y > GATE_TOP) return -1;
    const da = (ax - g.x) * g.nx + (az - g.z) * g.nz;
    const db = (bx - g.x) * g.nx + (bz - g.z) * g.nz;
    if (!(da <= 0 && db > 0)) return -1;
    const k = -da / (db - da);
    const cx = ax + (bx - ax) * k, cz = az + (bz - az) * k;
    // along the line: the gate's own sideways direction is (-nz, nx)
    const side = (cx - g.x) * -g.nz + (cz - g.z) * g.nx;
    return Math.abs(side) <= g.half + GATE_SLACK ? k : -1;
}

/**
 * The line the guide chevrons follow from gate `from` to gate `to`: round the promenade between two of its gates,
 * straight otherwise. Points every few studs, starting at the first gate and ending at the second.
 */
export function guidePath(c: Course, from: number, to: number): { x: number; z: number }[] {
    const a = c.gates[from]!, b = c.gates[to]!;
    if (!a.arc || !b.arc || a.arc !== b.arc) return [{ x: a.x, z: a.z }, { x: b.x, z: b.z }];
    const r = a.arc, a0 = Math.atan2(a.z - PLAZA.z, a.x - PLAZA.x), a1 = Math.atan2(b.z - PLAZA.z, b.x - PLAZA.x);
    const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    const n = Math.max(2, Math.ceil(Math.abs(da) * r / 3));
    const out: { x: number; z: number }[] = [];
    for (let i = 0; i <= n; i++) { const t = a0 + da * i / n; out.push({ x: PLAZA.x + Math.cos(t) * r, z: PLAZA.z + Math.sin(t) * r }); }
    return out;
}

/** the length of the loop through every gate's middle (studs): a guide to how long a lap is */
export function courseLength(c: Course): number {
    let d = 0;
    const g = c.gates;
    for (let i = 0; i < g.length; i++) { const a = g[i]!, b = g[(i + 1) % g.length]!; d += Math.hypot(b.x - a.x, b.z - a.z); }
    return d;
}

/** 27.431 s -> "27.43"; 83.2 s -> "1:23.20" (hundredths, cut off the way a stopwatch shows them) */
export function fmtTime(s: number): string {
    const cs = Math.max(0, Math.floor(s * 100 + 1e-6));
    const m = Math.floor(cs / 6000), rest = cs - m * 6000, sec = Math.floor(rest / 100), hund = rest % 100;
    const ss = m ? String(sec).padStart(2, '0') : String(sec);
    return (m ? m + ':' : '') + ss + '.' + String(hund).padStart(2, '0');
}

/** a difference to a best: "-0.42" (faster) or "+1.05" (slower) */
export function fmtDelta(s: number): string {
    const sign = s < 0 ? '-' : '+';
    return sign + fmtTime(Math.abs(s));
}
