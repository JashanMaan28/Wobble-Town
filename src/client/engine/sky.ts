// The sky dome: a gradient (top and bottom colour), stars, a sun and a moon disc. It follows the camera.
// Optional extras (all off by default, so a plain gradient sky looks exactly as it always did): a glow round the
// sun (or moon) with a warm wash along the horizon under it, and faint sunburst rays (`rays`, 0..1).

import * as THREE from 'three';

const SKY_VS = 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const SKY_FS = `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 glow; uniform float rays; varying vec3 vP;
void main(){
    float h = clamp(vP.y * 1.5 + 0.12, 0.0, 1.0);
    vec3 c = mix(bottom, top, pow(h, 0.75));
    if (glow.r + glow.g + glow.b > 0.0) {
        vec3 d = normalize(vP);
        float s = max(dot(d, sunDir), 0.0);
        // a soft halo and a tighter bright core
        float halo = pow(s, 10.0) * 0.35 + pow(s, 48.0) * 0.8;
        // a wide wash along the horizon on the sun's side, strongest when the sun is low
        vec2 az = normalize(sunDir.xz + vec2(1e-4, 0.0));
        float side = max(dot(normalize(d.xz + vec2(1e-4, 0.0)), az), 0.0);
        float wash = side * side * exp(-max(d.y, 0.0) * 5.0) * (1.0 - clamp(sunDir.y * 1.6, 0.0, 1.0)) * 0.4;
        // sunburst: soft stripes turning round the sun, fading out with distance from it
        float burst = 0.0;
        if (rays > 0.0) {
            vec3 ax = normalize(cross(sunDir, abs(sunDir.y) > 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0)));
            float ang = atan(dot(d, cross(sunDir, ax)), dot(d, ax));
            burst = smoothstep(0.35, 0.9, 0.5 + 0.5 * cos(ang * 12.0)) * smoothstep(0.2, 0.92, s) * rays * 0.18;
        }
        c += glow * (halo + wash + burst);
    }
    gl_FragColor = vec4(c, 1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;

export class Sky {
    readonly mesh: THREE.Mesh;
    readonly top: THREE.Color;
    readonly bottom: THREE.Color;
    /** toward the sun (DayNight sets it), and the colour of the glow round it (black: none) */
    readonly sunDir: THREE.Vector3;
    readonly glow: THREE.Color;
    /** sunburst rays round the sun, 0 (none) to 1; they take the glow's colour */
    private raysU: { value: number };
    readonly stars: THREE.Points;
    readonly sun: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
    readonly moon: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
    private starMat: THREE.PointsMaterial;

    constructor(parent: THREE.Object3D, radius = 1500) {
        const uniforms = { top: { value: new THREE.Color('#4a9fe6') }, bottom: { value: new THREE.Color('#cfeeff') }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, glow: { value: new THREE.Color('#000000') }, rays: { value: 0 } };
        this.top = uniforms.top.value; this.bottom = uniforms.bottom.value; this.sunDir = uniforms.sunDir.value; this.glow = uniforms.glow.value;
        this.raysU = uniforms.rays;
        this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms, vertexShader: SKY_VS, fragmentShader: SKY_FS }));
        this.mesh.renderOrder = -2;
        this.mesh.frustumCulled = false;
        parent.add(this.mesh);
        const p: number[] = [], R = radius * 0.933;
        for (let i = 0; i < 900; i++) { const a = Math.random() * Math.PI * 2, y = Math.random() * 0.95 + 0.05, r = Math.sqrt(1 - y * y); p.push(Math.cos(a) * r * R, y * R, Math.sin(a) * r * R); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        this.starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
        this.stars = new THREE.Points(g, this.starMat);
        this.stars.frustumCulled = false;
        this.mesh.add(this.stars);
        this.sun = new THREE.Mesh(new THREE.CircleGeometry(45, 32), new THREE.MeshBasicMaterial({ color: '#fff4d6', fog: false, transparent: true }));
        this.moon = new THREE.Mesh(new THREE.CircleGeometry(30, 32), new THREE.MeshBasicMaterial({ color: '#e8eefc', fog: false, transparent: true }));
        this.mesh.add(this.sun); this.mesh.add(this.moon);
    }

    set starOpacity(v: number) { this.starMat.opacity = v; this.stars.visible = v > 0.01; }
    set rays(v: number) { this.raysU.value = v; }

    /** keep it round the camera, and inside the far plane */
    follow(camera: THREE.PerspectiveCamera): void {
        this.mesh.position.copy(camera.position);
        const s = Math.min(1, camera.far * 0.9 / 1500);
        if (this.mesh.scale.x !== s) this.mesh.scale.setScalar(s);
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose();
        this.stars.geometry.dispose(); this.starMat.dispose();
        this.sun.geometry.dispose(); this.sun.material.dispose();
        this.moon.geometry.dispose(); this.moon.material.dispose();
    }
}

/**
 * Soft light from all round for shiny things to reflect (gold trim, lamp iron, the sea): a sky gradient over a green
 * ground, pre-filtered once. The scene's environmentIntensity sets how much of it shows (DayNight turns it down at night).
 * The default colours are the town's seaside look: a sea-teal sky over a warm cream horizon and a teal-green ground,
 * so shadowed sides pick up a cool teal and the sea mirrors a warm horizon.
 */
export function skyEnvironment(renderer: THREE.WebGLRenderer, colors: { top?: string; horizon?: string; ground?: string } = {}): THREE.Texture {
    const scene = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        uniforms: { top: { value: new THREE.Color(colors.top ?? '#3e9fb6') }, hor: { value: new THREE.Color(colors.horizon ?? '#f8e6c6') }, gnd: { value: new THREE.Color(colors.ground ?? '#4c6e5c') } },
        vertexShader: SKY_VS,
        fragmentShader: 'uniform vec3 top; uniform vec3 hor; uniform vec3 gnd; varying vec3 vP; void main(){ vec3 d = normalize(vP); vec3 c = d.y > 0.0 ? mix(hor, top, pow(d.y, 0.6)) : mix(hor, gnd, pow(-d.y, 0.35)); gl_FragColor = vec4(c, 1.0); }',
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat);
    scene.add(ball);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(scene, 0.04);
    pm.dispose(); ball.geometry.dispose(); mat.dispose();
    return rt.texture;
}
