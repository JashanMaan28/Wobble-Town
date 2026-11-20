import { PieceLibrary } from './pieces/pieceLibrary';
import { MedalRules } from './progression/medalRules';
import medalsText from '../data/medals.json?raw';

// The shipped game data (../data), bundled by Vite as text so it goes through the same checks as in C#. The
// medals file has comments, which a plain JSON import wouldn't accept.

const pieceFiles = import.meta.glob<string>('../data/pieces/*.json', { eager: true, query: '?raw', import: 'default' });

/** Every piece file's text, sorted by file name (the order the C# game and tests load them in). */
export const PIECE_JSON: readonly string[] = Object.keys(pieceFiles)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((path) => pieceFiles[path]!);

/** The text of data/medals.json. */
export const MEDALS_JSON: string = medalsText;

let library: PieceLibrary | null = null;
let medals: MedalRules | null = null;

/** The shipped piece library, parsed once. */
export function defaultLibrary(): PieceLibrary {
    return (library ??= PieceLibrary.fromJson(PIECE_JSON));
}

/** The shipped medal rules, parsed once. */
export function defaultMedalRules(): MedalRules {
    return (medals ??= MedalRules.parse(MEDALS_JSON));
}
