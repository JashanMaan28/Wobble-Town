// The Wobble Casino: add it to the town (app.ts calls addCasino once). The building and everything in it is in
// build.ts and machines.ts, where it all is in layout.ts, and what moves in live.ts. The card and roulette tables
// inside are each game's own (games/<id>/table.ts, via their def's addToTown); the slots, Plinko and the cashier
// open screens drawn by ui/casino.

import { Character } from '../../engine/character';
import { fixAvatar, randomAvatar, type AvatarConfig } from '../../engine/avatar/items';
import { seededRng } from '../../engine/math';
import type { TownScene } from '../town';
import { buildCasino, type CasinoLive } from './build';
import { animateCasino } from './live';
import { CASINO, ZONES } from './layout';
import { casinoStore } from '../../state/casino';
import { loadCasinoBoard } from '../../state/credits';

export { CASINO, ZONES } from './layout';

/** the cashier behind the cage: a dark green waistcoat over a white shirt, a gold bow tie */
function cashierAvatar(): AvatarConfig {
    const av = fixAvatar(randomAvatar('Penny', seededRng(7071)));
    return {
        ...av, name: 'Penny', user: '', hat: 'none', back: 'none', shoulder: 'none', faceAcc: 'none', face: 'smile',
        shirt: { style: 'suit', color: '#0e3b2a', color2: '#ffffff', sleeves: 'long' },
        pants: { style: 'plain', color: '#15151a' }, shoes: '#1d1d1f', neck: 'bowtie', accColor: '#e0b02c',
    };
}

let added = false;
/** where Penny stands: on a step behind the middle window, so she shows over the counter */
const PENNY = { x: ZONES.cashier.x, y: CASINO.floor + 1.4, z: ZONES.cashier.z1 - 3.6 };

export function addCasino(town: TownScene): void {
    if (added) return;
    added = true;
    let live: CasinoLive | null = null, cashier: Character | null = null, t = 0, boardAt = -Infinity;
    // the board over the cashier paints itself again whenever the server's numbers change
    casinoStore.subscribe((s, p) => { if (s.board !== p.board) live?.board.draw(s.board); });
    town.addBuilder((c) => {
        live = buildCasino(c, town);
        live.board.draw(casinoStore.getState().board);
        c.world.deco(PENNY.x - 3, CASINO.floor, PENNY.z - 1.4, PENNY.x + 3, PENNY.y, PENNY.z + 1.2, c.cmat('#4a2a18', { noShadow: true }));
        cashier = new Character({ parent: town.scene, world: town.world, avatar: cashierAvatar(), name: 'Penny · Cashier', tagColor: '#ffd84a' });
        cashier.place(PENNY.x, PENNY.y, PENNY.z, 0);
    });
    // animate once there's an engine to hang off (the town is built when it's first shown)
    const hook = setInterval(() => {
        const eng = town.engine;
        if (!eng) return;
        clearInterval(hook);
        eng.onFrame((dt) => {
            if (!live || town.engine !== eng) return;
            t += dt;
            const cam = town.camera.position;
            animateCasino(live, dt, t, cam, town.day?.dayK ?? 1);
            // the HUD shows my credits while I'm in the building
            const me = town.me?.body, inside = !!me && me.x > CASINO.x0 && me.x < CASINO.x1 && me.z > CASINO.z0 && me.z < CASINO.z1;
            if (inside !== casinoStore.getState().inside) casinoStore.setState({ inside });
            // while I'm inside, read the board of today's wins every 20 s (and as soon as I walk in)
            if (!inside) boardAt = -Infinity;
            else if (t - boardAt > 20) { boardAt = t; void loadCasinoBoard(); }
            if (cashier) {
                const dx = cam.x - ZONES.cashier.x, dz = cam.z - ZONES.cashier.z, near = dx * dx + dz * dz < 120 * 120;
                cashier.av.root.visible = near;
                if (near) {
                    cashier.body.set(PENNY.x, PENNY.y, PENNY.z); cashier.body.grounded = true;
                    cashier.animate(dt, t, 1);
                }
            }
        });
    }, 400);
}
