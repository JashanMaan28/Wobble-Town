// The part of Wobble TV that draws, fetched the first time you come near it: the screen and the broadcast graphics
// over it, switching channels (with a burst of static and a click), the up-close view, and switching everything off
// when nobody has watched for a while. The channels themselves are their own chunks, fetched when first shown.
//
// Cost: the town calls frame() only while the screen is near and on screen. The picture is redrawn at the tier's
// rate (15 to 30 a second), the graphics 6 to 10 times a second, both into small textures sized by the quality tier
// (bigger up close). Nothing here allocates per frame.

import * as THREE from 'three';
import type { QualityTier } from '../../state/settings';
import { CHANNELS, TV, type ChannelId } from './logic';
import { Every, screenSpec, type ScreenSpec } from './schedule';
import { OH, OW, type ChannelEnv, type Kit, type MakeChannel, type TvChannel } from './channel';
import { icon, kitColor, loadDisplayFont, measure, panel, readKit, shout, text } from './paint';
import ballIcon from '@phosphor-icons/core/fill/soccer-ball-fill.svg?raw';
import gloveIcon from '@phosphor-icons/core/fill/boxing-glove-fill.svg?raw';
import flagIcon from '@phosphor-icons/core/fill/flag-checkered-fill.svg?raw';
import liveIcon from '@phosphor-icons/core/fill/broadcast-fill.svg?raw';

/** each channel's sticker on its name pill */
const CH_ICON: Record<ChannelId, string> = { soccer: ballIcon, brawl: gloveIcon, kart: flagIcon, live: liveIcon };
import { Zoom } from './zoom';
import type { WobbleTv } from './index';

const LOAD: Record<ChannelId, () => Promise<{ make: MakeChannel }>> = {
    soccer: () => import('./soccer'),
    brawl: () => import('./brawl'),
    kart: () => import('./kart'),
    live: () => import('./live'),
};

/** how long the switch-over lasts: static for the first bit, the channel's name over the picture after */
const SWITCH = 1.6, STATIC = 1.25;
const OFF = new THREE.Color('#000000'), DIM = new THREE.Color('#101418'), WHITE = new THREE.Color('#ffffff');

export class TvRuntime {
    private zoom: Zoom;
    private screen: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    private over: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    private ocv = document.createElement('canvas');
    private og: CanvasRenderingContext2D;
    private otex: THREE.CanvasTexture;
    private noise = document.createElement('canvas');
    private ng: CanvasRenderingContext2D;
    private nimg: ImageData;
    private kit: Kit;
    private spec: ScreenSpec;
    private tier: QualityTier;
    private chan: TvChannel | null = null;
    /** the channel number the current channel object is for, and the one being fetched (-1 = none) */
    private chanFor = -1;
    private wantFor = -1;
    private failed = -1;
    private env: ChannelEnv;
    private drawE = new Every(1 / 24);
    private ovE = new Every(1 / 10);
    private switchT = 0;
    private t = 0;
    private asleep = true;

    constructor(private tv: WobbleTv) {
        const town = tv.town, eng = town.engine!;
        this.tier = eng.quality;
        this.spec = screenSpec(this.tier, false);
        this.kit = readKit();
        // the graphics use the kit's heavy lettering: redraw as soon as it's ready
        void loadDisplayFont().then(() => { this.kit = readKit(); this.ovE.now(); });
        this.zoom = new Zoom(tv, () => { this.ovE.now(); });
        this.env = { renderer: eng.renderer, w: this.spec.w, h: this.spec.h, samples: this.spec.samples, low: this.tier === 'low', tv, view: { zoomed: false, sel: 0 } };
        const geo = new THREE.PlaneGeometry(TV.w, TV.h);
        this.screen = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: OFF, toneMapped: false, fog: false }));
        this.screen.position.set(TV.x, TV.y, TV.z);
        this.ocv.width = this.spec.ow; this.ocv.height = this.spec.oh;
        this.og = this.ocv.getContext('2d')!;
        this.otex = new THREE.CanvasTexture(this.ocv);
        this.otex.colorSpace = THREE.SRGBColorSpace; this.otex.generateMipmaps = false; this.otex.minFilter = THREE.LinearFilter;
        this.over = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: this.otex, transparent: true, toneMapped: false, depthWrite: false, fog: false }));
        this.over.position.set(TV.x, TV.y, TV.z + 0.02);
        this.over.visible = false;
        for (const m of [this.screen, this.over]) { m.matrixAutoUpdate = false; m.updateMatrix(); town.scene.add(m); }
        this.noise.width = 128; this.noise.height = 72;
        this.ng = this.noise.getContext('2d')!;
        this.nimg = this.ng.createImageData(128, 72);
    }

    get zoomed(): boolean { return this.zoom.on; }
    openZoom(): void { this.zoom.open(); }
    closeZoom(): void { this.zoom.close(); }

    /** the channel was changed */
    switched(): void {
        const s = this.tv.town.engine?.sound;
        s?.tone(220, 0.05, 'square', 0.03); s?.noise(0.25, 0.04, 3000, 0.5);
        this.switchT = SWITCH;
        this.drawE.now(); this.ovE.now();
        this.zoom.sel = 0;
        this.zoom.ui();
        this.drop();
    }

    /** a frame while nobody's watching (the return from watching a match runs on its own) */
    idleFrame(_dt: number): void { /* nothing to do: everything is still */ }

    /** a frame while the screen is watched */
    frame(dt: number): void {
        const eng = this.tv.town.engine!, stats = this.tv.stats;
        this.asleep = false;
        this.t += dt;
        this.fit(eng.quality);
        this.env.view.zoomed = this.zoom.on; this.env.view.sel = this.zoom.sel;
        this.zoom.frame(dt);
        // the channel on: fetched the first time, then made
        const ch = this.tv.ch;
        if (this.chanFor !== ch && this.wantFor !== ch && this.failed !== ch) this.tune(ch);
        if (this.switchT > 0) this.switchT = Math.max(0, this.switchT - dt);
        const M = this.screen.material, C = this.chan;
        if (C) {
            C.step(dt);
            if (this.drawE.due(dt)) { C.draw(); stats.draws++; }
            const map = C.texture;
            if (M.map !== map) { M.map = map; M.color.copy(map ? WHITE : DIM); M.needsUpdate = true; }
        } else if (M.map || !M.color.equals(DIM)) { M.map = null; M.color.copy(DIM); M.needsUpdate = true; }
        if (this.ovE.due(dt) || this.switchT > STATIC) { this.overlay(); stats.overlays++; }
        this.over.visible = true;
    }

    /** sizes follow the quality tier, and are bigger up close */
    private fit(q: QualityTier): void {
        const sp = screenSpec(q, this.zoom.on);
        if (q === this.tier && sp.w === this.spec.w && sp.ow === this.spec.ow && sp.fps === this.spec.fps) return;
        this.tier = q; this.spec = sp;
        this.drawE.period = 1 / sp.fps; this.ovE.period = 1 / sp.ofps;
        this.env.w = sp.w; this.env.h = sp.h; this.env.samples = sp.samples; this.env.low = q === 'low';
        this.chan?.resize(sp.w, sp.h, sp.samples);
        if (this.ocv.width !== sp.ow) {
            this.ocv.width = sp.ow; this.ocv.height = sp.oh;
            // a canvas of a new size needs a new texture on the GPU
            this.otex.dispose();
        }
        this.drawE.now(); this.ovE.now();
    }

    private tune(ch: number): void {
        const id = CHANNELS[ch]!.id;
        this.wantFor = ch;
        void LOAD[id]().then(async (m) => {
            if (this.wantFor !== ch || this.tv.ch !== ch || this.asleep) return;
            const c = await m.make(this.env);
            if (this.wantFor !== ch || this.tv.ch !== ch || this.asleep) { c.dispose(); return; }
            this.drop();
            this.chan = c; this.chanFor = ch; this.wantFor = -1;
            if (!this.tv.stats.loaded.includes(id)) this.tv.stats.loaded.push(id);
            this.tv.stats.live = id;
            this.drawE.now(); this.ovE.now();
        }).catch((e: unknown) => {
            console.warn('[tv] channel', id, e);
            if (this.wantFor === ch) { this.wantFor = -1; this.failed = ch; }
        });
    }

    /** let go of the channel on now */
    private drop(): void {
        this.chan?.dispose(); this.chan = null; this.chanFor = -1; this.wantFor = -1; this.failed = -1;
        this.tv.stats.live = '';
    }

    /** nobody has watched for a while: switch off and free everything but the screen itself */
    sleep(): void {
        this.asleep = true;
        this.drop();
        const M = this.screen.material;
        M.map = null; M.color.copy(OFF); M.needsUpdate = true;
        this.over.visible = false;
        this.otex.dispose();
    }

    // ---------- the broadcast graphics on top ----------
    private overlay(): void {
        const g = this.og, k = this.kit, C = CHANNELS[this.tv.ch]!, col = kitColor(k, C.col), W = OW, H = OH;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, this.ocv.width, this.ocv.height);
        g.setTransform(this.ocv.width / OW, 0, 0, this.ocv.height / OH, 0, 0);
        if (this.switchT > STATIC) {   // static between channels
            const d = this.nimg.data;
            for (let i = 0; i < d.length; i += 4) { const v = (Math.random() * 255) | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
            this.ng.putImageData(this.nimg, 0, 0);
            g.imageSmoothingEnabled = false; g.drawImage(this.noise, 0, 0, W, H); g.imageSmoothingEnabled = true;
        }
        // the channel bug: CH n on a dark pill, the name on a glossy pill in the channel's colour with its sticker
        panel(g, k, 24, 22, 108, 50, k.plate);
        text(g, k, `CH ${this.tv.ch + 1}`, 78, 47, 28, k.white, 'center');
        const nm = C.name.toUpperCase(), nw = measure(g, k, nm, 28) + 74;
        panel(g, k, 144, 22, nw, 50, col);
        icon(g, k, CH_ICON[C.id], 144 + 30, 46, 34);
        text(g, k, nm, 144 + 52, 47, 28, k.white);
        // LIVE: a glossy berry tag with a blinking dot
        panel(g, k, W - 146, 22, 122, 50, k.berry);
        const on = Math.floor(this.t * 1.6) % 2 === 0;
        g.fillStyle = on ? k.white : k.ink; g.beginPath(); g.arc(W - 120, 47, 9, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = k.ink; g.stroke();
        text(g, k, 'LIVE', W - 102, 47, 28, k.white);
        if (this.chan) this.chan.overlay(g, k, this.t);
        else text(g, k, this.failed === this.tv.ch ? 'OFF THE AIR' : 'WARMING UP…', W / 2, H / 2, 44, k.white, 'center');
        if (this.switchT > 0) shout(g, k, `CH ${this.tv.ch + 1} · ${nm}`, W / 2, H / 2 + 130, 56, k.white);
        this.otex.needsUpdate = true;
    }

    dispose(): void {
        this.zoom.dispose();
        this.drop();
        for (const m of [this.screen, this.over]) m.removeFromParent();
        this.screen.geometry.dispose(); this.screen.material.dispose(); this.over.material.dispose();
        this.otex.dispose();
    }
}
