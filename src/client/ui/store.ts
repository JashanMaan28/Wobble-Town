// What the UI has open: the main menu, the pause screen and its sub-screens, the in-match pause, chat, admin, the tour.
// Only the UI reads and writes this (game logic never needs it), so it lives here and not in state/.

import { createStore } from 'zustand/vanilla';

/** the full-screen menus you reach from the pause screen (or straight from a HUD button) */
export type Tab = 'people' | 'friends' | 'games' | 'avatar' | 'settings' | 'account' | 'lb' | 'help' | 'community' | 'daily' | 'support';
/** 'pause' is the pause screen itself: big buttons that open the others */
export type MenuScreen = 'pause' | Tab;
export type Chan = 'all' | 'party';
export type TourHi = 'games' | 'avatar' | 'menu' | null;

export interface Banner { head: string; text: string; until: number }

export interface UiState {
    /** the main menu is up (the town renders behind it) */
    title: boolean;
    /** the full-screen menu that's open, or null */
    menu: MenuScreen | null;
    /** Back on the open screen goes to the pause screen (it was opened from there); otherwise Back closes it */
    menuBack: boolean;
    /** the pause screen during a match */
    pause: boolean;
    /** the chat input has focus */
    chatOpen: boolean;
    /** the chat log is shown (the chat button toggles it) */
    chatShown: boolean;
    chan: Chan;
    /** chat lines that arrived while the log was hidden */
    unread: number;
    admin: 'login' | 'panel' | null;
    /** the town tour's step, or null */
    tour: number | null;
    tourHi: TourHi;
    /** kicked or banned */
    boot: { title: string; text: string } | null;
    /** the message of the day banner */
    banner: Banner | null;
    /** the people list in the corner (Tab) */
    people: boolean;
    /** a text field anywhere has focus */
    typing: boolean;
    /** the player whose inspect panel is open (their look, where they are, try on), or null */
    inspect: string | null;
    /** the little panel about Wobux (the premium currency) is open */
    wobux: boolean;
    /** my supporter thank-you is open (ui/support/Moments.tsx) */
    supThanks: boolean;
}

export const uiStore = createStore<UiState>(() => ({
    title: true, menu: null, menuBack: false, pause: false, chatOpen: false, chatShown: true, chan: 'all', unread: 0,
    admin: null, tour: null, tourHi: null, boot: null, banner: null, people: true, typing: false, inspect: null, wobux: false, supThanks: false,
}));

export const ui = {
    /** open a screen straight away (G, a HUD button): its Back closes it */
    openMenu(tab: MenuScreen = 'pause'): void { uiStore.setState({ menu: tab, menuBack: false }); },
    /** open a screen from the pause screen: its Back returns there */
    openFromPause(tab: Tab): void { uiStore.setState({ menu: tab, menuBack: true }); },
    /** from one screen to another (a "make an account" link): Back still goes where it went before */
    go(tab: Tab): void { uiStore.setState({ menu: tab }); },
    /** Back: to the pause screen, or closed */
    back(): void { const s = uiStore.getState(); uiStore.setState(s.menuBack && s.menu !== 'pause' ? { menu: 'pause', menuBack: false } : { menu: null, menuBack: false }); },
    closeMenu(): void { uiStore.setState({ menu: null, menuBack: false }); },
    openChat(): void { uiStore.setState({ chatOpen: true, chatShown: true, unread: 0 }); },
    closeChat(): void { uiStore.setState({ chatOpen: false }); },
    inspect(id: string | null): void { uiStore.setState({ inspect: id }); },
};

/** is anything open that should stop the game from reading the keyboard and mouse? (the lobby is in gameStore) */
export function uiBlocks(s: UiState): boolean {
    return s.title || !!s.menu || !!s.inspect || s.pause || !!s.admin || s.tour !== null || !!s.boot || s.typing || s.wobux || s.supThanks;
}
