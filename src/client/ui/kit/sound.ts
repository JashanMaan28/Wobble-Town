import type { Sound } from '../../engine';

const choice = '.wk-chip, .wk-tab, .wk-seg__opt, .wk-swatch, [role="tab"], [role="radio"]';

export function bindUiSounds(root: HTMLElement, sound: Sound): () => void {
    let lastPress = -Infinity;
    const activate = (event: MouseEvent) => {
        if (!(event.target instanceof Element)) return;
        const control = event.target.closest(`button, [role="button"], ${choice}`);
        if (!control || control.closest('[data-sfx="off"], :disabled, .is-off, [aria-disabled="true"]')) return;
        const now = performance.now();
        if (now - lastPress < 55) return;
        lastPress = now;
        if (control.matches('.wk-switch, [role="switch"]')) {
            const turningOff = control.getAttribute('aria-checked') === 'true' || control.classList.contains('is-on');
            sound.noise(0.025, 0.042, 1700, 1.3);
            sound.tone(turningOff ? 310 : 490, 0.062, 'sine', 0.042, turningOff ? 155 : 670, 0.012);
        } else if (control.matches(choice)) {
            sound.noise(0.035, 0.034, 2400, 1.6);
            sound.tone(390, 0.036, 'sine', 0.028, 280);
        } else if (control.matches('.wk-card, .wk-gamecard') || control.closest('#menu, #title') && control.matches('[aria-haspopup]')) {
            sound.noise(0.105, 0.043, 870, 0.7);
            sound.noise(0.052, 0.024, 2100, 0.9, 0.038);
        } else if (control.matches('.wk-btn, .wk-banner') || control.closest('#title, #menu, .lobby')) {
            sound.click();
        }
    };
    root.addEventListener('click', activate, true);
    return () => root.removeEventListener('click', activate, true);
}
