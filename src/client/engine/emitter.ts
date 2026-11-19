// A small typed event emitter.

export type Listener<A extends unknown[]> = (...args: A) => void;

export class Emitter<E extends { [K in keyof E]: (...args: never[]) => void }> {
    private map = new Map<keyof E, Set<E[keyof E]>>();

    on<K extends keyof E>(ev: K, fn: E[K]): () => void {
        let s = this.map.get(ev);
        if (!s) this.map.set(ev, s = new Set());
        s.add(fn);
        return () => { s.delete(fn); };
    }

    emit<K extends keyof E>(ev: K, ...args: Parameters<E[K]>): void {
        const s = this.map.get(ev);
        if (!s) return;
        for (const fn of [...s]) (fn as (...a: Parameters<E[K]>) => void)(...args);
    }

    clear(): void { this.map.clear(); }
}
