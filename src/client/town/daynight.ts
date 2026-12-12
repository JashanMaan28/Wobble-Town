// Day and night: the clock (a full day takes 12 minutes), the sky colours, the sun and moon, fog, the sun light
// following the player, and windows, lamps and signs that light up at night.
//
// The look is a seaside festival: warm cream sunlight with deep ink-teal shadows by day, a long tangerine golden hour
// round sunrise and sunset (when the festival lights come on), and a deep teal night lit by a cool moon. Every colour
// and light level is a smooth blend of the sun's height, so nothing jumps as the clock runs.

import * as THREE from 'three';
import { smooth } from '../engine/math';
import type { Sky } from '../engine/sky';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const C = (c: string) => new THREE.Color(c);
/** sky: top and horizon */
const SKY = {
    dayTop: C('#1f8fb8'), dayBot: C('#d3efe2'),
    goldTop: C('#2a6c92'), goldBot: C('#ffad66'),
    setTop: C('#35587f'), setBot: C('#ff8158'),
    nightTop: C('#03161e'), nightBot: C('#0e4450'),
};
/** the key light: cream by day, tangerine in the golden hour, coral as the sun sets, seafoam moonlight */
const KEY = { day: C('#ffecc8'), gold: C('#ffb468'), set: C('#ff9058'), moon: C('#a6dcde') };
/** fill from the sky (cool teal, so shadows read teal) and a warm bounce from the ground */
const FILL = {
    day: C('#a3dcd6'), dayGnd: C('#8c7a5a'),
    gold: C('#86b3c6'), goldGnd: C('#a06c4c'),
    night: C('#5b9cab'), nightGnd: C('#1b3439'),
};
/** the sky glow round the sun (and the moon at night), and the sun disc */
const GLOW = { day: C('#fff2cc'), gold: C('#ff9848'), moon: C('#6fb7bf') };
const DISC = { day: C('#fff4d6'), gold: C('#ffc890') };

/** the clock as the HUD shows it */
export function clockText(min: number): string {
    const h = Math.floor(min / 60), m = Math.floor(min % 60);
    return `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** sin of the sun's height for a clock time: 0 at 6 AM and 6 PM, 1 at noon, -1 at midnight */
export function sunHeight(min: number): number {
    return Math.sin((min - 360) / 1440 * Math.PI * 2);
}

/**
 * How the light is mixed for a sun height `el` (each 0..1):
 * day: full day vs night; gold: the golden hour (low sun, either side of the horizon); set: the deep coral moment
 * right at sunset; sun: the sun's light; moon: the moon's light; lamps: the festival lights (on from late golden hour).
 */
export function lightMix(el: number) {
    const day = smooth(-0.12, 0.2, el);
    const gold = smooth(-0.14, -0.02, el) * (1 - smooth(0.08, 0.62, el));
    const set = smooth(-0.14, -0.03, el) * (1 - smooth(-0.02, 0.15, el));
    const sun = smooth(-0.08, 0.16, el);
    const moon = smooth(-0.08, -0.22, el);
    const lamps = 1 - smooth(-0.04, 0.22, el);
    return { day, gold, set, sun, moon, lamps };
}

/**
 * The direction the light comes from (unit, y up). It sweeps east to west like the sun, but its height is kept
 * between about 11° and 54°: a toy-diorama angle that gives everything a shadow to stand on at noon, and never the
 * long grazing streaks a sun right on the horizon casts. `el` < -0.08 means night: the moon, opposite the sun.
 */
export function keyDir(min: number, out: THREE.Vector3): THREE.Vector3 {
    const phi = (min - 360) / 1440 * Math.PI * 2;
    const night = Math.sin(phi) < -0.08;
    const s = night ? -1 : 1;
    const hx = Math.cos(phi) * 0.8 * s, hz = 0.45 * s, hl = Math.hypot(hx, hz);
    const e = Math.min(0.95, Math.max(0.2, Math.asin(Math.min(1, Math.abs(Math.sin(phi)))) * 0.85));
    return out.set(hx / hl * Math.cos(e), Math.sin(e), hz / hl * Math.cos(e));
}

/**
 * Where to centre the sun's shadow so the shadow map's texels stay put on the ground: `focus` moved (across the
 * light, not along it) onto the nearest whole texel of the shadow camera's grid. Centred on the player as is, the
 * grid slid with every step and the stair-stepped edge of every shadow crawled as you walked.
 */
export function snapToTexels(focus: THREE.Vector3, kd: THREE.Vector3, shadow: THREE.LightShadow, out: THREE.Vector3, ax = new THREE.Vector3(), ay = new THREE.Vector3()): THREE.Vector3 {
    const cam = shadow.camera as THREE.OrthographicCamera, size = shadow.mapSize.x;
    out.copy(focus);
    if (!(size > 0) || !(cam.right > cam.left)) return out;
    const texel = (cam.right - cam.left) / size;
    // the shadow camera's own axes: it looks from the sun at its target with +y up (Matrix4.lookAt: x = up × z, y = z × x)
    ax.set(0, 1, 0).cross(kd);
    if (ax.lengthSq() < 1e-8) return out;
    ax.normalize();
    ay.copy(kd).cross(ax).normalize();
    const u = focus.dot(ax), v = focus.dot(ay);
    return out.addScaledVector(ax, Math.round(u / texel) * texel - u).addScaledVector(ay, Math.round(v / texel) * texel - v);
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
    /** 1 = deep in the golden hour */
    goldK = 0;
    /** tone-mapping exposure the town wants right now */
    exposure = 1;
    fogNear = 180;
    fogFar = 700;
    private top = new THREE.Color();
    private bot = new THREE.Color();
    private sd = new THREE.Vector3();
    private kd = new THREE.Vector3();
    private snapped = new THREE.Vector3();
    private ax = new THREE.Vector3();
    private ay = new THREE.Vector3();

    constructor(private L: DayLights) { L.sky.sun.material.color.copy(DISC.day).multiplyScalar(2.2); }

    /** move the clock on (2 game minutes a real second) */
    advance(dt: number, cycle: boolean): void {
        if (!cycle) return;
        this.clockMin += dt * 2;
        if (this.clockMin >= 1440) { this.clockMin -= 1440; this.dayIndex = (this.dayIndex + 1) % 7; }
    }

    /** set the sky, lights and glow for the current time; `focus` is where the sun's shadows are centred */
    apply(focus: THREE.Vector3): void {
        const L = this.L;
        const phi = (this.clockMin - 360) / 1440 * Math.PI * 2, el = Math.sin(phi);
        const k = lightMix(el);
        this.dayK = k.day; this.goldK = k.gold;

        // sky and fog: night to day, then warmed through the golden hour and deepened to coral at sunset
        const top = this.top.copy(SKY.nightTop).lerp(SKY.dayTop, k.day).lerp(SKY.goldTop, k.gold * 0.8).lerp(SKY.setTop, k.set * 0.6);
        const bot = this.bot.copy(SKY.nightBot).lerp(SKY.dayBot, k.day).lerp(SKY.goldBot, k.gold * 0.9).lerp(SKY.setBot, k.set * 0.7);
        L.sky.top.copy(top); L.sky.bottom.copy(bot);
        L.fog.color.copy(bot).lerp(top, 0.15);
        // a little more haze in the golden hour: distance melts into the warm horizon
        L.fog.near = this.fogNear * (1 - 0.15 * k.gold); L.fog.far = this.fogFar;

        // the sun and moon discs keep their true path (they set below the horizon)
        const sd = this.sd.set(Math.cos(phi) * 0.8, el, 0.45).normalize();
        L.sky.sun.position.copy(sd).multiplyScalar(1300); L.sky.sun.lookAt(0, 0, 0); L.sky.sun.material.opacity = smooth(-0.1, 0.05, el);
        L.sky.sun.material.color.copy(DISC.day).lerp(DISC.gold, k.gold).multiplyScalar(2.2);
        L.sky.moon.position.copy(sd).multiplyScalar(-1300); L.sky.moon.lookAt(0, 0, 0); L.sky.moon.material.opacity = smooth(-0.05, -0.2, el) * 0.95;
        L.sky.starOpacity = (1 - k.day) * 0.9;
        // the glow and sunburst round the sun; at night a faint cool halo round the moon instead
        // (they swap at el = -0.08, where both have faded to nothing)
        if (el > -0.08) {
            L.sky.sunDir.copy(sd);
            L.sky.glow.copy(GLOW.day).lerp(GLOW.gold, k.gold).multiplyScalar(smooth(-0.08, 0.02, el) * (0.3 + 0.6 * k.gold));
            L.sky.rays = 0.15 + 0.85 * k.gold;
        } else {
            L.sky.sunDir.copy(sd).negate();
            L.sky.glow.copy(GLOW.moon).multiplyScalar(0.35 * k.moon);
            L.sky.rays = 0;
        }

        // the key light: cream sun, tangerine at golden hour, coral at sunset, then seafoam moonlight
        const kd = keyDir(this.clockMin, this.kd);
        const at = snapToTexels(focus, kd, L.sun.shadow, this.snapped, this.ax, this.ay);
        L.sun.position.set(at.x + kd.x * 150, at.y + kd.y * 150, at.z + kd.z * 150);
        L.sun.target.position.copy(at);
        L.sun.intensity = 2.85 * k.sun * (1 - 0.1 * k.gold) + 0.85 * k.moon;
        if (el > -0.08) L.sun.color.copy(KEY.day).lerp(KEY.gold, k.gold).lerp(KEY.set, k.set * 0.8);
        else L.sun.color.copy(KEY.moon);

        // fill: a cool teal sky over a warm ground bounce; brighter at night so the town stays easy to read
        L.hemi.color.copy(FILL.night).lerp(FILL.day, k.day).lerp(FILL.gold, k.gold * 0.7);
        L.hemi.groundColor.copy(FILL.nightGnd).lerp(FILL.dayGnd, k.day).lerp(FILL.goldGnd, k.gold * 0.7);
        // (twilight, between sunset and moonrise, has neither key light: the sky fills in for it)
        const twilight = (1 - k.sun) * (1 - k.moon);
        L.hemi.intensity = 1.05 - 0.55 * k.day + 0.1 * k.gold + 0.35 * twilight;
        if (L.scene) L.scene.environmentIntensity = 0.05 + 0.17 * k.day;
        this.exposure = 0.97 + 0.31 * (1 - k.day) + 0.05 * k.gold;

        // festival lights: they come on through the golden hour
        L.windows.emissiveIntensity = k.lamps * 0.85; L.lamps.emissiveIntensity = 0.2 + k.lamps * 3;
        for (const s of L.signs) s.emissiveIntensity = 0.15 + k.lamps * 0.75;
    }

    /** the town's glow: a soft sun glow by day, a warmer one in the golden hour, glowing windows and lamps at night */
    bloom(): [number, number] {
        const n = 1 - this.dayK;
        return [0.22 + 0.1 * this.goldK + 0.65 * n, 1.25 - 0.1 * this.goldK + (0.7 - 1.25) * n];
    }

    get time(): string { return clockText(this.clockMin); }
    get day(): string { return DAYS[this.dayIndex]!; }
}
