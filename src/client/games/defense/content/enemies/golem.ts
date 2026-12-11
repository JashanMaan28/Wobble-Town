import type { EnemyDef } from '../../core/defs';

// Huge, slow and frostborn.
export default {
    id: 'golem', name: 'Glacier Golem',
    hp: 420, speed: 1.6, leak: 8, cash: 26, threat: 6, traits: ['frostborn', 'tank'],
    look: { body: 'spirit', col: '#80c0e0', col2: '#e0f4ff', scale: 1.4, model: 'golem.glb' },
} satisfies EnemyDef;
