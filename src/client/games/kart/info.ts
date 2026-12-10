// The few names the lobby needs (def.ts is in the main bundle, so this stays tiny; the rest is in constants.ts).

export type TrackId = 'sunset' | 'coast' | 'canyon' | 'neon' | 'hayfield' | 'pinewood' | 'downtown' | 'shores' | 'summit';
/** the four classic circuits, then the five newer ones from short and easy to long and hard */
export const TRACK_ORDER: TrackId[] = ['sunset', 'coast', 'canyon', 'neon', 'hayfield', 'pinewood', 'downtown', 'shores', 'summit'];
export const TRACK_NAME: Record<TrackId, string> = {
    sunset: 'Sunset Circuit', coast: 'Coastline GP', canyon: 'Canyon Rush', neon: 'Neon Night',
    hayfield: 'Hayfield Dash', pinewood: 'Pinewood Trail', downtown: 'Downtown Dash', shores: 'Sunburn Shores', summit: 'Summit Switchbacks',
};
/** a line under each track in the lobby */
export const TRACK_HINT: Partial<Record<TrackId, string>> = {
    hayfield: 'Short dirt loop round a farm. Mind the mud.',
    pinewood: 'A gravel trail through the woods, over a creek',
    downtown: 'City streets: square corners and narrow alleys',
    shores: 'Beach and canyon: sand, dunes and big jumps',
    summit: 'The long one: hairpins up a snowy mountain',
};
export const KART_COLORS: [string, string][] = [['Red', '#e53935'], ['Blue', '#1e88e5'], ['Green', '#43a047'], ['Yellow', '#fdd835'], ['Purple', '#8e24aa'], ['Orange', '#fb8c00'], ['Pink', '#ec407a'], ['Black', '#263238']];
