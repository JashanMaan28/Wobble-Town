import type { EnemyDef } from '../../core/defs';

// Takes half from circles and full-range attacks.
export default {
    id: 'mech', name: 'Plated Mech',
    hp: 230, speed: 2, leak: 6, cash: 18, threat: 4, traits: ['armored'],
    look: { body: 'mech', col: '#6a6a78', col2: '#ff3a8a', scale: 1.15, model: 'mech.glb' },
} satisfies EnemyDef;
