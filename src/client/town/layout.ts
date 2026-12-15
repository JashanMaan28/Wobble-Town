// Where everything in Wobble Town is: one place for the town builder, the minigames' spots and the plane.
//
// The town follows art/refs/town-layout-topdown.png: an island in the sea with a round plaza and fountain inside a
// ring road, the shops on one side, the race track, the obby, the dome and the airfield around it. The picture is
// turned a quarter in the world: its east (the shops) is north here (-z), its north (obby, track, dome) is west (-x),
// its south (the airfield) is east (+x) and its west (the sports courts) is south (+z). That keeps the shop row and
// the Bluff Café where they always were.

/** the middle of the plaza (the fountain) */
export const PLAZA = { x: 28, z: 130 } as const;
/** the ring road: inner and outer edge of the asphalt, and the paving inside it */
export const RING = { plaza: 80, inner: 86, outer: 108, walk: 116 } as const;

/** where you appear: the glowing pad on the plaza, east of the fountain */
export const SPAWN_AT = { x: PLAZA.x + 40, y: 0.4, z: PLAZA.z } as const;

/** the minigames' spots in town ({x, z} is the middle of each) */
export const SPOTS = {
    /** the Brawl Dome, north-west of the plaza (door to the south); Brawl is shelved, so nothing is built here */
    brawl: { x: -150, z: -25 },
    /** Wobble Tower, where the Brawl Dome stood: a huge dark tower north-west of the plaza (door to the south) */
    tower: { x: -150, z: -25 },
    /** the Wobble Beds islet in the north-west corner */
    beds: { x: -205, z: -62 },
    /** the Wobbly Smash court in the sports park */
    smash: { x: 90, z: 292 },
    /** the Prop Hunt stall in the sports park */
    prop: { x: -15, z: 335 },
    /** the Wobble Wings hangar at the airfield (opens east onto the runway) */
    wings: { x: 195, z: 235 },
    /** the stone chess table in the plaza's south-west garden */
    chess: { x: -11, z: 172 },
    /** the Soccer Arcade in the sports park (opens north) */
    soccer: { x: 5, z: 282 },
    /** the Wobble Kart start arch on the race track */
    kart: { x: -105, z: 273 },
    /** the giant gumball machine in the plaza's south-east garden: the way into Wobble Gum */
    gum: { x: 62, z: 160 },
    /** the torii gate and pagoda in the plaza's north-east garden: the way into Wobble Defense */
    defense: { x: 63, z: 95 },
    /** Wobble Wilds' blocky hill, where the Wings hangar stood at the airfield (its sign faces west) */
    wilds: { x: 195, z: 235 },
    /** the Community Center in the middle of the shop row (its doors open south, onto the promenade) */
    community: { x: 0, z: -38 },
    /** the Lucky Shrine in the plaza's north-west garden, where Wobble RNG is rolled (its arch faces the fountain) */
    rng: { x: -12, z: 90 },
} as const;

/** the airfield's grass runway runs north-south; the plane waits at the south end facing north (-z) */
export const RUNWAY = { x: 250, z0: 15, z1: 268, half: 20, parkX: 250, parkZ: 246 } as const;

/** the coast, clockwise from the north-west; smoothed into a curve by the builder */
export const COAST: readonly (readonly [number, number])[] = [
    [-160, -100], [-60, -98], [40, -100], [140, -98], [215, -92], [258, -70], [285, -20], [300, 60], [302, 150], [298, 230],
    [288, 290], [250, 325], [180, 345], [110, 368], [40, 395], [-40, 402], [-120, 400], [-195, 392], [-235, 360], [-248, 290],
    [-245, 200], [-246, 110], [-244, 20], [-250, -40], [-225, -85],
];

/** the island's box, and the box the plane keeps to (it turns back past it) */
export const ISLAND_BOX = { x0: -252, x1: 302, z0: -100, z1: 402, cx: 25, cz: 150 } as const;
