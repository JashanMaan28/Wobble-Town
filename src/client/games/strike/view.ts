// How other fighters look: their avatar holding their gun (the right arm aims where they aim, the left supports
// it), a red outline on enemies and no name tag (teammates keep theirs), falling apart when they die. Watchers
// see everyone with a team-coloured outline and name tag. Uses the engine's Character only for drawing: the
// match moves the fighter, this copies where it is.

import * as THREE from 'three';
import type { AvatarConfig, AvatarMesh } from '../../engine/avatar';
import { Character } from '../../engine/character';
import { World } from '../../engine/world';
import type { Fighter } from './model';
import { curWid } from './rules';
import { WEAPONS } from './weapons';

const hdr = (hex: string, k: number): THREE.Color => new THREE.Color(hex).multiplyScalar(k);
const NO_WORLD = new World();

/** the gun in a fighter's hand */
function gunMesh(wid: string): { g: THREE.Group; mats: THREE.Material[]; geos: THREE.BufferGeometry[] } {
    const g = new THREE.Group(), w = WEAPONS[wid] ?? WEAPONS.pip!, geos: THREE.BufferGeometry[] = [];
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2c33', roughness: 0.5, metalness: 0.4 }), gl = new THREE.MeshStandardMaterial({ color: w.color, roughness: 0.45, metalness: 0.2 });
    const len = ({ side: 0.9, smg: 1.5, shot: 1.9, rifle: 2.2, snip: 2.8, heavy: 2.3, melee: 1.1 } as Record<string, number>)[w.cls] || 1.5;
    const mats: THREE.Material[] = [dark, gl];
    if (w.melee) {
        const bm = new THREE.MeshStandardMaterial({ color: '#d9e4ee', metalness: 0.9, roughness: 0.2 }); mats.push(bm);
        const geo = new THREE.BoxGeometry(0.12, len, 0.3); geos.push(geo);
        const b = new THREE.Mesh(geo, bm); b.position.y = -2 - len / 2; g.add(b);
    } else {
        const g1 = new THREE.BoxGeometry(w.cls === 'heavy' ? 0.5 : 0.34, len, 0.42), g2 = new THREE.BoxGeometry(0.36, len * 0.5, 0.1); geos.push(g1, g2);
        const b = new THREE.Mesh(g1, dark); b.position.set(0, -1.9 - len / 2 + 0.4, 0.15); b.castShadow = true; g.add(b);
        const s = new THREE.Mesh(g2, gl); s.position.set(0, -1.9 - len / 2 + 0.6, 0.38); g.add(s);
    }
    return { g, mats, geos };
}

/** cartoon outline: a slightly bigger back-faced copy of every body part (the old bOutline) */
function outline(av: AvatarMesh, m: THREE.Material): void {
    const sz = new THREE.Vector3(), c = new THREE.Vector3(), T = 0.17;
    for (const p of av.parts) {
        const ms = Array.isArray(p.material) ? p.material : [p.material];
        if (!p.geometry || ms.some((x) => x.transparent)) continue;
        const geo = p.geometry; if (!geo.boundingBox) geo.computeBoundingBox(); geo.boundingBox!.getSize(sz); geo.boundingBox!.getCenter(c);
        const o = new THREE.Mesh(geo, m), k = (v: number, s: number) => 1 + 2 * T / Math.max(0.05, v * Math.abs(s));
        o.scale.set(k(sz.x, p.scale.x), k(sz.y, p.scale.y), k(sz.z, p.scale.z));
        o.position.set(c.x * (1 - o.scale.x), c.y * (1 - o.scale.y), c.z * (1 - o.scale.z));
        o.userData.outline = true;
        p.add(o);
    }
}

export class FighterView {
    readonly ch: Character;
    private gun: ReturnType<typeof gunMesh> | null = null;
    private gunWid = '';
    private gunAv: AvatarMesh | null = null;
    private olM: THREE.MeshBasicMaterial | null;
    private olAv: AvatarMesh | null = null;
    private wasDead = false;
    /** hidden by the camera (you, or who a watcher sees through the eyes of) */
    hide = false;

    constructor(readonly f: Fighter, cfg: AvatarConfig, parent: THREE.Object3D, o: { outline: string | null; tag: string | null; tagColor?: string }) {
        this.ch = new Character({ parent, world: NO_WORLD, avatar: cfg, name: o.tag ?? '', tagColor: o.tagColor ?? '#ffffff' });
        this.olM = o.outline ? new THREE.MeshBasicMaterial({ color: hdr(o.outline, 1.4), side: THREE.BackSide }) : null;
        this.copy(); this.ch.snap();
    }

    private copy(): void {
        const f = this.f, b = this.ch.body;
        b.x = f.pos.x; b.y = f.pos.y; b.z = f.pos.z; b.vx = f.vel.x; b.vy = f.vel.y; b.vz = f.vel.z;
        b.grounded = f.body.grounded || (!f.local && f.vel.y === 0);
        this.ch.yaw = f.yaw;
    }

    /** at the start of every fixed step (so drawing can go between steps) */
    beginStep(): void { this.ch.beginStep(); }
    /** at the end of every fixed step */
    endStep(): void {
        const f = this.f;
        this.copy();
        // the respawn after a round, or a long jump (a teleport): don't slide there
        const ch = this.ch;
        if (Math.hypot(ch.prevX - ch.body.x, ch.prevZ - ch.body.z) > 12) ch.snap();
        if (f.dead && !this.wasDead) { this.wasDead = true; ch.die(); }
        else if (!f.dead && this.wasDead) { this.wasDead = false; ch.respawn(); this.copy(); ch.snap(); }
    }

    draw(dt: number, time: number, alpha: number): void {
        const f = this.f, ch = this.ch;
        if (f.dead) { ch.stepDead(dt, false); return; }
        if (f.gone) { ch.hidden = true; ch.render(alpha); return; }
        ch.hidden = this.hide;
        ch.animate(dt, time, alpha);
        const av = ch.av;
        // the respawn rebuilt the avatar: put the gun and the outline back on
        if (this.olM && this.olAv !== av) { outline(av, this.olM); this.olAv = av; }
        const wid = curWid(f);
        if (this.gunWid !== wid || this.gunAv !== av) {
            this.dropGun();
            this.gun = gunMesh(wid); this.gunWid = wid; this.gunAv = av; av.armR.add(this.gun.g);
        }
        // the gun-holding pose: the right arm aims, the left supports it
        const pch = -f.elev, sw = f.ws.swingT;
        if (sw > 0) { av.armR.rotation.x = -2.8 + (1 - sw / 0.35) * 2.4; av.armR.rotation.z = 0; }
        else { av.armR.rotation.x = -1.57 + pch; av.armR.rotation.z = 0; }
        av.armL.rotation.x = -1.45 + pch; av.armL.rotation.z = -0.55;
    }

    /** where the eyes are drawn (the watcher's first-person camera) */
    eye(out: THREE.Vector3): THREE.Vector3 { return out.copy(this.ch.av.root.position).add(new THREE.Vector3(0, this.f.crouch ? 3.4 : 4.6, 0)); }

    setTag(name: string, color: string): void { this.ch.setTag(name, color); }

    private dropGun(): void {
        if (!this.gun) return;
        this.gun.g.removeFromParent();
        for (const m of this.gun.mats) m.dispose();
        for (const g of this.gun.geos) g.dispose();
        this.gun = null;
    }

    dispose(): void { this.dropGun(); this.ch.dispose(); this.olM?.dispose(); }
}
