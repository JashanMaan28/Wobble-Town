import type { EnemyDef } from '../../core/defs';

// Flies: only Hill and Hybrid units can hit it.
export default {
    id: 'kite', name: 'Storm Kite',
    hp: 80, speed: 3.5, leak: 3, cash: 9, threat: 2, traits: ['flying'],
    look: { body: 'kite', col: '#f0e0a0', col2: '#c03a3a', model: 'kite.glb' },
} satisfies EnemyDef;
