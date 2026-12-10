// The cars you can race in Wobble Kart, as plain data: no three.js and nothing else from the game, so the lobby,
// the garage and the town can all read it cheaply. The Wobble Kart is free; the rest are bought in the garage with
// kart coins won in races. Each is a little better than the one before it, with its own strong point.
//
// Stats are multipliers on the Wobble Kart (1 = the same as the starter):
//   top       top speed                      accel     how fast it gets there
//   handling  how sharply it turns           grip      how well it holds the road in a slide
//   offroad   how much of the slow-down on dirt, sand, mud and grass it shrugs off (0 = none, 1 = all)
//   weight    how hard it shoves in a bump (and how little it gets shoved)
//   boost     how much faster drift boosts, pads and turbos take it
//
// Models (public/kart/cars.glb, see carModels.ts) are in car space: front facing -Z, wheels standing on y = 0,
// 1 unit = 1 stud. `seat` and `exhaust` are in that space too.

export type CarId = 'kart' | 'pip' | 'buggy' | 'muscle' | 'monster' | 'rally' | 'sports' | 'rocket';

export interface CarStats {
    top: number;
    accel: number;
    handling: number;
    grip: number;
    offroad: number;
    weight: number;
    boost: number;
}

export interface CarDef {
    id: CarId;
    name: string;
    /** what it is, in a few words */
    kind: string;
    /** in kart coins (0 = everyone has it) */
    price: number;
    /** its paint when nobody picked one ('#rrggbb') */
    color: string;
    stats: CarStats;
    /** one line for the garage */
    blurb: string;
    /** nose to tail, in studs */
    length: number;
    /** where the driver sits (car space), and how big they're drawn */
    seat: [number, number, number];
    driverScale: number;
    /** where the boost flames come out (car space: one outlet; the other is mirrored across x = 0) */
    exhaust: [number, number, number];
    /** the wheels' radius (front, back), in studs (0: it hovers, no wheels) */
    wheelR: [number, number];
}

export const CARS: readonly CarDef[] = [
    {
        id: 'kart', name: 'Wobble Kart', kind: 'Go-kart', price: 0, color: '#e53935', length: 8.6,
        stats: { top: 1, accel: 1, handling: 1, grip: 1, offroad: 0, weight: 1, boost: 1 },
        blurb: 'The trusty starter. Light, nippy and good at everything, great at nothing.',
        seat: [0, 1.45, 0.95], driverScale: 0.62, exhaust: [-0.7, 1.75, 4.1], wheelR: [0.85, 1.0],
    },
    {
        id: 'pip', name: 'Pip', kind: 'Tiny city car', price: 250, color: '#4fc3f7', length: 7.4,
        stats: { top: 0.99, accel: 1.14, handling: 1.09, grip: 1.04, offroad: 0.05, weight: 0.75, boost: 1 },
        blurb: 'A bubbly little hatch that zips away from the lights and darts round hairpins.',
        seat: [0, 1.25, 0.2], driverScale: 0.6, exhaust: [-0.8, 0.6, 3.7], wheelR: [0.8, 0.8],
    },
    {
        id: 'buggy', name: 'Dune Buggy', kind: 'Off-road buggy', price: 600, color: '#ff9f1c', length: 8.6,
        stats: { top: 1, accel: 1.08, handling: 1.03, grip: 1.01, offroad: 0.55, weight: 0.9, boost: 1.02 },
        blurb: 'Big soft tyres and a roll cage. Mud, sand and gravel barely slow it down.',
        seat: [0, 1.75, 0.5], driverScale: 0.62, exhaust: [-0.75, 1.9, 4.1], wheelR: [1.05, 1.25],
    },
    {
        id: 'muscle', name: 'Thunderbolt', kind: 'Muscle car', price: 1000, color: '#7b2ff7', length: 9.8,
        stats: { top: 1.05, accel: 1.14, handling: 0.95, grip: 0.98, offroad: 0.1, weight: 1.35, boost: 1.04 },
        blurb: 'A roaring V8 with a bonnet scoop. Rockets down straights, wide in the bends.',
        seat: [0, 1.35, 0.6], driverScale: 0.6, exhaust: [-0.9, 0.62, 4.9], wheelR: [0.95, 1.05],
    },
    {
        id: 'monster', name: 'Big Stomp', kind: 'Monster truck', price: 1500, color: '#43a047', length: 9.4,
        stats: { top: 1.05, accel: 1.1, handling: 0.98, grip: 1.08, offroad: 0.85, weight: 1.7, boost: 1.04 },
        blurb: 'Huge wheels and a big heart. Ploughs through anything and bumps others aside.',
        seat: [0, 3.35, 0.2], driverScale: 0.62, exhaust: [-1.0, 6.1, 2.85], wheelR: [1.8, 1.8],
    },
    {
        id: 'rally', name: 'Rally Hatch', kind: 'Rally car', price: 2100, color: '#1e88e5', length: 9.4,
        stats: { top: 1.04, accel: 1.1, handling: 1.08, grip: 1.12, offroad: 0.5, weight: 1.05, boost: 1.03 },
        blurb: 'Stripes, mud flaps and a big wing. Grippy on tarmac, happy on dirt.',
        seat: [0, 1.4, 0.4], driverScale: 0.6, exhaust: [-0.8, 0.72, 4.6], wheelR: [0.95, 0.95],
    },
    {
        id: 'sports', name: 'Viper GT', kind: 'Sports car', price: 3000, color: '#fdd835', length: 10.1,
        stats: { top: 1.08, accel: 1.16, handling: 1.1, grip: 1.12, offroad: 0.15, weight: 1.1, boost: 1.06 },
        blurb: 'Low, wide and sharp. Blistering on smooth roads; keep it off the grass.',
        seat: [0, 1.05, 0.6], driverScale: 0.6, exhaust: [-0.7, 0.7, 5.03], wheelR: [0.9, 0.95],
    },
    {
        id: 'rocket', name: 'Star Rocket', kind: 'Hover rocket kart', price: 4200, color: '#ec407a', length: 9.6,
        stats: { top: 1.09, accel: 1.2, handling: 1.12, grip: 1.15, offroad: 0.7, weight: 1, boost: 1.12 },
        blurb: 'Floats on glowing pads with a jet on the back. The fastest thing on any track.',
        seat: [0, 1.6, 0.6], driverScale: 0.62, exhaust: [-0.9, 1.45, 4.88], wheelR: [0, 0],
    },
];

export const CAR_IDS: readonly CarId[] = CARS.map((c) => c.id);
export const STARTER: CarId = 'kart';

export const isCarId = (v: unknown): v is CarId => typeof v === 'string' && CAR_IDS.includes(v as CarId);
/** a car by id; anything unknown is the starter */
export const carById = (id: unknown): CarDef => CARS.find((c) => c.id === id) ?? CARS[0];

/** one number for how good a car is overall (the starter is 0): a pricier car always rates higher */
export function carRating(s: CarStats): number {
    return (s.top - 1) * 4 + (s.accel - 1) + (s.handling - 1) * 1.2 + (s.grip - 1) + s.offroad * 0.25 + (s.boost - 1) * 2;
}

/** the garage's bars, 1 to 10 */
export interface CarBars { speed: number; accel: number; handling: number; offroad: number; weight: number }
export function carBars(s: CarStats): CarBars {
    const bar = (v: number) => Math.max(1, Math.min(10, Math.round(v)));
    return {
        speed: bar(4 + (s.top - 1) * 60 + (s.boost - 1) * 10),
        accel: bar(4 + (s.accel - 1) * 30),
        handling: bar(4 + (s.handling - 1) * 25 + (s.grip - 1) * 15),
        offroad: bar(1 + s.offroad * 10),
        weight: bar(s.weight * 5),
    };
}
