import type { EnemyDef } from '../../core/defs';

// Boss of the Neon Undercity. Raises a new shield at each phase.
export default {
    id: 'shogun', name: 'Chrome Shogun',
    hp: 2800, speed: 1.3, leak: 100, cash: 400, threat: 30, traits: ['boss', 'armored'], shield: 12,
    phases: [
        { at: 0.66, say: 'Shields up.', shield: 15 },
        { at: 0.33, say: 'You will not pass my steel!', shield: 20, speed: 1.25, summon: { enemy: 'guard', count: 1, every: 5 } },
    ],
    look: { body: 'shogun', col: '#c8ccd8', col2: '#ff2a6a', scale: 1.8, model: 'shogun.glb' },
} satisfies EnemyDef;
