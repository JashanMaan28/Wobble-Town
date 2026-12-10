import type { EnemyDef } from '../../core/defs';

// Boss of Blossom Vale. Regenerates once he is angry.
export default {
    id: 'oni', name: 'Oni Warlord',
    hp: 900, speed: 1.4, leak: 100, cash: 300, threat: 30, traits: ['boss', 'tank'],
    phases: [
        { at: 0.5, say: 'You only made me angry!', regen: 0.008, speed: 1.3, summon: { enemy: 'grunt', count: 2, every: 6 } },
    ],
    look: { body: 'oni', col: '#c0302a', col2: '#2a1a1a', scale: 1.9, model: 'oni.glb' },
} satisfies EnemyDef;
