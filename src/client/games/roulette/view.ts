// The roulette table in 3D during a game, drawn from the public state the same way for everyone: the wheel turning
// and the ball running round it (from the spin's numbers and the shared clock), everyone's chips on the layout (each
// pile on a disc in its player's colour, piles of several players on one spot spread apart), losing chips swept to
// the croupier, winners paid in a pile beside their bet and then pushed back to their seat, the dolly on the winning
// number and the number's box lit up.

import * as THREE from 'three';
import type { TownScene } from '../../town/town';
import { Chips3D, type Pose } from '../casinokit/felt3d';
import { spotOf, spread } from './board';
import { GEO, LAY, layX, layZ, RACK, SEAT_COLS, TOP } from './geo';
import { betDef, wins } from './rules';
import { RES_SECS, type RoulettePub } from './sim';
import { ballAt, hitTimes, norm, numberAngle, wheelAt } from './spin';
import { addTable, IDLE, idleAngle, placeBall, rouletteOf, type RouletteProps } from './table';

export type ViewSound = 'chip' | 'tick' | 'ball';

/** a second after the result, the winners are paid */
const PAY_AFTER = 1000;
const CHIP_R = 0.2;

export class RouletteView {
    private chips: Chips3D | null = null;
    private P: RouletteProps | null = null;
    private markers = new Map<string, THREE.Mesh>();
    private markG = new THREE.CylinderGeometry(CHIP_R + 0.05, CHIP_R + 0.05, 0.014, 20);
    private markM = SEAT_COLS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, emissive: c, emissiveIntensity: 0.25 }));
    private dolly = new THREE.Group();
    private lit: THREE.Mesh;
    private litM = new THREE.MeshBasicMaterial({ color: '#ffe48a', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending });
    private pub: RoulettePub | null = null;
    private paid = false;
    /** the wheel's angle shown minus where the public state puts it: eases to 0, so taking the wheel over doesn't jump */
    private off: number | null = null;
    private shown = 0;
    private lastA = 0;
    private lastSpinS = -1;
    private t = 0;

    constructor(private town: TownScene, private sound: (k: ViewSound) => void) {
        addTable(town);
        IDLE.driven = true;
        // the dolly: a crystal cylinder with a gold cap
        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.42, 16), new THREE.MeshStandardMaterial({ color: '#e8f4ff', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.75, emissive: '#bfdfff', emissiveIntensity: 0.3 }));
        glass.position.y = 0.21;
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshStandardMaterial({ color: '#e7b84c', roughness: 0.25, metalness: 0.6, emissive: '#5a3c00', emissiveIntensity: 0.5 }));
        cap.position.y = 0.48;
        this.dolly.add(glass, cap);
        this.dolly.visible = false;
        this.lit = new THREE.Mesh(new THREE.PlaneGeometry(LAY.cu * 0.96, LAY.cv * 0.96), this.litM);
        this.lit.rotation.x = -Math.PI / 2;
        this.lit.visible = false;
        town.scene.add(this.dolly, this.lit);
    }

    /** the table's parts (built with the town; there by the time a game starts) */
    private props(): RouletteProps | null {
        if (this.P) return this.P;
        this.P = rouletteOf(this.town);
        if (this.P && !this.chips) {
            this.chips = new Chips3D(this.town.scene, { r: CHIP_R });
            this.chips.rack.set(RACK.x, RACK.y, RACK.z);
            this.chips.from.set(RACK.x, RACK.y, RACK.z);
            this.chips.onChip = () => this.sound('chip');
            queueMicrotask(() => this.layout());   // a state that came before the table was found
        }
        return this.P;
    }

    /** the spot in front of seat s where its chips come from and go back to */
    private seatPose(s: number): Pose {
        const S = GEO.seats[s]!;
        return { x: S.x + Math.sin(S.yaw) * 1.7, y: TOP + 0.35, z: S.z + Math.cos(S.yaw) * 1.7 };
    }

    /** a new public state: lay the chips out to match */
    sync(pub: RoulettePub, now: number): void {
        const prev = this.pub;
        this.pub = pub;
        // someone arriving during the result sees the winners already paid
        if (!prev || prev.ph !== pub.ph || prev.rd !== pub.rd) this.paid = pub.ph === 'res' && now >= pub.dl - RES_SECS * 1000 + PAY_AFTER;
        this.layout();
    }

    private layout(): void {
        const pub = this.pub, C = this.chips;
        if (!pub || !C || !this.props()) return;
        const n = pub.ph === 'res' && pub.res ? pub.res.n : null;
        // who bets on each spot, so piles on one spot spread apart
        const on = new Map<string, number[]>();
        pub.bets.forEach((b, s) => { for (const k of Object.keys(b)) { const l = on.get(k); if (l) l.push(s); else on.set(k, [s]); } });
        const want = new Set<string>();
        C.begin();
        pub.bets.forEach((b, s) => {
            for (const [k, c] of Object.entries(b)) {
                // at the result the losing bets go to the croupier
                if (n !== null && !wins(k, n)) continue;
                const p = spotOf(k);
                if (!p) continue;
                const who = on.get(k)!, d = spread(who.indexOf(s), who.length, 0.24);
                const x = layX(p.u + d.u), z = layZ(p.v + d.v), id = `${s}|${k}`;
                C.put(id, c, { x, y: TOP + 0.02, z }, this.seatPose(s));
                if (n !== null && this.paid) C.put(id + '|w', c * betDef(k)!.pays, { x: x + LAY.cu * 0.5, y: TOP + 0.02, z: z - LAY.cv * 0.15 }, { x: RACK.x, y: RACK.y, z: RACK.z });
                want.add(id);
                this.mark(id, s, x, z);
            }
        });
        // taken back while betting, or won: back to the seat; lost: to the croupier
        const back = pub.ph === 'bet';
        C.end((k) => (back ? this.seatPose(Number(k.split('|')[0])) : null));
        for (const [k, m] of this.markers) if (!want.has(k)) { m.removeFromParent(); this.markers.delete(k); }
        // the dolly and the lit box
        if (n !== null) {
            const p = spotOf('n' + n)!;
            this.dolly.position.set(layX(p.u - 0.26), TOP + 0.01, layZ(p.v - 0.26));
            this.lit.position.set(layX(p.u), TOP + 0.03, layZ(p.v));
            this.lit.scale.set(1, n === 0 ? 3 : 1, 1);
        }
        this.dolly.visible = this.lit.visible = n !== null;
    }

    private mark(id: string, s: number, x: number, z: number): void {
        let m = this.markers.get(id);
        if (!m) { m = new THREE.Mesh(this.markG, this.markM[s]!); m.receiveShadow = true; this.town.scene.add(m); this.markers.set(id, m); }
        m.position.set(x, TOP + 0.012, z);
    }

    /** every frame: the wheel, the ball, the chips flying, the clicks */
    update(dt: number, now: number): void {
        this.t += dt;
        const P = this.props(), pub = this.pub;
        this.chips?.update(dt);
        if (!P) return;
        if (!pub) { this.idle(P); return; }
        // the winners are paid a moment after the number is called
        if (pub.ph === 'res' && !this.paid && now >= pub.dl - RES_SECS * 1000 + PAY_AFTER) { this.paid = true; this.layout(); }
        const target = wheelAt(pub.wh, now);
        if (this.off === null) this.off = norm(idleAngle() - target);
        this.off *= Math.exp(-dt * 2.5);
        if (Math.abs(this.off) < 1e-4) this.off = 0;
        const a = target + this.off;
        P.rotor.rotation.y = a;
        this.shown = a;
        const sp = pub.sp;
        if (!sp) { placeBall(P, a + numberAngle(IDLE.n), 0, 0); return; }
        const b = ballAt(sp, pub.wh, now);
        placeBall(P, b.a + this.off, b.r, b.h);
        const s = (now - sp.t) / 1000;
        // the ball rattles over the diamonds on the rim, slower and slower, and clicks as it lands among the pockets
        if (b.part === 0 && s > 0.05) {
            const step = Math.PI / 4;
            if (Math.floor(b.a / step) !== Math.floor(this.lastA / step)) this.sound('tick');
        }
        if (this.lastSpinS >= 0 && s > this.lastSpinS) for (const h of hitTimes(sp)) if (h > this.lastSpinS && h <= s) this.sound('ball');
        this.lastA = b.a;
        this.lastSpinS = s;
        // the lit box breathes
        this.litM.opacity = 0.28 + 0.18 * Math.sin(this.t * 5);
    }

    /** before the first public state: keep idling */
    private idle(P: RouletteProps): void {
        const a = idleAngle();
        P.rotor.rotation.y = a;
        this.shown = a;
        placeBall(P, a + numberAngle(IDLE.n), 0, 0);
    }

    /** the wheel's middle, for the camera to look at during a spin */
    wheelPoint(out: THREE.Vector3): THREE.Vector3 {
        const P = this.props();
        if (P) P.bowl.getWorldPosition(out); else out.set(0, 0, 0);
        out.y += 0.3;
        return out;
    }

    /** hand the wheel back to the town's idle hook, where it is now */
    dispose(lastN: number): void {
        IDLE.a = this.shown; IDLE.at = performance.now() / 1000; IDLE.n = lastN; IDLE.driven = false;
        this.chips?.dispose(); this.chips = null;
        for (const m of this.markers.values()) m.removeFromParent();
        this.markers.clear();
        this.markG.dispose(); for (const m of this.markM) m.dispose();
        this.dolly.removeFromParent(); this.lit.removeFromParent();
        this.dolly.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
        this.lit.geometry.dispose(); this.litM.dispose();
    }
}
