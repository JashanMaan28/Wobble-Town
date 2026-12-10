import type { EnemyDef } from '../../core/defs';

// Heals 2% a second unless it bleeds or dies fast.
export default {
    id: 'troll', name: 'Moss Troll',
    hp: 110, speed: 2.4, leak: 4, cash: 12, threat: 3, traits: ['regen'], regen: 0.02,
    look: { body: 'troll', col: '#5a7a3a', col2: '#a0c060', model: 'troll.glb' },
} satisfies EnemyDef;
