// Glow: draw the scene into an HDR target, keep the bright parts, blur them at 1/4 and 1/8 size, add them back,
// then tone map onto the screen. The same passes as the old game.

import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class Bloom {
    private rt: THREE.WebGLRenderTarget | null = null;
    private a!: THREE.WebGLRenderTarget; private b!: THREE.WebGLRenderTarget; private c!: THREE.WebGLRenderTarget; private d!: THREE.WebGLRenderTarget;
    private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    private scene = new THREE.Scene();
    private quad: THREE.Mesh;
    private thresh: THREE.ShaderMaterial;
    private blur: THREE.ShaderMaterial;
    private comp: THREE.ShaderMaterial;
    private w = 0; private h = 0;
    private samples = 4;
    private size = new THREE.Vector2();
    private ok: boolean | null = null;

    constructor(private renderer: THREE.WebGLRenderer) {
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
        this.quad.frustumCulled = false;
        this.scene.add(this.quad);
        const mk = (fs: string, uniforms: Record<string, THREE.IUniform>, tm = false) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: tm });
        this.thresh = mk('uniform sampler2D tex; uniform float th; varying vec2 vUv; void main(){ vec3 c = texture2D(tex, vUv).rgb; float b = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(th, th + 0.6, b), 1.0); }', { tex: { value: null }, th: { value: 0.8 } });
        this.blur = mk('uniform sampler2D tex; uniform vec2 dir; varying vec2 vUv; void main(){ vec3 s = texture2D(tex, vUv).rgb * 0.2270; s += (texture2D(tex, vUv + dir * 1.3846).rgb + texture2D(tex, vUv - dir * 1.3846).rgb) * 0.3162; s += (texture2D(tex, vUv + dir * 3.2308).rgb + texture2D(tex, vUv - dir * 3.2308).rgb) * 0.0703; gl_FragColor = vec4(s, 1.0); }', { tex: { value: null }, dir: { value: new THREE.Vector2() } });
        this.comp = mk(['uniform sampler2D tScene; uniform sampler2D tB1; uniform sampler2D tB2; uniform float strength; varying vec2 vUv;',
            'void main(){ vec3 c = texture2D(tScene, vUv).rgb + (texture2D(tB1, vUv).rgb * 0.8 + texture2D(tB2, vUv).rgb * 1.3) * strength; gl_FragColor = vec4(c, 1.0);',
            '#include <tonemapping_fragment>', '#include <colorspace_fragment>', '}'].join('\n'), { tScene: { value: null }, tB1: { value: null }, tB2: { value: null }, strength: { value: 0.5 } }, true);
    }

    /** this GPU can render to half-float targets */
    get supported(): boolean {
        if (this.ok === null) { const e = this.renderer.extensions; this.ok = e.has('EXT_color_buffer_float') || e.has('EXT_color_buffer_half_float'); }
        return this.ok;
    }

    setSamples(n: number): void {
        if (n === this.samples) return;
        this.samples = n;
        if (this.rt) { this.rt.dispose(); this.rt = null; this.w = 0; }
    }

    private setup(): void {
        if (this.rt) return;
        this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.samples });
        if (!this.a) {
            const lo = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
            this.a = lo(); this.b = lo(); this.c = lo(); this.d = lo();
        }
    }

    private pass(m: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
        this.quad.material = m;
        this.renderer.setRenderTarget(target);
        this.renderer.render(this.scene, this.cam);
    }

    render(scene: THREE.Scene, camera: THREE.Camera, strength: number, th: number): void {
        this.setup();
        const r = this.renderer, rt = this.rt!;
        r.getDrawingBufferSize(this.size);
        const w = Math.max(4, this.size.x | 0), h = Math.max(4, this.size.y | 0);
        if (w !== this.w || h !== this.h) {
            this.w = w; this.h = h; rt.setSize(w, h);
            this.a.setSize(w >> 2, h >> 2); this.b.setSize(w >> 2, h >> 2); this.c.setSize(w >> 3, h >> 3); this.d.setSize(w >> 3, h >> 3);
        }
        r.setRenderTarget(rt); r.clear(); r.render(scene, camera);
        const B = this.blur.uniforms, qw = 1 / (w >> 2), qh = 1 / (h >> 2), ew = 1 / (w >> 3), eh = 1 / (h >> 3);
        this.thresh.uniforms.tex!.value = rt.texture; this.thresh.uniforms.th!.value = th; this.pass(this.thresh, this.a);
        B.tex!.value = this.a.texture; (B.dir!.value as THREE.Vector2).set(qw, 0); this.pass(this.blur, this.b);
        B.tex!.value = this.b.texture; (B.dir!.value as THREE.Vector2).set(0, qh); this.pass(this.blur, this.a);
        B.tex!.value = this.a.texture; (B.dir!.value as THREE.Vector2).set(ew, 0); this.pass(this.blur, this.d);
        B.tex!.value = this.d.texture; (B.dir!.value as THREE.Vector2).set(0, eh); this.pass(this.blur, this.c);
        B.tex!.value = this.c.texture; (B.dir!.value as THREE.Vector2).set(ew * 2, 0); this.pass(this.blur, this.d);
        B.tex!.value = this.d.texture; (B.dir!.value as THREE.Vector2).set(0, eh * 2); this.pass(this.blur, this.c);
        const C = this.comp.uniforms;
        C.tScene!.value = rt.texture; C.tB1!.value = this.a.texture; C.tB2!.value = this.c.texture; C.strength!.value = strength;
        this.pass(this.comp, null);
    }

    dispose(): void {
        this.rt?.dispose();
        if (this.a) for (const t of [this.a, this.b, this.c, this.d]) t.dispose();
        this.quad.geometry.dispose();
        this.thresh.dispose(); this.blur.dispose(); this.comp.dispose();
    }
}
