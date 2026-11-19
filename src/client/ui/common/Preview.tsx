// A big turning avatar you can spin with a drag: the main menu, the Locker and Inspect use it.
// It waves when it first appears, as in the old game; `waveEvery` waves again every so many seconds (the main menu).

import { useEffect, useRef } from 'react';
import { createAvatarPreview, type AvatarConfig, type AvatarPreview } from '../../engine';
import { useApp } from '../app';
import { Icon } from '../../icons/Icon';

export function Preview({ cfg, label = 'Your avatar, drag to spin', waveEvery = 0, hint = true }: { cfg: AvatarConfig; label?: string; waveEvery?: number; hint?: boolean }) {
    const { engine } = useApp();
    const canvas = useRef<HTMLCanvasElement>(null);
    const pv = useRef<AvatarPreview | null>(null);
    useEffect(() => {
        const c = canvas.current;
        if (!c) return;
        let p: AvatarPreview;
        try { p = createAvatarPreview(c, cfg); } catch (e) { console.warn('preview', e); return; }
        pv.current = p;
        const timers: ReturnType<typeof setTimeout>[] = [];
        const wave = () => { p.emote('wave'); timers.push(setTimeout(() => p.emote(null), 2500)); };
        wave();
        const again = waveEvery > 0 ? setInterval(wave, waveEvery * 1000) : 0;
        const off = engine.onFrame((dt) => p.tick(dt));
        return () => { for (const t of timers) clearTimeout(t); if (again) clearInterval(again); off(); p.dispose(); pv.current = null; };
        // the preview is made once; set() below keeps it up to date
    }, [engine]);
    useEffect(() => { pv.current?.set(cfg); }, [cfg]);
    return (
        <div className="wt-stage">
            <canvas ref={canvas} aria-label={label} />
            {hint && <div className="wt-stage__hint" aria-hidden="true"><Icon name="spin" tone="flat" />Drag to spin</div>}
        </div>
    );
}
