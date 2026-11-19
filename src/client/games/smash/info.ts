// The names and words the lobby needs (powers, ultimates, bot skill). In the main bundle with def.ts, so: no three.js.

// each power's and ultimate's icon: raw SVG from the icon set (never an emoji)
import i_freeze from '@phosphor-icons/core/fill/snowflake-fill.svg?raw';
import i_blink from '@phosphor-icons/core/fill/spiral-fill.svg?raw';
import i_overdrive from '@phosphor-icons/core/fill/lightning-fill.svg?raw';
import i_tremor from '@phosphor-icons/core/fill/mountains-fill.svg?raw';
import i_swerve from '@phosphor-icons/core/fill/tornado-fill.svg?raw';
import i_banner from '@phosphor-icons/core/fill/flag-banner-fill.svg?raw';

export type PowerId = 'freeze' | 'blink' | 'overdrive';
export type UltId = 'tremor' | 'swerve' | 'banner';
export type DiffId = 'easy' | 'normal' | 'hard';

export const POWERS: Record<PowerId, { name: string; cd: number; desc: string; icon: string }> = {
    freeze: { name: 'Freeze', cd: 20, desc: 'Freeze every opponent in ice for 1.5 s', icon: i_freeze },
    blink: { name: 'Blink', cd: 14, desc: 'Teleport to where the shuttle comes down', icon: i_blink },
    overdrive: { name: 'Overdrive', cd: 14, desc: 'Your next swing is a full-power smash', icon: i_overdrive },
};

export const ULTS: Record<UltId, { name: string; desc: string; icon: string }> = {
    tremor: { name: 'Tremor', desc: 'Rocks burst up on their court: knocked back and slowed for 4 s', icon: i_tremor },
    swerve: { name: 'Swerve', desc: 'Your next 3 shots bend hard in the air', icon: i_swerve },
    banner: { name: 'Rally Banner', desc: 'Your whole team runs 40% faster for 6 s', icon: i_banner },
};

export const POWER_IDS = Object.keys(POWERS) as PowerId[];
export const ULT_IDS = Object.keys(ULTS) as UltId[];

export const isPower = (v: unknown): v is PowerId => typeof v === 'string' && v in POWERS;
export const isUlt = (v: unknown): v is UltId => typeof v === 'string' && v in ULTS;
