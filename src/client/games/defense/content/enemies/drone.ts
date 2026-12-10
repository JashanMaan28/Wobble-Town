import type { EnemyDef } from '../../core/defs';

// Flies behind a 3-point shield.
export default {
    id: 'drone', name: 'Sky Drone',
    hp: 110, speed: 3.2, leak: 4, cash: 12, threat: 3, traits: ['flying', 'shielded'], shield: 3,
    look: { body: 'drone', col: '#a0a8b8', col2: '#40ff90', model: 'drone.glb' },
} satisfies EnemyDef;
