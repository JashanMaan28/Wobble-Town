// How a character looks: their avatar (from the engine) moved to where the game says they are, holding what
// they hold, in their armour, swinging, drawing a bow, eating, sneaking, flashing red when hit, with a name tag
// in their team colour and a health bar. Uses the engine's Character only for drawing.

import * as THREE from 'three';
import type { AvatarConfig, AvatarMesh } from '../../engine/avatar';
import { Character } from '../../engine/character';
import { BS, TEAMS } from './constants';
import type { Ent } from './game';
import { charWorld, disposeGroup, dressArmor, itemKey, itemMesh, nameTag, type Label } from './looks';

export class EntView {
    readonly ch: Character;
    private tag: Label | null = null;
    private tagKey = '';
    private held: THREE.Group | null = null;
    private heldKey = '';
    private armor: THREE.Object3D[] = [];
    private armorKey = '';
    private av: AvatarMesh | null = null;
    private flashOn = false;
    /** hidden by the camera (me in first person) */
    hide = false;

    constructor(readonly e: Ent, cfg: AvatarConfig, parent: THREE.Object3D, private atlas: THREE.Texture, withTag: boolean) {
        this.ch = new Character({ parent, world: charWorld, avatar: cfg, name: '', ownMaterials: true });   // our own tag (team colour, health)
        if (withTag) { try { this.tag = nameTag(); } catch { this.tag = null; } }
        this.copy(); this.ch.snap();
    }

    /** the game's position into the character (block units to world units) */
    copy(): void {
        const e = this.e, b = this.ch.body;
        b.x = e.pos.x * BS; b.y = (e.pos.y - (e.sneak ? 0.12 : 0)) * BS; b.z = e.pos.z * BS;
        b.vx = e.vel.x * BS; b.vy = e.vel.y * BS; b.vz = e.vel.z * BS;
        b.grounded = e.grounded || Math.abs(e.vel.y) < 0.5;
        this.ch.yaw = e.yaw;
    }

    beginStep(): void { this.ch.beginStep(); }
    endStep(): void {
        this.copy();
        const ch = this.ch;
        if (Math.hypot(ch.prevX - ch.body.x, ch.prevY - ch.body.y, ch.prevZ - ch.body.z) > 4 * BS) ch.snap();
    }

    /** every frame: `alpha` blends local characters between steps; remote ones are already smooth */
    draw(dt: number, time: number, alpha: number): void {
        const e = this.e, ch = this.ch;
        if (!e.local) { this.copy(); ch.snap(); }
        ch.hidden = this.hide || !e.alive || e.gone;
        ch.animate(dt, time, e.local ? alpha : 1);
        const av = ch.av;
        if (av !== this.av) { this.av = av; this.heldKey = ''; this.armorKey = ''; if (this.tag) { this.tag.spr.position.y = 7.4; av.root.add(this.tag.spr); } }
        if (ch.hidden) return;
        // what's in the hand
        const hk = itemKey(e);
        if (hk !== this.heldKey) {
            this.heldKey = hk; disposeGroup(this.held, this.atlas);
            const m = itemMesh(this.atlas, e.held, e); m.scale.setScalar(BS * 0.62);
            m.position.set(0, -2.05, 0.25); m.rotation.set(Math.PI / 2 + 0.25, 0, 0);
            av.armR.add(m); this.held = m;
        }
        const ak = e.armor + ':' + e.team;
        if (ak !== this.armorKey) { this.armorKey = ak; for (const m of this.armor) disposeGroup(m); this.armor = dressArmor(av, e.armor, e.team); }
        // the pose
        const sw = e.swingT > 0 ? 1 - e.swingT / 0.25 : -1;
        if (e.drawT > 0) { av.armR.rotation.set(-1.5, 0, 0.1); av.armL.rotation.set(-1.5, 0, -0.5); }
        else if (e.eatT > 0) av.armR.rotation.set(-2.2 + Math.sin(time * 18) * 0.15, 0, 0.5);
        else if (sw >= 0) av.armR.rotation.set(-1.0 - Math.sin(sw * Math.PI) * 1.5, 0, Math.sin(sw * Math.PI) * 0.4);
        else av.armR.rotation.x = Math.min(av.armR.rotation.x, -0.35);
        av.headPivot.rotation.x = -e.pitch * 0.8;
        av.body.rotation.x = e.sneak ? 0.32 : 0;
        // hit flash
        const fl = e.flashT > 0;
        if (fl !== this.flashOn) {
            this.flashOn = fl;
            for (const p of av.parts) {
                const ms = Array.isArray(p.material) ? p.material : [p.material];
                for (const m of ms) { const s = m as THREE.MeshStandardMaterial; if (s.emissive) { s.emissive.set(fl ? '#ff2020' : '#000000'); s.emissiveIntensity = fl ? 0.6 : 0; } }
            }
        }
        if (this.tag) { const key = Math.ceil(e.hp) + '|' + e.team; if (key !== this.tagKey) { this.tagKey = key; this.tag.redraw(e.name, e.hp, TEAMS[e.team]!.col); } }
    }

    /** where the eyes are drawn (world units) */
    eye(out: THREE.Vector3): THREE.Vector3 { return out.copy(this.ch.av.root.position).add(new THREE.Vector3(0, (1.62 - (this.e.sneak ? 0.18 : 0) + (this.e.sneak ? 0.12 : 0)) * BS, 0)); }

    dispose(): void {
        disposeGroup(this.held, this.atlas); this.held = null;
        for (const m of this.armor) disposeGroup(m); this.armor = [];
        if (this.tag) { this.tag.spr.removeFromParent(); (this.tag.spr.material as THREE.SpriteMaterial).map?.dispose(); this.tag.spr.material.dispose(); this.tag = null; }
        this.ch.dispose();
    }
}
