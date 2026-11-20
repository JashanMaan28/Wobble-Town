// The main page's 2D panels (CAG's HomePanels.cs + HomeTheme.cs), one open at a time over a dimmed page: Account,
// Friends, News, Inbox (placeholders until online play exists; Account shows the real medal record) and Game mode
// (vs CPU / Hotseat). Click outside a panel or press Esc to close. DOM in the host's UI layer, styled as Godot drew
// them: hard corners, dark stone fills, bone text, gold for the active choice, Cinzel. 2D colours aren't tonemapped
// like the 3D scene, so these sit a step darker than the palette cells they come from.

import type { MedalRules } from '../core/progression/medalRules';
import type { PlayerProfile } from '../core/progression/playerProfile';
import { ASH, BONE, BONE_DIM, CINZEL, GOLD, GOLD_DIM, css, darkened, hex, lightened, type Rgb } from './style';

const PANEL: Rgb = [0.075, 0.075, 0.09];
const EDGE: Rgb = [0.3, 0.3, 0.34];
const FILL: Rgb = [0.13, 0.13, 0.155];
const FILL_HOVER: Rgb = [0.18, 0.18, 0.21];
const FILL_PRESSED: Rgb = [0.22, 0.19, 0.13];
const GOLD_EDGE = hex('#b8902c');

// Godot StyleBoxFlat: border 1 or 2 (one more at the bottom), content margins measured from the outer edge
const box = (border: number, margin: number): string =>
    `border-width: ${border}px ${border}px ${border + 1}px; padding: ${margin * 0.6 - border}px ${margin - border}px ${margin * 0.6 - border - 1}px;`;

export const PANEL_CSS = `
.chess-home-dim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.55); display: none; align-items: center;
    justify-content: center; pointer-events: auto; font-family: '${CINZEL}', serif; font-weight: 400; font-size: 19px;
    color: ${css(BONE)}; user-select: none; -webkit-user-select: none; line-height: normal; z-index: 5; }
.chess-home-dim.chess-home-open { display: flex; }
.chess-home-panel { box-sizing: border-box; min-width: 560px; width: 560px; max-width: calc(100vw - 16px);
    max-height: calc(100% - 16px); overflow: auto; background: ${css(PANEL, 0.97)}; border-style: solid;
    border-color: ${css(EDGE)}; ${box(2, 26)} display: flex; flex-direction: column; gap: 12px; }
.chess-home-panel > div, .chess-home-grid > div { line-height: calc(1.35em + 3px); margin: -1.5px 0; }
.chess-home-title { font-weight: 700; font-size: 30px; color: ${css(BONE)}; }
.chess-home-heading { font-weight: 700; font-size: 15px; color: ${css(lightened(GOLD_DIM, 0.35))}; }
.chess-home-muted { font-size: 16px; color: ${css(darkened(BONE_DIM, 0.15))}; }
.chess-home-panel > .chess-home-sep { height: 4px; flex: none; display: flex; align-items: center; margin: 0; }
.chess-home-sep::before { content: ''; display: block; width: 100%; height: 1px; background: ${css(EDGE)}; }
.chess-home-grid { display: grid; grid-template-columns: auto 1fr; column-gap: 28px; row-gap: 8px; }
.chess-home-row { display: flex; gap: 10px; }
.chess-home-row.chess-home-end { justify-content: flex-end; }
.chess-home-panel > .chess-home-spacer { height: 6px; flex: none; margin: 0; }
.chess-home-panel > .chess-home-row, .chess-home-panel > .chess-home-grid { margin: 0; line-height: normal; }
.chess-home-btn { box-sizing: border-box; font-family: '${CINZEL}', serif; font-weight: 700; font-size: 17px;
    color: ${css(BONE)}; background: ${css(FILL)}; border-style: solid; border-color: ${css(EDGE)}; ${box(1, 12)}
    border-radius: 0; cursor: default; outline: none; min-width: 140px; min-height: 42px; line-height: normal;
    display: flex; align-items: center; justify-content: center; pointer-events: auto; }
.chess-home-btn:hover { background: ${css(FILL_HOVER)}; border-color: #8a8a90; color: ${css(lightened(BONE, 0.15))}; }
.chess-home-btn:active, .chess-home-btn.chess-home-on { background: ${css(FILL_PRESSED)}; border-color: ${css(GOLD_EDGE)};
    color: ${css(GOLD)}; ${box(2, 12)} }
.chess-home-btn.chess-home-on:hover { border-color: ${css(GOLD)}; }
.chess-home-btn:disabled { background: ${css(FILL, 0.5)}; border-color: ${css(EDGE, 0.5)}; color: ${css(ASH)}; }
.chess-home-btn.chess-home-mode { min-width: 240px; min-height: 46px; }
@media (max-width: 600px) {
    .chess-home-panel { min-width: 0; width: calc(100vw - 16px); }
    .chess-home-btn.chess-home-mode { min-width: 0; flex: 1; }
}`;

export interface PanelHost {
    rules: MedalRules;
    profile(): PlayerProfile;
    medals(): number;
    profileChanged(p: PlayerProfile): void;
    /** a panel opened or closed */
    onChange(open: boolean): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

export class HomePanels {
    readonly dim = el('div', 'chess-home-dim');
    private body = el('div', 'chess-home-panel');
    openId: string | null = null;

    constructor(private host: PanelHost) {
        this.dim.appendChild(this.body);
        this.dim.addEventListener('pointerdown', (e) => {
            if (e.target === this.dim && e.button === 0) this.close();
        });
    }

    get isOpen(): boolean { return this.openId !== null; }

    open(id: string): void {
        this.body.replaceChildren();
        this.openId = id;
        switch (id) {
            case 'account': this.account(); break;
            case 'friends': this.friends(); break;
            case 'news': this.news(); break;
            case 'inbox': this.inbox(); break;
            case 'mode': this.mode(); break;
            default: this.openId = null; return;
        }
        this.dim.classList.add('chess-home-open');
        this.host.onChange(true);
    }

    close(): void {
        if (this.openId === null) return;
        this.openId = null;
        this.dim.classList.remove('chess-home-open');
        this.host.onChange(false);
    }

    private account(): void {
        const profile = this.host.profile();
        const medals = this.host.medals();
        const rules = this.host.rules;
        const road = rules.road;
        this.header('Account');
        this.add(el('div', 'chess-home-heading', profile.name));
        const grid = el('div', 'chess-home-grid');
        const row = (key: string, value: string): void => {
            grid.append(el('div', 'chess-home-muted', key), el('div', '', value));
        };
        const next = road.next(medals);
        row('Medals', `${medals}`);
        row('Realm', road.current(medals).name);
        row('Next', next ? `${next.name} at ${next.medals} medals` : 'End of the road');
        row('vs CPU', `${profile.cpuWins} won · ${profile.cpuLosses} lost · ${profile.cpuDraws} drawn`);
        this.add(grid);
        this.note(`Win against the CPU for +${rules.win} medals; a loss takes ${rules.loss}. Names, accounts and online records arrive with online play.`);
        this.footer();
    }

    private friends(): void {
        this.header('Friends');
        this.note('Friendly matches against your friends arrive with online play.');
        this.note('For now, play a friend on this computer: choose Hotseat in the game mode menu.');
        const row = this.footer();
        const add = this.button('Add friend');
        add.disabled = true;
        add.title = 'Needs online play';
        row.prepend(add);
    }

    private news(): void {
        const rules = this.host.rules;
        this.header('News');
        this.add(el('div', 'chess-home-heading', 'The medal road opens'));
        this.note(`Beat the CPU to earn ${rules.win} medals; a loss costs ${rules.loss}. Enough medals open new realms. Click the board to walk the road.`);
        this.add(el('div', 'chess-home-sep'));
        this.add(el('div', 'chess-home-heading', 'New pieces on the field'));
        this.note('The Dragon, the Warden and the Executioner join the roster. Find them in the deploy palette.');
        this.footer();
    }

    private inbox(): void {
        this.header('Inbox');
        this.note('No messages yet.');
        this.note('Rewards and messages from friends will arrive here.');
        this.footer();
    }

    private mode(): void {
        let profile = this.host.profile();
        this.header('Game mode');
        const modes = el('div', 'chess-home-row');
        const hint = el('div', 'chess-home-muted');
        const buttons: [HTMLButtonElement, boolean][] = [];
        const modeButton = (text: string, vsCpu: boolean): void => {
            const b = this.button(text);
            b.classList.add('chess-home-mode');
            b.classList.toggle('chess-home-on', profile.vsCpu === vsCpu);
            b.addEventListener('click', () => {
                profile = profile.with({ vsCpu });
                this.host.profileChanged(profile);
                hint.textContent = this.modeHint(vsCpu);
                for (const [o, v] of buttons) o.classList.toggle('chess-home-on', v === vsCpu);
            });
            buttons.push([b, vsCpu]);
            modes.appendChild(b);
        };
        modeButton('vs CPU', true);
        modeButton('Hotseat', false);
        this.add(modes);
        hint.textContent = this.modeHint(profile.vsCpu);
        this.add(hint);
        this.add(el('div', 'chess-home-sep'));
        this.note('Every match is played on a freshly generated stadium. To choose the realm, click the board on the main page and pick any open realm on the medal road.');
        this.footer('Done');
    }

    private modeHint(vsCpu: boolean): string {
        const rules = this.host.rules;
        return vsCpu
            ? `You play White against the CPU. Wins earn ${rules.win} medals, losses cost ${rules.loss}.`
            : 'Two players share this computer, taking turns. No medals change hands.';
    }

    private header(text: string): void {
        this.add(el('div', 'chess-home-title', text.toUpperCase()));
        this.add(el('div', 'chess-home-sep'));
    }

    private note(text: string): void {
        this.add(el('div', 'chess-home-muted', text));
    }

    private button(text: string): HTMLButtonElement {
        const b = el('button', 'chess-home-btn', text);
        b.type = 'button';
        return b;
    }

    private footer(close = 'Close'): HTMLDivElement {
        this.add(el('div', 'chess-home-spacer'));
        const row = el('div', 'chess-home-row chess-home-end');
        const b = this.button(close);
        b.addEventListener('click', () => this.close());
        row.appendChild(b);
        this.add(row);
        return row;
    }

    private add(e: HTMLElement): void {
        this.body.appendChild(e);
    }
}
