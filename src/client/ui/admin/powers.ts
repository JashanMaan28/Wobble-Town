// Admin powers, outside React: puts what the Powers tab switched on into the engine and the town (game speed,
// the free camera, collision boxes), the admin hotkeys, and what an admin's powers do to me (state/powers.ts has
// the switches; the town reads fly, noclip, speed and the rest itself every step).
//
// Hotkeys (admins only, and only while "Admin keys" is on):
//   anywhere   `  the admin panel      F2  free camera      F4  hide the HUD
//   in town    F  fly    N  noclip    T  teleport to the mouse pointer (or where you're looking, with the mouse locked)

import type { App } from '../../app';
import type { Off } from '../../net/types';
import type { AdminFx } from '../../../shared/protocol';
import { gameStore } from '../../state/game';
import { toast } from '../../state/hud';
import { NO_EVENT, NO_POWERS, powersStore, setPowers } from '../../state/powers';
import { systemLine } from '../../state/session';
import { uiBlocks, uiStore } from '../store';
import { closeAdmin, openAdmin } from './admin';

/** the last place the mouse was over the game, -1..1 both ways (null = never) */
let pointer: { x: number; y: number } | null = null;

/** jump to where the mouse points in town (or the middle of the screen with the mouse locked) */
export function teleportToPointer(app: App): void {
    if (gameStore.getState().phase !== 'town') { toast('Teleport works in town'); return; }
    const locked = !!document.pointerLockElement;
    const p = locked || !pointer ? { x: 0, y: 0 } : pointer;
    if (!app.town.teleportToScreen(p.x, p.y)) toast('Nothing there to stand on');
}

/** every switch back to normal (the Reset button) */
export function resetPowers(): void { powersStore.setState({ ...NO_POWERS }); }

export function bindPowers(app: App): Off {
    const { engine, town, net } = app;
    const offs: Off[] = [];

    // ---------- the switches into the engine and the town ----------
    let freecamWas = false, boxesWas = false;
    const apply = () => {
        const s = powersStore.getState(), on = s.on;
        engine.timeScale = on ? s.timeScale : 1;
        const fc = on && s.freecam;
        if (fc !== freecamWas) {
            freecamWas = fc;
            if (fc) { engine.freecam.enable(engine.scene?.camera ?? null); toast('Free camera · WASD, E/Q up and down, drag to look, Shift for speed · F2 to stop', 4000); }
            else engine.freecam.disable();
        }
        const bx = on && s.boxes;
        if (bx !== boxesWas) { boxesWas = bx; town.showBoxes(bx); }
    };
    offs.push(powersStore.subscribe(apply), () => { engine.timeScale = 1; engine.freecam.disable(); town.showBoxes(false); });
    apply();

    // ---------- where the mouse is (for T) ----------
    const move = (e: PointerEvent) => {
        const r = engine.canvas.getBoundingClientRect();
        if (r.width && r.height) pointer = { x: (e.clientX - r.left) / r.width * 2 - 1, y: -((e.clientY - r.top) / r.height * 2 - 1) };
    };
    addEventListener('pointermove', move, { passive: true });
    offs.push(() => removeEventListener('pointermove', move));

    // ---------- hotkeys ----------
    const field = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const flip = (k: 'fly' | 'noclip' | 'freecam' | 'hideHud', name: string) => {
        const v = !powersStore.getState()[k];
        setPowers({ [k]: v });
        if (k !== 'freecam' || !v) toast(`${name} ${v ? 'on' : 'off'}`, 1000);
    };
    const key = (e: KeyboardEvent) => {
        const s = powersStore.getState();
        if (!s.on || !s.hotkeys || e.repeat || e.ctrlKey || e.metaKey || e.altKey || field(e.target)) return;
        if (e.code === 'Backquote') {
            e.preventDefault();
            if (uiStore.getState().admin) closeAdmin(); else openAdmin();
            return;
        }
        if (e.code === 'F2') { e.preventDefault(); flip('freecam', 'Free camera'); return; }
        if (e.code === 'F4') { e.preventDefault(); flip('hideHud', 'Hide HUD'); return; }
        // the rest only in town, with nothing open
        const g = gameStore.getState();
        if (g.phase !== 'town' || g.lobby || uiBlocks(uiStore.getState()) || s.freecam) return;
        if (e.code === 'KeyF') { flip('fly', 'Fly'); return; }
        if (e.code === 'KeyN') { flip('noclip', 'Noclip'); return; }
        if (e.code === 'KeyT') { teleportToPointer(app); return; }
    };
    addEventListener('keydown', key);
    offs.push(() => removeEventListener('keydown', key));

    // ---------- what admins' powers do to me ----------
    const inTown = () => gameStore.getState().phase === 'town';
    const fx = (f: AdminFx) => {
        switch (f.k) {
            case 'freeze':
                powersStore.setState({ frozen: f.on });
                systemLine(f.on ? 'An admin froze you in place' : 'An admin unfroze you');
                return;
            case 'launch': if (inTown()) town.launch(f.power); return;
            case 'slay': if (inTown()) town.resetCharacter(); return;
            case 'time': town.setClock(f.min); town.clockFrozen = f.stop; return;
            case 'boom': town.celebrate(f.x, f.y, f.z); return;
            case 'world': {
                const ev = { grav: f.grav, speed: f.speed, jump: f.jump }, was = powersStore.getState().event;
                powersStore.setState({ event: ev });
                const normal = ev.grav === 1 && ev.speed === 1 && ev.jump === 1;
                if (normal && (was.grav !== 1 || was.speed !== 1 || was.jump !== 1)) systemLine('The world event is over · back to normal');
                else if (!normal) systemLine(`World event: gravity ${ev.grav}x · speed ${ev.speed}x · jump ${ev.jump}x`);
                return;
            }
            case 'note':
                systemLine(`Admin ${f.by}: ${f.text}`);
                uiStore.setState({ banner: { head: `From admin ${f.by}`, text: f.text, until: Date.now() + 8000 } });
                engine.sound.horn();
                return;
            case 'wobux':
                toast(f.delta > 0 ? `An admin gave you ${f.delta.toLocaleString('en-US')} Wobux` : `An admin took ${(-f.delta).toLocaleString('en-US')} Wobux`, 3000);
                return;
        }
    };
    offs.push(net.on('adminFx', fx));
    // a new connection starts unfrozen and with a normal world (the server sends them again if they still hold)
    offs.push(net.on('welcome', () => powersStore.setState({ frozen: false, event: { ...NO_EVENT } })));

    return () => { for (const f of offs) f(); };
}
