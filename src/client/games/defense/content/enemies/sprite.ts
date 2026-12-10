import type { EnemyDef } from '../../core/defs';

// What a Twin Imp leaves behind.
export default {
    id: 'sprite', name: 'Imp Sprite',
    hp: 18, speed: 3.6, leak: 1, cash: 2, threat: 0.5, traits: ['fast'],
    look: { body: 'imp', col: '#e090e0', col2: '#6a3070', scale: 0.6, model: 'sprite.glb' },
} satisfies EnemyDef;
