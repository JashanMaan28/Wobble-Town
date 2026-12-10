import type { EnemyDef } from '../../core/defs';

// Very fast. Gets past slow single shots.
export default {
    id: 'biker', name: 'Neon Biker',
    hp: 70, speed: 6, leak: 3, cash: 8, threat: 2, traits: ['fast'],
    look: { body: 'biker', col: '#20202a', col2: '#ff40ff', model: 'biker.glb' },
} satisfies EnemyDef;
