// Prop Hunt's maps by name: what the lobby lists and what the rules accept. No three.js here, so def.ts (in the main
// bundle) and rules.ts can use it. The maps themselves are built in map.ts and maps/.

export const MAPS = [
    { id: 'depot', name: 'Knick-Knack Depot', hint: 'A toy shop, its warehouse and the loading dock · large' },
    { id: 'diner', name: "Rosie's Diner", hint: 'Booths, a kitchen, a storeroom and the car park · small' },
    { id: 'mansion', name: 'Gloomwood Manor', hint: 'A haunted house on two floors, with a graveyard · large' },
    { id: 'market', name: 'Wobble Mart', hint: 'Aisles, freezers, fruit and a car park full of carts · large' },
    { id: 'camp', name: 'Pinecone Camp', hint: 'Tents, a lake, a mess hall and lots of trees · large, outdoors' },
    { id: 'ship', name: 'The Soggy Biscuit', hint: 'A pirate ship: the hold, the deck, the captain\'s cabin and the pier · medium' },
    { id: 'school', name: 'Wobble Elementary', hint: 'Classrooms, a library, the lab, the cafeteria and the gym · medium' },
    { id: 'office', name: 'Cubicle Co.', hint: 'A maze of cubicles, the break room, servers and the boss\'s office · medium' },
] as const;

export type MapId = typeof MAPS[number]['id'];
export const MAP_IDS: readonly MapId[] = MAPS.map((m) => m.id);
/** the map setting's values: a map, or 'random' */
export const MAP_CHOICES: readonly string[] = ['random', ...MAP_IDS];

export const mapName = (id: MapId): string => MAPS.find((m) => m.id === id)?.name ?? id;

/** the map a match is played on: the setting, or one picked from the match's seed (the same on every screen) */
export function pickMap(setting: string, seed: number): MapId {
    if ((MAP_IDS as readonly string[]).includes(setting)) return setting as MapId;
    let h = (seed ^ 0x5bd1e995) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    return MAP_IDS[h % MAP_IDS.length]!;
}
