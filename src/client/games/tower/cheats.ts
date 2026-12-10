// The admin powers in Wobble Tower: fly, no deaths, up a section, and (for the sim) skipping the clock.
import type { Cheat } from '../types';
import type { TowerMatch } from './match';

export function towerCheats(m: TowerMatch): Cheat[] {
    const out: Cheat[] = [
        { id: 'fly', label: 'Fly', hint: 'Jump to rise, Shift to sink (no finishing while flying)', on: () => m.cheat.fly, act: () => { m.cheat.fly = !m.cheat.fly; } },
        { id: 'god', label: 'No deaths', hint: 'Neon red and spinning bars do nothing', on: () => m.cheat.god, act: () => { m.cheat.god = !m.cheat.god; } },
        { id: 'up', label: 'Up a section', hint: 'Teleport to the next section\'s floor', act: () => m.teleportUp() },
    ];
    if (m.isSim()) out.push({ id: 'skip', label: 'Skip the clock', hint: 'End the climb now (or start the next round)', act: () => m.skipClock() });
    return out;
}
