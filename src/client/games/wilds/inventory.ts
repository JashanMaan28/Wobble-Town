// Your bag: 36 slots, the first 9 are the hotbar. Adding, taking, crafting, wearing tools down, and the
// short text it's saved as. Pure: no three.js, no DOM.

import { itemOf, toolOf, TOOL_USES, type Recipe } from './blocks';

export interface Slot { id: number; n: number; /** uses left (tools only) */ u?: number }
export const SLOTS = 36, HOTBAR = 9;

export class Inventory {
    readonly s: (Slot | null)[] = Array.from({ length: SLOTS }, () => null);

    /** put `n` of `id` in; fills partial stacks first, the hotbar before the bag. Returns how many didn't fit. */
    add(id: number, n: number): number {
        const it = itemOf(id); if (!it || n <= 0) return n;
        for (let i = 0; i < SLOTS && n > 0; i++) {
            const x = this.s[i];
            if (x && x.id === id && x.n < it.stack) { const k = Math.min(n, it.stack - x.n); x.n += k; n -= k; }
        }
        for (let i = 0; i < SLOTS && n > 0; i++) {
            if (this.s[i]) continue;
            const k = Math.min(n, it.stack);
            const t = toolOf(id);
            this.s[i] = t ? { id, n: k, u: TOOL_USES[t.tier] } : { id, n: k };
            n -= k;
        }
        return n;
    }

    count(id: number): number { let c = 0; for (const x of this.s) if (x && x.id === id) c += x.n; return c; }

    /** take `n` of `id` out (from the back of the bag first, so the hotbar keeps its things); false = not enough, nothing taken */
    take(id: number, n: number): boolean {
        if (this.count(id) < n) return false;
        for (let i = SLOTS - 1; i >= 0 && n > 0; i--) {
            const x = this.s[i]; if (!x || x.id !== id) continue;
            const k = Math.min(n, x.n); x.n -= k; n -= k;
            if (x.n <= 0) this.s[i] = null;
        }
        return true;
    }

    /** use one of what's in slot `i` (placing a block, eating) */
    useOne(i: number): boolean {
        const x = this.s[i]; if (!x) return false;
        x.n--; if (x.n <= 0) this.s[i] = null;
        return true;
    }

    /** a tool in slot `i` was used once; true = it just broke */
    wear(i: number): boolean {
        const x = this.s[i]; if (!x || x.u === undefined) return false;
        x.u--;
        if (x.u <= 0) { this.s[i] = null; return true; }
        return false;
    }

    canCraft(r: Recipe): boolean { return r.need.every(([id, n]) => this.count(id) >= n); }

    /** craft once: the ingredients go, the result comes (if it fits). false = missing something or no room. */
    craft(r: Recipe): boolean {
        if (!this.canCraft(r)) return false;
        const before = this.save();
        for (const [id, n] of r.need) this.take(id, n);
        if (this.add(r.out[0], r.out[1]) > 0) { this.load(before); return false; }
        return true;
    }

    /** move or swap slot a onto slot b; equal items merge */
    move(a: number, b: number): void {
        if (a === b || a < 0 || b < 0 || a >= SLOTS || b >= SLOTS) return;
        const x = this.s[a], y = this.s[b];
        if (x && y && x.id === y.id && x.u === undefined) {
            const st = itemOf(x.id)?.stack ?? 64, k = Math.min(x.n, st - y.n);
            y.n += k; x.n -= k; if (x.n <= 0) this.s[a] = null;
            return;
        }
        this.s[a] = y; this.s[b] = x;
    }

    /** shift-click: hotbar to bag, bag to hotbar */
    quickMove(a: number): void {
        const x = this.s[a]; if (!x) return;
        const [lo, hi] = a < HOTBAR ? [HOTBAR, SLOTS] : [0, HOTBAR];
        for (let i = lo; i < hi; i++) { const y = this.s[i]; if (y && y.id === x.id && y.u === undefined && x.u === undefined) { this.move(a, i); if (!this.s[a]) return; } }
        for (let i = lo; i < hi; i++) if (!this.s[i]) { this.s[i] = x; this.s[a] = null; return; }
    }

    clear(): void { this.s.fill(null); }

    /** compact text: "id:n:u,..." with empty slots as "" */
    save(): string { return this.s.map((x) => x ? `${x.id}:${x.n}${x.u !== undefined ? ':' + x.u : ''}` : '').join(','); }

    load(t: string): void {
        this.clear();
        const parts = t.split(',');
        for (let i = 0; i < SLOTS && i < parts.length; i++) {
            const p = parts[i]!; if (!p) continue;
            const [a, b, c] = p.split(':').map(Number);
            if (!Number.isFinite(a) || !Number.isFinite(b) || !itemOf(a!) || b! <= 0) continue;
            const st = itemOf(a!)!.stack;
            this.s[i] = c !== undefined && Number.isFinite(c) ? { id: a!, n: Math.min(b!, st), u: c } : { id: a!, n: Math.min(b!, st) };
        }
    }
}
