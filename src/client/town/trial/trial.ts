// The Festival Dash in the town: an optional footrace you start at its arch on the plaza (press E there, or tap the
// prompt). Nothing about it shows until you walk up to the arch, and nothing stops you walking past it.
//
//   start     you're put on the start line facing the course; 3, 2, 1 (you can't move yet), go
//   race      the clock runs; the gate to take next glows tangerine with its number and a beam over it, the one
//             after is a faint cream hoop, chevrons on the ground point the way; each gate shows your split
//             against your best
//   finish    cross the arch again: your time, a new best (kept in this browser), confetti; R (or the button)
//             races again at once, from wherever you are
//
// Getting into a car or a seat, a minigame taking you, resetting, being teleported or wandering off the plaza
// calls the run off. Admin powers that change how you move don't stop it, but it won't count as a best.
// No server and no Wobux: it's a thing to get good at.

import * as THREE from 'three';
import type { CameraRig } from '../../engine/camera';
import type { Character } from '../../engine/character';
import type { Engine } from '../../engine/engine';
import type { Input } from '../../engine/input';
import { activePowers, powersStore } from '../../state/powers';
import { toast } from '../../state/hud';
import type { Interactable, TownBuildContext } from '../build';
import { FESTIVAL_DASH, type Course } from './course';
import { loadBest, saveBest } from './best';
import { BEAT_S, TrialRun, endText, type BestRecord, type EndReason, type RunEvent } from './run';
import { setTrial, trialControls, trialStore, type GateMarker } from './store';
import { BADGE_FINISH_Y, TrialView, badgeY } from './view';
import { gateChime, play } from '../audio/cues';

/** what the trial needs from the town */
export interface TrialHost {
    me(): Character;
    readonly rig: CameraRig;
    readonly camera: THREE.PerspectiveCamera;
    engine(): Engine | null;
    /** put me somewhere at once (out of any car or seat) without calling the race off */
    place(x: number, y: number, z: number, yaw: number): void;
    confetti(x: number, y: number, z: number, n?: number): void;
    /** in a car or the plane, or riding along */
    inVehicle(): boolean;
    /** a minigame in the town has my movement */
    takenOver(): boolean;
    addInteractable(i: Interactable): () => void;
}

/** the keys while a race is on or its result is up */
export const TRIAL_KEYS = { trialRetry: ['KeyR'], trialQuit: ['KeyX'] } as const;

/** the start card shows this close to the arch */
const NEAR_R = 14;
/** a finished run's card goes away after this long, or once you're this far from the arch */
const RESULT_S = 20, RESULT_R = 45;
/** a split stays up this long */
const SPLIT_S = 1.8;

export class FestivalTrial {
    readonly course: Course = FESTIVAL_DASH;
    readonly run = new TrialRun(this.course);
    readonly view = new TrialView(this.course);
    best: BestRecord | null;
    private offKeys: (() => void) | null = null;
    private sinceFinish = 0;
    private splitT = 0;
    private splitId = 0;
    private proj = new THREE.Vector3();
    private built = false;

    constructor(private host: TrialHost) {
        this.best = loadBest(this.course);
    }

    /** the arch, its prompt and the hidden guidance (a town builder) */
    buildTown(c: TownBuildContext): void {
        this.view.build(c);
        const g = this.course.gates[0]!;
        c.addInteractable({ x: g.x, y: 0, z: g.z, r: 7.5, h: 4.5, text: 'Race', obj: this.course.name, act: () => this.begin(), enabled: () => this.run.phase === 'idle' });
        trialControls.retry = () => this.begin();
        trialControls.quit = () => this.quit();
        setTrial({ name: this.course.name, best: this.best?.time ?? null, total: this.course.gates.length, phase: 'idle', result: null, marker: null });
        this.built = true;
    }

    /** start (or start over) from the start line */
    begin(): void {
        if (!this.built || this.host.takenOver() || this.host.me().dead) return;
        const s = this.course.start;
        this.host.place(s.x, 0.5, s.z, s.yaw);
        this.run.start(this.best);
        this.sinceFinish = 0;
        this.bindKeys();
        this.view.show(this.run.target, this.deckOf(this.run.next), 0);
        setTrial({ phase: 'countdown', count: 3, t: 0, passed: 0, label: this.course.gates[1]!.label, split: null, result: null, assisted: false });
        this.host.engine()?.sound.tone(523, 0.14, 'triangle', 0.07);
    }

    /** the Quit button or key: call a run off, or put a result away */
    quit(): void {
        if (this.run.active) this.cancel('quit');
        else if (this.run.phase === 'finished') { this.run.clear(); this.toIdle(); }
    }

    /** call off a run that's going (the town calls this when something takes you away from it) */
    cancel(reason: EndReason): void {
        const ev = this.run.abort(reason);
        if (!ev) return;
        toast(endText(reason), 2200);
        this.toIdle();
    }

    /** the town is leaving (a minigame scene took over): stop, give the keys back */
    release(): void {
        this.cancel('minigame');
        if (this.run.phase === 'finished') { this.run.clear(); this.toIdle(); }
        this.unbindKeys();
    }

    /** the countdown: you stand on the line */
    get holding(): boolean { return this.run.phase === 'countdown'; }

    /** a skip-chain hop took off (tier 1..3) */
    hop(tier: number): void { this.run.hop(tier); }

    /** an admin threw you, or a power is on: this run won't be a best */
    assist(): void { if (this.run.active && !this.run.assisted) { this.run.assist(); setTrial({ assisted: true }); } }

    /** the R and X keys, while they're bound */
    input(input: Input): void {
        if (!this.offKeys) return;
        if (input.pressed('trialRetry')) this.begin();
        else if (input.pressed('trialQuit')) this.quit();
    }

    /** each fixed step, after you've moved: (ax, az) is where you were before the step */
    fixed(dt: number, ax: number, az: number): void {
        const run = this.run;
        if (!run.active) return;
        const me = this.host.me();
        if (this.host.takenOver()) return this.cancel('minigame');
        if (me.dead) return this.cancel('reset');
        if (this.host.inVehicle()) return this.cancel('vehicle');
        if (me.seat) return this.cancel('seat');
        if (assisted()) this.assist();
        const events = run.step(dt, { ax, az, bx: me.x, bz: me.z, y: me.y });
        for (const e of events) this.onEvent(e);
    }

    private onEvent(e: RunEvent): void {
        const snd = this.host.engine()?.sound, run = this.run, gates = this.course.gates;
        switch (e.kind) {
            case 'beat':
                snd?.tone(523, 0.14, 'triangle', 0.07);
                break;
            case 'go':
                snd?.tone(784, 0.32, 'triangle', 0.08, 1046);
                setTrial({ phase: 'running' });
                break;
            case 'gate': {
                const g = gates[e.index % gates.length]!;
                const ahead = e.delta !== null && e.delta < 0;
                if (run.phase !== 'finished') {
                    // each gate a step higher than the last, so the run climbs (bright ahead of your best, softer behind)
                    if (snd) play(snd, [gateChime(e.index, gates.length, ahead)]);
                    this.host.confetti(g.x, 3, g.z, 14);
                    this.view.show(run.target, this.deckOf(run.next), e.index % gates.length);
                    setTrial({ passed: e.index, label: gates[run.target]!.label });
                }
                this.splitT = SPLIT_S;
                setTrial({ split: { id: ++this.splitId, index: e.index, delta: e.delta } });
                break;
            }
            case 'finish': {
                const r = e.result, g = gates[0]!;
                if (r.newBest) {
                    this.best = { time: r.time, splits: r.splits.slice(), at: Date.now() };
                    saveBest(this.course, this.best);
                }
                snd?.win();
                if (r.newBest && r.prev !== null) snd?.tone(1046, 0.2, 'triangle', 0.06, 1568, 0.35);
                this.host.confetti(g.x, 4, g.z, 90);
                this.view.show(null, null, null);
                this.sinceFinish = 0;
                setTrial({ phase: 'finished', t: r.time, passed: gates.length, result: r, best: this.best?.time ?? null, marker: null });
                break;
            }
            case 'abort':
                toast(endText(e.reason), 2200);
                this.toIdle();
                break;
        }
    }

    /** each drawn frame: the guidance moves, the HUD follows */
    frame(dt: number): void {
        if (!this.built) return;
        this.view.frame(dt);
        const run = this.run, me = this.host.me(), g0 = this.course.gates[0]!;
        if (this.splitT > 0) { this.splitT -= dt; if (this.splitT <= 0) setTrial({ split: null }); }
        if (run.phase === 'countdown') {
            setTrial({ count: Math.max(1, Math.ceil(run.cd / BEAT_S - 1e-6)), marker: this.marker() });
        } else if (run.phase === 'running') {
            setTrial({ t: Math.floor(run.t * 100) / 100, marker: this.marker() });
        } else if (run.phase === 'finished') {
            this.sinceFinish += dt;
            const far = Math.hypot(me.x - g0.x, me.z - g0.z) > RESULT_R;
            if (this.sinceFinish > RESULT_S || far) { run.clear(); this.toIdle(); }
        } else {
            const near = !me.dead && !this.host.inVehicle() && !this.host.takenOver() && Math.hypot(me.x - g0.x, me.z - g0.z) < NEAR_R;
            const phase = near ? 'near' : 'idle';
            if (trialStore.getState().phase !== phase) setTrial({ phase });
        }
    }

    /** where the next gate is on the screen, for the HUD's marker or edge arrow */
    private marker(): GateMarker | null {
        const eng = this.host.engine();
        if (!eng) return null;
        const i = this.run.target, g = this.course.gates[i]!, me = this.host.me();
        // on screen the marker sits just above the gate's own number badge (view.ts): the chip only adds the distance
        const p = this.proj.set(g.x, i === 0 ? BADGE_FINISH_Y + 1.6 : badgeY(g) + 1.4, g.z).project(this.host.camera);
        const W = eng.width, H = eng.height;
        const behind = p.z > 1;
        let nx = p.x, ny = p.y;
        if (behind) { nx = -nx; ny = -ny; }
        const on = !behind && Math.abs(nx) < 0.9 && Math.abs(ny) < 0.85;
        let x: number, y: number;
        if (on) { x = (nx + 1) / 2 * W; y = (1 - ny) / 2 * H; }
        else {
            // push the point out to the edge of a box inside the screen, along the line from the middle
            const mx = W / 2 - 64, my = H / 2 - 84;
            let dx = nx * W / 2, dy = -ny * H / 2;
            if (behind && Math.hypot(dx, dy) < 1) dy = 1;
            const k = Math.min(mx / Math.max(1e-6, Math.abs(dx)), my / Math.max(1e-6, Math.abs(dy)));
            dx *= k; dy *= k;
            x = W / 2 + dx; y = H / 2 + dy;
        }
        const ang = Math.atan2(x - W / 2, -(y - H / 2));
        return { x: Math.round(x), y: Math.round(y), on, ang: Math.round(ang * 20) / 20, dist: Math.round(Math.hypot(me.x - g.x, me.z - g.z)), finish: i === 0, n: i === 0 ? 0 : i };
    }

    /** the gate after `next` (null when the next one is the finish) */
    private deckOf(next: number): number | null {
        const n = this.course.gates.length;
        return next + 1 <= n ? (next + 1) % n : null;
    }

    private toIdle(): void {
        this.view.show(null, null, null);
        this.unbindKeys();
        setTrial({ phase: 'idle', marker: null, split: null, assisted: false, result: null, best: this.best?.time ?? null });
        this.splitT = 0;
    }

    private bindKeys(): void {
        if (this.offKeys) return;
        const inp = this.host.engine()?.input;
        if (inp) this.offKeys = inp.pushBindings({ trialRetry: [...TRIAL_KEYS.trialRetry], trialQuit: [...TRIAL_KEYS.trialQuit] });
    }

    private unbindKeys(): void { this.offKeys?.(); this.offKeys = null; }

    dispose(): void {
        this.run.abort('quit');
        this.unbindKeys();
        trialControls.retry = () => {};
        trialControls.quit = () => {};
        setTrial({ phase: 'idle', marker: null, split: null, result: null });
    }
}

/** any admin power or world event that changes how you move */
function assisted(): boolean {
    const P = activePowers(), ev = powersStore.getState().event;
    return P.fly || P.noclip || P.airJump || P.stamina || P.speed !== 1 || P.jump !== 1 || P.grav !== 1 || ev.speed !== 1 || ev.jump !== 1 || ev.grav !== 1;
}
