// What the network layer needs from the browser, so tests can hand in fakes.

export interface Timers {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(h: unknown): void;
    setInterval(fn: () => void, ms: number): unknown;
    clearInterval(h: unknown): void;
    /** milliseconds; wall clock (Date.now) by default */
    now(): number;
}

/** the parts of localStorage we use */
export interface StorageLike {
    getItem(k: string): string | null;
    setItem(k: string, v: string): void;
    removeItem(k: string): void;
}

// looked up on every call, so fake timers installed after import still work
export const defaultTimers: Timers = {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: h => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
    setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: h => globalThis.clearInterval(h as ReturnType<typeof setInterval>),
    now: () => Date.now(),
};

/** localStorage when it works, else a map that lasts as long as the page */
export function defaultStorage(): StorageLike {
    try {
        const ls = globalThis.localStorage;
        if (ls) { const k = '__wt_probe'; ls.setItem(k, '1'); ls.removeItem(k); return ls; }
    } catch { /* private mode, or blocked */ }
    return memoryStorage();
}

export function memoryStorage(): StorageLike & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
        data,
        getItem: k => data.get(k) ?? null,
        setItem: (k, v) => { data.set(k, String(v)); },
        removeItem: k => { data.delete(k); },
    };
}

/** storage calls never throw (quota, blocked storage) */
export function safeGet(s: StorageLike, k: string): string | null {
    try { return s.getItem(k); } catch { return null; }
}
export function safeSet(s: StorageLike, k: string, v: string | null): void {
    try { if (v === null) s.removeItem(k); else s.setItem(k, v); } catch { /* ignore */ }
}

export function randomHex(chars: number, random: () => number = Math.random): string {
    let s = '';
    for (let i = 0; i < chars; i++) s += Math.floor(random() * 16).toString(16);
    return s;
}
