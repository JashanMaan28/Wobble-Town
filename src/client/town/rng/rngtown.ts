// Wobble RNG in the town: the Lucky Shrine (shrine.ts) and everyone's auras (layer.ts). The rolling itself is the
// server's (server/rng.ts) and the screen's (state/rng.ts, ui/rng/).

import type * as THREE from 'three';
import type { Character } from '../../engine/character';
import type { Engine } from '../../engine/engine';
import type { NetClient, Off } from '../../net/types';
import type { TownBuildContext } from '../build';
import type { Remotes } from '../remotes';
import { openRng, rngHi, rngStore, rollNow, serverNow } from '../../state/rng';
import { AuraLayer, type Wearer } from './layer';
import { GROUNDS_R, SHRINE, Shrine } from './shrine';

export interface RngTownHost {
    root: THREE.Object3D;
    camera: THREE.PerspectiveCamera;
    me(): Character;
    remotes: Remotes;
    engine(): Engine | null;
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
        w.push({ id: 'me', ch: me, aura: this.myAura, shown: !me.hidden && me.av.root.visible });
        for (const r of this.host.remotes.list.values()) {
            if (r.p.aura) w.push({ id: r.id, ch: r.ch, aura: r.p.aura, shown: r.p.zone === 'town' && !r.p.hid && r.ch.av.root.visible });
        }
        this.layer.update(w, cam, px, t, dt);
        this.shrine.frame(t, dt, cam.position, px);
        // near the shrine: know its weather (and ask again when it's due to change)
        const p = me.av.root.position;
        if (this.net?.status === 'on' && Math.hypot(p.x - SHRINE.x, p.z - SHRINE.z) < GROUNDS_R + 40) {
            const b = rngStore.getState().biome, now = Date.now();
            if ((!b || serverNow() > b.until + 1500) && now - this.askedAt > 15_000) { this.askedAt = now; rngHi(); }
        }
    }

    dispose(): void { this.layer.dispose(); this.shrine.dispose(); this.offStore(); }
}
