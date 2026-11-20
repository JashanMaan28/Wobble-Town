import { SeededRandom } from '../seededRandom';
import { Coord } from './coord';
import { CoordMap, CoordSet } from './coordCollections';
import { Perk } from './perk';
import { Stadium } from './stadium';

/**
 * A set that iterates in the order a .NET HashSet would: removed slots are reused, most recently freed first. The
 * generator adds and takes back tiles while it tries placements, so this keeps the stadium's void and obstacle
 * order identical to the C# game's (only the order differs otherwise, never the tiles).
 */
class DotNetOrderSet {
    private readonly slots: (Coord | null)[] = [];
    private readonly index = new Map<number, number>();
    private readonly free: number[] = [];

    get size(): number {
        return this.index.size;
    }

    has(c: Coord): boolean {
        return this.index.has(c.key);
    }

    add(c: Coord): void {
        if (this.index.has(c.key)) return;
        const slot = this.free.length > 0 ? this.free.pop()! : this.slots.length;
        if (slot === this.slots.length) this.slots.push(c);
        else this.slots[slot] = c;
        this.index.set(c.key, slot);
    }

    remove(c: Coord): void {
        const slot = this.index.get(c.key);
        if (slot === undefined) return;
        this.index.delete(c.key);
        this.slots[slot] = null;
        this.free.push(slot);
    }

    *[Symbol.iterator](): Iterator<Coord> {
        for (const c of this.slots) if (c) yield c;
    }
}

const ATTEMPTS = 30;

const VOID_SHAPES: readonly (readonly Coord[])[] = [
    [new Coord(0, 0), new Coord(1, 0)],                                         // short strip
    [new Coord(0, 0), new Coord(1, 0), new Coord(2, 0)],                        // strip
    [new Coord(0, 0), new Coord(1, 0), new Coord(2, 0), new Coord(3, 0)],       // long strip
    [new Coord(0, 0), new Coord(0, 1)],                                         // vertical strip
    [new Coord(0, 0), new Coord(0, 1), new Coord(0, 2)],                        // long vertical strip
    [new Coord(0, 0), new Coord(1, 0), new Coord(2, 0), new Coord(2, 1)],       // L
    [new Coord(0, 0), new Coord(1, 0), new Coord(2, 0), new Coord(0, 1)],       // J
    [new Coord(0, 0), new Coord(1, 0), new Coord(2, 0), new Coord(1, 1)],       // T
    [new Coord(0, 0), new Coord(1, 0), new Coord(0, 1), new Coord(1, 1)],       // square
];

/**
 * Seeded random stadiums. Features are placed on one half and copied to the 180°-rotated tile, so both players
 * see the same board from their side. Nothing goes in placement zones, voids come as a few strip/L/T/square
 * shapes on a small budget, and any placement that would split the open tiles in two is rejected. Every match's
 * stadium comes from here (there are no hand-made stadiums). Same seed, same stadium as the C# game.
 */
export const StadiumGenerator = {
    minSize: 8,
    maxSize: 12,

    /** @param extraPerks Perks added to the shrine/spring mix (the client passes its realm's, e.g. Heartwood). */
    generate(seed: number, extraPerks?: readonly Perk[] | null): Stadium {
        const rng = new SeededRandom(seed >>> 0); // C# (uint)seed
        const size = rng.next(StadiumGenerator.minSize, StadiumGenerator.maxSize + 1);
        const depth = new Stadium(size, size).zoneDepth;
        const mirror = (c: Coord): Coord => new Coord(size - 1 - c.x, size - 1 - c.y);

        // The half outside placement zones; on odd sizes the middle row's left half counts, its centre tile doesn't.
        const half: Coord[] = [];
        for (let y = depth; y < size - depth; y++)
            for (let x = 0; x < size; x++) {
                const c = new Coord(x, y);
                const m = mirror(c);
                if (c.y < m.y || (c.y === m.y && c.x < m.x)) half.push(c);
            }
        const halfSet = new CoordSet(half);

        const voids = new DotNetOrderSet();
        const rocks = new DotNetOrderSet();
        const perks = new CoordMap<Perk>();
        const free = (c: Coord): boolean => halfSet.has(c) && !voids.has(c) && !rocks.has(c) && !perks.has(c);

        // Tries random candidates until one fits and keeps the board connected. Returns false if none did.
        const place = (candidate: () => Coord[], blockers: DotNetOrderSet): boolean => {
            for (let i = 0; i < ATTEMPTS; i++) {
                const cells = candidate();
                if (!cells.every(free)) continue;
                const added = [...cells, ...cells.map(mirror)];
                for (const c of added) blockers.add(c);
                if (connected(size, voids, rocks)) return true;
                for (const c of added) blockers.remove(c);
            }
            return false;
        };

        let voidBudget = Math.max(3, Math.trunc(half.length / 5)); // per half
        for (let shapes = rng.next(0, 3); shapes > 0; shapes--) {
            const shape = rng.pick(VOID_SHAPES);
            if (shape.length > voidBudget) continue;
            if (place(() => { const o = rng.pick(half); return shape.map((s) => o.plus(s)); }, voids))
                voidBudget -= shape.length;
        }

        for (let n = rng.next(Math.trunc(half.length / 12), Math.trunc(half.length / 7) + 1); n > 0; n--)
            place(() => [rng.pick(half)], rocks);

        // Perks stay off an odd size's middle row so each clearly belongs to (and faces) one side.
        const perkTiles = half.filter((c) => c.y !== mirror(c).y);
        const kinds: Perk[] = [Perk.ManaShrine, Perk.HealingSpring, ...(extraPerks ?? [])];
        for (let n = rng.next(1, 3); n > 0; n--) {
            const kind = kinds[rng.next(0, kinds.length)]!;
            for (let i = 0; i < ATTEMPTS; i++) {
                const c = rng.pick(perkTiles);
                if (!free(c)) continue;
                perks.set(c, kind);
                perks.set(mirror(c), kind);
                break;
            }
        }

        return new Stadium(size, size, voids, rocks, perks);
    },
} as const;

/** Every open tile reachable from every other by orthogonal steps. */
function connected(size: number, voids: DotNetOrderSet, rocks: DotNetOrderSet): boolean {
    const open = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= size || y >= size) return false;
        const c = new Coord(x, y);
        return !voids.has(c) && !rocks.has(c);
    };
    const total = size * size - voids.size - rocks.size;
    const seen = new Set<number>([0]); // (0,0) is always open: corners sit in a placement zone
    const queue: [number, number][] = [[0, 0]];
    for (let head = 0; head < queue.length; head++) {
        const [x, y] = queue[head]!;
        for (const [dx, dy] of STEPS) {
            const nx = x + dx, ny = y + dy;
            if (open(nx, ny) && !seen.has(nx * 65536 + ny)) {
                seen.add(nx * 65536 + ny);
                queue.push([nx, ny]);
            }
        }
    }
    return seen.size === total;
}

const STEPS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
