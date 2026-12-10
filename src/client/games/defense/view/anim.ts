// Unit animation: clips made in Blender (art/blender/units/rig.py) played on a unit's characters ("actors").
//
// A unit file's characters are rigged like Roblox R6 bodies: every part is its own node turning on its joint,
// no skinning. Its animations are named "<actor>.<clip>" (harry.idle, aj.attack). The game plays the clips
// below on whichever actor has them; an actor without a clip just skips it. Every actor loops its state
// (`idle`, `summoned` while the unit's ability is out, or `asleep` while a dozer naps) and goes back to it after a one-shot clip. In a state
// other than idle, "<state>_<clip>" plays in place of <clip> when the actor has it (aj.summoned_attack).
//
// Enemies are actors too (art/blender/enemies/): they loop `walk` (or `fly` while a boss flies) and a boss plays
// `roar` when its phase changes.

import * as THREE from 'three';

/** the one-shot clips the match plays, and when */
export type UnitClip =
    | 'place'     // the unit is put down
    | 'attack'    // every attack (never cuts into another one-shot)
    | 'summon'    // the ability goes out (then the `summoned` state)
    | 'dismiss'   // the ability ends (then `idle`)
    | 'harvest'   // the owner collects a stash
    | 'upgrade'   // every upgrade
    | 'doze'      // a dozer nods off (then the `asleep` state)
    | 'wake';     // a dozer jolts awake (then `idle`)

/** the looping states */
export type UnitState = 'idle' | 'summoned' | 'asleep';

/** an enemy's looping states, and its one-shot */
export type EnemyState = 'walk' | 'fly';
export type EnemyClip = 'roar';

/** one-shots that only play when nothing else is: a shot doesn't cut a jump short */
const MINOR = new Set<string>(['attack']);

/** a file's clips, by actor then clip name */
export type ActorClips = Map<string, Map<string, THREE.AnimationClip>>;

/**
 * Sort a file's animations by actor. Tracks that move an actor's own node are made relative to where it stands
 * in the file, since the game places the actor itself (`restOf` gives that spot for an actor).
 */
export function clipsByActor(anims: THREE.AnimationClip[], restOf: (actor: string) => THREE.Vector3 | null): ActorClips {
    const out: ActorClips = new Map();
    for (const c of anims) {
        const dot = c.name.indexOf('.');
        if (dot < 1) continue;
        const actor = c.name.slice(0, dot), name = c.name.slice(dot + 1);
        const rest = restOf(actor);
        const clip = c.clone();
        clip.name = name;
        if (rest) {
            for (const t of clip.tracks) {
                if (t.name !== `${actor}.position`) continue;
                for (let i = 0; i < t.values.length; i += 3) {
                    t.values[i]! -= rest.x; t.values[i + 1]! -= rest.y; t.values[i + 2]! -= rest.z;
                }
            }
        }
        let m = out.get(actor);
        if (!m) out.set(actor, m = new Map());
        m.set(name, clip);
    }
    return out;
}

/**
 * Put every rigged node of a loaded file in its rest pose. Its static transform can't be trusted for that
 * (Blender's exporter writes whatever pose the scene was last evaluated in), so rig.py stores each node's rest
 * location as an extra, `rest` (Blender's Z-up); the rest rotation is always none.
 */
export function restPose(scene: THREE.Object3D): void {
    scene.traverse((o) => {
        const r = o.userData.rest as unknown;
        if (!Array.isArray(r) || r.length !== 3) return;
        o.position.set(r[0] as number, r[2] as number, -(r[1] as number));
        o.quaternion.identity();
        const s = o.userData.rest_scale as unknown;
        o.scale.setScalar(typeof s === 'number' ? s : 1);   // props shown only in some clips rest at ~0
    });
}

/** one animated character: its state loops, one-shot clips play over it and fade back to it */
export class Actor {
    private readonly mixer: THREE.AnimationMixer;
    private readonly actions = new Map<string, THREE.AnimationAction>();
    private current: THREE.AnimationAction | null = null;
    /** the clip `current` plays, as the match named it (attack, not summoned_attack) */
    private currentClip = '';
    private state: UnitState | EnemyState = 'idle';
    /** a one-shot just finished: go back to the loop after this mixer update */
    private backToLoop = false;

    constructor(root: THREE.Object3D, private readonly clips: Map<string, THREE.AnimationClip>) {
        this.mixer = new THREE.AnimationMixer(root);
        this.mixer.addEventListener('finished', (e) => {
            if ((e as unknown as { action: THREE.AnimationAction }).action === this.current) this.backToLoop = true;
        });
        this.run('idle', 0);
    }

    /** true if it has the clip (or a variant of it for its state) */
    has(clip: UnitClip | UnitState | EnemyClip | EnemyState): boolean { return this.clips.has(this.variant(clip)); }

    /** play a one-shot from its start, cross-fading from what plays over `fade` seconds. A minor clip (attack)
     *  is skipped while another one-shot runs. */
    play(clip: UnitClip | EnemyClip, fade = 0.1): void {
        const name = this.variant(clip);
        if (!this.clips.has(name)) return;
        if (MINOR.has(clip) && this.oneShotRunning() && !MINOR.has(this.currentClip)) return;
        this.run(name, fade, clip);
    }

    /** loop `state` from now on (idle if it has no such clip): at once, or after the one-shot playing */
    setState(state: UnitState | EnemyState, fade = 0.3): void {
        this.state = state;
        if (!this.oneShotRunning()) this.run(this.loop(), fade);
    }

    /** the state it loops */
    get looping(): UnitState | EnemyState { return this.state; }

    private loop(): string { return this.clips.has(this.state) ? this.state : 'idle'; }

    private variant(clip: string): string {
        const v = `${this.state}_${clip}`;
        return this.state !== 'idle' && this.clips.has(v) ? v : clip;
    }

    private oneShotRunning(): boolean {
        return !!this.current && this.current.loop === THREE.LoopOnce && this.current.isRunning();
    }

    private run(name: string, fade: number, clip: string = name): void {
        const c = this.clips.get(name);
        if (!c) return;
        const looping = name === 'idle' || name === this.state;
        let a = this.actions.get(name);
        if (!a) {
            a = this.mixer.clipAction(c);
            this.actions.set(name, a);
        }
        if (looping) a.setLoop(THREE.LoopRepeat, Infinity);
        else { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        const prev = this.current;
        if (prev === a && looping && a.isRunning()) return;
        a.reset().setEffectiveWeight(1).play();
        if (prev && prev !== a) { if (fade > 0) prev.crossFadeTo(a, fade, false); else prev.stop(); }
        this.current = a;
        this.currentClip = clip;
        this.backToLoop = false;
    }

    update(dt: number): void {
        this.mixer.update(dt);
        if (this.backToLoop) this.run(this.loop(), 0.2);
    }

    /** stop and free its actions (the clips are shared and stay) */
    dispose(): void { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.mixer.getRoot()); }
}
