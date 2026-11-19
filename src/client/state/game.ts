// What the UI needs to know about minigames: which lobby is open, and whether a match is loading or running.
// The game runner writes it; React reads it with useStore(gameStore, ...).

import type { ComponentType } from 'react';
import { createStore } from 'zustand/vanilla';
import type { GameId } from '../../shared/games';

export interface GameState {
    /** the lobby panel that's open (null = none) */
    lobby: GameId | null;
    /** 'town' = walking around; 'loading' = fetching the game's code; 'playing' = a match is on screen */
    phase: 'town' | 'loading' | 'playing';
    /** the game being loaded or played */
    g: GameId | null;
    online: boolean;
    watching: boolean;
    /** the running match's HUD, drawn over the canvas */
    Hud: ComponentType | null;
    /** why the last match couldn't start, ready to show */
    error: string;
}

export const gameStore = createStore<GameState>(() => ({ lobby: null, phase: 'town', g: null, online: false, watching: false, Hud: null, error: '' }));

export const openLobby = (g: GameId): void => gameStore.setState({ lobby: g, error: '' });
export const closeLobby = (): void => gameStore.setState({ lobby: null });
