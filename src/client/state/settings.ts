// The player's settings, saved in this browser. The engine reads and writes them; the UI shows them.
// Same fields and defaults as the old game (same storage key, so old saves carry over), plus `qualityMode`.

import { createStore } from 'zustand/vanilla';
import { cleanKeys, type KeyMap } from '../engine/keys';

export type QualityTier = 'low' | 'medium' | 'high';
export type CameraMode = 'classic' | 'follow';

export interface Settings {
    /** camera sensitivity (mouse, arrow keys, touch) */
    sens: number;
    /** follow swings the camera behind you as you walk */
    camMode: CameraMode;
    /** tap Ctrl to lock the mouse and keep facing forward */
    shiftLock: boolean;
    quality: QualityTier;
    volume: number;
    musicVolume: number;
    ambienceVolume: number;
    fps: boolean;
    dayCycle: boolean;
    /** left-drag turns the camera too (right-drag always does) */
    leftDrag: boolean;
    /** draw fewer pixels when the game runs slowly */
    autoRes: boolean;
    /** 'auto': picked for this device and lowered when frames are slow. 'manual': the player's own pick, never changed. */
    qualityMode: 'auto' | 'manual';
    /** the old game's names for the same thing, kept in step with qualityMode */
    qualityUser: boolean;
    qualityAuto: boolean;
    /** the resolution cap auto-resolution settled on (99 = none) */
    perfPR: number;
    /** the keys the player changed (Settings → Keys; engine/keys.ts): only the actions they changed */
    keys: KeyMap;
}

export const SETTINGS_KEY = 'wobbleTown.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
    musicVolume: 0.3,
    ambienceVolume: 0.65,
    sens: 1, camMode: 'classic', shiftLock: true, quality: 'high', volume: 0.7, fps: false, dayCycle: true, leftDrag: true,
    autoRes: true, qualityMode: 'auto', qualityUser: false, qualityAuto: false, perfPR: 99, keys: {},
};

/** keep only valid values from a saved object (anything odd falls back to the default) */
export function cleanSettings(raw: unknown): Settings {
    const s: Settings = { ...DEFAULT_SETTINGS, keys: {} };
    if (!raw || typeof raw !== 'object') return s;
    const r = raw as Record<string, unknown>;
    s.keys = cleanKeys(r.keys);
    const num = (k: 'sens' | 'volume' | 'musicVolume' | 'ambienceVolume' | 'perfPR', lo: number, hi: number) => { const v = r[k]; if (typeof v === 'number' && Number.isFinite(v)) s[k] = Math.max(lo, Math.min(hi, v)); };
    num('musicVolume', 0, 1);
    num('ambienceVolume', 0, 1);
    const bool = (k: 'shiftLock' | 'fps' | 'dayCycle' | 'leftDrag' | 'autoRes' | 'qualityUser' | 'qualityAuto') => { if (typeof r[k] === 'boolean') s[k] = r[k] as boolean; };
    num('sens', 0.01, 10); num('volume', 0, 1); num('perfPR', 0.1, 99);
    bool('shiftLock'); bool('fps'); bool('dayCycle'); bool('leftDrag'); bool('autoRes'); bool('qualityUser'); bool('qualityAuto');
    if (r.camMode === 'classic' || r.camMode === 'follow') s.camMode = r.camMode;
    if (r.quality === 'low' || r.quality === 'medium' || r.quality === 'high') s.quality = r.quality;
    if (r.qualityMode === 'auto' || r.qualityMode === 'manual') s.qualityMode = r.qualityMode;
    else if (s.qualityUser) s.qualityMode = 'manual';
    else if (typeof r.qualityUser !== 'boolean' && typeof r.quality === 'string' && r.quality !== 'high') s.qualityMode = 'manual';   // old saves: a non-default quality was the player's pick
    s.qualityUser = s.qualityMode === 'manual';
    return s;
}

function load(): Settings {
    try { return cleanSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null')); } catch { return { ...DEFAULT_SETTINGS }; }
}

export const settingsStore = createStore<Settings>(() => (typeof localStorage === 'undefined' ? { ...DEFAULT_SETTINGS } : load()));

let saveT: ReturnType<typeof setTimeout> | null = null;
settingsStore.subscribe((s) => {
    if (typeof localStorage === 'undefined') return;
    if (saveT) clearTimeout(saveT);
    saveT = setTimeout(() => { saveT = null; try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ } }, 150);
});

/** change some settings (validated) */
export function updateSettings(patch: Partial<Settings>): void {
    const next = cleanSettings({ ...settingsStore.getState(), ...patch });
    if (patch.qualityMode === undefined && patch.qualityUser !== undefined) next.qualityMode = patch.qualityUser ? 'manual' : 'auto';
    next.qualityUser = next.qualityMode === 'manual';
    settingsStore.setState(next, true);
}
