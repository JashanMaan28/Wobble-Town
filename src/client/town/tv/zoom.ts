// Watching Wobble TV up close: the camera fills the view with the screen, a bar under it changes the channel
// (◀ ▶, or A / D and the arrow keys) and closes it (Close, E or Esc). On CH 4 the bar lists every match people are
// playing with a Watch button (↑ / ↓ pick one, Enter watches). Watching one from here brings you back to the TV
// when you stop. The bar is plain DOM in the kit's classes (the town doesn't use React).

import * as THREE from 'three';
import { closeLobby, gameStore } from '../../state/game';
import { toast } from '../../state/hud';
import { GAMES } from '../../../shared/games';
import type { Seat } from '../build';
import { LIVE_ICON, liveKey, liveMatches, type LiveMatch } from './board';
import { CHANNELS, TV } from './logic';
import { kitColor, readKit } from './paint';
import type { WobbleTv } from './index';

const CSS = `
.wt-tvz { position: fixed; left: 0; right: 0; bottom: calc(var(--wk-safe-b, 10px) + 4px); z-index: 30; display: flex; flex-direction: column-reverse; align-items: center; gap: 8px; pointer-events: none; padding: 0 var(--wk-safe-l, 10px); }
.wt-tvz__bar { pointer-events: auto; display: flex; align-items: center; gap: 8px; padding: 6px 8px; flex-wrap: wrap; justify-content: center; }
.wt-tvz__bar .wk-btn { margin: 0; }
.wt-tvz__name { min-width: 170px; text-align: center; font-weight: 700; font-size: var(--wk-fs-lg, 20px); white-space: nowrap; }
.wt-tvz__name b { margin-right: 6px; }
.wt-tvz__live { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; max-width: min(900px, calc(100vw - 24px)); }
.wt-tvz__live .wk-btn { margin: 0 0 5px; }
.wt-tvz__live small { margin-left: 4px; opacity: 0.85; font-weight: 600; }
.wt-tvz__none { pointer-events: auto; }
@media (max-width: 520px) { .wt-tvz__name { min-width: 0; font-size: var(--wk-fs, 16px); } }
`;
let cssAdded = false;

export class Zoom {
    on = false;
    /** the match picked on the live board */
    sel = 0;
    private release: (() => void) | null = null;
    private offPhase: (() => void) | null = null;
    private seat: Seat | null = null;
    private pos = new THREE.Vector3();
    private look = new THREE.Vector3();
    private want = new THREE.Vector3();
    private wantLook = new THREE.Vector3();
    private root: HTMLDivElement | null = null;
    private nameEl: HTMLDivElement | null = null;
    private liveEl: HTMLDivElement | null = null;
    private uiKey = '';
    private uiT = 0;
    private barH = 70;
    private L: LiveMatch[] = [];
    private hidden: string[] = [];
    private ret: { off: () => void; timer: ReturnType<typeof setTimeout> } | null = null;

    constructor(private tv: WobbleTv, private onChange: () => void) {}

    open(): void {
        const town = this.tv.town, eng = town.engine;
        if (this.on || !eng || gameStore.getState().phase !== 'town') return;
        this.on = true; this.sel = 0; this.uiKey = ''; this.uiT = 0;
        const cam = town.camera;
        this.pos.copy(cam.position);
        cam.getWorldDirection(this.look); this.look.multiplyScalar(10).add(cam.position);
        this.seat = town.me.seat;
        this.release = town.takeOver({
            // you stay where you are (and land, if you got up off the sofa)
            step: (dt) => { const me = town.me; if (!me.seat) me.walk(dt, 0, 0, false); },
            camera: (dt, _a, c) => this.camera(dt, c),
            prompt: () => null,
            hideMe: true, wantLock: false,
        });
        if (document.pointerLockElement) document.exitPointerLock();
        const t = eng.input.touch;
        this.hidden = ['jump', 'sprint', 'zoomIn', 'zoomOut'];
        for (const a of this.hidden) t.showBuiltIn(a, false);
        this.mount();
        addEventListener('keydown', this.key, true);
        // a match starting (a party leader, the lobby) takes you away: close it
        this.offPhase = gameStore.subscribe((g) => { if (g.phase !== 'town') this.close(); });
        eng.sound.pop();
        this.onChange();
    }

    close(): void {
        if (!this.on) return;
        this.on = false;
        removeEventListener('keydown', this.key, true);
        this.offPhase?.(); this.offPhase = null;
        this.release?.(); this.release = null;
        const town = this.tv.town, eng = town.engine;
        // back on the sofa if you came from there
        if (this.seat && !this.seat.by) town.me.sit(this.seat);
        this.seat = null;
        if (eng) for (const a of this.hidden) eng.input.touch.showBuiltIn(a, true);
        this.root?.remove(); this.root = this.nameEl = this.liveEl = null;
        this.onChange();
    }

    /**
     * The screen (with its bezel) fills the room between the town HUD's top row and the bar underneath, and at most
     * 84% of the width (the HUD's buttons are down the right-hand side).
     */
    private camera(dt: number, c: THREE.PerspectiveCamera): void {
        const H = Math.max(1, this.tv.town.engine?.height ?? 720);
        const top = Math.min(100, Math.max(60, H * 0.17)), bot = this.barH + 12, room = Math.max(H * 0.3, H - top - bot);
        const f = room / H, y0 = 1 - 2 * (top + room / 2) / H;
        const t = Math.tan(c.fov * Math.PI / 360), d = Math.max((TV.h + 0.9) / (2 * f * t), (TV.w + 0.9) / (2 * 0.84 * t * c.aspect));
        const yc = TV.y - y0 * d * t;
        this.want.set(TV.x, yc, TV.z + d); this.wantLook.set(TV.x, yc, TV.z);
        const k = 1 - Math.pow(0.0015, dt);
        this.pos.lerp(this.want, k); this.look.lerp(this.wantLook, k);
        c.position.copy(this.pos); c.lookAt(this.look);
    }

    // ---------- the bar ----------
    private mount(): void {
        if (!cssAdded) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); cssAdded = true; }
        const root = document.createElement('div');
        root.className = 'wk wt-tvz';
        root.dataset.sfx = 'off';
        const bar = document.createElement('div');
        bar.className = 'wt-tvz__bar wk-plate wk-plate--pill';
        const btn = (cls: string, label: string, title: string, fn: () => void) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'wk-btn ' + cls; b.textContent = label; b.title = title;
            b.addEventListener('click', (e) => { e.preventDefault(); this.tv.town.engine?.sound.click(); fn(); });
            return b;
        };
        const prev = btn('wk-btn--icon wk-btn--sm wk-btn--sky', '◀', 'Previous channel (A)', () => this.tv.next(-1));
        prev.dataset.tv = 'prev';
        const name = document.createElement('div'); name.className = 'wt-tvz__name';
        const next = btn('wk-btn--icon wk-btn--sm wk-btn--sky', '▶', 'Next channel (D)', () => this.tv.next(1));
        next.dataset.tv = 'next';
        const close = btn('wk-btn--sm wk-btn--berry', 'Close', 'Close (Esc)', () => this.close());
        close.dataset.tv = 'close';
        bar.append(prev, name, next, close);
        const live = document.createElement('div'); live.className = 'wt-tvz__live';
        root.append(bar, live);
        document.body.appendChild(root);
        this.root = root; this.nameEl = name; this.liveEl = live;
        this.ui();
    }

    /** the bar's channel name and the live board's buttons (rebuilt only when something changed) */
    ui(): void {
        const nm = this.nameEl, box = this.liveEl;
        if (!nm || !box) return;
        const C = CHANNELS[this.tv.ch]!, k = readKit();
        nm.replaceChildren();
        const b = document.createElement('b'); b.style.color = kitColor(k, C.col); b.textContent = `CH ${this.tv.ch + 1}`;
        nm.append(b, C.name);
        if (C.id !== 'live') { box.replaceChildren(); this.uiKey = ''; return; }
        const net = this.tv.town.remotes.attached, on = net?.status === 'on';
        const L = this.list();
        this.sel = Math.max(0, Math.min(this.sel, L.length - 1));
        const key = liveKey(L, this.sel, on);
        if (key === this.uiKey && box.childElementCount) return;
        this.uiKey = key;
        box.replaceChildren();
        if (!L.length) {
            const d = document.createElement('div'); d.className = 'wt-tvz__none wk-plate';
            d.textContent = on ? 'Nothing on right now. Start a match and it shows up here.' : 'Not connected to the multiplayer server.';
            box.append(d);
            return;
        }
        L.slice(0, 6).forEach((r, n) => {
            const bt = document.createElement('button');
            bt.type = 'button'; bt.className = 'wk-btn wk-btn--sm ' + (n === this.sel ? 'wk-btn--sun' : 'wk-btn--paper');
            bt.dataset.n = String(n); bt.disabled = r.mine;
            bt.append(`${LIVE_ICON[r.g] ?? ""} ${GAMES[r.g].name} · ${r.members.length}`);
            const s = document.createElement('small'); s.textContent = r.mine ? 'you\'re in it' : 'Watch';
            bt.append(s);
            bt.addEventListener('click', (e) => { e.preventDefault(); this.tv.town.engine?.sound.click(); this.spectate(n); });
            box.append(bt);
        });
    }

    /** every second while up close: the board may have changed */
    frame(dt: number): void {
        if (!this.on) return;
        this.uiT -= dt;
        if (this.uiT <= 0) { this.uiT = 1; this.ui(); this.measureBar(); }
    }

    /** how tall the bar (and the live buttons) is, in CSS pixels: the screen goes above it */
    private measureBar(): void {
        const r = this.root?.getBoundingClientRect();
        if (r && r.height > 0) this.barH = Math.min(260, r.height);
    }

    list(): LiveMatch[] {
        const net = this.tv.town.remotes.attached;
        return net && net.status === 'on' ? liveMatches(net.rooms.list, net.id, this.L) : (this.L.length = 0, this.L);
    }

    // ---------- keys ----------
    private key = (e: KeyboardEvent): void => {
        const eng = this.tv.town.engine;
        if (!this.on || !eng || !eng.input.enabled) return;
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        const c = e.code, live = CHANNELS[this.tv.ch]!.id === 'live';
        let done = true;
        if (c === 'ArrowLeft' || c === 'KeyA') { if (!e.repeat) { eng.sound.click(); this.tv.next(-1); } }
        else if (c === 'ArrowRight' || c === 'KeyD') { if (!e.repeat) { eng.sound.click(); this.tv.next(1); } }
        else if (live && (c === 'ArrowUp' || c === 'KeyW')) { this.sel = Math.max(0, this.sel - 1); this.ui(); this.onChange(); }
        else if (live && (c === 'ArrowDown' || c === 'KeyS')) { this.sel = Math.min(this.sel + 1, Math.max(0, Math.min(5, this.list().length - 1))); this.ui(); this.onChange(); }
        else if (live && (c === 'Enter' || c === 'NumpadEnter')) { if (!e.repeat) this.spectate(this.sel); }
        else if (c === 'KeyE' || c === 'Escape') { if (!e.repeat) this.close(); }
        else done = false;
        if (done) { e.preventDefault(); e.stopImmediatePropagation(); }
    };

    // ---------- watching a match from the board ----------
    spectate(n: number): void {
        const net = this.tv.town.remotes.attached, r = this.list()[n];
        if (!net || net.status !== 'on' || !r || r.mine) return;
        if (gameStore.getState().phase !== 'town') { toast('Leave your game first (Esc → Leave)', 2200); return; }
        this.close();
        closeLobby();
        // the card table is right here in the café: no need to come back
        if (r.g !== 'cards') this.comeBack();
        net.rooms.watch(r.g, r.room);
        toast(`Watching ${GAMES[r.g].name}`, 1600);
    }

    /** when you stop watching, you're back on the sofa side of the TV, up close again */
    private comeBack(): void {
        this.ret?.off(); if (this.ret) clearTimeout(this.ret.timer);
        let armed = false;
        const off = gameStore.subscribe((s) => {
            if (s.phase !== 'town') { armed = true; return; }
            if (!armed) return;
            stop();
            const town = this.tv.town;
            town.teleport(TV.x, 0.6, TV.z + 6.5, Math.PI);
            town.rig.yaw = 0; town.rig.pitch = 0.12;
            setTimeout(() => { if (gameStore.getState().phase === 'town') this.tv.openZoom(); }, 400);
        });
        // the watch never started: forget it
        const timer = setTimeout(() => { if (!armed) stop(); }, 8000);
        const stop = () => { off(); clearTimeout(timer); if (this.ret?.off === off) this.ret = null; };
        this.ret = { off, timer };
    }

    dispose(): void {
        this.close();
        if (this.ret) { this.ret.off(); clearTimeout(this.ret.timer); this.ret = null; }
    }
}
