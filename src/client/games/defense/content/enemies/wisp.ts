import type { EnemyDef } from '../../core/defs';

// Frostborn: Fire does double, everything else three quarters.
export default {
    id: 'wisp', name: 'Frost Wisp',
    hp: 150, speed: 3, leak: 4, cash: 12, threat: 3, traits: ['frostborn'],
    look: { body: 'wisp', col: '#b0e8ff', col2: '#ffffff', model: 'wisp.glb' },
} satisfies EnemyDef;
