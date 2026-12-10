// A tiny game used only by the browser tests, to exercise the minigame framework end to end:
// its own scene, a character per player, positions over the mesh, the sim ending the match.
// Walk past x = 20 and you win.
import * as THREE from 'three';
import { CameraRig, Character, MaterialLib, World, type Engine, type Scene } from '../../../src/client/engine';
import type { Match, MatchContext, MinigameDef, MinigameModule } from '../../../src/client/games/types';
import { GAMES } from '../../../src/shared/games';

class Walkabout implements Scene, Match {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(70, 1, 0.1, 500);
    world = new World();
    lib = new MaterialLib();
    rig = new CameraRig();
    chars = new Map<string, Character>();
    engine!: Engine;
    sendT = 0;
    over = false;
    simChanges: string[] = [];
    left: string[] = [];
    private off: (() => void) | null = null;

    constructor(private ctx: MatchContext) {
        this.scene.add(new THREE.HemisphereLight('#ffffff', '#667755', 1.2));
        this.off = ctx.mesh?.on('message', (from, d) => {
            const m = d as { p?: [number, number, number] };
            const ch = this.chars.get(from);
            if (m.p && ch) ch.place(m.p[0], 0.5, m.p[1], m.p[2]);
        }) ?? null;
    }
    get me(): Character | undefined { return this.chars.get(this.ctx.me); }

    enter(engine: Engine): void {
        this.engine = engine;
        this.world.solid(-60, -1, -60, 60, 0, 60, this.lib.get('#9ccc65'));
        this.world.flush(this.scene);
        this.ctx.roster.forEach((r, i) => {
            const ch = new Character({ parent: this.scene, world: this.world, avatar: this.ctx.avatarOf(r.id), name: r.name });
            ch.place(0, 0.5, i * 6, 0);
            this.chars.set(r.id, ch);
        });
    }
    exit(): void {}
    start(): void {}
    fixedUpdate(dt: number): void {
        const me = this.me;
        if (me && !this.ctx.watching) {
            const mv = this.engine.input.readMove();
            me.beginStep();
            const w = this.rig.wish(mv.x, mv.y, { x: 0, z: 0 });
            me.walk(dt, w.x, w.z, this.engine.input.pressed('jump'));
            me.faceMove(dt, w.x, w.z);
            this.sendT += dt;
            if (this.sendT > 1 / 15) { this.sendT = 0; this.ctx.mesh?.send({ p: [me.x, me.z, me.yaw] }, { reliable: false }); }
        }
        if (this.ctx.isSim() && !this.over) for (const [id, ch] of this.chars) if (ch.x > 20) { this.over = true; this.ctx.end({ winner: id }); }
    }
    update(dt: number, alpha: number): void {
        for (const ch of this.chars.values()) ch.animate(dt, this.engine.time, alpha);
        const me = this.me ?? [...this.chars.values()][0];
        if (!me) return;
        this.rig.applyInput(this.engine.input);
        this.rig.update(dt, this.camera, me.av.root.position, me.focus(new THREE.Vector3()), this.world);
    }
    onPeerLeft(id: string): void { this.left.push(id); this.chars.get(id)?.dispose(); this.chars.delete(id); }
    onSimChange(sim: string): void { this.simChanges.push(sim); }
    dispose(): void { this.off?.(); for (const ch of this.chars.values()) ch.dispose(); this.world.dispose(); this.lib.dispose(); }
}

const mod: MinigameModule = {
    buildRoster: ({ players, cfg }) => {
        const roster = players.map((p) => ({ id: p.id, name: p.name, bot: false, pick: p.pick }));
        for (let i = roster.length; i < Number(cfg.size); i++) roster.push({ id: 'bot' + (i + 1), name: 'Bot ' + (i + 1), bot: true, pick: {} });
        return roster;
    },
    create: (ctx) => {
        const m = new Walkabout(ctx);
        (window as unknown as { __match: Walkabout }).__match = m;
        return { scene: m, start: () => m.start(), onPeerLeft: (id) => m.onPeerLeft(id), onSimChange: (s) => m.onSimChange(s), dispose: () => m.dispose() };
    },
};

export const def: MinigameDef = {
    info: GAMES.smash, icon: '🚶', blurb: 'Test game', controls: [['Walk', 'WASD', 'stick']],
    settings: [{ key: 'size', label: 'Players', type: 'range', min: 1, max: 4, default: 2 }],
    picks: [{ key: 'colour', label: 'Colour', type: 'select', choices: [{ value: 'red', label: 'Red' }, { value: 'blue', label: 'Blue' }], default: 'red' }],
    load: async () => mod,
};
