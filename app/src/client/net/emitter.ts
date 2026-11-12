// A small typed event emitter. `on` returns the function that removes the listener.
// A listener that throws is logged and the others still run.

import type { Off } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fn = (...args: any[]) => void;

export class TypedEmitter<E> {
    private map = new Map<keyof E, Set<Fn>>();

    on<K extends keyof E>(ev: K, fn: E[K]): Off {
        let set = this.map.get(ev);
        if (!set) { set = new Set(); this.map.set(ev, set); }
        const f = fn as unknown as Fn;
        set.add(f);
        return () => { set!.delete(f); };
    }

    emit<K extends keyof E>(ev: K, ...args: E[K] extends (...a: infer A) => void ? A : never): void {
        const set = this.map.get(ev);
        if (!set) return;
        for (const f of [...set]) {
            try { f(...args); } catch (e) { console.error('net: a', String(ev), 'listener failed', e); }
        }
    }

    clear(): void { this.map.clear(); }
}
