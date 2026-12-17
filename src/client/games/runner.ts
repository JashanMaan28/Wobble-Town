// Runs matches: loads a game's code, creates the match, switches the engine to its scene, and
// brings you back to town when it ends. It follows the room on the server (start, end, people
// leaving, the sim changing, watching), and runs solo matches with no server at all.

import type { Engine, AvatarConfig } from '../engine';
import { fixAvatar, randomAvatar } from '../engine';
import type { TownScene } from '../town/town';
import type { NetClient, Off } from '../net/types';
import { GAMES, type GameId } from '../../shared/games';
import { PLAY_MIN_MS } from '../../shared/challenges';
import type { Json, RoomView } from '../../shared/protocol';
import { gameStore } from '../state/game';
import { toast } from '../state/hud';
import { isTableGame } from '../../shared/casino/bank';
import { sitAt, standUp } from '../state/credits';
import { lockedFor } from '../state/support';
import { lockedText } from '../../shared/support';
import { defaults, gameDef } from './registry';
import { holdMesh, type HeldMesh } from './heldMesh';
import type { Cheat, LobbyPlayer, Match, MatchContext, MinigameDef, MinigameModule, RosterEntry } from './types';

interface Running {
    def: MinigameDef;
    match: Match;
    online: boolean;
    watching: boolean;
    sim: string;
    held?: HeldMesh | null;
    /** when I started playing it (Date.now()), for the matches-played stat the daily challenges count */
    since: number;
}

const asRecord = (v: Json | undefined): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

export class GameRunner {
    private cur: Running | null = null;
    /** counts starts, so a load that finishes after you left is thrown away */
    private gen = 0;
    private offs: Off[] = [];
    /** a casino table asked for "solo": once its room is a lobby I host, start it with these settings */
    private tableStart: { g: GameId; cfg: Record<string, Json> } | null = null;

    constructor(private engine: Engine, private town: TownScene, private net: NetClient, private myAvatar: () => AvatarConfig) {
        this.offs.push(
            net.on('matchStart', (r) => { if (net.id && r.members.includes(net.id)) void this.begin(r, false); }),
            net.on('matchEnd', () => this.stop()),
            net.on('room', (r) => this.onRoom(r)),
            net.on('peerLeft', (id) => this.cur?.match.onPeerLeft?.(id)),
            net.on('watcher', (id) => this.cur?.match.onWatcher?.(id)),
        );
    }

    get playing(): boolean { return !!this.cur; }

    /** the running match's admin powers (Match.cheats), or none */
    cheats(): Cheat[] {
        const m = this.cur?.match;
        if (!m?.cheats) return [];
        try { return m.cheats(); } catch (e) { console.error('cheats', this.cur?.def.info.id, e); return []; }
    }

    /** admin: end the match I'm in for everyone. Alone it just stops; online the sim (or the host) ends it, anyone else asks the server. */
    adminEnd(): void {
        const cur = this.cur;
        if (!cur) return;
        if (!cur.online) { this.stop(); return; }
        const r = this.net.rooms.current;
        if (r && (this.net.rooms.isSim || this.net.rooms.isHost)) this.net.rooms.end(null);
        else if (r) this.net.adminAct('endroom', { g: r.g, room: r.id });
    }

    /** the lobby players of a room, for buildRoster */
    lobbyPlayers(r: RoomView): LobbyPlayer[] {
        return r.members.map((id) => ({ id, name: this.nameOf(id), pick: asRecord(r.picks[id]), party: r.parties[id] ?? null, av: this.avatarOf(id) }));
    }

    /** host: start the match for the room I'm in (`over`: settings to start it with, over the room's) */
    async startOnline(over: Record<string, Json> = {}): Promise<void> {
        const r = this.net.rooms.current;
        if (!r || !this.net.rooms.isHost || r.state !== 'lobby') return;
        const def = gameDef(r.g); if (!def) return;
        const mod = await this.load(def); if (!mod) return;
        const now = this.net.rooms.current;
        if (!now || now.id !== r.id || now.state !== 'lobby' || !this.net.rooms.isHost) return;
        const cfg = { ...defaults(def.settings), ...asRecord(now.cfg), ...over };
        // the server's seed isn't known until it starts, so the roster gets its own
        const seed = (Math.random() * 0x7fffffff) | 0;
        const roster = mod.buildRoster({ cfg, players: this.lobbyPlayers(now), seed });
        this.net.rooms.start(roster as unknown as Json[], cfg);
    }

    /** play alone against bots: no server involved */
    async playSolo(g: GameId, cfg: Record<string, Json> = {}, pick: Record<string, Json> = {}): Promise<void> {
        const def = gameDef(g); if (!def || this.cur) return;
        // a game locked to a rank stays locked solo and offline too
        const need = lockedFor(g);
        if (need) { toast(`${lockedText(g, need)}. See Supporters in the menu`, 2600); return; }
        // a casino table plays with real credits, and only the server's dealer may move them (server/tables.ts): a
        // table dealt in this browser would show wins and losses the server never pays out. So "solo" at a table is
        // the table opened on the server, with the dealer and bots for company.
        if (isTableGame(g)) { this.openTable(g, cfg, pick); return; }
        const gen = ++this.gen;
        const mod = await this.load(def); if (!mod || gen !== this.gen) return;
        const me = this.net.id ?? 'me', seed = (Math.random() * 0x7fffffff) | 0;
        const full = { ...defaults(def.settings), ...cfg };
        const players: LobbyPlayer[] = [{ id: me, name: this.myAvatar().name, pick: { ...defaults(def.picks), ...pick }, party: null, av: this.myAvatar() }];
        const roster = mod.buildRoster({ cfg: full, players, seed });
        this.run(def, mod, { room: null, me, roster, cfg: full, seed, watching: false });
    }

    /** a casino table: join its room on the server and start it (or sit down at the game that's on) */
    private openTable(g: GameId, cfg: Record<string, Json>, pick: Record<string, Json>): void {
        if (this.net.status !== 'on') { toast('The casino tables need a connection to the server · try again in a moment', 2600); return; }
        // (joining leaves any other room I'm in, quietly)
        this.tableStart = { g, cfg: { ...cfg } };
        this.net.rooms.join(g, 'main', pick);
    }

    /** leave the match I'm in or watching (and its room) */
    leave(): void {
        this.tableStart = null;
        const online = this.cur?.online;
        this.stop();
        if (online || this.net.rooms.current) this.net.rooms.leave();
    }

    dispose(): void { this.stop(); for (const off of this.offs) off(); this.offs = []; }

    // ---------- following the room ----------
    private onRoom(r: RoomView | null): void {
        const cur = this.cur, me = this.net.id;
        const ts = this.tableStart;
        if (ts && (!r || r.g !== ts.g || r.state !== 'lobby')) this.tableStart = null;
        else if (ts && !cur && me && r!.host === me) { this.tableStart = null; void this.startOnline(ts.cfg); return; }
        else if (ts) this.tableStart = null;   // someone else hosts this table's lobby: they start it
        if (!r) { if (cur?.online) this.stop(); return; }
        if (cur?.online) {
            if (r.state !== 'playing') { this.stop(); return; }
            if (r.sim !== cur.sim) { cur.sim = r.sim; cur.match.onSimChange?.(r.sim, r.sim === me); }
            return;
        }
        if (cur || !me || r.state !== 'playing') return;
        // a match is on and I'm not in it yet: I started watching, or joined a drop-in game
        if (r.watchers.includes(me)) void this.begin(r, true);
        else if (r.members.includes(me) && GAMES[r.g].dropIn) void this.begin(r, false);
    }

    private async begin(r: RoomView, watching: boolean): Promise<void> {
        const def = gameDef(r.g);
        if (!def) { toast(`${GAMES[r.g].name} isn't in this version yet`); return; }
        if (this.cur) this.stop();
        const gen = ++this.gen;
        // keep what the others send while this game's code loads; the match gets it once it's listening
        const held = this.net.rooms.mesh ? holdMesh(this.net.rooms.mesh) : null;
        const mod = await this.load(def);
        const now = this.net.rooms.current;
        if (!mod || gen !== this.gen || !now || now.id !== r.id || now.state !== 'playing' || !this.net.id) { held?.dispose(); return; }
        if (!watching && !(await this.seat(r.g))) { held?.dispose(); this.net.rooms.leave(); return; }
        if (gen !== this.gen) { held?.dispose(); if (!watching && isTableGame(r.g)) void standUp(); return; }
        this.run(def, mod, {
            room: now, me: this.net.id, roster: (now.roster ?? []) as unknown as RosterEntry[],
            cfg: { ...defaults(def.settings), ...asRecord(now.cfg) }, seed: now.seed, watching, held,
        });
    }

    private async load(def: MinigameDef): Promise<MinigameModule | null> {
        gameStore.setState({ phase: this.cur ? 'playing' : 'loading', g: def.info.id, error: '' });
        try { return await def.load(); }
        catch (e) {
            console.error('loading', def.info.id, e);
            gameStore.setState({ phase: this.cur ? 'playing' : 'town', error: `Couldn't load ${def.info.name} · check your connection and try again` });
            return null;
        }
    }

    private run(def: MinigameDef, mod: MinigameModule, a: { room: RoomView | null; me: string; roster: RosterEntry[]; cfg: Record<string, Json>; seed: number; watching: boolean; held?: HeldMesh | null }): void {
        const online = !!a.room, net = this.net;
        const running: Running = { def, match: null as unknown as Match, online, watching: a.watching, sim: a.room?.sim ?? a.me, since: Date.now() };
        const ctx: MatchContext = {
            engine: this.engine, town: this.town,
            net: online ? net : null, mesh: online ? a.held?.mesh ?? net.rooms.mesh : null, room: a.room,
            me: a.me, roster: a.roster, cfg: a.cfg, seed: a.seed, watching: a.watching,
            isSim: () => !online || net.rooms.isSim,
            simId: () => (online ? net.rooms.current?.sim ?? running.sim : a.me),
            watchers: () => (online ? net.rooms.current?.watchers.slice() ?? [] : []),
            myAvatar: this.myAvatar(),
            nameOf: (id) => this.nameOf(id, a.roster),
            avatarOf: (id) => this.avatarOf(id, a.roster),
            end: (res) => { if (this.cur !== running) return; if (online) net.rooms.end(res); else this.stop(); },
            leave: () => { if (this.cur === running) this.leave(); },
            stats: (add) => { if (net.accounts.current) net.accounts.addStats(add); },
            save: (key, value) => net.accounts.saveKey(`wobbleTown.${def.info.id}.${key}`, value),
            load: (key) => net.accounts.load(`wobbleTown.${def.info.id}.${key}`),
        };
        try { running.match = mod.create(ctx); }
        catch (e) {
            console.error('starting', def.info.id, e);
            gameStore.setState({ phase: 'town', g: null, error: `${def.info.name} couldn't start` });
            a.held?.dispose();
            if (online) net.rooms.leave();
            return;
        }
        this.cur = running;
        // out of cars, the plane and benches before the game takes you somewhere
        this.town.freeMe();
        if (running.match.scene) this.engine.setScene(running.match.scene);
        if (!def.inTown && net.status === 'on') net.setZone(def.info.id);
        gameStore.setState({ lobby: null, phase: 'playing', g: def.info.id, online, watching: a.watching, Hud: mod.Hud ?? null, error: '' });
        running.held = a.held ?? null;
        running.match.start();
        a.held?.release();
    }

    /** a casino table plays with my credits: the server puts them all on the table first. false: I can't sit (said why) */
    private async seat(g: GameId): Promise<boolean> {
        if (!isTableGame(g)) return true;
        const e = await sitAt(g);
        if (e) { toast(e, 2600); gameStore.setState({ phase: this.cur ? 'playing' : 'town' }); }
        return !e;
    }

    private stop(): void {
        this.gen++;
        const cur = this.cur;
        if (!cur) { if (gameStore.getState().phase !== 'town') gameStore.setState({ phase: 'town', g: null, Hud: null }); return; }
        this.cur = null;
        cur.held?.dispose();
        try { cur.match.dispose(); } catch (e) { console.error('ending', cur.def.info.id, e); }
        // a match I really played (not watched, not quit straight away) counts for the daily challenges
        if (!cur.watching && Date.now() - cur.since >= PLAY_MIN_MS && this.net.accounts.current) this.net.accounts.addStats({ ['p_' + cur.def.info.id]: 1 });
        // standing up from a casino table: my stack goes back as credits
        if (isTableGame(cur.def.info.id) && !cur.watching) void standUp();
        if (this.engine.scene !== this.town) this.engine.setScene(this.town);
        this.engine.input.wantLock = false;
        if (!cur.def.inTown && this.net.status === 'on') { this.net.setZone('town'); this.town.remotes.resend(); }
        gameStore.setState({ phase: 'town', g: null, online: false, watching: false, Hud: null });
    }

    private nameOf(id: string, roster?: RosterEntry[]): string {
        const e = roster?.find((x) => x.id === id);
        if (e) return e.name;
        return id === this.net.id || id === 'me' ? this.myAvatar().name : this.net.nameOf(id);
    }

    private avatarOf(id: string, roster?: RosterEntry[]): AvatarConfig {
        if (id === this.net.id || id === 'me') return this.myAvatar();
        const av = this.net.avatarOf(id) ?? roster?.find((x) => x.id === id)?.av;
        return av ? fixAvatar(av) : randomAvatar(this.nameOf(id, roster));
    }
}
