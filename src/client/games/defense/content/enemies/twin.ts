import type { EnemyDef } from '../../core/defs';

// Splits into two sprites when it falls.
export default {
    id: 'twin', name: 'Twin Imp',
    hp: 60, speed: 3, leak: 3, cash: 8, threat: 2, traits: ['splitter'], split: { enemy: 'sprite', count: 2 },
    look: { body: 'imp', col: '#c060c0', col2: '#4a2050', model: 'twin.glb' },
} satisfies EnemyDef;
