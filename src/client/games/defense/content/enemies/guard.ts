import type { EnemyDef } from '../../core/defs';

// A 5-point shield: every hit takes one point, however small.
export default {
    id: 'guard', name: 'Riot Guard',
    hp: 90, speed: 2.6, leak: 4, cash: 10, threat: 2.5, traits: ['shielded'], shield: 5,
    look: { body: 'guard', col: '#3a4a6a', col2: '#40e0ff', model: 'guard.glb' },
} satisfies EnemyDef;
