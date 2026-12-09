// The sky dome: a gradient (top and bottom colour), stars, a sun and a moon disc. It follows the camera.

import * as THREE from 'three';

const SKY_VS = 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const SKY_FS = 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y * 1.5 + 0.12, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h, 0.75)), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}';

export class Sky {
    readonly mesh: THREE.Mesh;
    readonly top: THREE.Color;
    readonly bottom: THREE.Color;
    /** toward the sun (DayNight sets it), and the colour of the glow round it (black: none) */
    readonly sunDir: THREE.Vector3;
    readonly glow: THREE.Color;
    readonly stars: THREE.Points;
    readonly sun: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
    readonly moon: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
    private starMat: THREE.PointsMaterial;

    constructor(parent: THREE.Object3D, radius = 1500) {
        const uniforms = { top: { value: new THREE.Color('#4a9fe6') }, bottom: { value: new THREE.Color('#cfeeff') }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, glow: { value: new THREE.Color('#000000') } };
        this.top = uniforms.top.value; this.bottom = uniforms.bottom.value; this.sunDir = uniforms.sunDir.value; this.glow = uniforms.glow.value;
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
 */
export function skyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
    const scene = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        uniforms: { top: { value: new THREE.Color('#3f8fe0') }, hor: { value: new THREE.Color('#eaf5ff') }, gnd: { value: new THREE.Color('#6d8a58') } },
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
