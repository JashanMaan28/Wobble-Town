// Quests: three daily and three weekly, picked from these templates by the clock (meta/rotation).
// Progress comes from match reports (meta/quests.ts counts it).

export type QuestKind = 'kills' | 'waves' | 'coopWaves' | 'burns' | 'freezes' | 'stuns' | 'schoolWin' | 'feat' | 'challenge' | 'wins' | 'bossKills';

export interface QuestDef { id: string; kind: QuestKind; goal: number; gems: number; text: string }

export const DAILY: readonly QuestDef[] = [
    { id: 'd-kills', kind: 'kills', goal: 300, gems: 30, text: 'Defeat 300 enemies' },
    { id: 'd-waves', kind: 'waves', goal: 40, gems: 30, text: 'Clear 40 waves' },
    { id: 'd-coop', kind: 'coopWaves', goal: 15, gems: 50, text: 'Clear 15 waves with another player' },
    { id: 'd-burns', kind: 'burns', goal: 150, gems: 35, text: 'Set 150 burns' },
    { id: 'd-freezes', kind: 'freezes', goal: 40, gems: 35, text: 'Freeze 40 enemies' },
    { id: 'd-stuns', kind: 'stuns', goal: 80, gems: 35, text: 'Stun 80 enemies' },
    { id: 'd-wins', kind: 'wins', goal: 3, gems: 40, text: 'Win 3 matches' },
    { id: 'd-school', kind: 'schoolWin', goal: 1, gems: 40, text: 'Win with only Physical or only Magic units' },
    { id: 'd-boss', kind: 'bossKills', goal: 1, gems: 45, text: 'Defeat a boss' },
];

export const WEEKLY: readonly QuestDef[] = [
    { id: 'w-kills', kind: 'kills', goal: 4000, gems: 150, text: 'Defeat 4,000 enemies' },
    { id: 'w-feat', kind: 'feat', goal: 3, gems: 150, text: 'Earn 3 feats' },
    { id: 'w-challenge', kind: 'challenge', goal: 3, gems: 150, text: 'Clear 3 challenges' },
    { id: 'w-coop', kind: 'coopWaves', goal: 120, gems: 150, text: 'Clear 120 waves with other players' },
    { id: 'w-boss', kind: 'bossKills', goal: 8, gems: 150, text: 'Defeat 8 bosses' },
];

export const DAILY_COUNT = 3;
export const WEEKLY_COUNT = 3;
