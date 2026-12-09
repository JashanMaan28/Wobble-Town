// Day and night: the clock (a full day takes 12 minutes), the sky colours, the sun and moon, fog, the sun light
// following the player, and windows, lamps and signs that light up at night.

import * as THREE from 'three';
import { smooth } from '../engine/math';
import type { Sky } from '../engine/sky';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const C = (c: string) => new THREE.Color(c);
const SKY = { dayTop: C('#3a8ce0'), dayBot: C('#cde8fb'), nightTop: C('#0a1030'), nightBot: C('#2a3566'), duskTop: C('#3b4f8f'), duskBot: C('#ff9a62') };
const SUN = { day: C('#ffefd2'), dusk: C('#ffb27a'), moon: C('#aabbff') };
const HEMI = { day: C('#e3f2ff'), dayGnd: C('#6b7a5a'), night: C('#9fb3f0'), nightGnd: C('#3a3f63') };

/** the clock as the HUD shows it */
export function clockText(min: number): string {
    const h = Math.floor(min / 60), m = Math.floor(min % 60);
    return `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export interface DayLights {
    sky: Sky;
    fog: THREE.Fog;
    sun: THREE.DirectionalLight;
    hemi: THREE.HemisphereLight;
    /** emissive materials: windows and lamps (they glow at night) */
    windows: THREE.MeshStandardMaterial;
    lamps: THREE.MeshStandardMaterial;
    signs: THREE.MeshStandardMaterial[];
    /** the scene, for how much of its environment light shows */
    scene?: THREE.Scene;
}

export class DayNight {
    /** minutes since midnight */
    clockMin = 8 * 60;
    dayIndex = 1;
    /** 1 = full day, 0 = night */
    dayK = 1;
    /** tone-mapping exposure the town wants right now */
    exposure = 1;
    fogNear = 180;
    fogFar = 700;
    private top = new THREE.Color();
    private bot = new THREE.Color();
    private sd = new THREE.Vector3();

    constructor(private L: DayLights) { L.sky.sun.material.color.set('#fff4d6').multiplyScalar(2.2); }

    /** move the clock on (2 game minutes a real second) */
    advance(dt: number, cycle: boolean): void {
        if (!cycle) return;
        this.clockMin += dt * 2;
        if (this.clockMin >= 1440) { this.clockMin -= 1440; this.dayIndex = (this.dayIndex + 1) % 7; }
    }

    /** set the sky, lights and glow for the current time; `focus` is where the sun's shadows are centred */
    apply(focus: THREE.Vector3): void {
        const L = this.L;
        L.fog.near = this.fogNear; L.fog.far = this.fogFar;
        const phi = (this.clockMin - 360) / 1440 * Math.PI * 2, el = Math.sin(phi);
        const dayK = this.dayK = smooth(-0.12, 0.2, el);
        const dusk = Math.max(0, 1 - Math.abs(el) / 0.28) * (el > -0.2 ? 1 : 0);
        const top = this.top.copy(SKY.nightTop).lerp(SKY.dayTop, dayK).lerp(SKY.duskTop, dusk * 0.5);
        const bot = this.bot.copy(SKY.nightBot).lerp(SKY.dayBot, dayK).lerp(SKY.duskBot, dusk * 0.75);
        L.sky.top.copy(top); L.sky.bottom.copy(bot);
        L.fog.color.copy(bot).lerp(top, 0.15);
        const sd = this.sd.set(Math.cos(phi) * 0.8, Math.sin(phi), 0.45).normalize();
        L.sky.sun.position.copy(sd).multiplyScalar(1300); L.sky.sun.lookAt(0, 0, 0); L.sky.sun.material.opacity = smooth(-0.1, 0.05, el);
        L.sky.moon.position.copy(sd).multiplyScalar(-1300); L.sky.moon.lookAt(0, 0, 0); L.sky.moon.material.opacity = smooth(-0.05, -0.2, el) * 0.95;
        L.sky.starOpacity = (1 - dayK) * 0.9;
        L.sky.sunDir.copy(sd);
        L.sky.glow.copy(dusk > 0.3 ? SUN.dusk : SUN.day).multiplyScalar(smooth(-0.12, 0.04, el) * (1 + dusk));
        if (L.scene) L.scene.environmentIntensity = 0.06 + 0.24 * dayK;
        const up = el > -0.05 ? 1 : -1;
        L.sun.position.set(focus.x + sd.x * 150 * up, focus.y + sd.y * 150 * up, focus.z + sd.z * 150 * up);
        L.sun.target.position.copy(focus);
        L.sun.intensity = el > -0.05 ? 2.9 * smooth(-0.05, 0.25, el) + 0.1 : 0.15 + 0.75 * smooth(0.0, 0.3, -el);
        L.sun.color.copy(el > -0.05 ? (dusk > 0.3 ? SUN.dusk : SUN.day) : SUN.moon);
        L.hemi.intensity = 0.95 - 0.23 * dayK;
        this.exposure = 1.0 + 0.3 * (1 - dayK);
        L.hemi.color.copy(dayK > 0.5 ? HEMI.day : HEMI.night); L.hemi.groundColor.copy(dayK > 0.5 ? HEMI.dayGnd : HEMI.nightGnd);
        const night = 1 - dayK;
        L.windows.emissiveIntensity = night * 1.5; L.lamps.emissiveIntensity = 0.2 + night * 3;
        for (const s of L.signs) s.emissiveIntensity = 0.15 + night * 0.6;
    }

    /** the town's glow: a soft sun glow by day, glowing windows and lamps at night */
    bloom(): [number, number] {
        const n = 1 - this.dayK;
        return [0.22 + 0.65 * n, 1.25 + (0.7 - 1.25) * n];
    }

    get time(): string { return clockText(this.clockMin); }
    get day(): string { return DAYS[this.dayIndex]!; }
}
