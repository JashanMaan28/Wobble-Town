// Input as actions. Game code asks "is jump held?", "was use pressed?", "how far did the camera turn?",
// never about raw keys. Keyboard + mouse, a gamepad and the touch controls all feed the same actions.
//
//   move      the walking stick, x = right, y = forward, length 0..1          input.readMove()
//   look      camera turn since the last frame: x = yaw, y = pitch (radians)  input.look
//   zoom      wheel / pinch / I-O keys since the last frame (steps, + = out)  input.zoom
//   buttons   named actions (built in: see DEFAULT_BINDINGS; minigames add their own with bind())
//
// Pressed edges (`pressed('use')`) are kept until the next fixed step reads them, so a quick tap is never lost.

import { TouchControls } from './touch';

export type Action = string;

export const DEFAULT_BINDINGS: Record<Action, string[]> = {
    forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA'], right: ['KeyD'],
    turnLeft: ['ArrowLeft'], turnRight: ['ArrowRight'],
    jump: ['Space'], use: ['KeyE'], sprint: ['ShiftLeft', 'ShiftRight'], shiftLock: ['ControlLeft', 'ControlRight'],
    zoomIn: ['KeyI'], zoomOut: ['KeyO'],
    emote1: ['Digit1'], emote2: ['Digit2'], emote3: ['Digit3'], emote4: ['Digit4'], emote5: ['Digit5'],
    chat: ['Slash', 'Enter'], menu: ['Escape'], players: ['Tab'], horn: ['KeyH'],
};

/** keys whose browser default (scrolling, focus moves) the game stops */
const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Slash']);

export interface InputOptions {
    /** camera sensitivity */
    sens: () => number;
    /** left-drag turns the camera too */
    leftDrag: () => boolean;
}

export type Off = () => void;

export class Input {
    /** camera turn since the last frame (radians): add x to yaw, y to pitch */
    readonly look = { x: 0, y: 0 };
    /** zoom steps since the last frame (+ = out); one wheel notch is 1 */
    zoom = 0;
    /** false while a menu is open: nothing reads as held or pressed */
    enabled = true;
    /** the game wants the mouse locked (first person, shift lock, a shooter) */
    wantLock = false;
    /** the arrow keys (turnLeft / turnRight) turn the camera; a car turns this off and steers with them */
    arrowsTurnCamera = true;
    readonly touch: TouchControls;

    private bindings = new Map<Action, string[]>();
    private codeTo = new Map<string, Action[]>();
    private keys = new Set<string>();
    private captured = new Map<string, number>();
    private heldExtra = new Map<Action, number>();   // touch buttons and gamepad, by action
    private pressedSet = new Set<Action>();
    private listeners = new Map<Action, Set<() => void>>();
    private dragBtn = -1;
    private dragMoved = 0;
    private dragLocked = false;
    private padPrev = new Map<number, boolean>();
    /** a gamepad is plugged in (only then are they polled) */
    private pads = 0;
    private readonly moveOut = { x: 0, y: 0 };
    private offs: (() => void)[] = [];

    constructor(readonly canvas: HTMLCanvasElement, private opts: InputOptions, touchRoot: HTMLElement = document.body) {
        for (const [a, codes] of Object.entries(DEFAULT_BINDINGS)) this.bind(a, codes);
        this.touch = new TouchControls(this, canvas, touchRoot);
        const on = <K extends keyof WindowEventMap | 'pointerlockchange'>(t: EventTarget, ev: K, fn: (e: K extends keyof WindowEventMap ? WindowEventMap[K] : Event) => void, o?: AddEventListenerOptions) => {
            t.addEventListener(ev, fn as EventListener, o);
            this.offs.push(() => t.removeEventListener(ev, fn as EventListener, o));
        };
        on(window, 'keydown', (e) => this.keyDown(e));
        on(window, 'keyup', (e) => { this.keys.delete(e.code); });
        on(window, 'blur', () => this.clear());
        on(canvas, 'contextmenu', (e) => e.preventDefault());
        on(canvas, 'mousedown', (e) => this.mouseDown(e));
        on(window, 'mouseup', (e) => this.mouseUp(e));
        on(window, 'mousemove', (e) => this.mouseMove(e));
        on(canvas, 'wheel', (e) => { e.preventDefault(); if (this.enabled) this.zoom += e.deltaY > 0 ? 1 : -1; }, { passive: false });
        on(document, 'pointerlockchange', () => { if (!this.locked) this.dragLocked = false; });
        on(window, 'gamepadconnected', () => { this.pads++; });
        on(window, 'gamepaddisconnected', () => { this.pads = Math.max(0, this.pads - 1); });
    }

    // ---------- bindings ----------
    /** bind an action to key codes (KeyboardEvent.code); replaces its old keys */
    bind(action: Action, codes: string[]): void {
        this.unbind(action);
        this.bindings.set(action, codes);
        for (const c of codes) { const l = this.codeTo.get(c) ?? []; l.push(action); this.codeTo.set(c, l); }
    }

    unbind(action: Action): void {
        const old = this.bindings.get(action);
        if (!old) return;
        for (const c of old) { const l = this.codeTo.get(c); if (l) this.codeTo.set(c, l.filter((a) => a !== action)); }
        this.bindings.delete(action);
    }

    keysOf(action: Action): readonly string[] { return this.bindings.get(action) ?? []; }

    /**
     * Bind several actions for a while (a minigame's own keys, or the built-in ones moved elsewhere).
     * Returns a function that puts every one of them back the way it was, including keys the player chose.
     */
    pushBindings(map: Record<Action, string[]>): () => void {
        const before = new Map<Action, string[] | undefined>();
        for (const [a, codes] of Object.entries(map)) { before.set(a, this.bindings.get(a)?.slice()); this.bind(a, codes); }
        return () => { for (const [a, codes] of before) { if (codes) this.bind(a, codes); else this.unbind(a); } };
    }

    /**
     * Claim keys the UI normally takes (Enter opens chat, Escape opens the menu): while claimed, the UI
     * leaves them alone and only your bound actions see them. For a results card that wants Enter.
     * Returns a function that gives them back. Always give them back when the card closes.
     */
    capture(codes: string[]): () => void {
        for (const c of codes) this.captured.set(c, (this.captured.get(c) ?? 0) + 1);
        let done = false;
        return () => {
            if (done) return; done = true;
            for (const c of codes) { const n = (this.captured.get(c) ?? 1) - 1; if (n > 0) this.captured.set(c, n); else this.captured.delete(c); }
        };
    }
    /** has a game claimed this key (KeyboardEvent.code)? The UI asks before handling it. */
    isCaptured(code: string): boolean { return this.enabled && this.captured.has(code); }

    // ---------- reading ----------
    held(action: Action): boolean {
        if (!this.enabled) return false;
        if ((this.heldExtra.get(action) ?? 0) > 0) return true;
        const codes = this.bindings.get(action);
        if (codes) for (const c of codes) if (this.keys.has(c)) return true;
        return false;
    }

    /** pressed since the last fixed step */
    pressed(action: Action): boolean { return this.enabled && this.pressedSet.has(action); }

    /** call `fn` the moment the action is pressed (for things that happen at once, like opening chat) */
    onPress(action: Action, fn: () => void): Off {
        let s = this.listeners.get(action);
        if (!s) this.listeners.set(action, s = new Set());
        s.add(fn);
        return () => { s.delete(fn); };
    }

    /** the walking direction: keys, the touch stick or a gamepad stick. x = right, y = forward, length <= 1 */
    readMove(): { x: number; y: number } {
        const o = this.moveOut;
        o.x = 0; o.y = 0;
        if (!this.enabled) return o;
        if (this.held('forward')) o.y += 1;
        if (this.held('back')) o.y -= 1;
        if (this.held('left')) o.x -= 1;
        if (this.held('right')) o.x += 1;
        const t = this.touch.stick;
        if (t.x || t.y) { o.x = t.x; o.y = -t.y; }
        const pads = this.pads && navigator.getGamepads ? navigator.getGamepads() : [];
        for (const gp of pads) {
            if (!gp) continue;
            const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
            if (Math.hypot(ax, ay) > 0.18) { o.x = ax; o.y = -ay; }
        }
        const l = Math.hypot(o.x, o.y);
        if (l > 1) { o.x /= l; o.y /= l; }
        return o;
    }

    /** a button press from code (touch buttons, the UI, tests) */
    press(action: Action): void {
        if (!this.enabled) return;
        this.pressedSet.add(action);
        const s = this.listeners.get(action);
        if (s) for (const fn of [...s]) fn();
    }

    /** hold or release an action from code (touch buttons, gamepad, tests) */
    setHeld(action: Action, on: boolean, source = 1): void {
        const was = this.heldExtra.get(action) ?? 0, bit = source;
        const now = on ? was | bit : was & ~bit;
        this.heldExtra.set(action, now);
        if (on && !(was & bit) && !was) this.press(action);
    }

    get locked(): boolean { return document.pointerLockElement === this.canvas; }

    lockPointer(): void {
        try { const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined; if (r && typeof r.catch === 'function') r.catch(() => { /* plain dragging still works */ }); } catch { /* not allowed */ }
    }

    // ---------- the engine calls these ----------
    /** every frame, before the scene updates: gamepad buttons and sticks, camera keys */
    beginFrame(dt: number): void {
        if (!this.enabled) { this.look.x = this.look.y = 0; this.zoom = 0; }
        const sens = this.opts.sens();
        const k = dt * 60;
        if (this.arrowsTurnCamera && this.held('turnLeft')) this.look.x += 0.045 * sens * k;
        if (this.arrowsTurnCamera && this.held('turnRight')) this.look.x -= 0.045 * sens * k;
        if (this.held('zoomIn')) this.zoom -= 0.22 * k;    // 1.03 per step, in 1.15 wheel steps
        if (this.held('zoomOut')) this.zoom += 0.22 * k;
        const pads = this.pads && navigator.getGamepads ? navigator.getGamepads() : [];
        let jump = false, use = false;
        for (const gp of pads) {
            if (!gp) continue;
            const rx = gp.axes[2] || 0, ry = gp.axes[3] || 0;
            if (Math.abs(rx) > 0.15) this.look.x -= rx * 0.05 * sens * k;
            if (Math.abs(ry) > 0.15) this.look.y += ry * 0.035 * sens * k;
            if (gp.buttons[0]?.pressed) jump = true;
            if (gp.buttons[2]?.pressed) use = true;
        }
        this.padButton(0, 'jump', jump);
        this.padButton(2, 'use', use);
        // the mouse lock follows what the game wants (and a camera drag in progress)
        if (!this.wantLock && !this.dragLocked && this.locked) document.exitPointerLock();
    }

    /** after the frame is drawn: the frame's look and zoom are used up */
    endFrame(): void { this.look.x = 0; this.look.y = 0; this.zoom = 0; }

    /** after every fixed step: presses are used up */
    endStep(): void { this.pressedSet.clear(); }

    /** forget everything held (window lost focus, a menu opened) */
    clear(): void {
        this.keys.clear(); this.heldExtra.clear(); this.pressedSet.clear(); this.dragBtn = -1;
        this.touch.release();
    }

    dispose(): void {
        for (const off of this.offs) off();
        this.offs = [];
        this.touch.dispose();
        if (this.locked) document.exitPointerLock();
    }

    /** turning the camera with touch (look drag) */
    addLook(dYaw: number, dPitch: number): void { if (this.enabled) { this.look.x += dYaw; this.look.y += dPitch; } }
    addZoom(steps: number): void { if (this.enabled) this.zoom += steps; }

    // ---------- events ----------
    private padButton(i: number, action: Action, on: boolean): void {
        if ((this.padPrev.get(i) ?? false) === on) return;
        this.padPrev.set(i, on);
        this.setHeld(action, on, 2);
    }

    private typing(): boolean {
        const a = document.activeElement as HTMLElement | null;
        return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
    }

    private keyDown(e: KeyboardEvent): void {
        if (!this.enabled || this.typing()) return;
        if (PREVENT.has(e.code)) e.preventDefault();
        const first = !this.keys.has(e.code);
        this.keys.add(e.code);
        if (e.repeat || !first) return;
        const acts = this.codeTo.get(e.code);
        if (acts) for (const a of acts) this.press(a);
    }

    private mouseDown(e: MouseEvent): void {
        this.canvas.focus?.();
        if (!this.enabled) return;
        if (e.button === 2 || (e.button === 0 && this.opts.leftDrag())) { this.dragBtn = e.button; this.dragMoved = 0; }
        if (this.wantLock && !this.locked) this.lockPointer();
        this.press(e.button === 0 ? 'mouse0' : e.button === 2 ? 'mouse2' : 'mouse' + e.button);
        this.setHeld(e.button === 0 ? 'mouse0' : e.button === 2 ? 'mouse2' : 'mouse' + e.button, true, 4);
    }

    private mouseUp(e: MouseEvent): void {
        this.setHeld(e.button === 0 ? 'mouse0' : e.button === 2 ? 'mouse2' : 'mouse' + e.button, false, 4);
        if (e.button !== this.dragBtn) return;
        this.dragBtn = -1;
        // the drag is over: give the cursor back where it was
        if (this.dragLocked && !this.wantLock && this.locked) document.exitPointerLock();
        this.dragLocked = false;
    }

    private mouseMove(e: MouseEvent): void {
        if (!this.enabled) return;
        if (Math.abs(e.movementX) > 200 || Math.abs(e.movementY) > 200) return;
        const locked = this.locked;
        if (this.dragBtn >= 0 && !locked && !this.dragLocked) {
            // the start of a camera drag: hide the cursor and pin it (a plain click doesn't lock)
            this.dragMoved += Math.abs(e.movementX) + Math.abs(e.movementY);
            if (this.dragMoved > 3) { this.dragLocked = true; this.lockPointer(); }
        }
        if (locked || this.dragBtn >= 0) {
            const s = this.opts.sens();
            this.look.x -= e.movementX * 0.0045 * s;
            this.look.y += e.movementY * 0.0035 * s;
        }
    }
}
