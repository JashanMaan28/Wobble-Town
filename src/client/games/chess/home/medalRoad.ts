// The medal road in the world (CAG's MedalRoadView.cs): one realm diorama per road step in a row along the main-page
// camera's screen-right direction, each with its realm's skyline behind it, and a paved road in front with a marker
// post per threshold and a gold medal standing where the player is. `reveal` raises the other realms and the road into
// view (0 = main page: only the player's realm; 1 = the whole road). Purely visual.

import * as THREE from 'three';
import { SeededRandom } from '../core/seededRandom';
import type { MedalRoad } from '../core/progression/medalRoad';
import { godotOmni, instance, loadModel, playIdle, type Animations } from '../view/assets';
import { RealmDiorama, isBuilt } from './diorama';
import { lerpTheme, themeFor, type RealmTheme } from './realmTheme';
import { card, horizon } from './skyline';
import { BONE_DIM, GOLD, GOLD_DIM, clamp, ease, glow, hex, linear, matte, rot, type Rgb } from './style';
import { Text3D } from './text3d';
import { loadUi, ownGlowMaterials, standIn } from './uiAssets';

export const SPACING = 19;
export const ALONG = new THREE.Vector3(1, 0, -1).normalize();  // screen right at the main-page yaw
export const TOWARD = new THREE.Vector3(1, 0, 1).normalize();  // level, toward the camera
const YAW = 45;
const ROAD_OFFSET = 9.9;   // road centre, in front of the boards
const ROAD_TOP = -0.95;
const ROAD_WIDTH = 1.5;
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

/** realms whose skyline has been modelled in 3D (public/chess/scenery/<id>/); the rest only have the flat cards */
const SKYLINE_MODELS: Record<string, string> = { meadow: 'scenery_castle_skyline' };

/**
 * The player's realm on the road: `picked` (the profile's) while it's open and built, else the furthest step reached
 * that has real art (placeholders never show on the main page). The match uses the same rule. `allOpen` (dev unlock)
 * treats every step as reached.
 */
export function homeStep(road: MedalRoad, medals: number, picked: string, allOpen = false): number {
    const reached = allOpen ? road.steps.length - 1 : road.stepIndex(medals);
    const chosen = road.steps.findIndex((s) => s.realm === picked);
    if (chosen >= 0 && chosen <= reached && isBuilt(picked)) return chosen;
    for (let i = reached; i > 0; i--) if (isBuilt(road.steps[i].realm)) return i;
    return 0;
}

export const positionOf = (step: number, out = new THREE.Vector3()): THREE.Vector3 => out.copy(ALONG).multiplyScalar(SPACING * step);

export class MedalRoadView {
    readonly root = new THREE.Group();
    readonly dioramas: RealmDiorama[] = [];
    /** the realm shown on the main page and played in (homeStep); setHome changes it */
    homeIndex = 0;
    private roadGroup = new THREE.Group();
    private marker = new THREE.Group();
    private _reveal = 0;

    private constructor() {
        this.root.name = 'MedalRoad';
    }

    /** `allOpen`: dev unlock, every realm shows its real model and can be picked, whatever the medals */
    static async build(road: MedalRoad, medals: number, picked: string, allOpen: boolean, anims: Animations): Promise<MedalRoadView> {
        const view = new MedalRoadView();
        const themes = road.steps.map((s) => themeFor(s.realm));
        const dioramas = await Promise.all(road.steps.map((step, i) =>
            RealmDiorama.build(themes[i], step.name, !allOpen && !road.isOpen(i, medals), 1009 + i * 7919, anims)));
        for (let i = 0; i < dioramas.length; i++) {
            const d = dioramas[i];
            positionOf(i, d.root.position);
            view.root.add(d.root);
            view.dioramas.push(d);
            await view.addSkyline(themes[i], i, road.steps.length, anims);
        }
        view.homeIndex = homeStep(road, medals, picked, allOpen);
        view.addHorizon(themes);
        await view.buildRoad(road, medals, anims);
        view.reveal = 0;
        return view;
    }

    /** make another (open) realm the main page's: it stays up when the road folds away */
    setHome(index: number): void {
        this.dioramas[this.homeIndex].hintOnHover = false;
        this.homeIndex = index;
        this.dioramas[this.homeIndex].hintOnHover = true;
        this.reveal = this._reveal;
    }

    /** which realm model a point on the board plane falls on, or -1 */
    stepAt(planePoint: THREE.Vector3): number {
        for (let i = 0; i < this.dioramas.length; i++) if (this.dioramas[i].root.visible && this.dioramas[i].contains(planePoint)) return i;
        return -1;
    }

    get reveal(): number { return this._reveal; }
    set reveal(value: number) {
        this._reveal = clamp(value, 0, 1);
        for (let i = 0; i < this.dioramas.length; i++) {
            if (i === this.homeIndex) {
                positionOf(i, this.dioramas[i].root.position);
                this.dioramas[i].root.visible = true;
                continue;
            }
            const e = ease(this._reveal * 1.3 - Math.abs(i - this.homeIndex) * 0.1); // nearer realms rise first
            positionOf(i, this.dioramas[i].root.position).addScaledVector(DOWN, (1 - e) * 8);
            this.dioramas[i].root.visible = e > 0.001;
        }
        const r = ease(this._reveal * 1.15 - 0.15);
        this.roadGroup.position.copy(DOWN).multiplyScalar((1 - r) * 6);
        this.roadGroup.visible = r > 0.001;
    }

    update(dt: number): void {
        this.marker.rotateY(dt * 0.9);
        for (const d of this.dioramas) d.update(dt);
    }

    private async addSkyline(theme: RealmTheme, index: number, count: number, anims: Animations): Promise<void> {
        // cards abut at the midpoints between realms; the first and last run on past the ends of the road
        const x0 = -SPACING / 2 - (index === 0 ? 40 : 0);
        const x1 = SPACING / 2 + (index === count - 1 ? 40 : 0);
        const centre = positionOf(index);
        const layers: [number, number, number, Rgb, boolean][] = [
            [25, 10.5, 1.7, theme.skylineFar, false],
            [15, 7.5, 1.0, theme.skylineNear, true],
        ];
        for (const [back, down, scale, color, lights] of layers) {
            const c = card(theme.skyline, x0, x1, scale, color, theme.accent, index * 31 + back, lights);
            c.position.copy(centre).addScaledVector(TOWARD, -back).addScaledVector(DOWN, down);
            rot(c, 0, YAW); // face the camera: local x runs along the road
            this.root.add(c);
        }

        // A modelled skyline stands between the two card layers: the near card's dark hills hide its base and cut ends,
        // the far card stays the distant silhouette behind it. Set to the left of its realm so the castle clears the top
        // buttons, and tilted back like the UI models so the camera (35° down) sees its front, not its hilltops.
        const id = SKYLINE_MODELS[theme.id];
        if (!id) return;
        const g = await loadModel(`scenery/${id}/${id}.glb`);
        if (!g) return;
        const model = instance(g, anims);
        model.position.copy(centre).addScaledVector(ALONG, -8.5).addScaledVector(TOWARD, -17).addScaledVector(DOWN, 8.4);
        rot(model, -25, YAW);
        model.scale.setScalar(0.9);
        // Godot fades the sun's shadows out 80 to 100 units from the camera (directional_shadow_max_distance), which
        // is where this backdrop stands, so it takes none
        model.traverse((o) => { o.receiveShadow = false; });
        this.root.add(model);
        playIdle(model, anims); // flags, windmill, chimney smoke, bats
    }

    private addHorizon(themes: RealmTheme[]): void {
        const colourAt = (x: number): [Rgb, Rgb] => {
            const at = clamp(x / SPACING, 0, themes.length - 1);
            const i = Math.min(Math.floor(at), themes.length - 1);
            const t = lerpTheme(themes[i], themes[Math.min(i + 1, themes.length - 1)], ease(at - i));
            return [t.horizon, t.sky];
        };
        const strip = horizon(-SPACING / 2 - 60, SPACING * (themes.length - 0.5) + 60, colourAt);
        strip.position.copy(TOWARD).multiplyScalar(-34).addScaledVector(DOWN, 16);
        rot(strip, 0, YAW);
        this.root.add(strip);
    }

    private async buildRoad(road: MedalRoad, medals: number, anims: Animations): Promise<void> {
        this.roadGroup.name = 'Road';
        this.root.add(this.roadGroup);
        const rng = new SeededRandom(77);
        const stones = [matte(hex('#5c5c63')), matte(hex('#4a4a52')), matte(hex('#707076'))];
        const start = -SPACING * 0.65;
        const end = SPACING * (road.steps.length - 1) + SPACING * 0.65;
        for (let s = start; s < end;) {
            const length = 0.9 + rng.next(0, 80) / 100;
            const width = ROAD_WIDTH * (0.94 + rng.next(0, 7) / 100);
            const block = new THREE.Mesh(new THREE.BoxGeometry(length, 0.3, width), stones[rng.next(0, stones.length)]);
            block.position.copy(ALONG).multiplyScalar(s + length / 2).addScaledVector(TOWARD, ROAD_OFFSET)
                .addScaledVector(UP, ROAD_TOP - 0.15 + rng.next(-2, 3) * 0.01);
            rot(block, 0, YAW + rng.next(-2, 3));
            block.castShadow = block.receiveShadow = true;
            this.roadGroup.add(block);
            s += length + 0.07;
        }

        // travelled stretch: a gold inlay from the first realm to the player
        const position = road.position(medals);
        if (position > 0.01) {
            const length = position * SPACING;
            const inlay = new THREE.Mesh(new THREE.BoxGeometry(length, 0.05, 0.2), glow(GOLD_DIM, 1.6));
            inlay.position.copy(ALONG).multiplyScalar(length / 2).addScaledVector(TOWARD, ROAD_OFFSET).addScaledVector(UP, ROAD_TOP + 0.02);
            rot(inlay, 0, YAW);
            inlay.receiveShadow = true;
            this.roadGroup.add(inlay);
        }

        for (let i = 0; i < road.steps.length; i++) {
            const open = road.isOpen(i, medals);
            const post = (await loadUi('road_post', false, anims)) ?? standIn(new THREE.Vector3(0.4, 0.9, 0.4), hex('#5c5c63'), null, false);
            const at = positionOf(i).addScaledVector(TOWARD, ROAD_OFFSET + ROAD_WIDTH / 2 + 0.45);
            post.position.copy(at).addScaledVector(UP, ROAD_TOP - 0.45);
            rot(post, 0, YAW);
            post.scale.setScalar(1.5);
            if (!open) { // the lantern burns only once the threshold is reached
                for (const glass of ownGlowMaterials(post)) {
                    glass.emissiveIntensity = 0;
                    glass.color.copy(linear([0.25, 0.25, 0.28]));
                }
            }
            this.roadGroup.add(post);
            const label = new Text3D(`${road.steps[i].medals}`, 0.5, open ? GOLD : BONE_DIM);
            label.position.copy(at).addScaledVector(TOWARD, 0.7).addScaledVector(UP, ROAD_TOP - 0.6);
            rot(label, 0, YAW);
            this.roadGroup.add(label);
        }

        this.marker.name = 'Marker';
        positionOf(position, this.marker.position).addScaledVector(TOWARD, ROAD_OFFSET).addScaledVector(UP, ROAD_TOP + 0.75);
        const medal = (await loadUi('medal', false, anims)) ?? standIn(new THREE.Vector3(0.9, 0.9, 0.15), GOLD_DIM, null, false);
        medal.scale.setScalar(0.85);
        this.marker.add(medal);
        const light = godotOmni(linear(GOLD), 1.4, 2.6);
        light.castShadow = false;
        this.marker.add(light);
        this.roadGroup.add(this.marker);
    }
}
