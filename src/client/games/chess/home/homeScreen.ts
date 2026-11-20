// The main page, shown before matches (CAG's HomeScreen.cs). Top row: Account, Friends, News, Inbox. Under it the
// medal bar, then the player's realm as a tabletop model, then Play with the game-mode button beside it. Clicking the
// model eases the camera out into the medal road (medalRoad.ts), a sideways-only scroll through every realm with the
// sky and light shifting from one to the next; clicking an open realm there (once it's centred) makes it the one the
// main page shows and matches are played in. Everything is 3D at the match camera's angle and under its ink pass;
// panels are DOM (panels.ts). Layout units: a 20-unit-tall screen (REF_SIZE).

import * as THREE from 'three';
import type { Engine } from '../../../engine';
import type { MedalRules } from '../core/progression/medalRules';
import type { PlayerProfile } from '../core/progression/playerProfile';
import { Animations, energy } from '../view/assets';
import { foliageTime } from '../view/foliage';
import { Look } from '../view/look';
import { UiButton3D } from './button3d';
import { isBuilt } from './diorama';
import { HomeCamera, focusFor } from './homeCamera';
import { MedalBarView } from './medalBar';
import { MedalRoadView, SPACING, positionOf } from './medalRoad';
import { HomePanels, PANEL_CSS } from './panels';
import { lerpTheme, themeFor, type RealmTheme } from './realmTheme';
import { BONE, BONE_DIM, FONT_FACES, GOLD, approach, clamp, cubicInOut, ease, lerp, linear, loadFonts } from './style';
import { useLightSpecular } from './specular';
import { Text3D } from './text3d';

const HOME_SIZE = 17.5;
const ROAD_SIZE = 28;
const HOME_BOARD_Y = -0.55; // screen height (world units) of the board model's centre on the main page
const ROAD_BOARD_Y = -0.4;  // and on the medal road
const TRANSITION_SECONDS = 0.9;

/** dev aids, as CAG's command-line flags (Game/CLAUDE.md): open on the road, a panel, a pinned hover... */
export interface HomeDevFlags {
    view?: 'home' | 'road' | 'road-enter';
    /** medal road scroll position, in realms (e.g. 1.5) */
    roadX?: number;
    panel?: 'account' | 'friends' | 'news' | 'inbox' | 'mode';
    /** pin a hover state: a button's action or id, or 'board' */
    hover?: string;
}

export interface HomeHost {
    /** canvas, input (Escape is captured while the road or a panel is open), sound */
    engine: Engine;
    /** a full-screen element over the canvas for the 2D panels (pointer-events: none; clickable parts set auto) */
    ui: HTMLElement;
    rules: MedalRules;
    profile: PlayerProfile;
    medals: number;
    /** what the page showed last time, so the bar counts up (or down) from there */
    medalsBefore: number;
    /** dev unlock: every realm on the road is open to look at and play in; medals are untouched */
    allRealmsOpen: boolean;
    /** PLAY pressed (profile.vsCpu says hotseat or vs CPU; the realm is homeStep(...) of the profile) */
    onPlay(): void;
    /** realm picked on the road, or the game mode changed */
    onProfileChanged(p: PlayerProfile): void;
    /** F8 (dev builds only): the host rebuilds the page with every realm opened, or locked again */
    onToggleAllRealms(): void;
    dev?: HomeDevFlags;
}

/** the way a Godot node with rotation_degrees (x, y, 0) faces: its -Z axis */
function godotDir(xDeg: number, yDeg: number): THREE.Vector3 {
    return new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(THREE.MathUtils.degToRad(xDeg), THREE.MathUtils.degToRad(yDeg), 0, 'YXZ'));
}

export class HomeScreen {
    private host: HomeHost;
    private profile: PlayerProfile;
    private world = new THREE.Scene();
    private uiScene = new THREE.Scene();
    private look = new Look();
    private anims = new Animations();
    private cam = new HomeCamera();
    private sky = new THREE.Color();
    private ambient = new THREE.AmbientLight();
    private uiAmbient = new THREE.AmbientLight();
    private sun = new THREE.DirectionalLight();
    private moon = new THREE.DirectionalLight();
    private sunDir = godotDir(-30, 30);   // the match's low warm evening sun
    private moonDir = godotDir(-20, 210); // and its cool moonlit back-rim
    private road!: MedalRoadView;
    private themes: RealmTheme[] = [];
    private panels: HomePanels;
    private root = document.createElement('div');
    private style = document.createElement('style');

    private top = new THREE.Group();
    private bottom = new THREE.Group();
    private roadTop = new THREE.Group();
    private roadBottom = new THREE.Group();
    private homeButtons: UiButton3D[] = [];
    private back!: UiButton3D;
    private modeCaption!: Text3D;
    private bar!: MedalBarView;
    private texts: Text3D[] = [];

    private t = 0;           // 0 = main page, 1 = medal road (eased by the transition)
    private onRoad = false;
    private transition: { from: number; to: number; clock: number } | null = null;
    private scroll = 0;
    private scrollTarget = 0;  // medal road position, in realms
    private mouse = { x: -1, y: -1 };
    private hovered: UiButton3D | null = null;
    private pressed: UiButton3D | null = null;
    private boardHovered = false;
    private dragging = false;
    private dragMoved = false;
    private pressAt = { x: 0, y: 0 };
    private dragFrom = 0;
    private forcedHover: string | null = null;
    private launching = false;
    private loaded = false;
    private disposed = false;
    private lookOn = true;
    private time = 0;
    private inUi = false;
    private wheelSum = 0;
    private wheelAt = 0;
    private releaseEsc: (() => void) | null = null;
    private offs: (() => void)[] = [];
    private touchAction = '';

    constructor(host: HomeHost) {
        this.host = host;
        this.profile = host.profile;
        this.style.textContent = FONT_FACES + PANEL_CSS;
        document.head.appendChild(this.style);
        this.root.className = 'chess-home-root';
        this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
        this.panels = new HomePanels({
            rules: host.rules,
            profile: () => this.profile,
            medals: () => host.medals,
            profileChanged: (p) => this.changeProfile(p),
            onChange: () => this.syncCapture(),
        });
        this.root.appendChild(this.panels.dim);
        host.ui.appendChild(this.root);

        // the UI's own scene: drawn into the same frame right after the world (same camera, same depth), so it gets
        // the ink outlines, but only the UI's lights touch it (Godot's light layer 11)
        this.world.onAfterRender = (r) => this.drawUi(r);
    }

    private get engine(): Engine { return this.host.engine; }

    async load(): Promise<void> {
        await loadFonts();
        if (this.disposed) return;
        // text is drawn at about 1.5× the size it shows on the main page (world units per screen height: 17.5)
        Text3D.pixelsPerUnit = 1.5 * this.engine.height * this.engine.renderer.getPixelRatio() / HOME_SIZE;
        await this.buildWorld();
        await this.buildUi();
        if (this.disposed) return;
        const swapped = useLightSpecular([this.world, this.uiScene]);
        for (const b of [...this.homeButtons, this.back]) b.remap(swapped);
        this.scroll = this.scrollTarget = this.road.homeIndex;
        this.listen();
        this.applyDevFlags();
        this.loaded = true;
        this.update(0);
    }

    private applyDevFlags(): void {
        const dev = this.host.dev;
        if (!dev) return;
        if (dev.view === 'road') {
            this.onRoad = true;
            this.back.interactive = true;
            this.t = 1;
        }
        if (dev.roadX !== undefined) this.scroll = this.scrollTarget = clamp(dev.roadX, 0, this.road.dioramas.length - 1);
        if (dev.view === 'road-enter') this.setRoad(true);
        if (dev.panel) this.panels.open(dev.panel);
        this.forcedHover = dev.hover ?? null;
        this.syncCapture();
    }

    private async buildWorld(): Promise<void> {
        const w = this.world;
        this.sun.castShadow = true;
        const high = this.engine.quality === 'high';
        this.sun.shadow.mapSize.set(high ? 4096 : 2048, high ? 4096 : 2048);
        const sc = this.sun.shadow.camera;
        sc.left = -36; sc.right = 36; sc.top = 36; sc.bottom = -36; sc.near = 1; sc.far = 160;
        this.sun.shadow.bias = -0.0004;
        this.sun.shadow.normalBias = 0.02;
        this.moon.userData.specular = 0; // Godot's light_specular: the moonlit rim is diffuse only
        w.add(this.ambient, this.sun, this.sun.target, this.moon, this.moon.target);

        const rules = this.host.rules;
        this.road = await MedalRoadView.build(rules.road, this.host.medals, this.profile.realm, this.host.allRealmsOpen, this.anims);
        this.road.dioramas[this.road.homeIndex].hintOnHover = true;
        w.add(this.road.root);
        this.themes = rules.road.steps.map((s) => themeFor(s.realm));
        w.add(this.cam.rig);
    }

    private async buildUi(): Promise<void> {
        const ui = this.cam.ui;
        this.uiScene.add(ui, this.uiAmbient);
        // the UI's own light: a warm key from the upper left and a faint cool rim, touching only the UI
        const camQ = this.cam.rig.quaternion;
        const key = new THREE.DirectionalLight(linear([0.96, 0.92, 0.86]), energy(1.05)); // near-neutral: the ink pass already warms lit colour
        key.position.copy(godotDir(-38, -28).applyQuaternion(camQ)).multiplyScalar(-10);
        const rim = new THREE.DirectionalLight(linear([0.6, 0.7, 1]), energy(0.5));
        rim.position.copy(godotDir(-15, 150).applyQuaternion(camQ)).multiplyScalar(-10);
        rim.userData.specular = 0;
        this.uiScene.add(key, rim); // both aim at the origin (their default target)

        this.top.name = 'Top'; this.bottom.name = 'Bottom'; this.roadTop.name = 'RoadTop'; this.roadBottom.name = 'RoadBottom';
        ui.add(this.top, this.bottom, this.roadTop, this.roadBottom);
        const a = this.anims;
        const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

        // top row, centred: small · long · small · small
        const row = 8.35;
        const small = V(1.7, 1.7, 0.45);
        const [account, friends, news, inbox, play, mode, back] = await Promise.all([
            UiButton3D.create('btn_account', a, small, 'A', 'ACCOUNT'),
            UiButton3D.create('btn_friends', a, V(5.4, 1.7, 0.45), 'FRIENDS'),
            UiButton3D.create('btn_news', a, small, 'N', 'NEWS'),
            UiButton3D.create('btn_inbox', a, small, 'I', 'INBOX'),
            UiButton3D.create('btn_play', a, V(6.0, 2.0, 0.5), 'PLAY'),
            UiButton3D.create('btn_mode', a, V(2.0, 2.0, 0.5), 'M', 'GAME MODE'),
            UiButton3D.create('btn_back', a, V(1.7, 1.3, 0.4), '<', 'BACK'),
        ]);
        this.addButton(this.top, account, -5.0, row, 'account');
        this.addButton(this.top, friends, -1.05, row, 'friends');
        this.addButton(this.top, news, 2.9, row, 'news');
        this.addButton(this.top, inbox, 5.0, row, 'inbox');

        const rules = this.host.rules;
        this.bar = await MedalBarView.create(rules.road, this.host.medalsBefore, this.host.medals, a);
        this.bar.root.position.set(0.45, 6.15, 0);
        this.top.add(this.bar.root);

        // bottom: Play, the mode button to its right, the current mode and realm to its left
        const bottom = -7.85;
        this.addButton(this.bottom, play, 0, bottom, 'play');
        this.addButton(this.bottom, mode, 4.4, bottom, 'mode');
        this.modeCaption = this.text('', 0.42, BONE_DIM, 'right');
        this.modeCaption.position.set(-3.55, bottom + 0.05, 0.3);
        this.bottom.add(this.modeCaption);
        this.updateModeCaption();
        if (this.host.allRealmsOpen) {
            const dev = this.text('DEV: ALL REALMS OPEN  ·  F8', 0.34, GOLD, 'left');
            dev.position.set(-9.6, -9.35, 0.3);
            this.bottom.add(dev);
        }

        // medal road: back (anchored to the left edge each frame), title and count, hint
        this.back = back;
        back.interactive = false;
        back.action = 'back';
        this.roadTop.add(back.root);
        const title = this.text('THE MEDAL ROAD', 0.8, BONE);
        title.position.set(0, 8.7, 0.3);
        this.roadTop.add(title);
        const medals = this.host.medals;
        const next = rules.road.next(medals);
        const count = this.text(`${medals} MEDALS  ·  ` + (next === null ? 'END OF THE ROAD' : `NEXT: ${next.name.toUpperCase()} AT ${next.medals}`), 0.4, GOLD);
        count.position.set(0, 7.8, 0.3);
        this.roadTop.add(count);
        const hint = this.text('DRAG, SCROLL OR USE THE ARROW KEYS  ·  CLICK AN OPEN REALM TO PLAY THERE  ·  ESC TO RETURN', 0.32, BONE_DIM);
        hint.position.set(0, -9.35, 0.3);
        this.roadBottom.add(hint);
    }

    private text(s: string, size: number, color: readonly [number, number, number], align: 'left' | 'center' | 'right' = 'center'): Text3D {
        const t = new Text3D(s, size, color, { ui: true, align });
        this.texts.push(t);
        return t;
    }

    private addButton(group: THREE.Object3D, button: UiButton3D, x: number, y: number, action: string): void {
        button.root.position.set(x, y, 0);
        button.action = action;
        group.add(button.root);
        this.homeButtons.push(button);
    }

    private updateModeCaption(): void {
        const realm = this.host.rules.road.steps[this.road.homeIndex].name;
        this.modeCaption.text = `${this.profile.vsCpu ? 'VS CPU' : 'HOTSEAT'}\n${realm.toUpperCase()}`;
    }

    private changeProfile(profile: PlayerProfile): void {
        this.profile = profile;
        this.updateModeCaption();
        this.host.onProfileChanged(profile);
    }

    update(dt: number): void {
        if (!this.loaded || this.disposed) return;
        this.time += dt;
        if (this.transition) {
            const tr = this.transition;
            tr.clock += dt;
            const x = Math.min(1, tr.clock / TRANSITION_SECONDS);
            this.t = lerp(tr.from, tr.to, cubicInOut(x));
            if (x >= 1) this.transition = null;
        }
        this.scroll = approach(this.scroll, this.scrollTarget, 9, dt);
        const e = this.t;
        this.cam.size = lerp(HOME_SIZE, ROAD_SIZE, e);
        const home = focusFor(positionOf(this.road.homeIndex), HOME_BOARD_Y);
        const road = focusFor(positionOf(this.scroll), ROAD_BOARD_Y);
        this.cam.focus.copy(home.lerp(road, e));
        this.road.reveal = e;

        // the main page's UI slides off the top and bottom edges as the road's slides in
        this.top.position.set(0, 7 * e, 0);
        this.bottom.position.set(0, -7 * e, 0);
        this.roadTop.position.set(0, 6 * (1 - e), 0);
        this.roadBottom.position.set(0, -4 * (1 - e), 0);
        this.top.visible = this.bottom.visible = e < 0.999;
        this.roadTop.visible = this.roadBottom.visible = e > 0.001;
        this.cam.apply(this.engine.width, this.engine.height);
        this.back.root.position.set(-this.cam.halfWidth + 1.6, 8.35, 0);

        this.applyTheme(lerp(this.road.homeIndex, this.scroll, e));
        this.cam.ui.updateMatrixWorld(true);
        this.updateHover();

        for (const b of this.homeButtons) b.update(dt);
        this.back.update(dt);
        this.bar.update(dt);
        this.road.update(dt);
        this.anims.update(dt);
        foliageTime.value += dt;
    }

    /** sky, ambient and sun colours for a position on the road (in realms), blended between neighbours */
    private applyTheme(position: number): void {
        const n = this.themes.length;
        const i = clamp(Math.floor(position), 0, n - 1);
        const j = Math.min(i + 1, n - 1);
        const theme = lerpTheme(this.themes[i], this.themes[j], ease(position - i));
        this.sky.copy(linear(theme.sky));
        for (const a of [this.ambient, this.uiAmbient]) {
            a.color.copy(linear(theme.ambient));
            a.intensity = energy(theme.ambientEnergy);
        }
        this.sun.color.copy(linear(theme.sun));
        this.sun.intensity = energy(theme.sunEnergy);
        this.moon.color.copy(linear(theme.moon));
        this.moon.intensity = energy(theme.moonEnergy);
    }

    private get settled(): boolean { return this.transition === null; }

    private activeButtons(): UiButton3D[] {
        return !this.settled ? [] : this.onRoad ? [this.back] : this.homeButtons;
    }

    private buttonAt(x: number, y: number): UiButton3D | null {
        const w = this.engine.width, h = this.engine.height;
        return this.activeButtons().find((b) => b.hit(this.cam.camera, x, y, w, h)) ?? null;
    }

    private planeAt(x: number, y: number): THREE.Vector3 {
        return this.cam.planeAt(x, y, this.engine.width, this.engine.height);
    }

    private updateHover(): void {
        let hit: UiButton3D | null = null;
        let board = false;
        const homeDiorama = this.road.dioramas[this.road.homeIndex];
        if (this.forcedHover !== null) {
            const f = this.forcedHover;
            hit = [...this.homeButtons, this.back].find((b) => b.id === f || b.action === f) ?? null;
            board = f === 'board';
        } else if (!this.panels.isOpen && this.settled && !this.dragging) {
            hit = this.buttonAt(this.mouse.x, this.mouse.y);
            board = hit === null && !this.onRoad && homeDiorama.contains(this.planeAt(this.mouse.x, this.mouse.y));
        }
        if (hit !== this.hovered) {
            this.hovered?.setHover(false);
            hit?.setHover(true);
            this.hovered = hit;
        }
        if (board !== this.boardHovered) {
            homeDiorama.setHover(board);
            this.boardHovered = board;
        }
        const roadPick = this.onRoad && this.settled && hit === null && this.road.stepAt(this.planeAt(this.mouse.x, this.mouse.y)) >= 0;
        this.engine.canvas.style.cursor = this.dragging && this.dragMoved ? 'grabbing'
            : hit !== null || board || roadPick ? 'pointer' : '';
    }

    private setRoad(on: boolean): void {
        if (this.onRoad === on) return;
        this.onRoad = on;
        this.back.interactive = on;
        this.pressed?.setPressed(false);
        this.pressed = null;
        // the road opens on the player's own medal ("you are here"); leaving it glides back to their realm
        if (on) this.scroll = this.scrollTarget = clamp(this.host.rules.road.position(this.host.medals), 0, this.road.dioramas.length - 1);
        else this.scrollTarget = this.road.homeIndex;
        this.transition = { from: this.t, to: on ? 1 : 0, clock: 0 };
        this.syncCapture();
    }

    private activate(action: string): void {
        switch (action) {
            case 'play':
                if (this.launching) return;
                this.launching = true;
                this.host.onPlay();
                break;
            case 'back':
                this.setRoad(false);
                break;
            default:
                this.panels.open(action);
                break;
        }
    }

    private scrollTo(realm: number): void {
        this.scrollTarget = clamp(realm, 0, this.road.dioramas.length - 1);
    }

    /** a click on the road: a realm off to the side scrolls into the middle; the centred one, if open, becomes the player's realm */
    private pickOnRoad(step: number): void {
        if (step !== Math.round(this.scrollTarget)) { this.scrollTo(step); return; }
        const road = this.host.rules.road;
        const realm = road.steps[step].realm;
        if (!(this.host.allRealmsOpen || road.isOpen(step, this.host.medals)) || !isBuilt(realm)) return; // locked: just look
        this.road.setHome(step);
        this.changeProfile(this.profile.with({ realm }));
        this.setRoad(false);
    }

    /** Escape belongs to the page while the road or a panel is open (otherwise the app's menu takes it) */
    private syncCapture(): void {
        const want = this.onRoad || this.panels.isOpen;
        if (want && !this.releaseEsc) this.releaseEsc = this.engine.input.capture(['Escape']);
        else if (!want && this.releaseEsc) { this.releaseEsc(); this.releaseEsc = null; }
    }

    // ---------- input: pointer (mouse, pen and touch alike), wheel, keys ----------

    private listen(): void {
        const canvas = this.engine.canvas;
        this.touchAction = canvas.style.touchAction;
        canvas.style.touchAction = 'none'; // a swipe scrolls the road instead of the page
        const on = <K extends keyof HTMLElementEventMap>(t: HTMLElement | Window, ev: K, fn: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions): void => {
            t.addEventListener(ev, fn as EventListener, o);
            this.offs.push(() => t.removeEventListener(ev, fn as EventListener, o));
        };
        on(canvas, 'pointermove', (e) => this.pointerMove(e));
        on(canvas, 'pointerdown', (e) => this.pointerDown(e));
        on(canvas, 'pointerup', (e) => this.pointerUp(e));
        on(canvas, 'pointercancel', () => this.pointerCancel());
        on(canvas, 'pointerleave', (e) => { if (!this.dragging && !this.pressed && e.pointerType === 'mouse') this.mouse = { x: -1, y: -1 }; });
        on(canvas, 'wheel', (e) => this.wheel(e), { passive: false });
        on(window, 'keydown', (e) => this.key(e));
    }

    private at(e: PointerEvent | WheelEvent): { x: number; y: number } {
        const r = this.engine.canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    private blocked(): boolean {
        return !this.engine.input.enabled || this.panels.isOpen;
    }

    private pointerMove(e: PointerEvent): void {
        this.mouse = this.at(e);
        if (this.blocked() || !this.dragging) return;
        const dx = this.mouse.x - this.pressAt.x;
        if (Math.abs(dx) > 6) this.dragMoved = true;
        const unitsPerPixel = this.cam.size / Math.max(1, this.engine.height);
        if (this.dragMoved) this.scrollTo(this.dragFrom - dx * unitsPerPixel / SPACING);
    }

    private pointerDown(e: PointerEvent): void {
        if (e.button !== 0 || this.blocked()) return;
        this.mouse = this.at(e);
        try { this.engine.canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
        this.cam.apply(this.engine.width, this.engine.height);
        this.updateHover(); // a tap has no hover before it
        this.pressAt = { ...this.mouse };
        this.pressed = this.buttonAt(this.mouse.x, this.mouse.y);
        if (this.pressed) this.pressed.setPressed(true);
        else if (this.onRoad && this.settled) {
            this.dragging = true;
            this.dragMoved = false;
            this.dragFrom = this.scrollTarget;
        }
    }

    private pointerUp(e: PointerEvent): void {
        if (e.button !== 0) return;
        this.mouse = this.at(e);
        if (this.pressed) {
            const p = this.pressed;
            p.setPressed(false);
            this.pressed = null;
            if (!this.blocked() && this.buttonAt(this.mouse.x, this.mouse.y) === p) this.activate(p.action || p.id);
        } else if (this.dragging) {
            this.dragging = false;
            if (this.dragMoved) this.scrollTo(Math.round(this.scrollTarget));
            else {
                const step = this.road.stepAt(this.planeAt(this.mouse.x, this.mouse.y));
                if (step >= 0) this.pickOnRoad(step);
            }
        } else if (!this.blocked() && !this.onRoad && this.settled && this.boardHovered) this.setRoad(true);
        if (e.pointerType !== 'mouse') this.mouse = { x: -1, y: -1 }; // a finger leaves no hover behind
    }

    private pointerCancel(): void {
        this.pressed?.setPressed(false);
        this.pressed = null;
        if (this.dragging) {
            this.dragging = false;
            this.scrollTo(Math.round(this.scrollTarget));
        }
        this.mouse = { x: -1, y: -1 };
    }

    private wheel(e: WheelEvent): void {
        e.preventDefault();
        if (this.blocked() || !this.onRoad) return;
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (d === 0) return;
        // a mouse wheel notch is one step; a trackpad's stream of small deltas adds up to steps
        const notch = e.deltaMode !== 0 || Math.abs(d) >= 50;
        if (!notch) {
            this.wheelSum += d;
            const now = performance.now();
            if (Math.abs(this.wheelSum) < 60 || now - this.wheelAt < 160) return;
            this.wheelAt = now;
        }
        const dir = (notch ? d : this.wheelSum) > 0 ? 1 : -1;
        this.wheelSum = 0;
        this.scrollTo(Math.round(this.scrollTarget) + dir);
    }

    private key(e: KeyboardEvent): void {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
        if (!this.engine.input.enabled) return;
        if (e.code === 'F8' && import.meta.env.DEV && !e.repeat) { // dev unlock, never in production builds
            e.preventDefault();
            this.host.onToggleAllRealms();
            return;
        }
        if (e.code === 'KeyL' && !e.repeat) { this.lookOn = !this.lookOn; return; } // same toggle as the match
        if (this.panels.isOpen) {
            if (e.code === 'Escape' && !e.repeat) this.panels.close();
            return;
        }
        const enter = e.code === 'Enter' || e.code === 'NumpadEnter';
        if (e.code === 'Escape' && this.onRoad) this.setRoad(false);
        else if (this.onRoad && (e.code === 'ArrowRight' || e.code === 'KeyD')) this.scrollTo(Math.round(this.scrollTarget) + 1);
        else if (this.onRoad && (e.code === 'ArrowLeft' || e.code === 'KeyA')) this.scrollTo(Math.round(this.scrollTarget) - 1);
        else if (this.onRoad && this.settled && !e.repeat && enter) this.pickOnRoad(Math.round(this.scrollTarget));
        else if (!this.onRoad && this.settled && !e.repeat && enter) this.activate('play');
    }

    // ---------- drawing ----------

    render(renderer: THREE.WebGLRenderer, cssW: number, cssH: number): void {
        if (!this.loaded || this.disposed) {
            renderer.setRenderTarget(null);
            renderer.setClearColor(0x000000, 1);
            renderer.clear();
            return;
        }
        this.cam.apply(cssW, cssH);
        // the sun's shadow box follows the view
        this.sun.target.position.copy(this.cam.focus);
        this.sun.position.copy(this.cam.focus).addScaledVector(this.sunDir, -70);
        this.moon.target.position.copy(this.cam.focus);
        this.moon.position.copy(this.cam.focus).addScaledVector(this.moonDir, -70);
        this.sun.castShadow = renderer.shadowMap.enabled;
        this.look.render(renderer, this.world, this.cam.camera, cssW, cssH, this.time, {
            look: this.lookOn,
            normals: this.engine.quality !== 'low',
            glow: true,
            background: this.sky,
            exposure: 1.15,
        });
    }

    /** the UI scene, into whatever pass the world was just drawn in (opaque, normals, or the transparent overlay) */
    private drawUi(r: THREE.WebGLRenderer): void {
        if (this.inUi) return;
        this.inUi = true;
        const auto = r.autoClear;
        r.autoClear = false;
        this.uiScene.overrideMaterial = this.world.overrideMaterial;
        r.render(this.uiScene, this.cam.camera);
        this.uiScene.overrideMaterial = null;
        r.autoClear = auto;
        this.inUi = false;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const off of this.offs) off();
        this.offs = [];
        this.releaseEsc?.();
        this.releaseEsc = null;
        const canvas = this.engine.canvas;
        canvas.style.cursor = '';
        canvas.style.touchAction = this.touchAction;
        this.root.remove();
        this.style.remove();
        this.anims.clear();
        this.world.onAfterRender = () => { /* gone */ };
        const geos = new Set<THREE.BufferGeometry>();
        const mats = new Set<THREE.Material>();
        for (const scene of [this.world, this.uiScene]) {
            scene.traverse((o) => {
                if (o instanceof Text3D) { o.dispose(); return; }
                const m = o as THREE.Mesh;
                if (m.isMesh) {
                    geos.add(m.geometry);
                    for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
                }
                const l = o as THREE.DirectionalLight;
                if (l.isLight && l.shadow) l.shadow.dispose();
            });
        }
        // shared model geometry and textures are only released from the GPU; three uploads them again if a match uses them
        for (const g of geos) g.dispose();
        for (const m of mats) {
            for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
            m.dispose();
        }
        this.look.dispose();
        this.world.clear();
        this.uiScene.clear();
    }
}
