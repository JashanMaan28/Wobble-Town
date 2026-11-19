// The sim leaves mid-match and another player carries on from the newest frame it had. Frames are numbered by the
// match's own tick, so the new sim's first frames can be numbered below the ones a watcher already has (the old
// sim's last frames reached the watcher but not the new sim). The watcher must follow the new sim anyway, including
// when the new sim's frames reach it a moment before it hears that the sim changed.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import { SoccerGame } from './game';
import { normCfg, type SoccerEntry } from './rules';

const look = { skin: 'classic', hat: 'none', boots: 'none', acc: 'none' } as unknown as Json;
const roster: SoccerEntry[] = [
    { id: 'A', name: 'A', bot: false, team: 1, pick: look },
    { id: 'B', name: 'B', bot: false, team: 2, pick: look },
    { id: 'bot1', name: 'Bot', bot: true, team: 1, lvl: 'normal', pick: look },
    { id: 'bot2', name: 'Bot', bot: true, team: 2, lvl: 'normal', pick: look },
];

describe('frames from a new sim (the sim changed)', () => {
    it('a watcher follows the new sim even though its frames are numbered behind the old ones', () => {
        // who each screen thinks the sim is (each hears about a change on its own)
        const sim: Record<string, string> = { A: 'A', B: 'A', C: 'A' };
        const inbox: { to: SoccerGame; from: string; d: Json | Uint8Array }[] = [];
        let cutB = false;   // the old sim's last frames don't reach B
        const games: Record<string, SoccerGame> = {};
        const hooks = (me: string) => ({
            isSim: () => sim[me] === me, simId: () => sim[me]!,
            send: (d: Json | Uint8Array, o: { reliable: boolean; to?: string }) => {
                for (const id of ['A', 'B', 'C']) if (id !== me && (!o.to || o.to === id) && !(me === 'A' && id === 'B' && cutB)) inbox.push({ to: games[id]!, from: me, d });
            },
        });
        const cfg = normCfg({ mode: '2v2' } as Record<string, Json>);
        games.A = new SoccerGame(cfg, roster, 1, 'A', hooks('A'));
        games.B = new SoccerGame(cfg, roster, 1, 'B', hooks('B'));
        games.C = new SoccerGame(cfg, roster, 1, null, hooks('C'));
        let now = 0;
        const step = (ids: string[], n: number) => {
            for (let i = 0; i < n; i++) {
                now += 1000 / 60;
                for (const id of ids) games[id]!.step(new Map(), now);
                for (const m of inbox.splice(0)) m.to.got(m.from, m.d, now);
            }
        };
        step(['A', 'B', 'C'], 400);
        cutB = true;
        step(['A', 'B', 'C'], 30);   // C gets these, B doesn't
        const cTick = games.C!.s.tick, bTick = games.B!.s.tick;
        expect(bTick).toBeLessThan(cTick);
        // A leaves; B hears first and carries on, C hears a few frames later
        sim.B = 'B'; games.B!.simChanged(true);
        step(['B', 'C'], 5);
        expect(games.C!.s.tick).toBe(cTick);   // not the sim's frames, as far as C knows yet
        sim.C = 'B'; games.C!.simChanged(false);
        step(['B', 'C'], 60);
        // C is on B's frames now: the newest it has is B's (within a frame or two), and the blobs are drawn where B has them
        expect(Math.abs(games.C!.s.tick - games.B!.s.tick)).toBeLessThanOrEqual(3);
        const far = games.C!.disp.players.map((p, i) => Math.hypot(p.x - games.B!.s.players[i]!.x, p.y - games.B!.s.players[i]!.y));
        expect(Math.max(...far)).toBeLessThan(80);
    });
});
