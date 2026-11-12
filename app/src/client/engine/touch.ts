// On-screen controls for phones and tablets, built as plain DOM: a thumbstick that appears where your
// left thumb lands, drag anywhere else to look, pinch to zoom, and round buttons on the right (jump, use,
// run, zoom). Minigames add their own buttons with addButton(). Shown only on touch devices.

import type { Action, Input } from './input';
import { isSvg, svgIcon } from '../icons/svg';

export interface TouchButtonSpec {
    /** the action it presses (held while the finger is down) */
    action: Action;
    /** a short word or a sign on the button (never an emoji: use an icon) */
    label?: string;
    /** or an <svg>…</svg> string: an icon's raw SVG text (drawn as a white sticker) or any svg markup */
    svg?: string;
    /** tap to switch on, tap again to switch off (like run) */
    toggle?: boolean;
    /** a bigger button */
    big?: boolean;
    /** where it goes: 'main' (the cluster round the jump button, the default), 'top' (the small row top right) */
    slot?: 'main' | 'top';
    /** extra CSS class names */
    className?: string;
    /** put it exactly here (CSS pixels from the right and bottom edges of the screen) and skip the automatic layout */
    pos?: { right?: number; left?: number; bottom?: number; top?: number; size?: number };
}

export interface TouchButton {
    el: HTMLButtonElement;
    show(on: boolean): void;
    /** is it showing right now (not hidden with show(false))? */
    readonly visible: boolean;
    /** grey it out by a fraction (1 = just used, 0 = ready) and optionally show text on it, like seconds left */
    setCooldown(fraction: number, label?: string): void;
    remove(): void;
}

const STICK_R = 55;

// the built-in buttons' icons: solid stickers from the icon set (see src/client/icons), imported one by one so the
// whole set stays out of the first download
import upIcon from '@phosphor-icons/core/fill/arrow-fat-up-fill.svg?raw';
import useIcon from '@phosphor-icons/core/fill/hand-tap-fill.svg?raw';
import runIcon from '@phosphor-icons/core/fill/person-simple-run-fill.svg?raw';
import plusIcon from '@phosphor-icons/core/fill/plus-fill.svg?raw';
import minusIcon from '@phosphor-icons/core/fill/minus-fill.svg?raw';

// Round glossy game buttons in the kit's look (styles/kit.css): a thick dark edge, a lighter top with a glint, a
// darker bottom and a lip under them; white sticker icons. Jump is the big yellow one, use the green one.
const CSS = `
.wt-touch { position: fixed; inset: 0; pointer-events: none; z-index: 12; user-select: none; -webkit-user-select: none; touch-action: none; display: none; }
.wt-touch.on { display: block; }
.wt-stickzone { position: absolute; left: 0; bottom: 0; width: 45vw; height: 60vh; pointer-events: auto; touch-action: none; }
.wt-stick { position: fixed; width: 128px; height: 128px; margin: -64px 0 0 -64px; border-radius: 50%; border: 4px solid var(--wk-ink, #1d2350);
  background: radial-gradient(circle at 50% 50%, rgba(255,255,255,0.08) 0 40%, rgba(29,35,80,0.42) 70%); box-shadow: inset 0 0 0 4px rgba(255,255,255,0.6), 0 6px 0 rgba(29,35,80,0.4);
  display: none; pointer-events: none; }
.wt-stick.on { display: block; }
.wt-stick.idle { display: block; opacity: 0.45; }
.wt-knob { position: absolute; left: 32px; top: 32px; width: 56px; height: 56px; border-radius: 50%; border: 4px solid var(--wk-ink, #1d2350);
  background: radial-gradient(closest-side, rgba(255,255,255,0.9) 60%, transparent 64%) 12px 7px / 18px 8px no-repeat, linear-gradient(180deg, #ffffff, #dfe4f5);
  box-shadow: inset 0 -4px 0 rgba(0,0,40,0.14), 0 5px 0 var(--wk-ink, #1d2350); }
.wt-main { position: absolute; right: max(18px, env(safe-area-inset-right)); bottom: max(18px, env(safe-area-inset-bottom)); width: 220px; height: 220px; pointer-events: none; }
.wt-top { position: absolute; right: max(14px, env(safe-area-inset-right)); top: max(84px, env(safe-area-inset-top)); display: flex; gap: 10px; pointer-events: none; }
.wt-btn { --c: #4f5cc4; --c-d: #262c70; --c-l: #7d8bf0;
  pointer-events: auto; touch-action: none; position: absolute; width: 64px; height: 64px; padding: 0; overflow: hidden; border-radius: 50%; border: 4px solid var(--wk-ink, #1d2350);
  background: radial-gradient(closest-side, rgba(255,255,255,0.85) 60%, transparent 64%) 13px 7px / 18px 8px no-repeat, linear-gradient(180deg, var(--c-l) 0%, var(--c) 48%, var(--c-d) 100%);
  box-shadow: inset 0 3px 0 rgba(255,255,255,0.4), inset 0 -5px 0 rgba(0,0,40,0.22), 0 5px 0 var(--wk-ink, #1d2350), 0 8px 12px rgba(20,24,70,0.3);
  color: #fff; font: 400 20px/1 var(--wk-font-d, 'Lilita One', system-ui, sans-serif); -webkit-text-stroke: 5px var(--wk-ink, #1d2350); paint-order: stroke fill;
  display: flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; transition: transform 80ms ease-out, box-shadow 80ms ease-out, filter 80ms; }
.wt-btn .wk-ico, .wt-btn > svg { width: 56%; height: 56%; }
.wt-btn > svg:not(.wk-ico) { filter: drop-shadow(0 2px 0 rgba(10,16,40,0.6)); }
.wt-btn.big { --c: var(--wk-sun, #ffc928); --c-d: var(--wk-sun-d, #f08a00); --c-l: var(--wk-sun-l, #ffe98a); width: 92px; height: 92px; border-width: 5px;
  background-position: 18px 10px, 0 0; background-size: 26px 10px, auto; box-shadow: inset 0 4px 0 rgba(255,255,255,0.5), inset 0 -7px 0 rgba(0,0,40,0.16), 0 7px 0 var(--wk-ink, #1d2350), 0 10px 14px rgba(20,24,70,0.3); }
.wt-btn[data-action="use"] { --c: var(--wk-leaf, #58d93f); --c-d: var(--wk-leaf-d, #1f9e2b); --c-l: var(--wk-leaf-l, #b4f58a); }
.wt-btn.down { transform: translateY(4px); filter: brightness(0.95); box-shadow: inset 0 3px 0 rgba(255,255,255,0.35), inset 0 -2px 0 rgba(0,0,40,0.2), 0 1px 0 var(--wk-ink, #1d2350); }
.wt-btn.lit { --c: var(--wk-sky, #35b4ff); --c-d: var(--wk-sky-d, #1272e0); --c-l: var(--wk-sky-l, #9fe0ff); }
.wt-btn.hide { display: none; }
.wt-btn .wt-cd { position: absolute; left: 0; right: 0; bottom: 0; height: 0; background: rgba(20,24,70,0.72); pointer-events: none; display: flex; align-items: center; justify-content: center;
  font: 400 18px var(--wk-font-d, system-ui, sans-serif); font-style: normal; color: #fff; -webkit-text-stroke: 4px var(--wk-ink, #1d2350); paint-order: stroke fill; }
.wt-btn.cooling { filter: saturate(0.6); }
.wt-top .wt-btn { position: relative; width: 48px; height: 48px; --c: #ffffff; --c-d: var(--wk-paper-3, #f3d894); --c-l: #ffffff; color: var(--wk-ink, #1d2350); -webkit-text-stroke: 0;
  background-position: 9px 5px, 0 0; background-size: 14px 6px, auto; box-shadow: inset 0 -4px 0 rgba(120,80,0,0.14), 0 4px 0 var(--wk-ink, #1d2350); }
.wt-top .wt-btn .wk-ico { width: 50%; height: 50%; fill: var(--wk-ink, #1d2350); stroke: none; filter: none; }
.wt-top .wt-btn.down { box-shadow: 0 1px 0 var(--wk-ink, #1d2350); }
.wt-main .wt-btn[data-i="0"] { right: 0; bottom: 0; }
.wt-main .wt-btn[data-i="1"] { right: 104px; bottom: 6px; }
.wt-main .wt-btn[data-i="2"] { right: 14px; bottom: 106px; }
.wt-main .wt-btn[data-i="3"] { right: 96px; bottom: 86px; }
.wt-main .wt-btn[data-i="4"] { right: 174px; bottom: 30px; }
.wt-main .wt-btn[data-i="5"] { right: 166px; bottom: 110px; }
.wt-main .wt-btn[data-i="6"] { right: 82px; bottom: 164px; }
.wt-main .wt-btn[data-i="7"] { right: 6px; bottom: 186px; }
@media (max-height: 500px) {
  .wt-btn { width: 56px; height: 56px; } .wt-btn.big { width: 80px; height: 80px; }
  .wt-main { width: 190px; height: 190px; }
  .wt-main .wt-btn[data-i="1"] { right: 90px; } .wt-main .wt-btn[data-i="2"] { bottom: 92px; } .wt-main .wt-btn[data-i="3"] { right: 84px; bottom: 76px; }
  .wt-main .wt-btn[data-i="4"] { right: 150px; } .wt-main .wt-btn[data-i="5"] { right: 142px; bottom: 96px; }
  .wt-stickzone { height: 75vh; }
}
@media (orientation: portrait) {
  .wt-stickzone { width: 55vw; height: 45vh; }
  .wt-main { bottom: max(28px, env(safe-area-inset-bottom)); }
}
@media (prefers-reduced-motion: reduce) { .wt-btn { transition: none; } }
`;

let styleAdded = false;

export class TouchControls {
    /** the stick: x right, y down, length 0..1 */
    readonly stick = { x: 0, y: 0 };
    readonly root: HTMLDivElement;
    private zone: HTMLDivElement;
    private base: HTMLDivElement;
    private knob: HTMLDivElement;
    private main: HTMLDivElement;
    private top: HTMLDivElement;
    private stickId: number | null = null;
    private ox = 0; private oy = 0;
    private looks = new Map<number, { x: number; y: number }>();
    private pinch = 0;
    private shown = false;
    private buttons: TouchButton[] = [];
    private builtIn = new Map<Action, TouchButton>();
    private offs: (() => void)[] = [];
    /** called when the controls show or hide */
    onShow: ((on: boolean) => void) | null = null;

    constructor(private input: Input, private canvas: HTMLCanvasElement, host: HTMLElement) {
        if (!styleAdded && typeof document !== 'undefined') {
            const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); styleAdded = true;
        }
        const div = (cls: string, parent: HTMLElement) => { const d = document.createElement('div'); d.className = cls; parent.appendChild(d); return d; };
        this.root = div('wt-touch', host);
        this.zone = div('wt-stickzone', this.root);
        this.base = div('wt-stick', this.root);
        this.knob = div('wt-knob', this.base);
        this.main = div('wt-main', this.root);
        this.top = div('wt-top', this.root);
        this.zone.addEventListener('pointerdown', (e) => this.stickDown(e));
        this.zone.addEventListener('pointermove', (e) => this.stickMove(e));
        this.zone.addEventListener('pointerup', (e) => this.stickUp(e));
        this.zone.addEventListener('pointercancel', (e) => this.stickUp(e));
        const on = (t: EventTarget, ev: string, fn: (e: PointerEvent) => void) => { t.addEventListener(ev, fn as EventListener); this.offs.push(() => t.removeEventListener(ev, fn as EventListener)); };
        on(canvas, 'pointerdown', (e) => this.lookDown(e));
        on(window, 'pointermove', (e) => this.lookMove(e));
        on(window, 'pointerup', (e) => this.lookUp(e));
        on(window, 'pointercancel', (e) => this.lookUp(e));
        // the built-in buttons: jump (big), use (shown when there's something to use), run (a toggle), zoom
        this.builtIn.set('jump', this.addButton({ action: 'jump', svg: upIcon, big: true }));
        const use = this.addButton({ action: 'use', svg: useIcon });
        use.show(false);
        this.builtIn.set('use', use);
        this.builtIn.set('sprint', this.addButton({ action: 'sprint', svg: runIcon, toggle: true }));
        this.builtIn.set('zoomIn', this.addButton({ action: 'zoomInTap', svg: plusIcon, slot: 'top' }));
        this.builtIn.set('zoomOut', this.addButton({ action: 'zoomOutTap', svg: minusIcon, slot: 'top' }));
        input.onPress('zoomInTap', () => input.addZoom(-2));
        input.onPress('zoomOutTap', () => input.addZoom(2));
    }

    get visible(): boolean { return this.shown; }

    show(on: boolean): void {
        if (this.shown === on) return;
        this.shown = on;
        this.root.classList.toggle('on', on);
        if (!on) this.release();
        this.onShow?.(on);
    }

    /** show or hide one of the built-in buttons ('jump', 'use', 'sprint', 'zoomIn', 'zoomOut') */
    showBuiltIn(action: Action, on: boolean): void { this.builtIn.get(action)?.show(on); }

    /** add a round button that presses (and holds) `action` */
    addButton(spec: TouchButtonSpec): TouchButton {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'wt-btn' + (spec.big ? ' big' : '') + (spec.className ? ' ' + spec.className : '');
        if (spec.svg) el.innerHTML = isSvg(spec.svg) && !spec.svg.includes('wk-ico') && spec.svg.includes('0 0 256 256') ? svgIcon(spec.svg) : spec.svg;
        else el.textContent = spec.label ?? spec.action;
        el.setAttribute('aria-label', spec.action);
        el.dataset.action = spec.action;
        const parent = spec.pos ? this.root : spec.slot === 'top' ? this.top : this.main;
        if (spec.pos) {
            el.classList.add('placed');
            const edge = (side: 'right' | 'left' | 'bottom' | 'top', v: number | undefined) => { if (v !== undefined) el.style[side] = `max(${v}px, env(safe-area-inset-${side}))`; };
            edge('right', spec.pos.right); edge('left', spec.pos.left); edge('bottom', spec.pos.bottom); edge('top', spec.pos.top);
            if (spec.pos.right === undefined && spec.pos.left !== undefined) el.style.right = 'auto';
            if (spec.pos.bottom === undefined && spec.pos.top !== undefined) el.style.bottom = 'auto';
            if (spec.pos.size) { el.style.width = el.style.height = spec.pos.size + 'px'; }
        }
        const cd = document.createElement('i');
        cd.className = 'wt-cd';
        el.appendChild(cd);
        parent.appendChild(el);
        let on = false;
        const down = (e: PointerEvent) => {
            e.preventDefault(); e.stopPropagation();
            try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
            if (spec.toggle) { on = !on; el.classList.toggle('lit', on); this.input.setHeld(spec.action, on, 8); }
            else { el.classList.add('down'); this.input.setHeld(spec.action, true, 8); }
        };
        const up = (e: PointerEvent) => { e.preventDefault(); if (!spec.toggle) { el.classList.remove('down'); this.input.setHeld(spec.action, false, 8); } };
        el.addEventListener('pointerdown', down);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('contextmenu', (e) => e.preventDefault());
        const b: TouchButton = {
            el,
            show: (v) => { el.classList.toggle('hide', !v); this.layout(); },
            get visible() { return !el.classList.contains('hide'); },
            setCooldown: (f, label) => {
                const k = Math.max(0, Math.min(1, f));
                cd.style.height = (k * 100) + '%';
                cd.textContent = k > 0 && label ? label : '';
                el.classList.toggle('cooling', k > 0);
            },
            remove: () => { this.input.setHeld(spec.action, false, 8); el.remove(); this.buttons = this.buttons.filter((x) => x !== b); this.layout(); },
        };
        this.buttons.push(b);
        this.layout();
        return b;
    }

    /** let go of everything (a menu opened, the tab lost focus) */
    release(): void {
        this.stickId = null; this.stick.x = this.stick.y = 0;
        this.base.classList.remove('on'); this.knob.style.transform = '';
        this.looks.clear(); this.pinch = 0;
        for (const b of this.buttons) if (!b.el.classList.contains('lit')) { b.el.classList.remove('down'); this.input.setHeld(b.el.dataset.action!, false, 8); }
    }

    dispose(): void {
        for (const off of this.offs) off();
        this.root.remove();
    }

    // number the visible main buttons so the CSS can place them round the jump button
    private layout(): void {
        let i = 0;
        for (const el of Array.from(this.main.children) as HTMLElement[]) { if (el.classList.contains('hide')) continue; el.dataset.i = String(i++); }
    }

    private stickDown(e: PointerEvent): void {
        e.preventDefault();
        this.show(true);
        if (this.stickId !== null) return;
        this.stickId = e.pointerId; this.ox = e.clientX; this.oy = e.clientY;
        this.base.classList.add('on'); this.base.style.left = e.clientX + 'px'; this.base.style.top = e.clientY + 'px';
        try { this.zone.setPointerCapture(e.pointerId); } catch { /* fine */ }
    }

    private stickMove(e: PointerEvent): void {
        if (e.pointerId !== this.stickId) return;
        let dx = e.clientX - this.ox, dy = e.clientY - this.oy;
        const l = Math.hypot(dx, dy);
        if (l > STICK_R) { dx *= STICK_R / l; dy *= STICK_R / l; }
        this.stick.x = dx / STICK_R; this.stick.y = dy / STICK_R;
        this.knob.style.transform = `translate(${dx}px,${dy}px)`;
    }

    private stickUp(e: PointerEvent): void {
        if (e.pointerId !== this.stickId) return;
        this.stickId = null; this.stick.x = this.stick.y = 0;
        this.base.classList.remove('on'); this.knob.style.transform = '';
    }

    private lookDown(e: PointerEvent): void {
        if (e.pointerType !== 'touch') return;
        this.show(true);
        this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.looks.size === 2) this.pinch = this.pinchDist();
    }

    private lookMove(e: PointerEvent): void {
        const p = this.looks.get(e.pointerId);
        if (!p) return;
        if (this.looks.size >= 2) {
            p.x = e.clientX; p.y = e.clientY;
            const d = this.pinchDist();
            if (this.pinch > 0 && d > 0) this.input.addZoom(Math.log(this.pinch / d) / Math.log(1.15));
            this.pinch = d;
            return;
        }
        const s = this.sens();
        this.input.addLook(-(e.clientX - p.x) * 0.008 * s, (e.clientY - p.y) * 0.006 * s);
        p.x = e.clientX; p.y = e.clientY;
    }

    private lookUp(e: PointerEvent): void {
        if (!this.looks.delete(e.pointerId)) return;
        if (this.looks.size < 2) this.pinch = 0;
    }

    private pinchDist(): number {
        const [a, b] = [...this.looks.values()];
        return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    }

    /** the engine sets this so the look drag uses the player's sensitivity */
    sens: () => number = () => 1;
}
