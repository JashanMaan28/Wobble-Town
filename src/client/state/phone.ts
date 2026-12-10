// The phone: an item you take out (the hotbar slot, or P) instead of the old column of HUD buttons. While it's out your
// character holds it (the town reads `out` every frame, engine/avatar/held.ts draws it, and others see it), and its
// apps open the menus, spawn cars, play emotes, show the map and collect the daily reward (ui/phone).

import { createStore } from 'zustand/vanilla';

/** the apps that open on the phone itself (the others open a full-screen menu) */
export type PhoneApp = 'cars' | 'emotes' | 'map' | 'rewards';

export interface PhoneState {
    /** the phone is out (in your hand, its screen on the HUD) */
    out: boolean;
    /** the app on its screen, or null for the home screen */
    app: PhoneApp | null;
}

export const phoneStore = createStore<PhoneState>(() => ({ out: false, app: null }));

export const phone = {
    toggle(): void { const s = phoneStore.getState(); phoneStore.setState({ out: !s.out, app: s.out ? null : s.app }); },
    open(app: PhoneApp | null = null): void { phoneStore.setState({ out: true, app }); },
    home(): void { phoneStore.setState({ app: null }); },
    away(): void { phoneStore.setState({ out: false, app: null }); },
};
