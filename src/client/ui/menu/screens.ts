// Each full-screen menu's name, icon and colour, as the pause screen's tiles and the screens' headers show them.

import type { IconName } from '../../icons/core';
import type { Tone } from '../kit';
import type { Tab } from '../store';

export const SCREENS: Record<Tab, { name: string; icon: IconName; tone: Tone }> = {
    games: { name: 'Games', icon: 'games', tone: 'sun' },
    avatar: { name: 'Locker', icon: 'locker', tone: 'leaf' },
    friends: { name: 'Friends & Party', icon: 'friends', tone: 'berry' },
    people: { name: 'People', icon: 'people', tone: 'tang' },
    lb: { name: 'Leaderboards', icon: 'trophy', tone: 'sky' },
    settings: { name: 'Settings', icon: 'settings', tone: 'grape' },
    help: { name: 'Help', icon: 'help', tone: 'paper' },
    account: { name: 'Account', icon: 'account', tone: 'paper' },
    community: { name: 'Community Center', icon: 'house', tone: 'sky' },
    daily: { name: 'Challenges', icon: 'target', tone: 'sun' },
};
