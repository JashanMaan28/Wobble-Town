// Wobble Tower's section library: hand-made floors of the tower, from warm-ups at the bottom to brutal ones at the
// top. Pure data (no three.js), so the tests can walk every route with the real character controller.
//
// Every section is a square room in its own frame: x and z from -ROOM to ROOM, its floor's top at y = 0 and the next
// floor's top at y = h. You come up through a hatch in the floor onto the entry pad on the south side (+z). The way out
// is a hatch in the ceiling near the exit side ('n' = -z, 'e' = +x, 'w' = -x): you jump up through it onto the next
// section's entry pad, which sits on the far side of that hatch. Rules every section keeps (tower.test.ts checks them):
//
//   - everything stays inside the room and under the ceiling
//   - nothing in the first 7 studs above the floor over the entry hatch and pad (that's where people come up from below)
//   - above h - 6.8 there is only the exit hatch's column (anything else would be stuck in the ceiling)
//   - the last step of the route sits inside the exit hatch, 1.5 to 5 studs below the next floor
//   - every step of the route is possible: the tests jump each one with the real Body, with margin to spare

/** a box: x0, y0, z0, x1, y1, z1 */
export type Box = [number, number, number, number, number, number];

export type Kind =
    /** something to stand on */
    | 'plat'
    /** a dark wall or pillar (solid, not part of the way up) */
    | 'wall'
    /** neon red: touch it and you go back to the bottom of the tower */
    | 'kill'
    /** a truss: walk into it to climb it; its top is a tiny platform */
    | 'truss'
    /** throws you up high when you land on it (`v` is the take-off speed) */
    | 'bounce'
    /** a conveyor belt: carries whoever stands on it along `conv` */
    | 'conv'
    /** slippery: your feet hardly grip */
    | 'ice'
    /** spinning neon bars (kill): `spin` says how; the box is the swept square */
    | 'spin'
    /** a turning disc you ride round (`turn` rad/s); the box is the square you can stand on */
    | 'turn'
    /** not built: a spot on the floor the route walks through */
    | 'mark';

export interface Part {
    k: Kind;
    b: Box;
    /** slides back and forth by d (studs) every p seconds; ph shifts it (0..1) */
    move?: { d: [number, number, number]; p: number; ph: number };
    /** there only for the first `on` part (0..1) of every p seconds; ph shifts it */
    blink?: { p: number; on: number; ph: number };
    /** a belt's push (studs a second) */
    conv?: [number, number];
    /** a bounce pad's take-off speed */
    v?: number;
    /** spinning bars: turn speed (rad/s), how many arms, where they start, how thick */
    spin?: { w: number; arms: number; ph: number; th: number };
    /** a turntable's speed (rad/s) */
    turn?: number;
}

export interface Zone {
    /** wind blows you along dir in gusts; low gravity lets you float */
    k: 'wind' | 'lowg';
    b: Box;
    dir?: [number, number];
    /** wind speed (studs a second) */
    s?: number;
    /** seconds between gusts */
    p?: number;
}

export type Exit = 'n' | 'e' | 'w';
export type Tier = 1 | 2 | 3 | 4;

export interface SectionDef {
    id: string;
    name: string;
    tier: Tier;
    /** from this floor's top to the next one's */
    h: number;
    exit: Exit;
    /** the floor is neon red (only the entry pad is safe) */
    lava?: boolean;
    parts: Part[];
    /** the way up: indices into parts, from the entry pad (not listed) to the exit pad (not listed) */
    route: number[];
    zones?: Zone[];
}

/** half the room's width (inside the walls) */
export const ROOM = 20;
/** the entry pad and the hatch in front of it (this floor), in the section's own frame */
export const ENTRY_PAD: readonly [number, number, number, number] = [-5, 14, 5, 20];
export const ENTRY_HATCH: readonly [number, number, number, number] = [-10, 3, 10, 14];
/** nothing this high over the entry hatch and pad */
export const ENTRY_CLEAR = 7;
/** only the exit hatch's column above h - TOP_ZONE */
export const TOP_ZONE = 6.8;
/** low gravity zones pull this much of normal gravity */
export const LOWG = 0.42;
/** the default bounce pad take-off speed */
export const BOUNCE = 72;
/** how well your feet hold on ice (1 = normal) */
export const ICE_GRIP = 0.25;
/** how fast you climb a truss (studs a second) */
export const CLIMB = 14;

/** a rectangle x0, z0, x1, z1 turned to face an exit: the frame's -z side becomes that side */
export function turnRect(r: readonly [number, number, number, number], exit: Exit): [number, number, number, number] {
    const [x0, z0, x1, z1] = r;
    if (exit === 'n') return [x0, z0, x1, z1];
    // e: (x, z) -> (-z, x); w: (x, z) -> (z, -x)
    if (exit === 'e') return [-z1, x0, -z0, x1];
    return [z0, -x1, z1, -x0];
}

/** the exit pad and the exit hatch, in the section's frame */
export const exitPad = (exit: Exit): [number, number, number, number] => turnRect([-5, -20, 5, -14], exit);
export const exitHatch = (exit: Exit): [number, number, number, number] => turnRect([-10, -14, 10, -3], exit);

// ---------- the little language the sections are written in ----------

/** a slab `w` wide (x) and `d` deep (z) whose top is at `top`, centred on (cx, cz) */
const slab = (cx: number, top: number, cz: number, w: number, d: number, th = 1): Box => [cx - w / 2, top - th, cz - d / 2, cx + w / 2, top, cz + d / 2];

class Maker {
    parts: Part[] = [];
    route: number[] = [];
    zones: Zone[] = [];
    constructor(readonly h: number, readonly exit: Exit) {}

    add(p: Part, onRoute: boolean): number {
        this.parts.push(p);
        const i = this.parts.length - 1;
        if (onRoute) this.route.push(i);
        return i;
    }
    /** a platform on the way up */
    r(cx: number, top: number, cz: number, w: number, d: number, o: Partial<Part> & { th?: number } = {}): number {
        const { th, ...rest } = o;
        return this.add({ k: 'plat', b: slab(cx, top, cz, w, d, th), ...rest }, true);
    }
    /** a platform that isn't on the way up (a dead end, a decoy) */
    p(cx: number, top: number, cz: number, w: number, d: number, o: Partial<Part> & { th?: number } = {}): number {
        const { th, ...rest } = o;
        return this.add({ k: 'plat', b: slab(cx, top, cz, w, d, th), ...rest }, false);
    }
    /** something on the way up of another kind (ice, a belt, a bounce pad, a turntable) */
    rk(k: Kind, cx: number, top: number, cz: number, w: number, d: number, o: Partial<Part> & { th?: number } = {}): number {
        const { th, ...rest } = o;
        return this.add({ k, b: slab(cx, top, cz, w, d, th), ...rest }, true);
    }
    kill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: Partial<Part> = {}): number {
        return this.add({ k: 'kill', b: [x0, y0, z0, x1, y1, z1], ...o }, false);
    }
    wall(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: Partial<Part> = {}): number {
        return this.add({ k: 'wall', b: [x0, y0, z0, x1, y1, z1], ...o }, false);
    }
    /** a truss from y0 to y1 (2 by 2), climbed from its sides */
    truss(cx: number, cz: number, y0: number, y1: number, onRoute = true): number {
        return this.add({ k: 'truss', b: [cx - 1, y0, cz - 1, cx + 1, y1, cz + 1] }, onRoute);
    }
    /** spinning kill bars round (cx, cz) between heights y0 and y1, arms r long */
    spin(cx: number, cz: number, y0: number, y1: number, r: number, w: number, arms = 1, ph = 0, th = 0.7): number {
        return this.add({ k: 'spin', b: [cx - r, y0, cz - r, cx + r, y1, cz + r], spin: { w, arms, ph, th } }, false);
    }
    /** a spot on the floor (or on something) the route walks through */
    mark(cx: number, cz: number, top = 0): number {
        return this.add({ k: 'mark', b: [cx - 1, top - 0.5, cz - 1, cx + 1, top, cz + 1] }, true);
    }
    windZone(b: Box, dir: [number, number], s: number, p: number): void { this.zones.push({ k: 'wind', b, dir, s, p }); }
    lowZone(b: Box): void { this.zones.push({ k: 'lowg', b }); }

    /**
     * The usual way out: three steps up inside the exit hatch (written for 'n' and turned to the exit). The way in is a
     * platform at h - 12 just outside the first step: on the west (east when mirrored) of it for 'n'. Returns nothing:
     * the steps go on the route.
     */
    finale(mirror = false, hard = false): void {
        const h = this.h, s = mirror ? -1 : 1;
        const steps: [number, number, number, number, number][] = hard
            ? [[-5 * s, h - 9, -8.5, 2.2, 2.2], [3 * s, h - 6, -6, 1.8, 1.8], [2 * s, h - 3, -10.5, 2, 2]]
            : [[-5 * s, h - 9, -8.5, 5, 5], [3 * s, h - 6, -6, 4, 4], [2 * s, h - 3, -10.5, 6, 3]];
        for (const [cx, top, cz, w, d] of steps) {
            const [x0, z0, x1, z1] = turnRect([cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2], this.exit);
            this.add({ k: 'plat', b: [x0, top - 1, z0, x1, top, z1] }, true);
        }
    }
}

function section(id: string, name: string, tier: Tier, h: number, exit: Exit, build: (m: Maker) => void, o: { lava?: boolean } = {}): SectionDef {
    const m = new Maker(h, exit);
    build(m);
    const def: SectionDef = { id, name, tier, h, exit, parts: m.parts, route: m.route };
    if (m.zones.length) def.zones = m.zones;
    if (o.lava) def.lava = true;
    return def;
}

// ---------- the library ----------
// Coordinates: x across (east +), z along (south +, where you come in), y up from this floor.
// For exit 'n' the usual way out starts from a platform at h - 12 around x -18..-11, z -11.5..-6.5 (mirrored: x 11..18).

export const SECTIONS: readonly SectionDef[] = [
    // ======== tier 1: warm-ups ========
    section('stones', 'Stepping Stones', 1, 24, 'n', (m) => {
        m.mark(-15, 12);
        m.r(-15, 3, 5, 5, 5);
        m.r(-15, 6, -2, 5, 5);
        m.r(-6, 9, -2, 5, 5);
        m.r(-14.5, 12, -9, 7, 5);
        m.finale();
        // a stone off to the side that goes nowhere
        m.p(14, 3, 4, 4, 4);
    }),
    section('spiral', 'Wall Crawl', 1, 27, 'e', (m) => {
        m.mark(-15, 17);
        m.mark(-15, 10);
        m.r(-17.5, 3, 4, 4, 6);
        m.r(-17.5, 6, -5, 4, 6);
        m.r(-17.5, 9, -14, 4, 6);
        m.r(-8, 12, -17.5, 6, 4);
        m.r(1, 15, -17.5, 6, 4);
        m.r(9, 15, -14, 5, 6);
        m.finale();
    }),
    section('trusses', 'Truss Trouble', 1, 28, 'n', (m) => {
        m.mark(-15, 8.5);
        m.truss(-15, 6, 0, 8);
        m.r(-15, 10, -1, 4, 4);
        m.truss(-15, -4, 9, 16);
        m.r(-12, 16, -9, 4, 4);
        m.finale();
        m.wall(-20, 0, -20, -17, 16, -17);
    }),
    section('boing', 'Boing Room', 1, 30, 'n', (m) => {
        m.mark(-15, 10);
        m.rk('bounce', -15, 0.6, 0, 4, 4, { th: 0.6, v: BOUNCE });
        m.r(-15, 11, -8, 5, 5);
        m.r(-6, 11, -16, 5, 5);
        m.rk('bounce', 4, 11.6, -16, 4, 4, { th: 0.6, v: BOUNCE });
        m.r(14.5, 18, -9, 7, 5);
        m.finale(true);
    }),
    section('belts', 'Belt Alley', 1, 24, 'n', (m) => {
        m.mark(15, 10);
        m.rk('conv', 15, 3, -1, 6, 10, { conv: [0, 6] });
        m.rk('conv', 6, 6, -12, 12, 5, { conv: [6, 0] });
        m.rk('conv', -9, 9, -16, 8, 5, { conv: [0, -5] });
        m.r(-14.5, 12, -9, 7, 5);
        m.finale();
    }),
    section('sliders', 'Sliders', 1, 26, 'n', (m) => {
        m.mark(-15, 10);
        m.r(-15, 3, 2, 5, 5);
        m.r(-15, 3, -6, 5, 5, { move: { d: [14, 0, 0], p: 6, ph: 0 } });
        m.r(8, 6, -6, 5, 5);
        m.r(8, 10, -15, 5, 5, { move: { d: [-14, 0, 0], p: 7, ph: 0.5 } });
        m.r(-14.5, 14, -9, 7, 5);
        m.finale();
    }),

    // ======== tier 2: tricky ========
    section('beams', 'Balance Beams', 2, 27, 'n', (m) => {
        m.mark(15, 10);
        m.r(15, 2, -1, 1.6, 12);
        m.r(8, 5, -9, 12, 1.4);
        m.r(-3, 8, -9, 1.4, 1.4);
        m.r(-9, 11, -9, 6, 1.2);
        m.r(-15.5, 15, -9, 5, 1.2);
        m.finale();
        m.kill(-20, 0, -20, 20, 0.6, -15);
    }),
    section('hotfloor', 'Hot Floor', 2, 26, 'w', (m) => {
        m.r(-12, 2, 16, 3, 3);
        m.r(-16, 4, 8, 3, 3);
        m.r(-16, 6, 0, 3, 3);
        m.r(-8, 8, -4, 3, 3);
        m.r(-3, 11, -10, 3, 3);
        m.r(-9, 14, -14.5, 5, 7);
        m.finale(true);
    }, { lava: true }),
    section('blinkers', 'Now You See It', 2, 27, 'n', (m) => {
        m.mark(15, 10);
        m.r(15, 3, 3, 5, 5, { blink: { p: 4, on: 0.65, ph: 0 } });
        m.r(15, 6, -7, 5, 5, { blink: { p: 4, on: 0.65, ph: 0.33 } });
        m.r(7, 9, -15, 5, 5, { blink: { p: 4, on: 0.65, ph: 0.66 } });
        m.r(-2, 12, -16, 5, 4);
        m.r(-10, 12, -15, 4, 4, { blink: { p: 3, on: 0.7, ph: 0.5 } });
        m.r(-14.5, 15, -9, 7, 5, { blink: { p: 5, on: 0.7, ph: 0.2 } });
        m.finale();
    }),
    section('sweeper', 'The Sweeper', 2, 23, 'n', (m) => {
        m.mark(-15, 10);
        m.r(-15, 3, 0, 6, 6);
        m.r(0, 5, -9, 12, 12);
        m.wall(-0.6, 5, -9.6, 0.6, 9, -8.4);
        m.spin(0, -9, 5.6, 6.6, 6.5, 1.5, 2);
        m.r(13, 8, -16, 5, 4);
        m.r(14.5, 11, -9, 7, 5);
        m.finale(true);
    }),
    section('ice', 'Ice Floes', 2, 25, 'n', (m) => {
        m.mark(15, 10);
        m.rk('ice', 15, 2, 0, 6, 6);
        m.rk('ice', 7, 4, -8, 5, 5);
        m.rk('ice', -2, 7, -15, 5, 5);
        m.rk('ice', -12, 10, -15, 5, 5);
        m.r(-14.5, 13, -8, 7, 4);
        m.finale();
        m.kill(-20, 0, -20, 20, 0.6, -18);
    }),
    section('wallhop', 'Wall Hops', 2, 28, 'n', (m) => {
        m.mark(-16, 10);
        m.r(-19, 3, 4, 2, 3);
        m.r(-19, 6, -2, 2, 3);
        m.r(-19, 9, -8, 2, 3);
        m.r(-19, 12, -14, 2, 3);
        m.r(-15, 13, -15, 2, 2);
        m.r(-14.5, 16, -9, 7, 5);
        m.finale();
        m.wall(-17, 0, -17, -16, 12, 5);
    }),

    // ======== tier 3: nasty ========
    section('lasers', 'Laser Hall', 3, 28, 'n', (m) => {
        m.mark(16, 10);
        m.r(16, 2, -3, 6, 16);
        m.kill(13, 2, 0, 19, 6, 0.5, { blink: { p: 3, on: 0.45, ph: 0 } });
        m.kill(13, 2, -6, 19, 6, -5.5, { blink: { p: 3, on: 0.45, ph: 0.5 } });
        m.r(4, 5, -16, 16, 4);
        m.kill(0, 5, -18, 0.5, 9, -14, { blink: { p: 2.6, on: 0.45, ph: 0.25 } });
        m.kill(6, 5, -18, 6.5, 9, -14, { blink: { p: 2.6, on: 0.45, ph: 0.75 } });
        m.r(-9, 8, -16, 4, 4);
        m.r(-16, 12, -15, 4, 4);
        m.r(-14.5, 16, -8, 7, 4);
        m.finale();
    }),
    section('lift', 'Lift Shaft', 3, 30, 'n', (m) => {
        m.mark(-15, 10);
        m.mark(-15, 0);
        m.r(-15, 1.5, -6, 5, 5, { move: { d: [0, 9, 0], p: 6, ph: 0 } });
        m.r(-16, 12, -15, 4, 4);
        m.r(-6, 12, -16, 4, 4, { move: { d: [0, 6, 0], p: 5, ph: 0.5 } });
        m.finale(false, true);
        m.kill(-20, 0, -20, 20, 0.6, -14);
    }),
    section('gusts', 'Wind Tunnel', 3, 27, 'n', (m) => {
        m.mark(15, 10);
        m.r(15, 2, -2, 2, 14);
        m.r(8, 5, -12, 8, 2);
        m.r(-2, 8, -12, 6, 1.6);
        m.r(-10, 11, -12, 4, 1.6);
        m.r(-15, 15, -9, 5, 3);
        m.finale();
        m.windZone([-20, 0, -20, 20, 24, -2], [0, 1], 7, 5);
        m.kill(-20, 0, -20, 20, 0.6, -6);
    }),
    section('moon', 'Moon Room', 3, 34, 'n', (m) => {
        m.r(-15, 3, 0, 3, 3);
        m.r(-8, 9, -14, 2.4, 2.4);
        m.r(6, 16, -16, 2.4, 2.4);
        m.r(14.5, 22, -9, 6, 4);
        m.finale(true);
        m.lowZone([-20, 0, -20, 20, 24, 20]);
        m.kill(-1, 0, -17, 1, 12, -15);
    }, { lava: true }),
    section('maze', 'Kill Maze', 3, 26, 'n', (m) => {
        // a maze of red walls on a raised deck
        m.mark(-15, 10);
        m.r(-17, 3, 4, 4, 4);
        m.r(0, 6, -10, 28, 20);
        m.kill(-14, 6, -5, 8, 8, -4.4);
        m.kill(-8, 6, -10.6, 14, 8, -10);
        m.kill(-14, 6, -16, 8, 8, -15.4);
        m.mark(10, -2, 6);
        m.mark(11, -7, 6);
        m.mark(-11, -7, 6);
        m.mark(-11, -13, 6);
        m.mark(11, -13, 6);
        m.mark(11, -18, 6);
        m.mark(-12, -18, 6);
        m.r(-16.5, 10, -16, 4, 4);
        m.r(-15, 14, -9, 6, 5);
        m.finale();
    }),
    section('turntables', 'Turntables', 3, 27, 'n', (m) => {
        m.mark(15, 10);
        m.r(15, 3, 4, 5, 5);
        m.rk('turn', 9, 6, -8, 7, 7, { turn: 0.8 });
        m.rk('turn', -2, 9, -15, 6, 6, { turn: -1.1 });
        m.r(-12, 12, -16, 4, 4);
        m.r(-14.5, 15, -8, 7, 4);
        m.finale();
        m.kill(-20, 0, -20, 20, 0.6, -4);
    }),

    // ======== tier 4: brutal ========
    section('needles', 'Needle Run', 4, 30, 'n', (m) => {
        m.r(-11, 2, 15, 1.2, 1.2);
        m.r(-15, 4.5, 9.5, 1.2, 1.2);
        m.r(-15, 7, 3, 1.2, 1.2);
        m.r(-12, 9, -3, 1.2, 1.2);
        m.r(-6, 11, -8, 1.2, 1.2);
        m.r(-2, 13, -13, 1.2, 1.2);
        m.r(5, 15, -16, 1.2, 1.2);
        m.r(10, 17, -13, 1.2, 1.2);
        m.r(13, 18, -8.5, 1.2, 1.2);
        m.finale(true, true);
    }, { lava: true }),
    section('double', 'Double Trouble', 4, 30, 'n', (m) => {
        m.r(12.5, 2, 16, 4, 4);
        m.r(15, 4, 0, 4, 16);
        m.spin(15, 0, 4.6, 5.6, 5, 2.2, 1);
        m.r(5, 7, -13, 16, 4);
        m.spin(5, -13, 7.6, 8.6, 4.6, -2.6, 2, 0.5);
        m.r(-10, 10, -16, 4, 4);
        m.r(-17, 14, -15, 3, 3);
        m.r(-14.5, 18, -9, 7, 5);
        m.finale(false, true);
    }, { lava: true }),
    section('clockwork', 'Clockwork', 4, 30, 'n', (m) => {
        m.r(-11.5, 2, 15, 3, 3);
        m.r(-14, 3, 8, 3, 3, { move: { d: [0, 0, -8], p: 4, ph: 0 } });
        m.r(-15, 5, -8, 3, 3, { blink: { p: 3, on: 0.6, ph: 0.3 } });
        m.r(-13, 7, -15, 3, 3, { move: { d: [18, 0, 0], p: 4.5, ph: 0 } });
        m.r(12, 9, -16, 3, 3);
        m.r(16.5, 12, -13, 3, 3, { move: { d: [0, 5, 0], p: 4, ph: 0 } });
        m.r(15, 18, -9, 6, 3, { blink: { p: 4, on: 0.7, ph: 0 } });
        m.finale(true, true);
    }, { lava: true }),
    section('killtruss', 'Hot Trusses', 4, 32, 'n', (m) => {
        m.r(-11.5, 2, 15, 3, 3);
        m.truss(-14, 15, 1, 10);
        m.kill(-17.5, 3, 13, -15.6, 10, 17);
        m.r(-14, 11, 9, 2, 2);
        m.truss(-14, 7, 10, 18);
        m.kill(-12.4, 11, 4, -11.2, 18, 9);
        m.r(-14, 19, 2, 2, 2);
        m.r(-13, 20, -5, 2, 2);
        m.finale(false, true);
    }, { lava: true }),
    section('pinball', 'Pinball', 4, 34, 'n', (m) => {
        m.rk('bounce', -12, 1, 16, 3, 3, { v: BOUNCE });
        m.r(-15, 10, 8, 2.4, 2.4);
        m.rk('bounce', -15, 10.6, 0, 2.4, 2.4, { th: 0.6, v: BOUNCE });
        m.r(-10, 18, -5, 2.4, 2.4);
        m.rk('bounce', -4, 18.6, -12, 2.4, 2.4, { th: 0.6, v: BOUNCE });
        m.r(-10, 22, -12, 2.4, 2.4);
        m.kill(-1, 8, -18, 1, 20, -14);
        m.finale(false, true);
    }, { lava: true }),
    section('gauntlet', 'The Gauntlet', 4, 32, 'n', (m) => {
        m.r(11.7, 2, 13, 3, 3);
        m.rk('conv', 15, 4, 0, 1.6, 16, { conv: [0, 7] });
        m.kill(12, 4, -2.3, 18, 7, -1.7, { blink: { p: 2.4, on: 0.4, ph: 0 } });
        m.r(10, 7, -14, 3, 3, { blink: { p: 3, on: 0.6, ph: 0 } });
        m.r(2, 10, -16, 3, 3, { blink: { p: 3, on: 0.6, ph: 0.5 } });
        m.rk('ice', -6, 13, -16, 3, 3);
        m.r(-14, 16, -15, 2, 2);
        m.r(-15, 20, -9, 5, 4);
        m.finale(false, true);
    }, { lava: true }),
];

export const TIER_NAMES: Record<Tier, string> = { 1: 'Warm-up', 2: 'Tricky', 3: 'Nasty', 4: 'Brutal' };
export const sectionById = (id: string): SectionDef | undefined => SECTIONS.find((s) => s.id === id);
