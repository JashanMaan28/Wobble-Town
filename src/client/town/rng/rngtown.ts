// Wobble RNG in the town: the Lucky Shrine (shrine.ts) and everyone's auras (layer.ts). The rolling itself is the
// server's (server/rng.ts) and the screen's (state/rng.ts, ui/rng/). During a rare roll's moment you wear the aura
// from the moment it bursts (before the server's "aura" comes back), and from Mythic up the camera swings slowly
// round you, close and low, then goes back to where it was.

import type { CameraRig } from '../../engine/camera';
import type { Character } from '../../engine/character';
import type { Engine } from '../../engine/engine';
import type { NetClient, Off } from '../../net/types';
import type { TownBuildContext } from '../build';
import type { Remotes } from '../remotes';
import * as THREE from 'three';
import { AURA, ANNOUNCE_TIER, tierRank } from '../../../shared/rng/auras';
import { openRng, rngFxHeard, rngHi, rngStore, rollNow, serverNow } from '../../state/rng';
import { gameStore } from '../../state/game';
import { auraZap, remoteRollSting, startEventSfx } from '../../ui/rng/sfx';
import { auraHooks } from './fx';
import { LobbyEvents } from './events';
import { hasEvent } from './eventplan';
import { cutPlan, type CutCam, type CutPlan } from '../../state/rngcut';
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
    /** the lobby events (a black hole over the plaza for Zero Point...), and the moment whose event has gone off */
    readonly events: LobbyEvents;
    private evAt = 0;
    private offFx: () => void;
    /** how hard the camera shakes this frame (an event asks), and the offset put on it last frame */
    private shakeK = 0;

    constructor(private host: RngTownHost) {
        this.layer = new AuraLayer(host.root, Shrine.inGrounds);
        this.events = new LobbyEvents(host.root, {
            sfx: (id, w, mine) => { const s = host.engine()?.sound; return s ? startEventSfx(s, id, w, mine) : null; },
            shake: (k) => { this.shakeK = Math.max(this.shakeK, k); },
        });
        // a bolt of lightning from an aura (Thunderclap, High Voltage) crackles where it lands
        auraHooks.zap = (id, p, obj) => {
            const s = host.engine()?.sound;
            if (!s) return;
            const w = obj.localToWorld(zapV.copy(p)), cam = host.camera;
            const d = w.distanceTo(cam.position);
            const right = zapR.set(1, 0, 0).applyQuaternion(cam.quaternion);
            auraZap(s, id, { dist: d, pan: Math.max(-1, Math.min(1, w.sub(cam.position).normalize().dot(right))) });
        };
        // someone else's big roll: the sting, and if it's Legendary or rarer, the event round them
        const onFx = (m: { id: number | string; a: string }) => {
            const a = AURA.get(m.a), s = host.engine()?.sound;
            if (!a || gameStore.getState().phase !== 'town') return;
            if (s && tierRank(a.tier) >= tierRank(ANNOUNCE_TIER)) remoteRollSting(s, a.tier);
            const r = [...host.remotes.list.values()].find((x) => x.id === m.id);
            if (r && hasEvent(m.a) && r.p.zone === 'town') this.events.start(m.a, r.ch.av.root.position, false);
        };
        rngFxHeard.add(onFx);
        this.offFx = () => rngFxHeard.delete(onFx);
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
        // my own Legendary-or-rarer roll sets off its event the moment the orb bursts
        if (cut && plan && el >= plan.burst && this.evAt !== cut.t0) {
            this.evAt = cut.t0;
            if (hasEvent(cut.r.a) && gameStore.getState().phase === 'town') this.events.start(cut.r.a, me.av.root.position, true);
        }
        const detail = eng.quality === 'low' ? 0.35 : eng.quality === 'medium' ? 0.65 : 1;
        this.events.setDetail(detail);
        this.shrine.setDetail(detail);
        this.shakeK = 0;
        this.events.frame(cam, px);
        // (the rig puts the camera back where it belongs every frame, so the shake never builds up)
        if (this.shakeK > 0.01 && !this.host.busy?.()) {
            const k = this.shakeK * 0.35;
            cam.position.x += (Math.random() - 0.5) * k; cam.position.y += (Math.random() - 0.5) * k; cam.position.z += (Math.random() - 0.5) * k;
            cam.updateMatrixWorld();
        }
        this.swing(plan && el >= plan.burst - 150 && el < plan.ms ? plan.cam : null, plan ? el - plan.burst : 0, dt);
        this.shrine.frame(t, dt, cam.position, px, me.av.root.position, this.layer.view);
        // near the shrine: know its weather (and ask again when it's due to change)
        const p = me.av.root.position;
        if (this.net?.status === 'on' && Math.hypot(p.x - SHRINE.x, p.z - SHRINE.z) < GROUNDS_R + 40) {
            const b = rngStore.getState().biome, now = Date.now();
            if ((!b || serverNow() > b.until + 1500) && now - this.askedAt > 15_000) { this.askedAt = now; rngHi(); }
        }
    }

    /**
     * the camera moving in on you after a rare burst, a bigger move each tier: a push in (Rare), a sweep across
     * (Epic), down to a low hero angle looking up at you (Legendary), and from Mythic a slow swing all the way round
     */
    private swing(cam: CutCam | null, since: number, dt: number): void {
        const rig = this.host.rig;
        if (!rig) return;
        // not in first person or with shift lock (it would turn you, not the camera), nor when something else has it,
        // nor for anyone who asked for less motion
        if (cam && !rig.first && !rig.shiftLock && !this.host.busy?.() && !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
            if (!this.was) { this.was = { dist: rig.distT, pitch: rig.pitch }; this.back = null; }
            const [dist, pitch, ease] = SHOT[cam], k = 1 - Math.exp(-dt * ease), s = Math.max(0, since) / 1000;
            // the turn: a sweep starts fast and settles; the hero shot drifts; the orbit keeps going
            rig.yaw += dt * (cam === 'orbit' ? 0.42 : cam === 'sweep' ? 0.08 + 0.75 * Math.exp(-s * 0.9) : cam === 'hero' ? 0.12 : 0.03);
            rig.distT += (dist - rig.distT) * k;
            rig.pitch += (pitch - rig.pitch) * k;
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

    dispose(): void { this.layer.dispose(); this.events.dispose(); this.shrine.dispose(); this.offStore(); this.offFx(); if (auraHooks.zap) delete auraHooks.zap; }
}
const zapV = new THREE.Vector3(), zapR = new THREE.Vector3();
/** each camera move after a rare burst: how close it comes, its pitch, and how quickly it gets there */
const SHOT: Record<CutCam, readonly [dist: number, pitch: number, ease: number]> = {
    push: [10.5, 0.2, 2.6], sweep: [10, 0.14, 2.2], hero: [9.2, -0.04, 1.6], orbit: [9, 0.1, 1.8],
};
