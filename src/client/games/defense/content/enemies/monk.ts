import type { EnemyDef } from '../../core/defs';

// Heals everything near it 3% a second. Kill it first.
export default {
    id: 'monk', name: 'Cloud Monk',
    hp: 150, speed: 2.4, leak: 4, cash: 14, threat: 3.5, traits: ['healer'], heals: { rate: 0.03, radius: 5 },
    look: { body: 'monk', col: '#f4f0e0', col2: '#60a060', model: 'monk.glb' },
} satisfies EnemyDef;
