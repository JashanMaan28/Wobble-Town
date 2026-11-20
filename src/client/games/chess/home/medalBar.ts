// The medal bar under the top buttons (CAG's MedalBarView.cs): a medal, an iron-bound stone trough whose gold fill
// shows the way from the current realm to the next, the count, and the two realm names. After a match it counts from
// the old total to the new one and floats the change (+30 / -15) above the bar. Model: ui/medal_bar (its
// `medal_bar_fill` part, origin at the left end, is stretched along x).

import * as THREE from 'three';
import type { Animations } from '../view/assets';
import type { MedalRoad } from '../core/progression/medalRoad';
import { TILT } from './button3d';
import { BONE, BONE_DIM, CLOTH_RED, GOLD, GOLD_DIM, clamp, ease, glow, hex, lerp, rot } from './style';
import { Text3D } from './text3d';
import { loadUi, standIn } from './uiAssets';

export const BAR_WIDTH = 10.4;
export const BAR_HEIGHT = 0.78;
const FILL_INSET = 0.22;
const DELAY = 0.6;      // let the page settle before counting
const COUNT_TIME = 1.3;

export class MedalBarView {
    readonly root = new THREE.Group();
    private fill: THREE.Object3D = new THREE.Group();
    private count!: Text3D;
    private here!: Text3D;
    private next!: Text3D;
    private change!: Text3D;
    private clock = 0;

    private constructor(private road: MedalRoad, private from: number, private to: number) {
        this.root.name = 'MedalBar';
    }

    static async create(road: MedalRoad, from: number, to: number, anims: Animations): Promise<MedalBarView> {
        const bar = new MedalBarView(road, from, to);
        await bar.build(anims);
        bar.show(from);
        return bar;
    }

    private async build(anims: Animations): Promise<void> {
        const tilt = new THREE.Group();
        rot(tilt, -TILT, 0, 0);
        this.root.add(tilt);
        const model = await loadUi('medal_bar', true, anims);
        if (model) {
            tilt.add(model);
            let fill: THREE.Object3D | null = null;
            model.traverse((o) => { if (!fill && o.name === 'medal_bar_fill') fill = o; });
            this.fill = fill ?? new THREE.Group();
        } else {
            tilt.add(standIn(new THREE.Vector3(BAR_WIDTH, BAR_HEIGHT, 0.32), hex('#3a3a42'), null, true));
            this.fill = new THREE.Group();
            this.fill.position.set(-BAR_WIDTH / 2 + FILL_INSET, 0, 0.17);
            const inner = BAR_WIDTH - 2 * FILL_INSET;
            const m = new THREE.Mesh(new THREE.BoxGeometry(inner, BAR_HEIGHT * 0.5, 0.06), glow(GOLD_DIM, 1.4));
            m.position.set(inner / 2, 0, 0);
            this.fill.add(m);
            tilt.add(this.fill);
        }

        const medal = (await loadUi('medal', true, anims)) ?? standIn(new THREE.Vector3(1.2, 1.2, 0.2), GOLD_DIM, null, true);
        medal.position.set(-BAR_WIDTH / 2 - 0.15, 0, 0.25);
        rot(medal, -TILT, 0, 0);
        medal.scale.setScalar(1.15);
        this.root.add(medal);

        this.count = new Text3D('', 0.5, BONE, { ui: true });
        this.count.position.set(0.3, -0.02, 0.45);
        this.here = new Text3D('', 0.36, BONE_DIM, { ui: true, align: 'left' });
        this.here.position.set(-BAR_WIDTH / 2 + 0.6, -0.82, 0.3);
        this.next = new Text3D('', 0.36, BONE_DIM, { ui: true, align: 'right' });
        this.next.position.set(BAR_WIDTH / 2, -0.82, 0.3);
        this.change = new Text3D('', 0.55, GOLD, { ui: true });
        this.change.alpha = 0;
        this.change.position.set(BAR_WIDTH / 2 - 1.2, 0.75, 0.45);
        this.root.add(this.count, this.here, this.next, this.change);

        if (this.to !== this.from) {
            const gain = this.to > this.from;
            this.change.text = gain ? `+${this.to - this.from}` : `-${this.from - this.to}`;
            this.change.color = gain ? GOLD : CLOTH_RED;
            this.change.alpha = 0;
        }
    }

    update(dt: number): void {
        if (this.from === this.to) return;
        this.clock += dt;
        const t = ease((this.clock - DELAY) / COUNT_TIME);
        this.show(Math.round(lerp(this.from, this.to, t)));
        const fade = clamp((this.clock - DELAY) / 0.25, 0, 1) * (1 - clamp((this.clock - DELAY - COUNT_TIME - 0.8) / 0.6, 0, 1));
        this.change.alpha = fade;
        this.change.position.y = 0.75 + 0.5 * clamp((this.clock - DELAY) / (COUNT_TIME + 1.4), 0, 1);
    }

    private show(medals: number): void {
        const progress = this.road.progress(medals);
        this.fill.scale.set(Math.max(progress, 0.002), 1, 1);
        const next = this.road.next(medals);
        this.count.text = next === null ? `${medals}` : `${medals}  /  ${next.medals}`;
        this.here.text = this.road.current(medals).name.toUpperCase();
        this.next.text = next === null ? 'END OF THE ROAD' : `${next.name.toUpperCase()}  ·  ${next.medals}`;
    }
}
