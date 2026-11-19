// The few names the lobby needs (def.ts is in the main bundle, so this stays tiny; the rest is in constants.ts).

export type TrackId = 'sunset' | 'coast' | 'canyon' | 'neon';
export const TRACK_ORDER: TrackId[] = ['sunset', 'coast', 'canyon', 'neon'];
export const TRACK_NAME: Record<TrackId, string> = { sunset: 'Sunset Circuit', coast: 'Coastline GP', canyon: 'Canyon Rush', neon: 'Neon Night' };
export const KART_COLORS: [string, string][] = [['Red', '#e53935'], ['Blue', '#1e88e5'], ['Green', '#43a047'], ['Yellow', '#fdd835'], ['Purple', '#8e24aa'], ['Orange', '#fb8c00'], ['Pink', '#ec407a'], ['Black', '#263238']];
