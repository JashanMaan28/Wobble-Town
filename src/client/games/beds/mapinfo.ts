// The maps by name: which team counts each one is made for and whether it has a modelled backdrop
// (public/beds/<id>.glb). Tiny on purpose: def.ts (in the main bundle) reads it for the lobby; the maps themselves
// are built in map.ts.

export type ThemeId = 'meadow' | 'frost' | 'mesa' | 'ember' | 'citadel' | 'jungle' | 'oasis';
export const THEME_IDS: readonly ThemeId[] = ['meadow', 'frost', 'mesa', 'ember', 'citadel', 'jungle', 'oasis'];

export interface MapInfo {
    n: string;
    /** the team counts the lobby offers on this map (the first is the one it falls back to) */
    teams: readonly (2 | 4)[];
    /** one line for the lobby */
    hint: string;
    /** has a backdrop model, loaded when the map is played */
    decor: boolean;
}

export const MAP_INFO: Record<ThemeId, MapInfo> = {
    meadow: { n: 'Sky Meadow', teams: [4, 2], hint: 'The classic: four islands round a grassy middle', decor: false },
    frost: { n: 'Frost Isles', teams: [4, 2], hint: 'The classic layout in snow and ice', decor: false },
    mesa: { n: 'Sunset Mesa', teams: [4, 2], hint: 'The classic layout in red rock at sunset', decor: false },
    ember: { n: 'Ember Depths', teams: [4], hint: '4 teams · short bridges over a lava sea, a fast and rushy map', decor: true },
    citadel: { n: 'Sky Citadel', teams: [4, 2], hint: 'Long bridges to a marble plaza with four emeralds', decor: true },
    jungle: { n: 'Mushroom Jungle', teams: [4, 2], hint: 'A cross-shaped middle with one emerald in the centre', decor: true },
    oasis: { n: "Pharaoh's Oasis", teams: [2], hint: '2 teams · a long duel across the desert, diamonds on the sides', decor: true },
};

export const isTheme = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);

/** the team count a map is played with: the one asked for if the map is made for it, otherwise the map's own */
export const fitTeams = (map: ThemeId, teams: 2 | 4): 2 | 4 => MAP_INFO[map].teams.includes(teams) ? teams : MAP_INFO[map].teams[0]!;

/** the maps made for a team count (what 'random' picks from) */
export const mapsFor = (teams: 2 | 4): ThemeId[] => THEME_IDS.filter((m) => MAP_INFO[m].teams.includes(teams));
