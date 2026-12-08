// The content registry. Units, enemies and worlds are one file each in their folders and are picked up
// automatically: drop a new file in content/units/ and it is in the game (and the summon pool, by rarity).

import type { EnemyDef, Rarity, UnitDef, WorldDef } from '../core/defs';
import type { Catalog } from '../core/state';

function collect<T extends { id: string }>(mods: Record<string, { default: T }>, what: string): Map<string, T> {
    const out = new Map<string, T>();
    for (const [path, m] of Object.entries(mods)) {
        const d = m.default;
        if (out.has(d.id)) throw new Error(`${what} id ${d.id} is used twice (${path})`);
        out.set(d.id, d);
    }
    return out;
}

export const UNITS: ReadonlyMap<string, UnitDef> = collect(import.meta.glob<{ default: UnitDef }>('./units/*.ts', { eager: true }), 'unit');
export const ENEMIES: ReadonlyMap<string, EnemyDef> = collect(import.meta.glob<{ default: EnemyDef }>('./enemies/*.ts', { eager: true }), 'enemy');
const worldMap = collect(import.meta.glob<{ default: WorldDef }>('./worlds/*.ts', { eager: true }), 'world');
export const WORLDS: readonly WorldDef[] = [...worldMap.values()].sort((a, b) => a.index - b.index);

export const CATALOG: Catalog = { unit: (id) => UNITS.get(id), enemy: (id) => ENEMIES.get(id) };

export function unitsOf(r: Rarity): UnitDef[] { return [...UNITS.values()].filter((u) => u.rarity === r).sort((a, b) => a.id.localeCompare(b.id)); }
export function worldOf(id: string): WorldDef | undefined { return worldMap.get(id); }
export function actOf(id: string): { world: WorldDef; act: WorldDef['acts'][number]; index: number } | undefined {
    for (const w of WORLDS) {
        const i = w.acts.findIndex((a) => a.id === id);
        if (i >= 0) return { world: w, act: w.acts[i]!, index: i };
    }
    return undefined;
}

/** the units a new player starts with */
export const STARTERS: readonly string[] = ['kenji', 'aya', 'bo'];
