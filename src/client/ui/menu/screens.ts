// Each full-screen menu's name, icon, colour and one-line hint, as the pause screen's navigation and the screens'
// headers show them. The colour a screen gets in the Afterglow look is set per screen in ui-menus.css (.scr-<tab>,
// [data-screen]); `tone` is the kit tone the older pieces still read.

import type { IconName } from '../../icons/core';
import type { Tone } from '../kit';
import type { Tab } from '../store';

export const SCREENS: Record<Tab, { name: string; icon: IconName; tone: Tone; hint: string }> = {
    games: { name: 'Games', icon: 'games', tone: 'sun', hint: 'Jump into a match' },
    avatar: { name: 'Locker', icon: 'locker', tone: 'leaf', hint: 'Change your look' },
    friends: { name: 'Friends & Party', icon: 'friends', tone: 'berry', hint: 'Team up and play together' },
    people: { name: 'People', icon: 'people', tone: 'tang', hint: 'Who\'s in town' },
    lb: { name: 'Leaderboards', icon: 'trophy', tone: 'sky', hint: 'The top players' },
    settings: { name: 'Settings', icon: 'settings', tone: 'grape', hint: 'Controls, graphics, sound' },
    help: { name: 'Help', icon: 'help', tone: 'paper', hint: 'Controls and places' },
    account: { name: 'Account', icon: 'account', tone: 'paper', hint: 'Sign in, stats, password' },
    community: { name: 'Community Center', icon: 'house', tone: 'sky', hint: 'News, votes and ideas' },
    daily: { name: 'Challenges', icon: 'target', tone: 'sun', hint: 'Today\'s goals' },
    support: { name: 'Supporters', icon: 'handHeart', tone: 'berry', hint: 'Help fund the new server' },
};
