import { MAT, bubble, crackle, hit, puff, thump, whoosh, type Layer } from '../../engine/audio-kit';
import type { Sound } from '../../engine/sound';
import { B, BLOCKS } from './blocks';
import { under, type Body } from './physics';
import type { Grid } from './world';

type Contact = 'dig' | 'break' | 'place' | 'walk' | 'run' | 'land';
const levels: Record<Contact, number> = { dig: 0.022, break: 0.043, place: 0.035, walk: 0.012, run: 0.018, land: 0.03 };

export function contact(id: number, action: Contact, random = Math.random): Layer[] {
    const block = BLOCKS[id];
    if (!block) return [];
    const volume = levels[action], breaking = action === 'break';
    const pitch = (0.91 + random() * 0.18) * (action === 'dig' ? 1.35 : action === 'place' ? 0.85 : 1);
    const notes = thump(132 * pitch, volume * 0.85, { dur: action === 'land' ? 0.17 : 0.087 });
    if (id === B.WATER) {
        notes.push(...whoosh(1650, 430, 0.28, volume * 1.6, { swell: 0.08 }), ...bubble(330 * pitch, volume * 0.44, { delay: 0.07 }), ...crackle(2800, 0.35, volume * 1.4, { delay: 0.04 }));
    } else if (block.bounce) {
        notes.push(...bubble(160 * pitch, volume, { rise: 2.6, dur: 0.18 }));
    } else if (block.shape === 'glass' || id === B.GEM_BLOCK) {
        notes.push(...hit(MAT.glass, 820 * pitch, volume * 0.46, { ring: breaking ? 0.95 : 0.27 }));
        if (breaking) notes.push(...hit(MAT.glass, 1340 * pitch, 0.012, { delay: 0.057, pan: 0.23 }));
    } else if (block.tool === 'axe') {
        notes.push(...hit(MAT.hollow, 248 * pitch, volume * 0.78));
    } else if (id === B.COPPER_BLOCK || id === B.GOLD_BLOCK || id === B.LANTERN) {
        notes.push(...hit(MAT.metal, 478 * pitch, volume * 0.5, { ring: 0.55 }));
    } else if (block.tool === 'pick') {
        notes.push(...hit(MAT.stone, 545 * pitch, volume * 0.84), ...crackle(1800, 0.083, volume * 1.4, { type: 'bandpass' }));
    } else if (id >= B.WOOL_W && id <= B.WOOL_S) {
        notes.push(...puff(660 * pitch, 0.14, volume));
    } else {
        notes.push(...puff(1300 * pitch, 0.1, volume * 0.6), ...crackle((block.tool === 'shovel' ? 1650 : 3100) * pitch, 0.14, volume * 2, { type: 'bandpass' }));
    }
    if (breaking) notes.push(...crackle(2400, 0.24, 0.064, { delay: 0.026 }), ...puff(880, 0.16, 0.023, { delay: 0.047 }));
    return notes;
}

export class MovementAudio {
    private distance = 0;
    private side = 0.09;
    private grounded = false;
    private water = false;
    private vertical = 0;

    update(sound: Pick<Sound, 'layers' | 'jump'>, grid: Grid, body: Body, dt: number, flying: boolean, sneak: boolean): void {
        const wasGrounded = this.grounded, wasWet = this.water, previous = this.vertical;
        this.grounded = body.grounded;
        this.water = body.inWater;
        this.vertical = body.vel.y;
        if (flying || sneak || (!body.grounded && !body.inWater)) this.distance = 0;
        if (flying) return;
        if (body.inWater && !wasWet) {
            sound.layers(contact(B.WATER, 'land'), { key: 'splash', window: 0.32 });
            this.distance = 0;
            return;
        }
        if (!body.inWater && !body.grounded) {
            if (wasGrounded && body.vel.y > 0) sound.jump();
            else if (previous < -3 && body.vel.y > 3) sound.layers(contact(B.JELLY, 'land'), { key: 'bounce' });
            return;
        }
        if (!body.inWater && !wasGrounded && previous < -3) {
            sound.layers(contact(under(grid, body), 'land'), { key: 'landing' });
            this.distance = 0;
            return;
        }
        if (sneak) return;
        const speed = Math.hypot(body.vel.x, body.vel.z);
        if (speed < 0.4) { this.distance = 0; return; }
        this.distance += speed * dt;
        const stride = body.inWater ? 1.4 : 1.65;
        if (this.distance < stride) return;
        this.distance %= stride;
        this.side *= -1;
        const material = body.inWater ? B.WATER : under(grid, body);
        sound.layers(contact(material, speed > 5 ? 'run' : 'walk'), { key: 'stride', pan: this.side, window: 0.14 });
    }
}
