// The people at a casino table who aren't players: the dealer, who always stands behind the table (match or not),
// and bots sitting in chairs. Characters need animating every frame; the dealer is animated by the town's frame
// hook (only while you're near), bots by the match's TableBots.update().

import * as THREE from 'three';
import { Character, type SeatLike } from '../../engine/character';
import { fixAvatar, randomAvatar, type AvatarConfig } from '../../engine/avatar/items';
import { seededRng } from '../../engine/math';
import type { TownScene } from '../../town/town';
import type { GameId } from '../../../shared/games';

/** a dealer: black suit over a white shirt, a red bow tie */
export function dealerAvatar(name: string): AvatarConfig {
    const av = fixAvatar(randomAvatar(name, seededRng(hash(name))));
    return {
        ...av, name, user: '', hat: 'none', back: 'none', shoulder: 'none', faceAcc: 'none', face: 'smile',
        shirt: { style: 'suit', color: '#15151a', color2: '#ffffff', sleeves: 'long' },
        pants: { style: 'plain', color: '#15151a' }, shoes: '#1d1d1f', neck: 'bowtie', accColor: '#c0182c',
    };
}

/** a bot's look: the same on every screen, from its name */
export function botAvatar(name: string, user = ''): AvatarConfig {
    const av = fixAvatar(randomAvatar(name, seededRng(hash(name))));
    if (user) av.user = user;
    return av;
}

function hash(s: string): number {
    let h = 2166136261;
    for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
}

const dealers = new Map<GameId, Character>();

/**
 * Put a dealer behind a table (call it from the table's town builder). They stand at `at` facing `yaw` and are
 * animated while anyone's near. dealerOf(g) gives the match the same character (to make them talk: ch.say()).
 */
export function addDealer(town: TownScene, g: GameId, at: { x: number; y: number; z: number; yaw: number }, name: string): Character {
    const old = dealers.get(g);
    if (old) return old;
    const ch = new Character({ parent: town.scene, world: town.world, avatar: dealerAvatar(name), name: `${name} · Dealer`, tagColor: '#ffd84a' });
    ch.place(at.x, at.y, at.z, at.yaw);
    dealers.set(g, ch);
    let t = 0;
    const hook = setInterval(() => {
        const eng = town.engine;
        if (!eng) return;
        clearInterval(hook);
        eng.onFrame((dt) => {
            t += dt;
            const cam = town.camera.position, dx = cam.x - at.x, dz = cam.z - at.z, near = dx * dx + dz * dz < 140 * 140;
            ch.av.root.visible = near;
            if (!near) return;
            ch.body.set(at.x, at.y, at.z); ch.body.grounded = true;   // nothing moves a dealer
            ch.animate(dt, t, 1);
        });
    }, 500);
    return ch;
}

export const dealerOf = (g: GameId): Character | null => dealers.get(g) ?? null;

/**
 * Someone in a dealer's suit who comes to stand by a table for a while (a table with no dealer of its own: Wobble
 * Bluff's tutorial host). Only on this screen; the match animates it (update) and sends it away (dispose).
 */
export class TableHost {
    readonly ch: Character;
    private t = 0;

    constructor(town: TownScene, name: string, private at: { x: number; y: number; z: number; yaw: number }) {
        this.ch = new Character({ parent: town.scene, world: town.world, avatar: dealerAvatar(name), name: `${name} · Host`, tagColor: '#ffd84a' });
        this.ch.place(at.x, at.y, at.z, at.yaw);
    }

    say(text: string, secs = 5): void { this.ch.say(text, secs); }

    update(dt: number): void {
        this.t += dt;
        const a = this.at;
        this.ch.body.set(a.x, a.y, a.z); this.ch.body.grounded = true;   // nothing moves a host
        this.ch.animate(dt, this.t, 1);
    }

    dispose(): void { this.ch.dispose(); }
}

/** a bot leaves: it gives its chair back only if it's still the one in it (a player may have just sat down there) */
function gone(ch: Character): void {
    if (ch.seat && ch.seat.by !== ch) ch.seat = null;
    ch.dispose();
}

/** bots in chairs, by seat: sync() them to who the public state says is sitting where */
export class TableBots {
    readonly bots = new Map<number, Character>();
    private root = new THREE.Group();
    private t = 0;

    constructor(private town: TownScene, private seats: SeatLike[]) { town.scene.add(this.root); }

    /** `want` = the bots that should be sitting now: seat -> name */
    sync(want: ReadonlyMap<number, string>): void {
        for (const [s, ch] of this.bots) if (want.get(s) !== ch.name) { gone(ch); this.bots.delete(s); }
        for (const [s, name] of want) {
            if (this.bots.has(s)) continue;
            const seat = this.seats[s]; if (!seat) continue;
            const ch = new Character({ parent: this.root, world: this.town.world, avatar: botAvatar(name), name });
            if (seat.by && seat.by !== ch) seat.by = null;
            ch.sit(seat); ch.snap();
            this.bots.set(s, ch);
        }
    }

    say(s: number, text: string, secs = 4): void { this.bots.get(s)?.say(text, secs); }

    update(dt: number): void {
        this.t += dt;
        for (const ch of this.bots.values()) ch.animate(dt, this.t, 1);
    }

    dispose(): void {
        for (const ch of this.bots.values()) gone(ch);
        this.bots.clear();
        this.root.removeFromParent();
    }
}
