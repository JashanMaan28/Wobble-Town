import { JsonError } from './errors';

// Reading game data the way the C# Core's System.Text.Json options do: comments and trailing commas allowed,
// property names matched without regard to case, and (for strict readers) unknown properties rejected.

export type JsonObject = { readonly [key: string]: unknown };

/** JSON.parse that also skips // and /* comments and allows trailing commas. Throws JsonError on bad syntax. */
export function parseLenientJson(text: string): unknown {
    let out = '';
    let i = 0;
    const n = text.length;
    while (i < n) {
        const ch = text[i]!;
        if (ch === '"') {
            const start = i++;
            while (i < n && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
            out += text.slice(start, ++i);
        } else if (ch === '/' && text[i + 1] === '/') {
            while (i < n && text[i] !== '\n') i++;
        } else if (ch === '/' && text[i + 1] === '*') {
            const end = text.indexOf('*/', i + 2);
            if (end < 0) throw new JsonError('Unterminated comment.');
            i = end + 2;
            out += ' ';
        } else if (ch === ',') {
            let j = i + 1;
            // look past whitespace and comments for the closing bracket
            for (;;) {
                while (j < n && /\s/.test(text[j]!)) j++;
                if (text[j] === '/' && text[j + 1] === '/') { while (j < n && text[j] !== '\n') j++; continue; }
                if (text[j] === '/' && text[j + 1] === '*') { const e = text.indexOf('*/', j + 2); j = e < 0 ? n : e + 2; continue; }
                break;
            }
            if (text[j] !== '}' && text[j] !== ']') out += ',';
            i++;
        } else {
            out += ch;
            i++;
        }
    }
    try {
        return JSON.parse(out) as unknown;
    } catch (e) {
        throw new JsonError(e instanceof Error ? e.message : String(e));
    }
}

export function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Typed, case-insensitive access to one JSON object's properties, like a System.Text.Json DTO. Wrong types throw
 * JsonError, as the C# deserializer does. With `strict`, `done()` throws for any property nobody asked for.
 */
export class JsonReader {
    private readonly props = new Map<string, unknown>();
    private readonly names = new Map<string, string>();
    private readonly used = new Set<string>();

    constructor(value: unknown, private readonly where: string, private readonly strict: boolean) {
        if (!isObject(value)) throw new JsonError(`${where}: expected a JSON object.`);
        for (const [k, v] of Object.entries(value)) {
            this.props.set(k.toLowerCase(), v); // later duplicates win, as in System.Text.Json
            this.names.set(k.toLowerCase(), k);
        }
    }

    private take(name: string): unknown {
        const key = name.toLowerCase();
        this.used.add(key);
        return this.props.get(key);
    }

    has(name: string): boolean {
        return this.props.has(name.toLowerCase());
    }

    string(name: string): string | null {
        const v = this.take(name);
        if (v === undefined || v === null) return null;
        if (typeof v !== 'string') throw new JsonError(`${this.where}: '${name}' must be a string.`);
        return v;
    }

    int(name: string, fallback: number): number {
        const v = this.take(name);
        if (v === undefined) return fallback;
        return toInt(v, `${this.where}: '${name}'`);
    }

    nullableInt(name: string): number | null {
        const v = this.take(name);
        if (v === undefined || v === null) return null;
        return toInt(v, `${this.where}: '${name}'`);
    }

    bool(name: string, fallback: boolean): boolean {
        const v = this.take(name);
        if (v === undefined) return fallback;
        if (typeof v !== 'boolean') throw new JsonError(`${this.where}: '${name}' must be true or false.`);
        return v;
    }

    array(name: string): readonly unknown[] | null {
        const v = this.take(name);
        if (v === undefined || v === null) return null;
        if (!Array.isArray(v)) throw new JsonError(`${this.where}: '${name}' must be an array.`);
        return v;
    }

    /** An enum written as a name (any case) or as its index, like JsonStringEnumConverter. */
    enumValue<T extends string>(name: string, values: readonly T[], fallback: T): T {
        const v = this.take(name);
        if (v === undefined) return fallback;
        if (typeof v === 'string') {
            const hit = values.find((x) => x.toLowerCase() === v.toLowerCase());
            if (hit !== undefined) return hit;
        } else if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < values.length) {
            return values[v]!;
        }
        throw new JsonError(`${this.where}: '${name}' has an unknown value ${JSON.stringify(v)}.`);
    }

    /** Strict readers: fails on the first property no field asked for (a typo in the data). */
    done(): void {
        if (!this.strict) return;
        for (const key of this.props.keys())
            if (!this.used.has(key)) throw new JsonError(`${this.where}: unknown property '${this.names.get(key)}'.`);
    }
}

export function toInt(v: unknown, what: string): number {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < -2147483648 || v > 2147483647)
        throw new JsonError(`${what} must be a whole number.`);
    return v;
}
