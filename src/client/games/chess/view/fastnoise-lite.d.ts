// Types for the parts of fastnoise-lite (plain JS, no bundled types) that foliage.ts uses.
declare module 'fastnoise-lite' {
    export default class FastNoiseLite {
        static NoiseType: { readonly OpenSimplex2: string; readonly OpenSimplex2S: string; readonly Cellular: string; readonly Perlin: string; readonly ValueCubic: string; readonly Value: string };
        static FractalType: { readonly None: string; readonly FBm: string; readonly Ridged: string; readonly PingPong: string };
        constructor(seed?: number);
        SetSeed(seed: number): void;
        SetFrequency(frequency: number): void;
        SetNoiseType(type: string): void;
        SetFractalType(type: string): void;
        SetFractalOctaves(octaves: number): void;
        SetFractalLacunarity(lacunarity: number): void;
        SetFractalGain(gain: number): void;
        GetNoise(x: number, y: number, z?: number): number;
    }
}
