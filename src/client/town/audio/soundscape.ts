// What Wobble Town sounds like around you: the sea breathing on the shore, the fountain and the waterfall, a breeze
// up high and out on the airfield, songbirds in the gardens by day and crickets by night, gulls and a buoy bell along
// the coast, the lava pit blubbing, the tower's radio, and each shop's own little noises. Plus your feet: every surface
// has its own footstep and landing (feet.ts), and using things makes the sound of the thing.
//
// The steady beds (surf, water, wind) are three Sound.loop()s whose level and tone follow you; everything else is a
// one-shot fired now and then from a random wait, made fresh each time and spaced out more the longer you stay
// (you stop noticing a sound you've heard ten times, so it stops insisting). All of it is the town's environment, so
// all of it rides Sound.ambienceVolume; your own feet and the things you use don't.
//
// Cheap on purpose: it thinks ten times a second, allocates nothing per frame, and has no loops at all while the
// ambience is turned down to nothing. Muting or hiding the tab suspends the audio context (Sound does that), which
// pauses the loops for free; leaving the town (exit) fades them out.

import type { Layer } from '../../engine/audio-kit';
import type { LayerOpts, LoopOptions, SoundLoop } from '../../engine/sound';
import { PLAZA } from '../layout';
import { birdsong, buoyBell, cricket, foamFizz, gullCall, lavaBlub, play, plink, towerRadio, useSound, venueSound, VENUE_GAP, type BirdKind, type HitOut, type Rand } from './cues';
import { DRY, footstep, impactOf, jumpAir, landing, pushOff } from './feet';
import { coastNear, FRONT_R, lavaDist, leafiness, seaShelter, surfaceAt, TOWER, venueAt, WATERFALL, type CoastNear, type Surface, type Venue, type VenueAt } from './places';

/** the part of the engine's Sound the town's audio uses */
export interface TownSound extends HitOut {
    readonly ready: boolean;
    loop(o: LoopOptions): SoundLoop | null;
    click(): void;
    /** raw layers, played as described (your feet: never re-voiced as the scene's mallets) */
    layers(ls: readonly Layer[], o?: LayerOpts): void;
    /** the player's ambience level, 0..1 (Settings); the environment's sounds are scaled by it live */
    ambienceVolume?: number;
}

/** where the listener is: their feet, the camera's right-hand direction on the ground (for panning), the time of day */
export interface Ear {
    x: number; y: number; z: number;
    /** the camera's right, flat and of length 1: a sound off that way pans right */
    rx: number; rz: number;
    /** 1 by day, 0 by night (DayNight.dayK) */
    dayK: number;
    /** 0..1: the morning golden hour, when the birds sing most */
    dawn: number;
}

/** how often the soundscape thinks (s) */
const TICK = 0.1;
/** the beds' top levels: the surf on the shore at a breaking wave, and the wind fully exposed in a gust */
const SURF = 0.13, WIND = 0.05;
const DEFAULT_AMBIENCE = 0.65;

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
/** 1 at `near` and closer, 0 at `far` and beyond, smooth in between */
export const nearness = (d: number, far: number, near: number): number => { const u = clamp01((far - d) / (far - near)); return u * u * (3 - 2 * u); };
const rr = (rand: Rand, a: number, b: number): number => a + (b - a) * rand();

/** the sea's slow breathing: a wave builds, breaks (its crest) and draws back, every 7 to 11 seconds */
export class Swell {
    static readonly CREST = 0.55;
    private u: number;
    private period: number;
    constructor(private rand: Rand) { this.u = rand(); this.period = this.pick(); }
    private pick(): number { return rr(this.rand, 7, 11); }
    /** move on by dt; true when a wave just broke */
    step(dt: number): boolean {
        const before = this.u;
        this.u += dt / this.period;
        let crest = before < Swell.CREST && this.u >= Swell.CREST;
        if (this.u >= 1) { this.u = Math.min(0.5, this.u - 1); this.period = this.pick(); crest = false; }
        return crest;
    }
    /** how big the wash is now, 0.3 (drawn back) .. 1 (breaking) */
    get level(): number {
        const u = this.u, c = Swell.CREST;
        return u < c ? 0.3 + 0.7 * (u / c) ** 2 : 0.3 + 0.7 * Math.exp(-(u - c) * 7);
    }
}

/** a value that wanders between lo and hi, heading for a new target every few seconds (gusts, the water's burble) */
class Drift {
    v: number;
    private target: number;
    private t = 0;
    constructor(private rand: Rand, private lo: number, private hi: number, private every: readonly [number, number], private rate: number) { this.v = this.target = (lo + hi) / 2; }
    step(dt: number): number {
        this.t -= dt;
        if (this.t <= 0) { this.t = rr(this.rand, this.every[0], this.every[1]); this.target = rr(this.rand, this.lo, this.hi); }
        this.v += (this.target - this.v) * Math.min(1, dt * this.rate);
        return this.v;
    }
}

/**
 * Something that happens now and then while you're somewhere: its wait runs down faster the stronger its spot is
 * (w, 0..1) and not at all where it doesn't belong. Arriving somewhere it starts with a short wait, so walking into a
 * shop is answered quickly; then each wait is a random one from `gap`, a little longer each time (up to `tire` times
 * longer), until you leave and come back.
 */
export class Occasional {
    private t = 0;
    private on = false;
    private n = 0;
    /** the variant (or kind) it played last, so the next one can differ */
    last = -1;
    constructor(private gap: readonly [number, number], private tire = 1.5) {}
    /** start over, as if you'd just arrived */
    reset(): void { this.on = false; }
    /** run down the wait; true when it's time to play */
    due(dt: number, w: number, rand: Rand, slow = 1, gap: readonly [number, number] = this.gap): boolean {
        if (!(w > 0.02)) { this.on = false; return false; }
        if (!this.on) { this.on = true; this.n = 0; this.t = rr(rand, 0.25, 0.6) * gap[0] * slow; return false; }
        this.t -= dt * Math.min(1, w);
        if (this.t > 0) return false;
        this.n++;
        this.t = rr(rand, gap[0], gap[1]) * slow * (1 + Math.min(this.tire, this.n * 0.08));
        return true;
    }
}

interface Beds { surf: SoundLoop; water: SoundLoop; wind: SoundLoop | null }
/** the levels and filter settings last sent to the beds, so unchanged ones aren't sent again */
interface Sent { surfG: number; surfF: number; waterG: number; waterF: number; windG: number; windF: number }

export class Soundscape {
    private acc = 0;
    private beds: Beds | null = null;
    private owner: TownSound | null = null;
    private sent: Sent = { surfG: -1, surfF: -1, waterG: -1, waterF: -1, windG: -1, windF: -1 };
    private swell: Swell;
    private gust: Drift;
    private burble: Drift;
    private coast: CoastNear = { d: 0, x: 0, z: 0 };
    private here: VenueAt = { venue: 'icecream', inside: false, x: 0, z: 0 };
    private venue: Venue | null = null;
    private inside = false;
    private readonly slow: number;
    private readonly ev = {
        birds: new Occasional([5, 13], 0.6), gulls: new Occasional([9, 22], 0.6), crickets: new Occasional([2.5, 7], 0.6),
        buoy: new Occasional([22, 45], 0.5), plink: new Occasional([0.7, 2.2], 0.5), lava: new Occasional([0.9, 2.6], 0.8),
        radio: new Occasional([14, 30], 1), venue: new Occasional([4, 10], 1.5),
    };

    constructor(private sound: () => TownSound | null, private opts: { lowEnd?: boolean; rand?: Rand } = {}) {
        const rand = this.rand;
        this.swell = new Swell(rand);
        this.gust = new Drift(rand, 0.25, 1, [2, 6], 0.5);
        this.burble = new Drift(rand, 0.8, 1.25, [0.3, 0.9], 3);
        this.slow = opts.lowEnd ? 1.5 : 1;
    }

    private get rand(): Rand { return this.opts.rand ?? Math.random; }

    /** the ambience level right now: the player's setting times `hush` */
    level(hush: number): number {
        const a = this.sound()?.ambienceVolume;
        return clamp01(typeof a === 'number' && Number.isFinite(a) ? a : DEFAULT_AMBIENCE) * clamp01(hush);
    }

    /** whether the beds are playing (for tests and the dev console) */
    get playing(): boolean { return !!this.beds; }

    /**
     * Every drawn frame: `hush` turns the whole environment down (behind the title menu, while a minigame holds you).
     */
    frame(dt: number, ear: Ear, hush: number): void {
        this.acc += dt;
        if (this.acc < TICK) return;
        const step = Math.min(this.acc, 0.5);
        this.acc = 0;
        const s = this.sound(), lvl = this.level(hush);
        if (!s || !s.ready || lvl < 0.005) { this.stopBeds(); return; }
        const rand = this.rand;
        const c = coastNear(ear.x, ear.z, this.coast);
        const v = venueAt(ear.x, ear.y, ear.z, this.here);
        const venue = v?.venue ?? null, inside = !!v?.inside;
        if (venue !== this.venue || inside !== this.inside) { this.venue = venue; this.inside = inside; this.ev.venue.reset(); }
        // the ground's sounds fade as you climb (the plane, a roof), and are muffled through a shop's walls
        const alt = clamp01(1 - (ear.y - 25) / 90), muffle = inside ? 0.3 : 1;
        const day = clamp01(ear.dayK), night = 1 - day;

        // ---------- the beds ----------
        const beds = this.ensureBeds(s);
        const crest = this.swell.step(step), sw = this.swell.level;
        const shore = nearness(c.d, 150, 20);
        // the shop row and the casino stand between the promenade and the sea: in front of them (or inside) the
        // waves are blocked, and they come back as you walk round the row's end or out onto the shore behind it
        const open = 1 - seaShelter(ear.x, ear.y, ear.z, c);
        if (beds) {
            // (the surf was the loudest thing in town, a steady -35 dB A-weighted on the shore: it now sits under the
            // birds and gulls rather than over everything, about -45 at the default volume)
            this.send(beds.surf, 'surfG', SURF * shore ** 1.5 * (0.35 + 0.65 * sw) * alt * muffle * open * lvl);
            this.send(beds.surf, 'surfF', inside ? 320 : 380 + 1000 * sw * (0.4 + 0.6 * shore));
            const fk = nearness(Math.hypot(ear.x - PLAZA.x, ear.z - PLAZA.z), 70, 10) ** 2 * 0.05;
            const wk = nearness(Math.hypot(ear.x - WATERFALL.x, ear.z - WATERFALL.z), 90, 12) ** 2 * 0.08;
            const b = this.burble.step(step);
            this.send(beds.water, 'waterG', Math.max(fk, wk) * alt * (inside ? 0.2 : 1) * lvl);
            this.send(beds.water, 'waterF', (fk + wk > 1e-6 ? (fk * 2000 + wk * 900) / (fk + wk) : 1500) * b);
            if (beds.wind) {
                const g = this.gust.step(step);
                const airfield = ear.x > 160 && ear.z > -36 && ear.z < 282 ? 0.35 : 0;
                const exposure = inside ? 0 : Math.max(1 - nearness(ear.y, 45, 8), nearness(c.d, 60, 10) * 0.4, airfield);
                this.send(beds.wind, 'windG', WIND * exposure * g * (0.7 + 0.3 * day) * lvl);
                this.send(beds.wind, 'windF', 280 + 520 * g);
            }
        }

        // ---------- now and then ----------
        const ev = this.ev, slow = this.slow;
        const pan = (x: number, z: number, spread = 0): number => this.panTo(ear, x, z) + (spread ? (rand() - 0.5) * spread : 0);
        const leafy = leafiness(ear.x, ear.z), ground = ear.y < 10 ? 1 : 0;
        if (crest && !inside && c.d < 50) play(s, foamFizz(rand), lvl * nearness(c.d, 50, 10) * alt, pan(c.x, c.z));
        if (ev.birds.due(step, day ** 1.5 * leafy * alt * (inside ? 0.15 : 1) * (1 + ear.dawn), rand, slow)) {
            const song = birdsong(rand, ev.birds.last >= 0 ? BIRD_KINDS[ev.birds.last] : undefined);
            ev.birds.last = BIRD_KINDS.indexOf(song.kind);
            play(s, song.hits, lvl * rr(rand, 0.45, 1) * (inside ? 0.3 : 1), rr(rand, -0.85, 0.85));
        }
        if (ev.gulls.due(step, day * nearness(c.d, 130, 25) * (inside ? 0.2 : 1), rand, slow)) play(s, gullCall(rand), lvl * (0.5 + 0.5 * shore) * muffle, pan(c.x, c.z, 0.6));
        if (ev.crickets.due(step, night ** 1.5 * leafy * ground * (inside ? 0 : 1), rand, slow)) play(s, cricket(rand), lvl * rr(rand, 0.4, 1), rr(rand, -0.8, 0.8));
        if (ev.buoy.due(step, night * nearness(c.d, 170, 40), rand, slow)) play(s, buoyBell(rand), lvl * (0.4 + 0.6 * shore) * muffle, pan(c.x, c.z));
        if (!this.opts.lowEnd) {
            const fd = Math.hypot(ear.x - PLAZA.x, ear.z - PLAZA.z), w = nearness(fd, 24, 8) * alt;
            if (ev.plink.due(step, w, rand, slow)) play(s, plink(rand), lvl * w, pan(PLAZA.x, PLAZA.z, 0.5));
        }
        const ld = lavaDist(ear.x, ear.z), lw = nearness(ld, 50, 4) * alt;
        if (ev.lava.due(step, lw, rand, slow)) play(s, lavaBlub(rand), lvl * lw, pan(-154, Math.max(88, Math.min(228, ear.z)), 0.8));
        const tw = nearness(Math.hypot(ear.x - TOWER.x, ear.z - TOWER.z), 35, 8);
        if (ev.radio.due(step, tw, rand, slow)) play(s, towerRadio(rand), lvl * tw, pan(TOWER.x, TOWER.z));
        if (v && ev.venue.due(step, inside ? 1 : 0.6, rand, slow * (inside ? 1 : 1.5), VENUE_GAP[v.venue])) {
            const out = venueSound(v.venue, rand, ev.venue.last);
            ev.venue.last = out.variant;
            const near = inside ? 1 : 0.35 * nearness(Math.hypot(ear.x - v.x, ear.z - v.z), FRONT_R, 3);
            play(s, out.hits, lvl * near, inside ? rr(rand, -0.5, 0.5) : pan(v.x, v.z));
        }
    }

    /** leaving the town (or nothing to play): fade the beds out */
    stop(): void { this.stopBeds(); this.acc = 0; this.venue = null; for (const e of Object.values(this.ev)) e.reset(); }

    /** pan for a sound at (x, z): how far it is to the camera's right, at most three quarters to one side */
    private panTo(ear: Ear, x: number, z: number): number {
        const dx = x - ear.x, dz = z - ear.z, d = Math.hypot(dx, dz);
        if (d < 1) return 0;
        return Math.max(-0.75, Math.min(0.75, (dx * ear.rx + dz * ear.rz) / d * 0.75));
    }

    private ensureBeds(s: TownSound): Beds | null {
        if (this.beds && this.owner === s) return this.beds;
        this.stopBeds();
        const surf = s.loop({ type: 'noise', filter: { type: 'lowpass', freq: 500, q: 0.7 }, gain: 0 });
        const water = s.loop({ type: 'noise', filter: { type: 'bandpass', freq: 1500, q: 0.8 }, gain: 0 });
        const wind = this.opts.lowEnd ? null : s.loop({ type: 'noise', filter: { type: 'bandpass', freq: 500, q: 0.9 }, gain: 0 });
        if (!surf || !water) { surf?.stop(); water?.stop(); wind?.stop(); return null; }
        this.beds = { surf, water, wind }; this.owner = s;
        return this.beds;
    }

    private stopBeds(): void {
        if (!this.beds) return;
        this.beds.surf.stop(); this.beds.water.stop(); this.beds.wind?.stop();
        this.beds = null; this.owner = null;
        this.sent = { surfG: -1, surfF: -1, waterG: -1, waterF: -1, windG: -1, windF: -1 };
    }

    /** send a bed a new level or filter setting, unless it's within a couple of percent of the last one */
    private send(loop: SoundLoop, key: keyof Sent, v: number): void {
        const prev = this.sent[key], gain = key.endsWith('G');
        if (prev >= 0 && Math.abs(v - prev) <= (gain ? Math.max(0.0004, prev * 0.02) : prev * 0.02)) return;
        this.sent[key] = v;
        if (gain) loop.set({ gain: v }); else loop.set({ filterFreq: v });
    }
}

const BIRD_KINDS: readonly BirdKind[] = ['warble', 'whistle', 'trill'];

/** play your feet's layers: dry on the soft grounds, one of each kind at a time (a doubled step event plays once) */
function feet(s: TownSound, ls: readonly Layer[], g: Surface, kind: string, pan?: number): void {
    if (ls.length) s.layers(ls, { pan, dry: DRY[g], key: `feet:${kind}`, window: kind === 'step' ? 0.05 : 0.08 });
}

/**
 * The town's audio in one place: the soundscape, your footsteps and landings by surface, the push-off of a jump, and
 * the sound of using things. town.ts calls these from the character's hooks and its own frame.
 */
export class TownAudio {
    readonly scape: Soundscape;
    private foot = 0;
    private readonly rand: Rand;

    constructor(private sound: () => TownSound | null, opts: { lowEnd?: boolean; rand?: Rand } = {}) {
        this.rand = opts.rand ?? Math.random;
        this.scape = new Soundscape(sound, { lowEnd: opts.lowEnd, rand: this.rand });
    }

    /** a footstep at your feet (x, y, z), brisker when you sprint; left and right feet sit a touch apart */
    step(x: number, y: number, z: number, run: boolean): void {
        const s = this.sound(); if (!s) return;
        this.foot ^= 1;
        const g = surfaceAt(x, y, z);
        feet(s, footstep(g, this.rand, this.foot, run), g, 'step', this.foot ? 0.08 : -0.08);
    }

    /** you hit the ground at `speed` (studs a second down) */
    land(x: number, y: number, z: number, speed: number): void {
        const s = this.sound(); if (!s) return;
        const g = surfaceAt(x, y, z);
        feet(s, landing(g, this.rand, impactOf(speed)), g, 'land');
    }

    /** the ground's part of a jump (sand spraying, a splash, a scuff), on top of the jump sound itself */
    push(x: number, y: number, z: number): void {
        const s = this.sound(); if (!s) return;
        const g = surfaceAt(x, y, z);
        feet(s, pushOff(g, this.rand), g, 'push');
    }

    /**
     * The whole jump, ground and body: the push-off from what you're standing on (none in mid-air) and a soft rush
     * of air. For town.ts to call instead of the scene's own jump cue, which is a hollow plank whatever the ground.
     */
    jump(x: number, y: number, z: number, grounded = true): void {
        const s = this.sound(); if (!s) return;
        const g = surfaceAt(x, y, z);
        feet(s, grounded ? [...pushOff(g, this.rand), ...jumpAir(this.rand)] : jumpAir(this.rand), g, 'jump');
    }

    /** used something with this prompt */
    use(text: string, obj: string): void {
        const s = this.sound(); if (!s) return;
        const r = useSound(text, obj, this.rand);
        if (r === 'click') s.click();
        else if (r !== 'quiet') play(s, r);
    }

    frame(dt: number, ear: Ear, hush: number): void { this.scape.frame(dt, ear, hush); }
    stop(): void { this.scape.stop(); }
}
