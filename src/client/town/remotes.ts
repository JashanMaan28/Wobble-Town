// Other players in town. town.attachNet(net) makes a character for everyone in net.players (and on join),
// removes them on leave, rebuilds them on an avatar change and hides anyone not in the town zone. Their movement
// arrives as batches of samples (shared/townMove.ts) and is drawn TOWN_RENDER_DELAY_MS in the past (move.ts).
// It also sends my own movement: sampled, batched, and only while something changes.

import type * as THREE from 'three';
import { Character, type SeatLike } from '../engine/character';
import { avatarKey, fixAvatar } from '../engine/avatar/items';
import { isEmote } from '../engine/avatar/animate';
import type { World } from '../engine/world';
import type { NetClient, Off } from '../net/types';
import type { PlayerId, PublicPlayer } from '../../shared/protocol';
import { decodeMove, encodeMove, type MoveState } from '../../shared/townMove';
import { MoveBuffer, MoveSender, type Pose } from './move';
import { badgeOf, tagKey, tagNameColor } from './suptag';

/** what I send: where I am, what I'm doing, and the vehicle tail (see shared/townMove.ts; leave it out on foot) */
export interface LocalState { x: number; y: number; z: number; yaw: number; st: MoveState; held?: number; veh?: number; seat?: number; spd?: number; pitch?: number; roll?: number }

/** the vehicles (vehicles/): they place other players who are driving, riding or flying */
export interface RemoteVehicles {
    /** this remote is drawn at `pose` this frame: if they're in a vehicle, place them (and it) and return true */
    place(r: Remote, pose: Pose, inTown: boolean, dt: number): boolean;
    /** after they're animated (tilt them with their plane) */
    after(r: Remote): void;
    /** they left */
    gone(r: Remote): void;
}

export interface RemoteHost {
    root: THREE.Object3D;
    world: World;
    seats: readonly SeatLike[];
    /** where I am and what I'm doing (null = nothing to send, e.g. a minigame has me) */
    local(): LocalState | null;
    vehicles?: RemoteVehicles;
}

export interface Remote {
    id: PlayerId;
    p: PublicPlayer;
    ch: Character;
    buf: MoveBuffer;
    avKey: string;
    /** the supporter tag it's drawn with (suptag.ts tagKey) */
    supKey: string;
    seat: SeatLike | null;
}

/** an admin showing the badge gets a gold name tag that says so; a supporter gets their rank's pill (suptag.ts) */
const tagName = (p: PublicPlayer): string => (p.adm ? `[Admin] ${p.name}` : p.name);
const tagColor = (p: PublicPlayer): string => (p.adm ? '#ffd23f' : tagNameColor(p.sup));

export class Remotes {
    readonly list = new Map<PlayerId, Remote>();
    private net: NetClient | null = null;
    private offs: Off[] = [];
    private sender = new MoveSender();
    private pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, st: 'idle', speed: 0, teleported: false };

    constructor(private host: RemoteHost) {}

    attach(net: NetClient): Off {
        this.detach();
        this.net = net;
        const o = this.offs;
        o.push(net.on('welcome', () => { this.syncAll(); this.sender.resend(); }));
        o.push(net.on('join', (p) => this.add(p)));
        o.push(net.on('leave', (p) => this.remove(p.id)));
        o.push(net.on('player', (p) => this.changed(p)));
        o.push(net.on('move', (id, payload) => {
            const r = this.list.get(id);
            const b = decodeMove(payload);
            if (!r || !b) return;
            r.buf.push(b, performance.now());
        }));
        o.push(net.on('chat', (from, text, party) => { if (!party) this.list.get(from)?.ch.say(text); }));
        o.push(net.on('emote', (from, e) => { const r = this.list.get(from); if (r && isEmote(e)) r.ch.emote = e; }));
        o.push(net.on('status', (s) => { if (s !== 'on') this.clear(); }));
        if (net.status === 'on') this.syncAll();
        return () => this.detach();
    }

    detach(): void {
        for (const off of this.offs) off();
        this.offs = [];
        this.clear();
        this.net = null;
    }

    get attached(): NetClient | null { return this.net; }

    /** make the characters match net.players */
    private syncAll(): void {
        const net = this.net;
        if (!net) return;
        for (const id of [...this.list.keys()]) if (!net.players.has(id)) this.remove(id);
        for (const p of net.players.values()) { if (this.list.has(p.id)) this.changed(p); else this.add(p); }
    }

    private add(p: PublicPlayer): void {
        if (this.list.has(p.id) || (this.net && p.id === this.net.id)) return;
        const av = fixAvatar(p.av ?? { name: p.name });
        av.name = p.name || av.name;
        const ch = new Character({ parent: this.host.root, world: this.host.world, avatar: av, name: tagName(p), tagColor: tagColor(p), badge: badgeOf(p.sup) });
        ch.hidden = true;
        ch.data.remoteId = p.id;
        this.list.set(p.id, { id: p.id, p, ch, buf: new MoveBuffer(), avKey: avatarKey(av) + tagName(p), supKey: tagKey(p.sup), seat: null });
    }

    private changed(p: PublicPlayer): void {
        const r = this.list.get(p.id);
        if (!r) { this.add(p); return; }
        r.p = p;
        const av = fixAvatar(p.av ?? { name: p.name });
        av.name = p.name || av.name;
        const key = avatarKey(av) + tagName(p), sk = tagKey(p.sup);
        if (key !== r.avKey) { r.avKey = key; r.supKey = sk; r.ch.tagColor = tagColor(p); r.ch.badge = badgeOf(p.sup); r.ch.setAvatar(av, tagName(p)); }
        else if (sk !== r.supKey) { r.supKey = sk; r.ch.setTag(tagName(p), tagColor(p), badgeOf(p.sup)); }
    }

    private remove(id: PlayerId): void {
        const r = this.list.get(id);
        if (!r) return;
        if (r.seat) { r.seat.by = null; r.seat = null; }
        this.host.vehicles?.gone(r);
        r.ch.dispose();
        this.list.delete(id);
        const i = this.visible.indexOf(r.ch);
        if (i >= 0) this.visible.splice(i, 1);
    }

    clear(): void { for (const id of [...this.list.keys()]) this.remove(id); }

    /** every frame: place and pose everyone, then send my own movement */
    update(now: number, dt: number, t: number, titleBackdrop = false): void {
        const pose = this.pose;
        this.visible.length = 0;
        for (const r of this.list.values()) {
            const ch = r.ch;
            const got = r.buf.sample(now, pose);
            const inTown = r.p.zone === 'town';
            ch.hidden = titleBackdrop || !inTown || !got || pose.st === 'dead' || !!r.p.hid;
            if (!got) { ch.animate(dt, t, 1); continue; }
            const veh = this.host.vehicles;
            if (veh && !ch.hidden && veh.place(r, pose, inTown, dt)) {
                this.seatFor(r, false);
                ch.animate(dt, t, 1);
                veh.after(r);
                continue;   // not in `visible`
            }
            ch.body.x = pose.x; ch.body.y = pose.y; ch.body.z = pose.z; ch.yaw = pose.yaw;
            ch.snap();
            let st = pose.st;
            if (st === 'idle' && ch.emote) st = ch.emote;
            else if (st !== 'idle') ch.emote = isEmote(st) ? st : null;
            ch.netState = st;
            ch.held = pose.held ?? 0;
            ch.netSpeed = pose.speed;
            this.seatFor(r, st === 'sit' && inTown);
            ch.animate(dt, t, 1);
            if (!ch.hidden) this.visible.push(ch);
        }
        this.send(now);
    }

    /** a remote sitting down takes the seat it's on, so nobody else gets the Sit prompt there */
    private seatFor(r: Remote, sitting: boolean): void {
        if (!sitting) { if (r.seat) { if (r.seat.by === r.ch) r.seat.by = null; r.seat = null; } return; }
        if (r.seat) return;
        for (const s of this.host.seats) if (!s.by && Math.abs(s.x - r.ch.x) < 1 && Math.abs(s.z - r.ch.z) < 1 && Math.abs(s.y - r.ch.y) < 1.5) { s.by = r.ch; r.seat = s; return; }
    }

    private send(now: number): void {
        const net = this.net;
        if (!net || net.status !== 'on') return;
        const me = this.host.local();
        if (!me) return;
        this.sender.sample(now, me.x, me.y, me.z, me.yaw, me.st, me.held ?? 0);
        const f = this.sender.tick(now, me.veh ?? -1, me.seat ?? 0, me.spd ?? 0, me.pitch ?? 0, me.roll ?? 0);
        if (f) net.sendMove(encodeMove(f.payload), f.rest);
    }

    /** the characters on show right now; refreshed every frame */
    readonly visible: Character[] = [];

    /** after a teleport or respawn, send at once */
    resend(): void { this.sender.resend(); }
}
