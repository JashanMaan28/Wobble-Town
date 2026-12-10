// Every Prop Hunt map: its props (in the order the netcode numbers them) and how to build it.

import type { MaterialLib } from '../../../engine/materials';
import type { World } from '../../../engine/world';
import { buildDepot, DEPOT_IDS } from '../map';
import type { MapId } from '../mapinfo';
import { typesFor, type PropType } from '../props';
import type { PropMap } from './kit';
import { camp } from './camp';
import { diner } from './diner';
import { mansion } from './mansion';
import { market } from './market';
import { office } from './office';
import { school } from './school';
import { ship } from './ship';

export interface MapDef {
    /** the props on this map; at most 127 (the netcode sends a prop as one signed byte) */
    ids: readonly string[];
    /** `lite` (low quality) may leave out scenery that nobody plays in, never anything solid inside the map */
    build(world: World, lib: MaterialLib, types: PropType[], lite: boolean): PropMap;
}

export const MAP_DEFS: Record<MapId, MapDef> = {
    depot: { ids: DEPOT_IDS, build: buildDepot },
    diner, mansion, market, camp, ship, school, office,
};

/** build map `id` into `world`: its prop types and the map */
export function buildMap(id: MapId, world: World, lib: MaterialLib, lite: boolean): { types: PropType[]; map: PropMap } {
    const d = MAP_DEFS[id], types = typesFor(d.ids);
    return { types, map: d.build(world, lib, types, lite) };
}
