// The UI's sounds, for every kit control at once: a bouncy "boop" when you press a button or a card, a softer one
// for chips, tabs and segments, and a faint tick when the mouse moves onto something you can press.
// Nothing on touch moves; the engine's volume setting applies (its output carries it). data-sfx="off" keeps one quiet.

import type { Sound } from '../../engine';

const LOUD = '.wk-btn, .wk-card, .wk-switch, .wk-swatch, .wk-banner';
const SOFT = '.wk-chip, .wk-tab, .wk-seg__opt';
const ANY = LOUD + ', ' + SOFT;

export const uiSfx = {
    press(s: Sound): void { s.tone(520, 0.09, 'triangle', 0.07, 780); s.tone(1040, 0.05, 'sine', 0.02, null, 0.02); },
    soft(s: Sound): void { s.tone(880, 0.05, 'triangle', 0.04, 1180); },
    hover(s: Sound): void { s.tone(1560, 0.025, 'sine', 0.012); },
    /** something good opened (a screen, a lobby) */
    open(s: Sound): void { s.tone(660, 0.07, 'triangle', 0.05, 990); s.tone(990, 0.08, 'triangle', 0.04, 1320, 0.06); },
};

function target(e: Event): HTMLElement | null {
    const el = (e.target as Element | null)?.closest?.(ANY) as HTMLElement | null;
    if (!el || (el as HTMLButtonElement).disabled || el.classList.contains('is-off') || el.closest('[data-sfx="off"]')) return null;
    return el;
}

function play(s: Sound, el: HTMLElement): void {
    if (el.matches(SOFT)) uiSfx.soft(s); else uiSfx.press(s);
}

/** listen on the UI layer; returns the function that stops it */
export function bindUiSounds(root: HTMLElement, sound: Sound): () => void {
    let hovered: Element | null = null, lastHover = 0;
    const down = (e: PointerEvent) => { const el = target(e); if (el) play(sound, el); };
    // Enter or Space on a focused button: a click with no pointer
    const click = (e: MouseEvent) => { if (e.detail !== 0) return; const el = target(e); if (el) play(sound, el); };
    const over = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse') return;
        const el = target(e);
        if (el === hovered) return;
        hovered = el;
        const now = performance.now();
        if (el && now - lastHover > 60) { lastHover = now; uiSfx.hover(sound); }
    };
    root.addEventListener('pointerdown', down, true);
    root.addEventListener('click', click, true);
    root.addEventListener('pointerover', over);
    return () => {
        root.removeEventListener('pointerdown', down, true);
        root.removeEventListener('click', click, true);
        root.removeEventListener('pointerover', over);
    };
}
