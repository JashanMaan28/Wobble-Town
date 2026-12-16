// The full-screen menus: the pause screen (Esc) and the screens it opens. Each screen draws itself inside
// <SubScreen> (SubScreen.tsx).

import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { uiStore, type Tab } from '../store';
import { PauseScreen } from './Pause';
import { People } from './People';
import { Friends } from './Friends';
import { GamesScreen } from '../games/GameList';
import { AvatarEditor } from './AvatarEditor';
import { SettingsScreen } from './Settings';
import { AccountScreen } from './Account';
import { Leaderboards } from './Leaderboards';
import { Help } from './Help';
import { Community } from '../community/Community';
import { DailyScreen } from './Daily';
import { SupportScreen } from '../support/Supporters';

const BODY: Record<Tab, () => ReactNode> = {
    people: People, friends: Friends, games: GamesScreen, avatar: AvatarEditor, settings: SettingsScreen, account: AccountScreen, lb: Leaderboards, help: Help, community: Community, daily: DailyScreen, support: SupportScreen,
};

export function Menu() {
    const menu = useStore(uiStore, (s) => s.menu)!;
    const Body = menu === 'pause' ? PauseScreen : BODY[menu];
    return <Body key={menu} />;
}
