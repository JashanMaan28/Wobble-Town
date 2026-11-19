// Your look and display name. Kept in this browser, and in your account's saved progress when you're logged in.

import { createStore } from 'zustand/vanilla';
import { fixAvatar, randomAvatar, type AvatarConfig } from '../engine/avatar/items';

export const AVATAR_KEY = 'wobbleTown.avatar.v1';

export interface Profile {
    avatar: AvatarConfig;
}

function read(text: string | null): AvatarConfig | null {
    if (!text) return null;
    try { return fixAvatar(JSON.parse(text)); } catch { return null; }
}

function fromBrowser(): AvatarConfig {
    let saved: string | null = null;
    try { saved = localStorage.getItem(AVATAR_KEY); } catch { /* private window */ }
    return read(saved) ?? randomAvatar();
}

export const profileStore = createStore<Profile>(() => ({ avatar: fromBrowser() }));

/** take a new look (from the editor, the server renaming you, or your account's saved one) */
export function setProfileAvatar(avatar: AvatarConfig, keep = true): void {
    profileStore.setState({ avatar });
    if (!keep) return;
    try { localStorage.setItem(AVATAR_KEY, JSON.stringify(avatar)); } catch { /* private window */ }
}

export const parseAvatar = read;
