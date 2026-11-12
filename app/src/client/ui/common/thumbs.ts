// Avatar pictures for lists and the editor. Drawing one takes a few milliseconds, so they're made one per
// animation frame from a queue (a list of 40 people doesn't freeze the game) and kept by key.

import { useEffect, useState } from 'react';
import { fixAvatar, avatarKey, type AvatarConfig } from '../../engine';
import type { Avatar } from '../../../shared/protocol';
import { theApp } from '../app';

const done = new Map<string, string>();
const jobs: { key: string; make: () => string; cbs: ((url: string) => void)[] }[] = [];
let pumping = false;

function pump(): void {
    if (pumping) return;
    pumping = true;
    requestAnimationFrame(function step() {
        const t0 = performance.now();
        while (jobs.length && performance.now() - t0 < 8) {
            const j = jobs.shift()!;
            let url = '';
            try { url = j.make(); } catch (e) { console.warn('thumbnail', e); }
            if (url) done.set(j.key, url);
            if (done.size > 600) done.delete(done.keys().next().value!);
            for (const cb of j.cbs) cb(url);
        }
        if (jobs.length) requestAnimationFrame(step); else pumping = false;
    });
}

/** a picture made by `make`, cached under `key`; null until it's ready */
export function useThumb(key: string, make: () => string): string | null {
    const [url, setUrl] = useState<string | null>(() => done.get(key) ?? null);
    useEffect(() => {
        const hit = done.get(key);
        if (hit) { setUrl(hit); return; }
        setUrl(null);
        let alive = true;
        const cb = (u: string) => { if (alive) setUrl(u || null); };
        const j = jobs.find((x) => x.key === key);
        if (j) j.cbs.push(cb); else jobs.push({ key, make, cbs: [cb] });
        pump();
        return () => { alive = false; };
        // `make` is new every render; the key says what it draws
    }, [key]);
    return url;
}

/** a headshot of any avatar (a player's, mine, a roster entry's) */
export function useHeadshot(av: Avatar | AvatarConfig | null | undefined, size = 64): string | null {
    const cfg = av ? fixAvatar(av) : null;
    const key = cfg ? 'h' + size + avatarKey(cfg) : 'none';
    return useThumb(key, () => (cfg ? theApp().engine.thumbnails.avatar(cfg, 'head', size) : ''));
}
