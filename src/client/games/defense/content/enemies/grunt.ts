import type { EnemyDef } from '../../core/defs';

// The basic walker of Blossom Vale.
export default {
    id: 'grunt', name: 'Petal Grunt',
    hp: 40, speed: 3, leak: 2, cash: 6, threat: 1, traits: [],
    look: { body: 'grunt', col: '#e8a0b8', col2: '#6a4a5a', model: 'grunt.glb' },
} satisfies EnemyDef;
