import { Coord } from './coord';

// Coord-keyed sets and maps with value equality (a JS Set of objects would compare by identity). Both iterate in
// insertion order, which is what the C# HashSet / Dictionary do as long as nothing is removed and re-added.

export interface ReadonlyCoordSet extends Iterable<Coord> {
    readonly size: number;
    /** C# Count. */
    readonly count: number;
    has(c: Coord): boolean;
    /** C# Contains. */
    contains(c: Coord): boolean;
    hasXY(x: number, y: number): boolean;
    toArray(): Coord[];
    setEquals(other: Iterable<Coord>): boolean;
}

export class CoordSet implements ReadonlyCoordSet {
    private readonly map = new Map<number, Coord>();

    constructor(items?: Iterable<Coord> | null) {
        if (items) for (const c of items) this.add(c);
    }

    get size(): number {
        return this.map.size;
    }

    get count(): number {
        return this.map.size;
    }

    has(c: Coord): boolean {
        return this.map.has(c.key);
    }

    contains(c: Coord): boolean {
        return this.map.has(c.key);
    }

    hasXY(x: number, y: number): boolean {
        return this.map.has(x * 65536 + y);
    }

    /** False if it was already there. */
    add(c: Coord): boolean {
        if (this.map.has(c.key)) return false;
        this.map.set(c.key, c);
        return true;
    }

    remove(c: Coord): boolean {
        return this.map.delete(c.key);
    }

    clear(): void {
        this.map.clear();
    }

    toArray(): Coord[] {
        return [...this.map.values()];
    }

    setEquals(other: Iterable<Coord>): boolean {
        const o = other instanceof CoordSet ? other : new CoordSet(other);
        if (o.size !== this.size) return false;
        for (const c of this) if (!o.has(c)) return false;
        return true;
    }

    [Symbol.iterator](): Iterator<Coord> {
        return this.map.values();
    }
}

export interface ReadonlyCoordMap<V> extends Iterable<[Coord, V]> {
    readonly size: number;
    /** C# Count. */
    readonly count: number;
    get(c: Coord): V | undefined;
    has(c: Coord): boolean;
    /** C# ContainsKey. */
    containsKey(c: Coord): boolean;
    keys(): IterableIterator<Coord>;
    values(): IterableIterator<V>;
    entries(): IterableIterator<[Coord, V]>;
}

export class CoordMap<V> implements ReadonlyCoordMap<V> {
    private readonly map = new Map<number, [Coord, V]>();

    constructor(entries?: Iterable<readonly [Coord, V]> | null) {
        if (entries) for (const [c, v] of entries) this.set(c, v);
    }

    get size(): number {
        return this.map.size;
    }

    get count(): number {
        return this.map.size;
    }

    get(c: Coord): V | undefined {
        return this.map.get(c.key)?.[1];
    }

    getXY(x: number, y: number): V | undefined {
        return this.map.get(x * 65536 + y)?.[1];
    }

    has(c: Coord): boolean {
        return this.map.has(c.key);
    }

    containsKey(c: Coord): boolean {
        return this.map.has(c.key);
    }

    /** Overwriting keeps the key's place in the order, as a C# Dictionary does. */
    set(c: Coord, v: V): this {
        const old = this.map.get(c.key);
        if (old) old[1] = v;
        else this.map.set(c.key, [c, v]);
        return this;
    }

    delete(c: Coord): boolean {
        return this.map.delete(c.key);
    }

    /** C# Remove(key, out value): the removed value, or undefined if there was none. */
    take(c: Coord): V | undefined {
        const e = this.map.get(c.key);
        if (!e) return undefined;
        this.map.delete(c.key);
        return e[1];
    }

    clear(): void {
        this.map.clear();
    }

    *keys(): IterableIterator<Coord> {
        for (const [c] of this.map.values()) yield c;
    }

    *values(): IterableIterator<V> {
        for (const [, v] of this.map.values()) yield v;
    }

    *entries(): IterableIterator<[Coord, V]> {
        for (const [c, v] of this.map.values()) yield [c, v];
    }

    [Symbol.iterator](): IterableIterator<[Coord, V]> {
        return this.entries();
    }
}
