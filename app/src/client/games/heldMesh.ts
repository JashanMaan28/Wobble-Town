// A match's code is fetched the first time it's played, and a watcher's game starts after the
// sim has already answered their arrival. Messages that come in during that gap would be lost,
// because nobody is listening yet. This stands in front of the mesh from the moment a match is
// about to start: it keeps what arrives, and hands it over in order once the match is listening.

import type { Mesh, MeshEvents, Off } from '../net/types';
import type { Json, PlayerId } from '../../shared/protocol';

/** more than this many kept messages means something is wrong; the oldest go */
const MAX_HELD = 4000;

export interface HeldMesh {
    /** give this to the match in place of the real mesh */
    mesh: Mesh;
    /** the match is listening: deliver what was kept, then pass messages straight through */
    release(): void;
    /** stop listening to the real mesh (the match is over, or never started) */
    dispose(): void;
}

export function holdMesh(real: Mesh): HeldMesh {
    const listeners = new Set<MeshEvents['message']>();
    let kept: [PlayerId, Json | Uint8Array][] | null = [];
    const deliver = (from: PlayerId, data: Json | Uint8Array) => {
        for (const fn of [...listeners]) { try { fn(from, data); } catch (e) { console.error('mesh listener', e); } }
    };
    const off = real.on('message', (from, data) => {
        if (!kept) { deliver(from, data); return; }
        kept.push([from, data]);
        if (kept.length > MAX_HELD) kept.splice(0, kept.length - MAX_HELD);
    });
    const mesh: Mesh = {
        get room() { return real.room; },
        get links() { return real.links; },
        send: (data, opts) => real.send(data, opts),
        ready: () => real.ready(),
        ping: (id) => real.ping(id),
        on<K extends keyof MeshEvents>(ev: K, fn: MeshEvents[K]): Off {
            if (ev !== 'message') return real.on(ev, fn);
            const f = fn as MeshEvents['message'];
            listeners.add(f);
            return () => { listeners.delete(f); };
        },
    };
    return {
        mesh,
        release() {
            const q = kept; kept = null;
            if (q) for (const [from, data] of q) deliver(from, data);
        },
        dispose() { off(); listeners.clear(); kept = null; },
    };
}
