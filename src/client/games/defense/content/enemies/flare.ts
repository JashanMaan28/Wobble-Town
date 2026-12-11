import type { EnemyDef } from '../../core/defs';

// Born of fire: no Chill, no Freeze, no Burn.
export default {
    id: 'flare', name: 'Flare Imp',
    hp: 130, speed: 3, leak: 4, cash: 12, threat: 3, traits: ['fireborn'],
    look: { body: 'imp', col: '#ff6a20', col2: '#ffd040', scale: 1.1, model: 'flare.glb' },
} satisfies EnemyDef;
