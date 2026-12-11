import type { EnemyDef } from '../../core/defs';

// Boss of the Skyfall Shrine. Takes to the air in phase 2 and calls kites.
export default {
    id: 'dragon', name: 'Eclipse Dragon',
    hp: 4500, speed: 1.4, leak: 100, cash: 500, threat: 30, traits: ['boss'],
    phases: [
        { at: 0.6, say: 'The sky is mine!', flying: true, speed: 1.2, summon: { enemy: 'kite', count: 2, every: 7 } },
        { at: 0.2, say: 'Eclipse!', regen: 0.01, speed: 1.4 },
    ],
    look: { body: 'dragon', col: '#2a1a3a', col2: '#ffb040', scale: 2.1, model: 'dragon.glb' },
} satisfies EnemyDef;
