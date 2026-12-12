// Wobble RNG in the town: the Lucky Shrine (shrine.ts) and everyone's auras (layer.ts). The rolling itself is the
// server's (server/rng.ts) and the screen's (state/rng.ts, ui/rng/). During a rare roll's moment you wear the aura
// from the moment it bursts (before the server's "aura" comes back), and from Mythic up the camera swings slowly
// round you, close and low, then goes back to where it was.

import type * as THREE from 'three';
import type { CameraRig } from '../../engine/camera';
import type { Character } from '../../engine/character';
import type { Engine } from '../../engine/engine';
import type { NetClient, Off } from '../../net/types';
import type { TownBuildContext } from '../build';
import type { Remotes } from '../remotes';
import { AURA } from '../../../shared/rng/auras';
import { openRng, rngHi, rngStore, rollNow, serverNow } from '../../state/rng';
import { cutPlan, type CutPlan } from '../../state/rngcut';
import { AuraLayer, type Wearer } from './layer';
import { GROUNDS_R, SHRINE, Shrine } from './shrine';

export interface RngTownHost {
    root: THREE.Object3D;
    camera: THREE.PerspectiveCamera;
    me(): Character;
    remotes: Remotes;
    engine(): Engine | null;
    /** the town camera, for the swing round you (left out: no swing) */
    rig?: CameraRig;
    /** a minigame or a ride has the camera */
    busy?(): boolean;
}

export class RngTown {
    readonly shrine = new Shrine();
    private layer: AuraLayer;
    private myAura = '';
    private net: NetClient | null = null;
    private built = false;
    private askedAt = 0;
    private wearers: Wearer[] = [];
    private offStore: () => void;
    /** the moment on screen now (by its start) and its plan */
    private cutAt = 0;
    private plan: CutPlan | null = null;
    /** where the camera was before the swing, and when the swing ended (to ease the tilt back) */
    private was: { dist: number; pitch: number } | null = null;
    private back: { pitch: number; left: number } | null = null;

    constructor(private host: RngTownHost) {
        this.layer = new AuraLayer(host.root, Shrine.inGrounds);
        // the crystal opens the roll bar, and rolls once it's open
        this.shrine.onOpen = (w) => (w !== 'roll' ? openRng(w) : rngStore.getState().dock ? rollNow() : openRng());
        let b = rngStore.getState().biome?.b;
        this.offStore = rngStore.subscribe((s) => {
            if (s.biome && s.biome.b !== b) { b = s.biome.b; if (this.built) this.shrine.setBiome(b); }
        });
    }

    buildTown(c: TownBuildContext): void {
        this.shrine.build(c);
        this.built = true;
        const b = rngStore.getState().biome?.b;
        if (b) this.shrine.setBiome(b);
    }

    attach(net: NetClient): Off {
        this.net = net;
        const mine = () => { this.myAura = (net.id !== null ? net.players.get(net.id)?.aura : undefined) ?? ''; };
        const offs = [
            net.on('welcome', mine),
            net.on('aura', (id, a) => { if (id === net.id) this.myAura = a; }),
            net.on('status', (s) => { if (s !== 'on') this.myAura = ''; }),
        ];
        mine();
        return () => { for (const o of offs) o(); this.net = null; };
    }

    frame(t: number, dt: number): void {
        const eng = this.host.engine();
        if (!eng || !this.built) return;
        const cam = this.host.camera, me = this.host.me();
        this.layer.setQuality(eng.quality);
        const px = AuraLayer.px(eng.renderer, cam);
        // who wears what
        const w = this.wearers;
        w.length = 0;
        const cut = rngStore.getState().cut;
        if ((cut?.t0 ?? 0) !== this.cutAt) { this.cutAt = cut?.t0 ?? 0; const a = cut && AURA.get(cut.r.a); this.plan = a ? cutPlan(a.tier) : null; }
        const el = cut ? Date.now() - cut.t0 : 0, plan = cut ? this.plan : null;
        const preview = cut && plan && el >= plan.burst - 150 ? cut.r.a : '';
        w.push({ id: 'me', ch: me, aura: preview || this.myAura, shown: !me.hidden && me.av.root.visible });
        for (const r of this.host.remotes.list.values()) {
            if (r.p.aura) w.push({ id: r.id, ch: r.ch, aura: r.p.aura, shown: r.p.zone === 'town' && !r.p.hid && r.ch.av.root.visible });
        }
        this.layer.update(w, cam, px, t, dt);
        this.swing(!!(plan?.orbit && el >= plan.burst - 150 && el < plan.ms), dt);
        this.shrine.frame(t, dt, cam.position, px, me.av.root.position);
        // near the shrine: know its weather (and ask again when it's due to change)
        const p = me.av.root.position;
        if (this.net?.status === 'on' && Math.hypot(p.x - SHRINE.x, p.z - SHRINE.z) < GROUNDS_R + 40) {
            const b = rngStore.getState().biome, now = Date.now();
            if ((!b || serverNow() > b.until + 1500) && now - this.askedAt > 15_000) { this.askedAt = now; rngHi(); }
        }
    }

    /** the slow swing round you after a Mythic-or-rarer burst */
    private swing(on: boolean, dt: number): void {
        const rig = this.host.rig;
        if (!rig) return;
        // not in first person or with shift lock (it would turn you, not the camera), nor when something else has it,
        // nor for anyone who asked for less motion
        if (on && !rig.first && !rig.shiftLock && !this.host.busy?.() && !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
            if (!this.was) { this.was = { dist: rig.distT, pitch: rig.pitch }; this.back = null; }
            const k = 1 - Math.exp(-dt * 1.8);
            rig.yaw += dt * 0.42;
            rig.distT += (9 - rig.distT) * k;
            rig.pitch += (0.1 - rig.pitch) * k;
            rig.user = 0.5;
        } else if (this.was) {
            rig.distT = this.was.dist;
            this.back = { pitch: this.was.pitch, left: 0.8 };
            this.was = null;
        }
        if (this.back) {
            rig.pitch += (this.back.pitch - rig.pitch) * (1 - Math.exp(-dt * 6));
            if ((this.back.left -= dt) <= 0) { rig.pitch = this.back.pitch; this.back = null; }
        }
    }

    dispose(): void { this.layer.dispose(); this.shrine.dispose(); this.offStore(); }
}
