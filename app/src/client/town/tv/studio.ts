// A little broadcast studio for the TV: its own scene, lights and camera, drawn into a small render target by the
// town's renderer (at the TV's reduced rate). Everything made for it is kept here and freed with it.

import * as THREE from 'three';
import type { ChannelEnv } from './channel';

export class Studio {
    readonly scene = new THREE.Scene();
    readonly cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 3000);
    rt: THREE.WebGLRenderTarget;
    private geos: THREE.BufferGeometry[] = [];
    private mats: THREE.Material[] = [];
    private samples: number;

    constructor(env: ChannelEnv, bg: string, fog: string, near: number, far: number) {
        this.samples = env.samples;
        this.rt = this.makeRt(env.w, env.h);
        this.scene.background = new THREE.Color(bg);
        this.scene.fog = new THREE.Fog(fog, near, far);
        this.scene.add(new THREE.HemisphereLight('#eaf4ff', '#5b6b4a', 1.3));
        const sun = new THREE.DirectionalLight('#fff3dc', 2.2); sun.position.set(120, 200, 90);
        this.scene.add(sun);
    }

    private makeRt(w: number, h: number): THREE.WebGLRenderTarget {
        const rt = new THREE.WebGLRenderTarget(w, h, { samples: this.samples, depthBuffer: true });
        rt.texture.generateMipmaps = false;
        return rt;
    }

    get texture(): THREE.Texture { return this.rt.texture; }

    /** a geometry or material that is the studio's own (freed with it) */
    geo<G extends THREE.BufferGeometry>(g: G): G { this.geos.push(g); return g; }
    mat<M extends THREE.Material>(m: M): M { this.mats.push(m); return m; }
    std(color: string, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial { return this.mat(new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o })); }

    render(r: THREE.WebGLRenderer): void {
        const prev = r.getRenderTarget();
        r.setRenderTarget(this.rt);
        r.clear();
        r.render(this.scene, this.cam);
        r.setRenderTarget(prev);
    }

    resize(w: number, h: number, samples: number): void {
        if (samples !== this.samples) { this.samples = samples; this.rt.dispose(); this.rt = this.makeRt(w, h); return; }
        if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    }

    dispose(): void {
        this.rt.dispose();
        for (const g of this.geos) g.dispose();
        for (const m of this.mats) m.dispose();
        this.geos.length = this.mats.length = 0;
        this.scene.clear();
    }
}
