import { Ability } from '../abilities';
import { Coord } from '../board/coord';
import { CoordMap, type ReadonlyCoordMap } from '../board/coordCollections';
import { Perk, PerkRules } from '../board/perk';
import type { Stadium } from '../board/stadium';
import { Deploy } from '../commands/deploy';
import { Move } from '../commands/move';
import { ArgumentError, InvalidOperationError } from '../errors';
import {
    BountyCashed, BountyPosted, ManaChanged, MatchEnded, PerkTaken, PieceCaptured, PieceDamaged, PieceDeployed,
    PieceHealed, PieceMoved, PiecePromoted, PiecePulled, PieceRecalled, PieceRose, PieceStoned, PlayStarted,
    RangedAttack, SideReady, type MatchEvent,
} from '../events/matchEvents';
import { MoveMode } from '../pieces/movePattern';
import { Piece } from '../pieces/piece';
import { Tiers, type PieceDefinition } from '../pieces/pieceDefinition';
import type { PieceLibrary } from '../pieces/pieceLibrary';
import { forward, opponent, Side, sideIndex } from '../side';
import { MatchPhase } from './matchPhase';
import { MatchResult } from './matchResult';
import { MatchSetup } from './matchSetup';
import type { Placement } from './placement';

/** One (move, damage, mode) a piece's patterns produce. */
interface Option {
    move: Move;
    damage: number;
    mode: MoveMode;
}

/**
 * Authoritative state of one match. Opening deployment (simultaneous: each side deploys, may recall, then
 * readies) followed by play: strict alternating turns, one action (move or deploy) per turn, capture the royal
 * piece (King) to win, no legal action = draw. Attacks deal their pattern's damage; if the target survives,
 * the attacker stays where it was. Rules and open questions: docs/GAME_DESIGN.md in the CAG repo.
 */
export class MatchState {
    private readonly board = new Map<number, Piece>();
    private readonly pieceList: Piece[] = []; // kept in id order so move generation is deterministic
    private readonly manaBySide = [0, 0];
    private readonly readyFlags = [false, false];
    private readonly bountyCount = [0, 0]; // Bounty Notice perks taken, not yet cashed
    private readonly perkMap: CoordMap<Perk>;
    private nextId = 1;
    private quietPlies = 0;           // plies since the last capture/damage/deploy/perk
    private history: number[] = [];   // position hashes (hi, lo pairs) since the last such event (they can't recur before it)

    private phaseValue: MatchPhase;
    private toMoveValue: Side = Side.White;
    private resultValue: MatchResult | null = null;

    /** Draw after this many consecutive plies with no capture, damage, deploy or perk (50 full moves). */
    static readonly quietPlyLimit = 100;
    /** Draw when the same position (incl. mana and HP) has occurred this many times. */
    static readonly repetitionLimit = 3;

    private constructor(readonly setup: MatchSetup, private readonly lib: PieceLibrary, phase: MatchPhase) {
        this.phaseValue = phase;
        this.manaBySide[0] = this.manaBySide[1] = setup.startingMana;
        this.perkMap = new CoordMap<Perk>(setup.stadium.perks);
    }

    /** Every piece type in this match's game data (what can be deployed). */
    get library(): PieceLibrary {
        return this.lib;
    }

    get stadium(): Stadium {
        return this.setup.stadium;
    }

    get phase(): MatchPhase {
        return this.phaseValue;
    }

    get toMove(): Side {
        return this.toMoveValue;
    }

    get result(): MatchResult | null {
        return this.resultValue;
    }

    /** The pieces on the board, in id order. Read-only: don't change it. */
    get pieces(): readonly Piece[] {
        return this.pieceList;
    }

    /**
     * Independent deep copy (pieces included), for AI search: applying commands to the copy never touches this
     * match. Definitions, setup and stadium are immutable and shared.
     */
    clone(): MatchState {
        const copy = new MatchState(this.setup, this.lib, this.phaseValue);
        copy.toMoveValue = this.toMoveValue;
        copy.resultValue = this.resultValue;
        copy.nextId = this.nextId;
        copy.quietPlies = this.quietPlies;
        copy.history = this.history.slice();
        copy.manaBySide[0] = this.manaBySide[0]!; copy.manaBySide[1] = this.manaBySide[1]!;
        copy.readyFlags[0] = this.readyFlags[0]!; copy.readyFlags[1] = this.readyFlags[1]!;
        copy.bountyCount[0] = this.bountyCount[0]!; copy.bountyCount[1] = this.bountyCount[1]!;
        copy.perkMap.clear();
        for (const [c, perk] of this.perkMap) copy.perkMap.set(c, perk);
        for (const p of this.pieceList) {
            const clone = new Piece(p.id, p.definition, p.side, p.position);
            clone.hasMoved = p.hasMoved;
            clone.hp = p.hp;
            clone.hpBonus = p.hpBonus;
            clone.stone = p.stone;
            clone.home = p.home;
            clone.risen = p.risen;
            copy.pieceList.push(clone);
            copy.board.set(clone.position.key, clone);
        }
        return copy;
    }

    /**
     * `create(setup, library)` starts in opening deployment with an empty board. `create(stadium, library,
     * placements, mana)` skips deployment (see createPlaced). The two C# overloads.
     */
    static create(setup: MatchSetup, library: PieceLibrary): MatchState;
    static create(stadium: Stadium, library: PieceLibrary, placements: Iterable<Placement>, mana?: number): MatchState;
    static create(setupOrStadium: MatchSetup | Stadium, library: PieceLibrary, placements?: Iterable<Placement>, mana = 0): MatchState {
        if (setupOrStadium instanceof MatchSetup) return MatchState.createDeployment(setupOrStadium, library);
        return MatchState.createPlaced(setupOrStadium, library, placements ?? [], mana);
    }

    /** Starts in opening deployment with an empty board. */
    static createDeployment(setup: MatchSetup, library: PieceLibrary): MatchState {
        if (setup.startingMana < 0) throw new ArgumentError('Starting mana must be >= 0.');
        if (setup.openingSpend > setup.startingMana) throw new ArgumentError('Opening spend exceeds starting mana.');
        for (const id of setup.promotions) {
            const def = library.tryGet(id);
            if (!def || def.royal) throw new ArgumentError(`Promotion piece '${id}' is unknown or royal.`);
        }
        return new MatchState(setup, library, MatchPhase.Deployment);
    }

    /** Skips deployment: pieces go straight onto the board (anywhere, free) and play starts. */
    static createPlaced(stadium: Stadium, library: PieceLibrary, placements: Iterable<Placement>, mana = 0): MatchState {
        const state = new MatchState(new MatchSetup(stadium, mana), library, MatchPhase.Play);
        for (const p of placements) {
            if (!stadium.isOpen(p.at)) throw new ArgumentError(`Placement ${p.at} is not an open stadium tile.`);
            if (state.board.has(p.at.key)) throw new ArgumentError(`Two pieces placed on ${p.at}.`);
            state.place(library.get(p.pieceId), p.side, p.at);
        }
        return state;
    }

    at(c: Coord): Piece | null {
        return this.board.get(c.key) ?? null;
    }

    /** Perks not yet taken. */
    get perks(): ReadonlyCoordMap<Perk> {
        return this.perkMap;
    }

    mana(side: Side): number {
        return this.manaBySide[sideIndex(side)]!;
    }

    /** Bounties posted by `side` (Bounty Notice perks) that its next captures will cash. */
    bounties(side: Side): number {
        return this.bountyCount[sideIndex(side)]!;
    }

    isReady(side: Side): boolean {
        return this.readyFlags[sideIndex(side)]!;
    }

    spent(side: Side): number {
        return this.setup.startingMana - this.mana(side);
    }

    legalMoves(): Move[] {
        if (this.resultValue !== null || this.phaseValue !== MatchPhase.Play) return [];
        const moves: Move[] = [];
        for (const p of this.pieceList) if (p.side === this.toMoveValue) moves.push(...this.movesFor(p));
        return moves;
    }

    /**
     * The piece's legal moves. A promoting pawn's move onto the far end comes once per promotion piece
     * (`promotion` set), so callers pick the variant they want.
     */
    movesFor(piece: Piece): Move[] {
        const moves: Move[] = [];
        for (const group of groupByTarget(this.generate(piece))) {
            const key = group[0]!.move;
            const target = this.at(key.to);
            const attack = group.filter((m) => m.mode !== MoveMode.Pull); // a pull only counts if nothing else reaches the tile
            const lands = attack.length > 0 && !attack.every((m) => m.mode === MoveMode.Ranged)
                && (target === null || target.hp <= maxDamage(attack));
            if (lands && this.promotes(piece, key.to))
                for (const id of this.setup.promotions) moves.push(key.withPromotion(id));
            else moves.push(key);
        }
        return moves;
    }

    /** A promoting piece landing on `to` has no tile further forward on the stadium. */
    private promotes(piece: Piece, to: Coord): boolean {
        return piece.definition.promotes && !this.stadium.inBounds(new Coord(to.x, to.y + forward(piece.side)));
    }

    /** Every (move, damage) the piece's patterns produce; damage only matters when the target is an enemy. */
    private generate(piece: Piece): Option[] {
        const f = forward(piece.side);
        const stadium = this.stadium;
        const moves: Option[] = [];
        const from = piece.position;
        for (const pattern of piece.definition.moves) {
            if (pattern.firstMoveOnly && piece.hasMoved) continue;
            for (const dir of pattern.directions()) {
                const sx = dir.x * f, sy = dir.y * f; // Black's offsets rotate 180°
                let phased = 0; // phase walks through at most one piece per direction, then stops like a normal slider
                for (let i = 1; i <= pattern.range; i++) {
                    const to = new Coord(from.x + sx * i, from.y + sy * i);
                    if (!stadium.inBounds(to) || stadium.obstacles.has(to)) break; // leaps (range 1) never check the path
                    if (stadium.voids.has(to)) continue; // can't land in a void, but can pass over it
                    const occupant = this.at(to);
                    if (occupant === null) {
                        if (pattern.mode === MoveMode.Any || pattern.mode === MoveMode.Move)
                            moves.push({ move: new Move(from, to), damage: pattern.damage, mode: pattern.mode });
                        continue;
                    }
                    if (occupant.side !== piece.side && pattern.mode !== MoveMode.Move && !occupant.stone
                        && (pattern.mode !== MoveMode.Pull || this.pullLanding(from, to) !== null))
                        moves.push({ move: new Move(from, to), damage: pattern.damage, mode: pattern.mode });
                    if (!pattern.phase || ++phased >= 2) break;
                }
            }
        }
        return moves;
    }

    /** Null if the deploy is legal right now, otherwise why not (UI-friendly). */
    deployError(d: Deploy): string | null {
        if (this.resultValue !== null) return 'The match is over.';
        const def = this.lib.tryGet(d.pieceId);
        if (!def) return `Unknown piece '${d.pieceId}'.`;
        if (this.phaseValue === MatchPhase.Deployment && this.isReady(d.side)) return `${d.side} is already ready.`;
        if (this.phaseValue === MatchPhase.Play && d.side !== this.toMoveValue) return `It is ${this.toMoveValue}'s turn.`;
        if (!this.stadium.inZone(d.side, d.at)) return 'Pieces can only be deployed in your placement zone.';
        if (this.at(d.at) !== null) return 'That tile is occupied.';
        if (def.royal && (this.phaseValue === MatchPhase.Play || this.hasRoyal(d.side))) return `Only one ${def.name}, deployed at the opening.`;
        if (MatchState.isElite(def) && this.pieceList.some((p) => p.side === d.side && MatchState.isElite(p.definition)))
            return 'Only one Elite piece on the board at a time.';
        if (def.cost > this.mana(d.side)) return `Not enough mana (${def.cost} needed, ${this.mana(d.side)} left).`;
        return null;
    }

    /** Non-royal tier-4 pieces: a side may have only one on the board at a time (GAME_DESIGN section 5). */
    static isElite(def: PieceDefinition): boolean {
        return def.tier === Tiers.max && !def.royal;
    }

    /**
     * Where a pull from `puller` drags the piece on `target` (same line, unit steps): the first non-void tile out
     * from the puller, short of the target. Null if there is none (e.g. already adjacent).
     */
    private pullLanding(puller: Coord, target: Coord): Coord | null {
        const sx = Math.sign(target.x - puller.x), sy = Math.sign(target.y - puller.y);
        for (let c = new Coord(puller.x + sx, puller.y + sy); !c.equals(target); c = new Coord(c.x + sx, c.y + sy))
            if (!this.stadium.voids.has(c)) return c;
        return null;
    }

    /** Null if the side may ready up, otherwise why not. */
    readyError(side: Side): string | null {
        if (this.phaseValue !== MatchPhase.Deployment) return 'Opening deployment is over.';
        if (this.isReady(side)) return `${side} is already ready.`;
        if (!this.hasRoyal(side)) return 'Deploy your King first.';
        if (this.spent(side) < this.setup.openingSpend) return `Spend at least ${this.setup.openingSpend} mana (${this.spent(side)} so far).`;
        return null;
    }

    /** C# `Apply(Move)` / `Apply(Deploy)`: validates and applies the action. Throws InvalidOperationError if it is illegal. */
    apply(action: Move | Deploy): MatchEvent[] {
        return action instanceof Move ? this.applyMove(action) : this.applyDeploy(action);
    }

    /** Validates and applies a move for the side to move. Throws if it is illegal. */
    applyMove(move: Move): MatchEvent[] {
        if (this.resultValue !== null) throw new InvalidOperationError('The match is over.');
        if (this.phaseValue !== MatchPhase.Play) throw new InvalidOperationError('Opening deployment is not finished.');
        const piece = this.at(move.from);
        if (!piece) throw new InvalidOperationError(`No piece at ${move.from}.`);
        if (piece.side !== this.toMoveValue) throw new InvalidOperationError(`It is ${this.toMoveValue}'s turn.`);
        if (!this.movesFor(piece).some((m) => m.equals(move)))
            throw new InvalidOperationError(`Illegal move ${move.from}→${move.to}` + (move.promotion === null ? '.' : ` promoting to ${move.promotion}.`));
        const plain = move.withPromotion(null);
        let options = this.generate(piece).filter((m) => m.move.equals(plain));

        const events: MatchEvent[] = [];
        const target = this.at(move.to);

        if (options.every((m) => m.mode === MoveMode.Pull)) { // the chain: drag the target next to the puller
            const pulled = target!;
            const landing = this.pullLanding(piece.position, pulled.position)!;
            this.board.delete(pulled.position.key);
            pulled.position = landing;
            this.board.set(landing.key, pulled);
            events.push(new PiecePulled(pulled.id, move.to, landing, piece.id));
            this.acted(piece, move.from, pulled, events);
            this.enteredTile(pulled, events); // dragged into a zone: it fires (perks and promotion don't: those need its own move)
            this.endTurn(events);
            return events;
        }
        options = options.filter((m) => m.mode !== MoveMode.Pull);

        const damage = maxDamage(options); // several patterns can reach the same tile: hit hardest
        // A shot never moves the shooter (if a melee pattern also reaches the tile, the move is a normal one).
        // Damage that doesn't finish the target doesn't move the attacker either.
        const shot = options.every((m) => m.mode === MoveMode.Ranged);
        if (target !== null && (shot || target.hp > damage)) {
            if (shot) events.push(new RangedAttack(piece.id, move.from, move.to));
            this.strike(piece, target, damage, events);
            this.acted(piece, move.from, target, events);
            this.endTurn(events);
            return events;
        }

        this.board.delete(move.from.key);
        piece.position = move.to;
        piece.hasMoved = true;
        this.board.set(move.to.key, piece);
        events.push(new PieceMoved(piece.id, move.from, move.to));

        if (target !== null) this.strike(piece, target, damage, events);
        const alive = this.pieceList.includes(piece); // the target's onCaptured can take the capturer down with it
        if (alive && move.promotion !== null) {
            piece.definition = this.lib.get(move.promotion);
            piece.hp = piece.maxHp;
            events.push(new PiecePromoted(piece.id, move.to, move.promotion));
        }

        if (alive) this.takePerk(piece, events); // the tile's own effect lands before enemy reactions
        this.acted(piece, move.from, target, events);
        this.enteredTile(piece, events);
        this.endTurn(events);
        return events;
    }

    /**
     * Deals damage; if that would take the target to 0 it is captured instead (captor's side gains half its
     * cost; losing the last royal piece ends the match). Used by attacks and by abilities. Fires the target's
     * onDamaged / onCaptured, which may in turn remove the attacker. (C# internal: abilities only.)
     */
    strike(attacker: Piece, target: Piece, damage: number, events: MatchEvent[]): void {
        if (target.stone) return;
        if (target.hp > damage) {
            target.hp -= damage;
            events.push(new PieceDamaged(target.id, target.position, attacker.id, damage, target.hp));
            for (const id of target.definition.abilities) {
                if (this.resultValue !== null || !this.pieceList.includes(target)) return;
                Ability.get(id).onDamaged(this, target, attacker, damage, events);
            }
            return;
        }

        if (this.at(target.position) === target) this.board.delete(target.position.key); // a capturing attacker already stands there
        removeItem(this.pieceList, target);
        events.push(new PieceCaptured(target.id, target.position, attacker.id));
        let bounty = 0;
        const ai = sideIndex(attacker.side);
        if (this.bountyCount[ai]! > 0) {
            this.bountyCount[ai]!--;
            bounty = PerkRules.bountyMana;
            events.push(new BountyCashed(attacker.side, target.position));
        }
        this.gainMana(attacker.side, Math.trunc(target.definition.cost / 2) + bounty, events);
        if (target.definition.royal && !this.hasRoyal(target.side)) this.resultValue = new MatchResult(attacker.side);
        for (const id of target.definition.abilities) {
            if (this.resultValue !== null) return;
            Ability.get(id).onCaptured(this, target, attacker, events);
        }
    }

    /** Puts a captured piece back on `at` at full HP (Skeleton). Caller checks the tile is open and free. (C# internal.) */
    revive(piece: Piece, at: Coord, events: MatchEvent[]): void {
        piece.position = at;
        piece.hpBonus = 0; // a new life
        piece.hp = piece.maxHp;
        piece.hasMoved = false;
        piece.stone = false;
        const index = this.pieceList.findIndex((p) => p.id > piece.id); // keep id order
        this.pieceList.splice(index < 0 ? this.pieceList.length : index, 0, piece);
        this.board.set(at.key, piece);
        events.push(new PieceRose(piece.id, piece.definition.id, piece.side, at));
    }

    /** Adds mana (no-op for 0) and reports it. Used by captures, perks and abilities. (C# internal.) */
    gainMana(side: Side, amount: number, events: MatchEvent[]): void {
        if (amount <= 0) return;
        this.manaBySide[sideIndex(side)]! += amount;
        events.push(new ManaChanged(side, this.mana(side)));
    }

    private takePerk(piece: Piece, events: MatchEvent[]): void {
        if (this.resultValue !== null) return;
        const perk = this.perkMap.take(piece.position);
        if (perk === undefined) return;
        events.push(new PerkTaken(piece.position, perk, piece.id));
        switch (perk) {
            case Perk.ManaShrine:
                this.gainMana(piece.side, PerkRules.shrineMana, events);
                break;
            case Perk.HealingSpring:
                if (piece.hp < piece.maxHp) {
                    piece.hp++;
                    events.push(new PieceHealed(piece.id, piece.position, piece.hp));
                }
                break;
            case Perk.Heartwood:
                piece.hpBonus++;
                piece.hp++;
                events.push(new PieceHealed(piece.id, piece.position, piece.hp));
                break;
            case Perk.BountyNotice: {
                const si = sideIndex(piece.side);
                this.bountyCount[si]!++;
                events.push(new BountyPosted(piece.side, this.bountyCount[si]!));
                break;
            }
        }
    }

    /**
     * Fires enemy enter-tile triggers in piece-id order, then ability order, until the entering piece is gone or
     * the match is over.
     */
    private enteredTile(entered: Piece, events: MatchEvent[]): void {
        const owners = this.pieceList.filter((p) => p.side !== entered.side && p.definition.abilities.length > 0);
        for (const owner of owners)
            for (const id of owner.definition.abilities) {
                if (this.resultValue !== null || !this.pieceList.includes(entered)) return;
                Ability.get(id).onEnemyEnteredTile(this, owner, entered, events);
            }
    }

    /** Opening deployment: any side not yet ready. Play: uses the side to move's turn. Throws if illegal. */
    applyDeploy(deploy: Deploy): MatchEvent[] {
        const error = this.deployError(deploy);
        if (error !== null) throw new InvalidOperationError(error);
        const def = this.lib.get(deploy.pieceId);
        this.manaBySide[sideIndex(deploy.side)]! -= def.cost;
        const piece = this.place(def, deploy.side, deploy.at);

        const events: MatchEvent[] = [
            new PieceDeployed(piece.id, def.id, deploy.side, deploy.at),
            new ManaChanged(deploy.side, this.mana(deploy.side)),
        ];
        if (this.phaseValue === MatchPhase.Play) { // opening deployment is hidden, so zones only fire once play has started
            this.enteredTile(piece, events);
            this.endTurn(events);
        }
        return events;
    }

    /** Opening deployment only: take back one of your pieces and refund its cost. */
    recall(side: Side, at: Coord): MatchEvent[] {
        if (this.phaseValue !== MatchPhase.Deployment) throw new InvalidOperationError('Pieces can only be recalled during opening deployment.');
        if (this.isReady(side)) throw new InvalidOperationError(`${side} is already ready.`);
        const piece = this.at(at);
        if (piece === null || piece.side !== side) throw new InvalidOperationError(`No ${side} piece at ${at}.`);

        this.board.delete(at.key);
        removeItem(this.pieceList, piece);
        this.manaBySide[sideIndex(side)]! += piece.definition.cost;
        return [new PieceRecalled(piece.id, at), new ManaChanged(side, this.mana(side))];
    }

    /** Locks in the side's opening army. When both are ready, play starts. */
    ready(side: Side): MatchEvent[] {
        const error = this.readyError(side);
        if (error !== null) throw new InvalidOperationError(error);
        this.readyFlags[sideIndex(side)] = true;
        const events: MatchEvent[] = [new SideReady(side)];
        if (this.isReady(opponent(side))) {
            this.phaseValue = MatchPhase.Play;
            events.push(new PlayStarted());
            this.startTurn(events);
            if (this.resultValue === null && !this.canAct()) this.resultValue = new MatchResult(null);
            if (this.resultValue !== null) events.push(new MatchEnded(this.resultValue));
        }
        return events;
    }

    private place(def: PieceDefinition, side: Side, at: Coord): Piece {
        const piece = new Piece(this.nextId++, def, side, at);
        this.pieceList.push(piece);
        this.board.set(at.key, piece);
        return piece;
    }

    private hasRoyal(side: Side): boolean {
        return this.pieceList.some((p) => p.side === side && p.definition.royal);
    }

    private endTurn(events: MatchEvent[]): void {
        this.toMoveValue = opponent(this.toMoveValue);
        if (this.resultValue === null) this.startTurn(events);
        if (this.resultValue === null) this.checkDrawRules(events);
        if (this.resultValue === null && !this.canAct()) this.resultValue = new MatchResult(null);
        if (this.resultValue !== null) events.push(new MatchEnded(this.resultValue));
    }

    /** Fires turn-start abilities of the side to move, in piece-id then ability order. */
    private startTurn(events: MatchEvent[]): void {
        const owners = this.pieceList.filter((p) => p.side === this.toMoveValue && p.definition.abilities.length > 0);
        for (const owner of owners)
            for (const id of owner.definition.abilities) {
                if (this.resultValue !== null || !this.pieceList.includes(owner)) return;
                Ability.get(id).onTurnStart(this, owner, events);
            }
    }

    /** Fires the piece's own after-action abilities, in ability order. */
    private acted(piece: Piece, from: Coord, target: Piece | null, events: MatchEvent[]): void {
        for (const id of piece.definition.abilities) {
            if (this.resultValue !== null || !this.pieceList.includes(piece)) return;
            Ability.get(id).onActed(this, piece, from, target, events);
        }
    }

    /**
     * Anything but a plain move is irreversible, so it resets both counters (and the history: earlier positions
     * can't recur). Otherwise count the quiet ply and the position; the limits end the match as a draw.
     */
    private checkDrawRules(events: MatchEvent[]): void {
        if (events.some((e) => !(e instanceof PieceMoved || e instanceof PieceStoned || e instanceof PiecePulled))) { // reversible: still quiet
            this.quietPlies = 0;
            this.history.length = 0;
            return;
        }
        this.quietPlies++;
        const [hi, lo] = this.positionHash();
        this.history.push(hi, lo);
        let seen = 0;
        for (let i = 0; i < this.history.length; i += 2)
            if (this.history[i] === hi && this.history[i + 1] === lo) seen++;
        if (seen >= MatchState.repetitionLimit) this.resultValue = new MatchResult(null, 'repetition');
        else if (this.quietPlies >= MatchState.quietPlyLimit) this.resultValue = new MatchResult(null, '50-move rule');
    }

    /**
     * FNV-style 64-bit hash of everything that can change the future: pieces, HP, first-move flags, perks, mana,
     * side to move. Bit-exact with the C# hash; returned as its high and low 32 bits.
     */
    private positionHash(): [number, number] {
        let hi = 0xcbf29ce4, lo = 0x84222325; // 14695981039346656037
        const mix = (v: number): void => {
            // h = (h ^ (ulong)v) * 1099511628211, where the prime is 2^40 + 435
            lo = (lo ^ v) >>> 0;
            if (v < 0) hi = (hi ^ 0xffffffff) >>> 0;
            const low = lo * 435;
            const carry = Math.floor(low / 4294967296);
            hi = (Math.imul(hi, 435) + carry + (lo << 8)) >>> 0;
            lo = low >>> 0;
        };
        for (const p of this.pieceList) { // id order: deterministic
            mix(p.id); mix(p.position.x); mix(p.position.y); mix(p.hp); mix(p.hpBonus);
            mix(p.hasMoved ? 1 : 0); mix(p.stone ? 1 : 0); mix(p.risen ? 1 : 0);
        }
        const perkTiles = [...this.perkMap.keys()].sort((a, b) => a.x - b.x || a.y - b.y);
        for (const c of perkTiles) { mix(c.x); mix(c.y); }
        mix(this.bountyCount[0]!); mix(this.bountyCount[1]!);
        mix(this.manaBySide[0]!); mix(this.manaBySide[1]!); mix(sideIndex(this.toMoveValue));
        return [hi, lo];
    }

    /** Side to move has a legal move, or an affordable non-royal piece and a free zone tile. */
    private canAct(): boolean {
        if (this.resultValue === null && this.phaseValue === MatchPhase.Play)
            for (const p of this.pieceList)
                if (p.side === this.toMoveValue && this.movesFor(p).length > 0) return true;
        const mana = this.mana(this.toMoveValue);
        return this.lib.all.some((d) => !d.royal && d.cost <= mana)
            && this.stadium.zone(this.toMoveValue).some((c) => this.at(c) === null);
    }
}

/** LINQ GroupBy on the move: groups in order of each target's first appearance. */
function groupByTarget(options: Option[]): Option[][] {
    const groups = new Map<number, Option[]>();
    for (const o of options) {
        const g = groups.get(o.move.to.key);
        if (g) g.push(o);
        else groups.set(o.move.to.key, [o]);
    }
    return [...groups.values()];
}

function maxDamage(options: readonly Option[]): number {
    let max = -Infinity;
    for (const o of options) if (o.damage > max) max = o.damage;
    return max;
}

function removeItem<T>(list: T[], item: T): void {
    const i = list.indexOf(item);
    if (i >= 0) list.splice(i, 1);
}
