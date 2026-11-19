// Town bots: pretend players that wander the sidewalks, the shops and the park, sit on benches, wave and chat.

import type { Character, SeatLike } from '../engine/character';
import { isEmote, type Emote } from '../engine/avatar/animate';
import { pick } from '../engine/math';

export const BOT_NAMES: readonly (readonly [string, string])[] = [['Pixel Panda', 'PixelPanda22'], ['cookie crumbz', 'cookie_crumbz'], ['Block Builder', 'xXBlockBuilderXx'], ['Starry Noodle', 'StarryNoodle'], ['Toasty', 'Toasty_Bean'],
    ['Mango Muffin', 'MangoMuffin7'], ['Zoomy', 'ZoomyZebra'], ['Luna', 'LunaLlama_'], ['Captain Crumpet', 'captain_crumpet'], ['Frosty Fern', 'FrostyFern'], ['Jellybean', 'jellyb3an'], ['Nova', 'NovaNightowl']];
export const BOT_LINES = ['hii', 'hey!', 'anyone wanna play tag?', 'this town is so cool', 'who wants ice cream', 'brb', 'lol', 'nice avatar!', 'race me to the fountain', 'has anyone beaten the obby?', 'the arcade is open', 'omg look at the sky',
    'i\'m so bored', 'can someone drive me somewhere', 'wanna be friends?', 'this is my house now', 'pizza time', 'follow me!', 'where is everyone', 'the lava got me', 'i love the park', 'lets go to the roof', 'gg', 'ok who parked on the sidewalk'];
const BOT_EMOTES: readonly Emote[] = ['wave', 'dance', 'cheer', 'laugh', 'point'];

export interface BotNode { x: number; z: number; n: number[] }

/** walkable waypoints: sidewalks, shop doors and insides, crosswalks, the park, Park Avenue */
export function buildBotNodes(): BotNode[] {
    const N: BotNode[] = [];
    const node = (x: number, z: number) => { N.push({ x, z, n: [] }); return N.length - 1; };
    const link = (a: number, b: number) => { if (!N[a]!.n.includes(b)) N[a]!.n.push(b); if (!N[b]!.n.includes(a)) N[b]!.n.push(a); };
    const north: number[] = [], south: number[] = [];
    for (let k = 0; k < 8; k++) { const xc = -105 + k * 30; north.push(node(xc, -16)); const a = node(xc, -30); link(north[k]!, a); const b = node(xc + (k % 2 ? 6 : -6), -44); link(a, b); }
    const nw = node(-150, -16), ne = node(150, -16); link(nw, north[0]!); link(north[7]!, ne);
    for (let k = 0; k < 7; k++) link(north[k]!, north[k + 1]!);
    const sx = [-150, -105, -75, -45, -15, 15, 30, 90, 105, 135, 150];
    for (const x of sx) south.push(node(x, 16));
    for (let k = 0; k < sx.length - 1; k++) link(south[k]!, south[k + 1]!);
    link(north[1]!, south[2]!); link(north[3]!, south[4]!); link(north[4]!, south[5]!); link(north[7]!, south[9]!);
    // the park grid
    const park: number[] = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) { const x = -105 + i * 26, z = 36 + j * 24; if (Math.hypot(x + 44, z - 100) < 12) { park.push(-1); continue; } park.push(node(x, z)); }
    const P = (i: number, j: number) => park[i * 5 + j]!;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) { const a = P(i, j); if (a < 0) continue; if (i < 5 && P(i + 1, j) >= 0) link(a, P(i + 1, j)); if (j < 4 && P(i, j + 1) >= 0) link(a, P(i, j + 1)); }
    for (let i = 0; i < 6; i++) {
        const x = -105 + i * 26;
        let best = south[0]!, bd = 1e9;
        for (const s of south) { const d = Math.abs(N[s]!.x - x); if (d < bd) { bd = d; best = s; } }
        if (P(i, 0) >= 0) link(P(i, 0), best);
    }
    // Park Avenue sidewalks and the houses
    let prevW = south[6]!, prevE = south[7]!;
    for (let z = 40; z <= 230; z += 30) { const w = node(44, z), e = node(76, z); link(w, prevW); link(e, prevE); prevW = w; prevE = e; }
    return N;
}

export interface BotWorld {
    nodes: readonly BotNode[];
    seats: readonly SeatLike[];
    /** a bot said something (show it in the chat log) */
    chat(bot: Bot, text: string): void;
    botChat(): boolean;
}

export class Bot {
    /** the way it wants to walk this step (world space, length 0..1) and whether it jumps */
    wishX = 0; wishZ = 0; jump = false;
    private cur: number;
    private prev = -1;
    private target = -1;
    private wait: number;
    private stuck = 0;
    private stuckTotal = 0;
    private chatT: number;
    private lx = 0; private lz = 0;

    constructor(readonly ch: Character, readonly user: string, private w: BotWorld) {
        this.cur = (Math.random() * w.nodes.length) | 0;
        this.wait = Math.random() * 3;
        this.chatT = 8 + Math.random() * 30;
    }

    /** decide this step's move (fills wishX, wishZ, jump) */
    think(dt: number): void {
        const ch = this.ch, W = this.w;
        this.wishX = 0; this.wishZ = 0; this.jump = false;
        if (ch.dead) return;
        this.chatT -= dt;
        if (this.chatT <= 0) {
            this.chatT = 20 + Math.random() * 40;
            if (W.botChat()) { const line = pick(BOT_LINES); ch.say(line); W.chat(this, line); }
        }
        if (ch.seat) { this.wait -= dt; if (this.wait <= 0) { ch.standUp(); this.wait = 0; } return; }
        if (this.wait > 0) {
            this.wait -= dt;
            if (!ch.emote && Math.random() < 0.004) ch.emote = pick(BOT_EMOTES);
            // sit on a free seat close by, sometimes
            if (Math.random() < 0.004) {
                const s = W.seats.find((s) => !s.by && ch.distanceTo(s.x, s.y, s.z) < 7);
                if (s && ch.sit(s)) this.wait = 6 + Math.random() * 12;
            }
            return;
        }
        const nodes = W.nodes;
        if (this.target < 0) {
            const opts = nodes[this.cur]!.n.filter((x) => x !== this.prev);
            this.target = opts.length ? pick(opts) : pick(nodes[this.cur]!.n);
            this.stuck = 0;
        }
        const tp = nodes[this.target]!, dx = tp.x - ch.x, dz = tp.z - ch.z, d = Math.hypot(dx, dz);
        if (d < 1.6) { this.prev = this.cur; this.cur = this.target; this.target = -1; if (Math.random() < 0.3) this.wait = 1.5 + Math.random() * 5; return; }
        this.wishX = dx / d; this.wishZ = dz / d;
        if (ch.emote) ch.emote = null;
        // stuck? hop, then try another way
        this.stuck += dt;
        if (this.stuck > 0.6) {
            if (Math.hypot(ch.x - this.lx, ch.z - this.lz) < 1.5) {
                this.jump = true;
                if (this.stuck > 3) { this.target = -1; this.prev = -1; this.stuckTotal += 3; this.stuck = 0.01; }
            } else { this.stuck = 0; this.stuckTotal = 0; this.lx = ch.x; this.lz = ch.z; }
        }
        if (this.stuckTotal > 10) {
            this.stuckTotal = 0; this.cur = (Math.random() * nodes.length) | 0; this.target = -1;
            const n = nodes[this.cur]!; ch.place(n.x, 0.6, n.z);
        }
        if (this.stuck === 0) { this.lx = ch.x; this.lz = ch.z; }
    }

    /** start at a random waypoint */
    placeRandom(): void {
        const n = this.w.nodes[(Math.random() * this.w.nodes.length) | 0]!;
        this.ch.place(n.x + (Math.random() - 0.5) * 3, 0.6, n.z + (Math.random() - 0.5) * 3, Math.random() * 6);
    }

    /** answer the player sometimes */
    static reply(text: string): string {
        return /\b(hi|hey|hello|yo|sup)\b/i.test(text) ? pick(['hiii', 'hey!', 'yo', 'hello :)']) : /\?$/.test(text) ? pick(['idk', 'maybe', 'yes!', 'nah', 'hmm good question']) : pick(['lol', 'true', 'same', 'ok', 'haha', 'fr', 'cool']);
    }
}

export { isEmote };
