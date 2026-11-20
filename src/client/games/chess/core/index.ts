// Wobble Chess rules engine and CPU: a port of the CAG game's C# Core and Ai. Pure TypeScript, no DOM. See README.md.

export * from './errors';
export * from './side';
export { SeededRandom } from './seededRandom';

export { Coord, coordKey } from './board/coord';
export { CoordMap, CoordSet, type ReadonlyCoordMap, type ReadonlyCoordSet } from './board/coordCollections';
export { Perk, PERKS, PerkRules, isPerk } from './board/perk';
export { Stadium } from './board/stadium';
export { StadiumGenerator } from './board/stadiumGenerator';

export { MoveMode, MovePattern, Symmetry, MOVE_MODES, SYMMETRIES } from './pieces/movePattern';
export { Piece } from './pieces/piece';
export { PieceDefinition, Tiers } from './pieces/pieceDefinition';
export { PieceLibrary } from './pieces/pieceLibrary';

export { Ability, ArrowVolley, FireBreath, Mend, Reassemble, ShadowZone, SoulTithe, StoneSkin } from './abilities';
export * from './events/matchEvents';
export { Deploy } from './commands/deploy';
export { Move } from './commands/move';

export { MatchPhase } from './rules/matchPhase';
export { MatchResult } from './rules/matchResult';
export { MatchSetup } from './rules/matchSetup';
export { MatchState } from './rules/matchState';
export { Placement } from './rules/placement';

export { MedalRoad } from './progression/medalRoad';
export { MedalRules } from './progression/medalRules';
export { PlayerProfile, type PlayerProfileFields } from './progression/playerProfile';
export { RoadStep } from './progression/roadStep';

export { ArmyBuilder } from './ai/armyBuilder';
export { CpuAction } from './ai/cpuAction';
export { CpuPlayer, type Clock, type MayDeploy } from './ai/cpuPlayer';
export { Evaluator } from './ai/evaluator';

export * from './matchCommands';
export * from './cpuTasks';
export { defaultLibrary, defaultMedalRules, MEDALS_JSON, PIECE_JSON } from './data';
