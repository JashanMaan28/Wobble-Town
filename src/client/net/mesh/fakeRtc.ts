// A pretend RTCPeerConnection for tests in Node. Two fake connections that have exchanged offer
// and answer "connect" (their data channels open) when the fake network allows it.

type Handler<T> = ((ev: T) => void) | null;

export class FakeNet {
    /** connections may come up */
    ok = true;
    /** channels are open but nothing gets through (a link that died without closing) */
    cut = false;
    all: FakePC[] = [];
    /** pairs that negotiated while the network was down: they come up when it's back */
    waiting: [FakePC, FakePC][] = [];

    ctor(): typeof RTCPeerConnection {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const net = this;
        return class extends FakePC { constructor(cfg?: RTCConfiguration) { super(net, cfg); } } as unknown as typeof RTCPeerConnection;
    }

    tryOpen(a: FakePC, b: FakePC): void {
        if (!this.ok) { this.waiting.push([a, b]); return; }
        setTimeout(() => FakePC.join(a, b), 5);
    }

    /** let the network through again: waiting pairs come up */
    heal(): void {
        this.ok = true; this.cut = false;
        const w = this.waiting; this.waiting = [];
        for (const [a, b] of w) setTimeout(() => FakePC.join(a, b), 5);
    }
}

export class FakeDC {
    readyState: RTCDataChannelState = 'connecting';
    binaryType = 'blob';
    onopen: Handler<unknown> = null;
    onclose: Handler<unknown> = null;
    onmessage: Handler<{ data: unknown }> = null;
    peer: FakeDC | null = null;
    sent: unknown[] = [];
    constructor(readonly net: FakeNet, readonly label: string, readonly init: RTCDataChannelInit) {}

    send(d: string | ArrayBufferView): void {
        if (this.readyState !== 'open') throw new Error('InvalidStateError');
        const data = typeof d === 'string' ? d : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice().buffer;
        this.sent.push(data);
        if (this.net.cut) return;
        const p = this.peer;
        setTimeout(() => { if (p && p.readyState === 'open') p.onmessage?.({ data }); }, 1);
    }

    open(): void { if (this.readyState === 'connecting') { this.readyState = 'open'; this.onopen?.({}); } }
    shut(): void { if (this.readyState !== 'closed') { const was = this.readyState; this.readyState = 'closed'; if (was === 'open') this.onclose?.({}); } }
}

let pcN = 0;

export class FakePC {
    static join(a: FakePC, b: FakePC): void {
        if (a.closed || b.closed) return;
        for (const da of a.dcs) {
            const db = b.dcs.find(x => x.init.id === da.init.id);
            if (db) { da.peer = db; db.peer = da; }
        }
        a.iceConnectionState = b.iceConnectionState = 'connected';
        for (const d of [...a.dcs, ...b.dcs]) d.open();
    }

    readonly n = ++pcN;
    dcs: FakeDC[] = [];
    closed = false;
    remote: FakePC | null = null;
    localDescription: RTCSessionDescriptionInit | null = null;
    remoteDescription: RTCSessionDescriptionInit | null = null;
    iceConnectionState: RTCIceConnectionState = 'new';
    onicecandidate: Handler<{ candidate: { toJSON(): RTCIceCandidateInit } | null }> = null;
    oniceconnectionstatechange: Handler<unknown> = null;
    candidates: RTCIceCandidateInit[] = [];
    offers = 0;

    constructor(readonly net: FakeNet, readonly cfg?: RTCConfiguration) { net.all.push(this); }

    createDataChannel(label: string, init: RTCDataChannelInit): FakeDC {
        const d = new FakeDC(this.net, label, init);
        this.dcs.push(d);
        return d;
    }
    async createOffer(o?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
        this.offers++;
        return { type: 'offer', sdp: `pc:${this.n}${o?.iceRestart ? ':restart' : ''}` };
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> { return { type: 'answer', sdp: `pc:${this.n}` }; }
    async setLocalDescription(d: RTCSessionDescriptionInit): Promise<void> {
        this.localDescription = d;
        // two candidates right away, as a browser would trickle them
        setTimeout(() => {
            if (this.closed) return;
            for (const c of ['a', 'b']) this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `${c}${this.n}`, sdpMid: '0' }) } });
        }, 2);
    }
    async setRemoteDescription(d: RTCSessionDescriptionInit): Promise<void> {
        this.remoteDescription = d;
        const n = Number(String(d.sdp).split(':')[1]);
        this.remote = this.net.all.find(p => p.n === n) ?? null;
        if (d.type === 'answer' && this.remote) this.net.tryOpen(this, this.remote);
    }
    async addIceCandidate(c: RTCIceCandidateInit): Promise<void> { this.candidates.push(c); }
    close(): void {
        if (this.closed) return;
        this.closed = true;
        for (const d of this.dcs) { d.shut(); if (d.peer) d.peer.shut(); }
    }
    /** the path died: the other side's channels close too */
    fail(): void {
        this.iceConnectionState = 'failed';
        this.oniceconnectionstatechange?.({});
    }
}
