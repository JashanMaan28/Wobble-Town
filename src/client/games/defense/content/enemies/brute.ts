import type { EnemyDef } from '../../core/defs';

// Slow and heavy: a test of single-target damage.
export default {
    id: 'brute', name: 'Stone Brute',
    hp: 200, speed: 1.8, leak: 6, cash: 18, threat: 4, traits: ['tank'],
    look: { body: 'brute', col: '#8a8478', col2: '#4a463e', scale: 1.25, model: 'brute.glb' },
} satisfies EnemyDef;
