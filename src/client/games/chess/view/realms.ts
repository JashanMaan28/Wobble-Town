// How each realm looks (CAG's Realms.cs): scenery, ground cover, obstacle model, lighting and ambient particles.
// Visual only: rules never read the realm, except that its extra perks go into the stadium generator's mix.
// Colours are Godot colours (sRGB components, may go above 1); assets load from public/chess/realms/<id>/.

export type Rgb = readonly [number, number, number];
export type Rgba = readonly [number, number, number, number];
export type SpriteKind = 'dot' | 'star' | 'puff' | 'cross' | 'flame' | 'crow';
export type PerkName = 'ManaShrine' | 'HealingSpring' | 'Heartwood' | 'BountyNotice';

export interface Landmark { id: string; near: number; far: number; verge: number }

export interface RealmStyle {
    id: string;
    name: string;
    /** props 0.6–3 tiles out from the board edge */
    lowScenery: string[];
    /** props 4–9 tiles out, plus tallSetback */
    tallScenery: string[];
    tallSetback: number;
    sceneryDensity: number;
    obstacle: string;
    cover: string;
    coverScale: number;
    sprigs: string;
    sprigColors: Rgb[];
    sky: Rgb;
    ambient: Rgb;
    ambientEnergy: number;
    key: Rgb;
    keyEnergy: number;
    /** Godot rotation_degrees of the key light (x pitch, y yaw, z roll) */
    keyAngles: Rgb;
    rim: Rgb;
    rimEnergy: number;
    stage: Rgb;
    stageEnergy: number;
    wisps: Rgb;
    motes: Rgba;
    perks: PerkName[];
    edgeProp?: string;
    ringProp?: string;
    coverOnBoard: boolean;
    roads: boolean;
    landmarks?: Landmark[];
    wispSprite: SpriteKind;
    coverDensity: number;
    roadProp?: string;
    water: boolean;
    mist?: Rgba;
    edgeLight?: Rgb;
}

const base = { coverOnBoard: true, roads: false, wispSprite: 'dot' as SpriteKind, coverDensity: 1, water: false };

export const Meadow: RealmStyle = {
    ...base,
    id: 'meadow', name: 'Dusk Meadow',
    lowScenery: ['bush', 'boulder', 'boulder', 'sharp_rock'], tallScenery: ['tree', 'tree', 'bush'], tallSetback: 0, sceneryDensity: 1,
    obstacle: 'boulder',
    cover: 'grass_tuft', coverScale: 1, sprigs: 'flower',
    sprigColors: [[0.86, 0.83, 0.74], [0.86, 0.83, 0.74], [0.82, 0.68, 0.3], [0.82, 0.68, 0.3], [0.6, 0.5, 0.72]],
    sky: [0.03, 0.035, 0.05], ambient: [0.45, 0.5, 0.65], ambientEnergy: 0.22,
    key: [1, 0.78, 0.55], keyEnergy: 0.4, keyAngles: [-30, 30, 0], rim: [0.55, 0.65, 1], rimEnergy: 0.35,
    stage: [1, 0.86, 0.68], stageEnergy: 3.2,
    wisps: [0.9, 1.5, 0.15], motes: [1, 0.85, 0.4, 0.6], perks: [],
};

export const Hollowroot: RealmStyle = {
    ...base,
    id: 'hollowroot', name: 'Hollowroot Wood',
    lowScenery: ['stump', 'root_arch', 'root_arch', 'toadstool'], tallScenery: ['hollow_tree', 'hollow_tree', 'hollow_tree', 'stump'], tallSetback: 1.5,
    sceneryDensity: 1.6,
    obstacle: 'root_knot',
    cover: 'fern', coverScale: 0.7, sprigs: 'glowcap',
    sprigColors: [[0.78, 0.74, 0.62], [0.55, 0.3, 0.24], [0.62, 0.45, 0.3], [0.5, 0.62, 0.4]],
    sky: [0.015, 0.025, 0.02], ambient: [0.4, 0.58, 0.5], ambientEnergy: 0.2,
    key: [0.7, 0.85, 0.95], keyEnergy: 0.35, keyAngles: [-55, -20, 0], rim: [0.55, 0.85, 0.45], rimEnergy: 0.3,
    stage: [0.82, 0.92, 0.78], stageEnergy: 2.8,
    wisps: [0.5, 1.6, 0.6], motes: [0.75, 1, 0.55, 0.5], perks: ['Heartwood'],
    edgeProp: 'hanging_lantern', ringProp: 'toadstool', coverOnBoard: false,
};

export const Gallows: RealmStyle = {
    ...base,
    id: 'gallows', name: 'Gallows Crossroads',
    lowScenery: ['broken_fence', 'broken_fence', 'cart_wheel', 'crate_heap'], tallScenery: ['dead_tree', 'gibbet', 'dead_tree', 'gibbet'], tallSetback: 0,
    sceneryDensity: 0.9,
    obstacle: 'crate_heap',
    cover: 'dead_grass', coverScale: 1.1, sprigs: 'thistle',
    sprigColors: [[0.55, 0.42, 0.62], [0.55, 0.42, 0.62], [0.7, 0.58, 0.3], [0.75, 0.72, 0.62]],
    sky: [0.14, 0.14, 0.17], ambient: [0.62, 0.62, 0.74], ambientEnergy: 0.6,
    key: [0.95, 0.88, 0.62], keyEnergy: 0.5, keyAngles: [-22, 60, 0], rim: [0.6, 0.66, 0.82], rimEnergy: 0.35,
    stage: [0.9, 0.9, 0.96], stageEnergy: 2.9,
    wisps: [0.5, 0.48, 0.56], motes: [0.8, 0.8, 0.86, 0.4], perks: ['BountyNotice'],
    edgeProp: 'brazier', roads: true, wispSprite: 'crow', coverDensity: 0.3,
    landmarks: [
        { id: 'signpost', near: 0.9, far: 1.4, verge: 0.55 }, { id: 'wayside_shrine', near: 1.6, far: 2.8, verge: 0.55 },
        { id: 'gallows', near: 3.5, far: 5, verge: 2.2 }, { id: 'signpost', near: 0.9, far: 1.4, verge: 0.55 },
    ],
};

export const Mirefen: RealmStyle = {
    ...base,
    id: 'mirefen', name: 'Mirefen Marsh',
    lowScenery: ['snag', 'mooring_post', 'sunken_rowboat', 'snag'], tallScenery: ['drowned_tree', 'drowned_tree', 'snag'], tallSetback: 0.5,
    sceneryDensity: 0.9,
    obstacle: 'sunken_idol',
    cover: 'reed_tuft', coverScale: 0.8, sprigs: 'bog_cotton',
    sprigColors: [[0.9, 0.88, 0.82], [0.9, 0.88, 0.82], [0.86, 0.8, 0.62], [0.8, 0.7, 0.72]],
    sky: [0.01, 0.02, 0.025], ambient: [0.36, 0.56, 0.54], ambientEnergy: 0.3,
    key: [0.68, 0.82, 0.92], keyEnergy: 0.38, keyAngles: [-48, 140, 0], rim: [0.42, 0.82, 0.72], rimEnergy: 0.32,
    stage: [0.8, 0.93, 0.88], stageEnergy: 2.8,
    wisps: [0.45, 1.2, 1.6], motes: [0.7, 0.95, 0.8, 0.45], perks: [],
    edgeProp: 'wisp_lantern', coverOnBoard: false, coverDensity: 0.3,
    roads: true, roadProp: 'boardwalk', water: true, mist: [0.6, 0.72, 0.7, 0.08], edgeLight: [0.45, 0.8, 1],
    landmarks: [
        { id: 'sunken_statue', near: 1.8, far: 3.2, verge: 1.0 }, { id: 'stilt_hut', near: 4, far: 5.5, verge: 2.4 },
        { id: 'sunken_statue', near: 2.5, far: 4, verge: 1.2 },
    ],
};

export const ALL_REALMS: RealmStyle[] = [Meadow, Hollowroot, Gallows, Mirefen];

/** unknown ids fall back to the meadow */
export function realmById(id: string): RealmStyle {
    return ALL_REALMS.find((r) => r.id === id) ?? Meadow;
}

/** every model a realm's match needs, for preloading */
export function realmModels(r: RealmStyle): string[] {
    const ids = new Set([...r.lowScenery, ...r.tallScenery, r.cover, r.sprigs]);
    if (r.edgeProp) ids.add(r.edgeProp);
    if (r.ringProp) ids.add(r.ringProp);
    if (r.roadProp) ids.add(r.roadProp);
    for (const l of r.landmarks ?? []) ids.add(l.id);
    const out = [...ids].map((id) => propPath(r.id, id));
    out.push(`obstacles/${r.obstacle}/${r.obstacle}.glb`);
    return out;
}

/** realm props live under realms/<realm>/<id>; obstacle models double as scenery */
export function propPath(realm: string, id: string): string {
    return OBSTACLES.has(id) ? `obstacles/${id}/${id}.glb` : `realms/${realm}/${id}/${id}.glb`;
}

const OBSTACLES = new Set(['boulder', 'crate_heap', 'root_knot', 'sunken_idol']);
