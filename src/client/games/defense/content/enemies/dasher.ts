import type { EnemyDef } from '../../core/defs';

// Fast and frail: a test of reach and slows.
export default {
    id: 'dasher', name: 'Leaf Dasher',
    hp: 22, speed: 5.5, leak: 2, cash: 5, threat: 1, traits: ['fast'],
    look: { body: 'runner', col: '#7ac06a', col2: '#3a5a2a', scale: 0.85, model: 'dasher.glb' },
} satisfies EnemyDef;
