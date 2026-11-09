"""Wobble Clash v2, part 1: Shift/Q/E/F controls, remappable keys, forgiving button combos."""
p='clash_template.html'; s=open(p).read()
def sub(a,b,n=1):
    global s
    assert s.count(a)==n, (s.count(a), a[:80]); s=s.replace(a,b)
def cut(a, b, new):
    """replace from marker a up to (not including) marker b"""
    global s
    i = s.index(a); j = s.index(b, i); assert s.count(a) == 1
    s = s[:i] + new + s[j:]

# ---------- CSS for the controls screen ----------
sub("        .pause-title {", """        .ctl-wrap { display: flex; gap: 14px; margin-bottom: 8px; }
        .ctl { width: 330px; padding: 10px 14px; border-bottom: 4px solid; }
        .ctl h3 { color: #fff; font-size: 0.95rem; letter-spacing: 2px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; }
        .ctl-row { display: flex; align-items: center; gap: 6px; margin: 3px 0; }
        .ctl-row span { flex: 1; color: #a4b0be; font-size: 0.78rem; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; }
        .keybtn {
            width: 86px; padding: 4px 0; border-radius: 8px; background: rgba(255,255,255,0.1); color: #fff;
            font-weight: 800; font-size: 0.8rem; transition: background 0.15s;
        }
        .keybtn:hover { background: rgba(255,255,255,0.2); }
        .keybtn.empty { color: #57606f; }
        .keybtn.listening { background: var(--gold); color: #000; }
        .pause-title {""")
# ---------- HTML: Controls button + overlay, dynamic hint ----------
cut('            <button id="start-btn" class="big-btn">Fight!</button>', '        <div id="pause-screen"', """            <div class="btn-row">
                <button id="start-btn" class="big-btn">Fight!</button>
                <button id="controls-btn" class="big-btn ghost">Controls</button>
            </div>
            <p class="hint" id="hint"></p>
        </div>

        <div id="controls-screen" class="overlay hidden">
            <h2 class="pause-title" style="font-size:2rem;margin-bottom:0.8rem">CONTROLS</h2>
            <div class="ctl-wrap"><div class="card ctl" id="ctl-keys1"></div><div class="card ctl" id="ctl-keys2"></div></div>
            <p class="hint" style="margin:0 0 0.8rem">Click a key, then press the new one · Esc cancels · Backspace clears it · each action can have two keys</p>
            <div class="btn-row">
                <button id="ctl-done" class="big-btn">Done</button>
                <button id="ctl-reset" class="big-btn ghost">Reset to default</button>
            </div>
        </div>

""")

# ---------- Settings: keys, tap jump, colour alts ----------
sub("const STORAGE_KEY = 'wobbleClash.settings.v1';", """const STORAGE_KEY = 'wobbleClash.settings.v2';
        const ACTIONS = [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'], ['jump', 'Jump'], ['attack', 'Attack'], ['special', 'Special'], ['shield', 'Shield / dodge'], ['grab', 'Grab']];
        const DEFAULT_KEYS = {
            keys1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jump: ['Space'], attack: ['KeyF'], special: ['KeyE'], shield: ['ShiftLeft'], grab: ['KeyQ'] },
            keys2: { up: ['KeyI', 'ArrowUp'], down: ['KeyK', 'ArrowDown'], left: ['KeyJ', 'ArrowLeft'], right: ['KeyL', 'ArrowRight'], jump: ['Numpad0'], attack: ['KeyH', 'Numpad1'], special: ['KeyU', 'Numpad2'], shield: ['Semicolon', 'Numpad3'], grab: ['KeyO', 'Numpad5'] }
        };""")
sub("""                { who: 'keys1', fighter: 'bumper', skin: 'classic', hat: 'none' },
                { who: 'normal', fighter: 'brick', skin: 'classic', hat: 'tophat' },
                { who: 'off', fighter: 'zip', skin: 'classic', hat: 'cap' },
                { who: 'off', fighter: 'drift', skin: 'classic', hat: 'party' }
            ],
            stage: 'skyline', rule: 's3', muted: false, music: true""", """                { who: 'keys1', fighter: 'bumper', alt: 0 },
                { who: 'normal', fighter: 'brick', alt: 0 },
                { who: 'off', fighter: 'zip', alt: 0 },
                { who: 'off', fighter: 'drift', alt: 0 }
            ],
            stage: 'skyline', rule: 's3', muted: false, music: true,
            keys: DEFAULT_KEYS, tapJump: { keys1: true, keys2: true }""")
sub("""                    for (const k of ['stage', 'rule', 'muted', 'music']) if (k in saved) settings[k] = saved[k];
                } else {
                    const soccer = JSON.parse(localStorage.getItem('wobblySoccer.settings.v2') || 'null');
                    if (soccer && soccer.p1Skin) { settings.slots[0].skin = soccer.p1Skin; settings.slots[0].hat = soccer.p1Hat || 'none'; }
                }""", """                    for (const k of ['stage', 'rule', 'muted', 'music']) if (k in saved) settings[k] = saved[k];
                    for (const id of ['keys1', 'keys2']) {
                        const km = saved.keys && saved.keys[id];
                        if (km) for (const [a] of ACTIONS) if (Array.isArray(km[a])) settings.keys[id][a] = km[a].filter(c => typeof c === 'string').slice(0, 2);
                        if (saved.tapJump && id in saved.tapJump) settings.tapJump[id] = !!saved.tapJump[id];
                    }
                }""")
sub("""            s.skin = Cosmetics.resolve('skin', s.skin);
            s.hat = Cosmetics.resolve('hat', s.hat);""", """            s.alt = Math.max(0, Math.min(3, s.alt | 0));
            delete s.skin; delete s.hat;""")
sub("        if (typeof Cosmetics === 'undefined') throw new Error('cosmetics did not load');\n", "")

# ---------- Keyboard ----------
cut("        const KEYMAPS = {", "        const keys = {};", "")
sub("""        window.addEventListener('keydown', (e) => {
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
            keys[e.code] = true;""", """        const boundCodes = () => { const out = new Set(); for (const id of ['keys1', 'keys2']) for (const [a] of ACTIONS) for (const c of settings.keys[id][a]) out.add(c); return out; };
        window.addEventListener('keydown', (e) => {
            if (rebinding) { e.preventDefault(); onRebindKey(e.code); return; }
            if (!e.ctrlKey && !e.metaKey && (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) || boundCodes().has(e.code))) e.preventDefault();
            keys[e.code] = true;""")
sub("""        function readKeys(id) {
            const m = KEYMAPS[id];
            return { left: anyKey(m.left), right: anyKey(m.right), up: anyKey(m.up), down: anyKey(m.down), jump: anyKey(m.jump), attack: anyKey(m.attack), special: anyKey(m.special), shield: anyKey(m.shield), grab: anyKey(m.grab), cx: 0, cy: 0 };
        }""", """        // With "tap jump" on, Up also jumps (tapOnly marks a jump that came from Up rather than the jump key)
        function readKeys(id) {
            const m = settings.keys[id], up = anyKey(m.up), jb = anyKey(m.jump), tj = settings.tapJump[id] && up;
            return { left: anyKey(m.left), right: anyKey(m.right), up, down: anyKey(m.down), jump: jb || tj, tapOnly: !jb && tj, attack: anyKey(m.attack), special: anyKey(m.special), shield: anyKey(m.shield), grab: anyKey(m.grab), cx: 0, cy: 0 };
        }""")
sub("z.jump = b(2) || b(3) || ay < -0.75;", "z.jump = b(2) || b(3) || ay < -0.75; z.tapOnly = !(b(2) || b(3)) && ay < -0.75;")

# ---------- Buffers ----------
sub("const BUFFER = 6;             // inputs pressed up to 6 frames early still come out", "const BUFFER = 7;             // inputs pressed up to 7 frames early still come out\n        const SMASH_WIN = 6;          // a direction tapped this many frames before attack makes a smash")
sub("""            if (n.grab && !p.grab) { f.buf.attack = BUFFER; f.buf.shield = BUFFER; f.grabBtn = BUFFER; } else if (f.grabBtn > 0) f.grabBtn--;""",
    """            if (n.jump && !p.jump) f.jumpViaTap = !!n.tapOnly;
            if (n.grab && !p.grab) f.grabBtn = BUFFER; else if (f.grabBtn > 0) f.grabBtn--;""")
sub("""            if (hard && f.tapY <= 4 && f.tapUpDown < 0 && f.in.up) return startMove(f, M.usmash);
            if (hard && f.tapY <= 4 && f.tapUpDown > 0 && f.in.down) return startMove(f, M.dsmash);
            if (hard && f.tapX <= 4 && dx) { f.face = dx; return startMove(f, M.fsmash); }""",
    """            if (hard && f.tapY <= SMASH_WIN && f.tapUpDown < 0 && f.in.up) return startMove(f, M.usmash);
            if (hard && f.tapY <= SMASH_WIN && f.tapUpDown > 0 && f.in.down) return startMove(f, M.dsmash);
            if (hard && f.tapX <= SMASH_WIN && dx) { f.face = dx; return startMove(f, M.fsmash); }""")

# ---------- Jumpsquat: jump + attack = short-hop aerial, grab out of jump ----------
sub("""                    if (f.buf.attack && f.in.up) { f.buf.attack = 0; return startMove(f, f.moves.usmash); }
                    if (f.buf.special && f.in.up) { f.buf.special = 0; special(f); return; }
                    if (--f.timer <= 0) {
                        const full = f.in.jump || (f.slot.who.startsWith('pad') && f.in.up);
                        f.vy = -(full ? F.jump : F.hop);""", """                    if (f.buf.attack && f.in.up && f.jumpViaTap) { f.buf.attack = 0; return startMove(f, f.moves.usmash); }
                    if (f.buf.special && f.in.up) { f.buf.special = 0; special(f); return; }
                    if (f.grabBtn) { f.grabBtn = 0; return startMove(f, f.moves.grab); }
                    if (f.buf.attack) { f.buf.attack = 0; f.hopAerial = true; }   // jump + attack together = short hop aerial
                    if (--f.timer <= 0) {
                        const full = f.in.jump && !f.hopAerial;
                        f.vy = -(full ? F.jump : F.hop);""")
sub("""                        emit(f.x, f.y + f.foot, 6, { color: ['#dfe6e9', '#b2bec3'], speed: 2, angle: -Math.PI / 2, spread: 1.6, life: 14, size: 3 });
                    }
                    return;""", """                        emit(f.x, f.y + f.foot, 6, { color: ['#dfe6e9', '#b2bec3'], speed: 2, angle: -Math.PI / 2, spread: 1.6, life: 14, size: 3 });
                        if (f.hopAerial) { f.hopAerial = false; airAttack(f); }
                    }
                    return;""")
# ---------- Shield: grab, and rolls/dodges even if the direction came a few frames before shield ----------
sub("""                    if (f.buf.attack || f.grabBtn) { f.buf.attack = 0; f.buf.shield = 0; return startMove(f, f.moves.grab); }""",
    """                    if (f.buf.attack || f.grabBtn) { f.buf.attack = 0; f.buf.shield = 0; f.grabBtn = 0; return startMove(f, f.moves.grab); }""")
sub("if (f.tapX <= 2 && dx) { f.state = 'roll';", "if (f.tapX <= 5 && dx) { f.state = 'roll';")
sub("if (f.tapY <= 2 && dy > 0) { f.state = 'spotdodge';", "if (f.tapY <= 5 && dy > 0) { f.state = 'spotdodge';")
# ---------- Grounded: dedicated grab, shield ----------
sub("""                if (f.in.shield && !f.in.attack && f.shieldHP > 5) {
                    if (f.grabBtn) { f.grabBtn = 0; return startMove(f, f.moves.grab); }
                    f.state = 'shield'; f.buf.shield = 0; return;
                }
                if (f.buf.attack) { f.buf.attack = 0; if (f.grabBtn) { f.grabBtn = 0; return startMove(f, f.moves.grab); } return groundAttack(f); }""",
    """                if (f.grabBtn) { f.grabBtn = 0; f.buf.attack = 0; return startMove(f, f.moves.grab); }
                if (f.in.shield && f.shieldHP > 5) {
                    if (f.buf.attack) { f.buf.attack = 0; return startMove(f, f.moves.grab); }
                    f.state = 'shield'; f.buf.shield = 0; return control(f);
                }
                if (f.buf.attack) { f.buf.attack = 0; return groundAttack(f); }""")
# Drop through after holding down for a moment, so down + attack on a platform is a down smash, not a fall
sub("if (dy > 0 && f.tapY <= 3 && f.plat && f.plat !== stage.main) { f.grounded = false;",
    "if (dy > 0 && f.tapY === 3 && f.plat && f.plat !== stage.main && !f.buf.attack && !f.buf.special) { f.grounded = false;")
# ---------- Air: grab key = aerial; a tap-jump waits 2 frames so Up + attack is an up aerial, not a wasted jump ----------
sub("""            if (f.buf.attack || f.cstick) { f.buf.attack = 0; return airAttack(f); }
            if (f.buf.special) { f.buf.special = 0; if (special(f)) return; }
            if (tryJump(f)) return;
            airDrift(f, 1);""", """            if (f.buf.attack || f.cstick || f.grabBtn) { f.buf.attack = 0; f.grabBtn = 0; if (f.jumpViaTap) f.buf.jump = 0; return airAttack(f); }
            if (f.buf.special) { f.buf.special = 0; if (f.jumpViaTap) f.buf.jump = 0; if (special(f)) return; }
            if (!(f.jumpViaTap && f.buf.jump > BUFFER - 2) && tryJump(f)) return;
            airDrift(f, 1);""")
# ---------- Leniency: a direction tapped just after attack/special still counts ----------
sub("""            f.charging = false;
            f.mt++;
            const t = f.mt;""", """            f.charging = false;
            // Pressed attack a hair before the direction? Upgrade the jab/tilt to a smash.
            if (f.grounded && f.mt <= 3 && TILTS.includes(m.id) && !f.in.soft) {
                const dx = dirX(f), dy = dirY(f);
                if (f.tapY === 0 && dy < 0) return startMove(f, f.moves.usmash);
                if (f.tapY === 0 && dy > 0) return startMove(f, f.moves.dsmash);
                if (f.tapX === 0 && dx && m.id !== 'ftilt') { f.face = dx; return startMove(f, f.moves.fsmash); }
            }
            // Same for specials: neutral special becomes the directional one
            if (m.slot === 'n' && f.mt <= 3 && ((f.tapX === 0 && dirX(f)) || (f.tapY === 0 && dirY(f)))) {
                f.move = null; f.state = f.grounded ? 'idle' : 'air';
                if (special(f)) return;
                f.state = 'move'; f.move = m;
            }
            f.mt++;
            const t = f.mt;""")
sub("        function moveControl(f) {", "        const TILTS = ['jab', 'ftilt', 'utilt', 'dtilt'];\n        function moveControl(f) {")
sub("""            let m;
            if (dy < 0) {""", """            let m, key;
            if (dy < 0) {""")
sub("m = S.u; if (!f.grounded) f.upUsed = true; }", "m = S.u; key = 'u'; if (!f.grounded) f.upUsed = true; }")
sub("else if (dy > 0) m = S.d;", "else if (dy > 0) { m = S.d; key = 'd'; }")
sub("f.face = dx; m = S.s; if (!f.grounded) f.sideUsed = true; }\n            else m = S.n;", "f.face = dx; m = S.s; key = 's'; if (!f.grounded) f.sideUsed = true; }\n            else { m = S.n; key = 'n'; }")
sub("startMove(f, specialInstance(f, m));\n            return true;", "startMove(f, specialInstance(f, m, key));\n            return true;")
sub("""        function specialInstance(f, m) {
            if (!m._built) {
                m._built = { ...m, id: 'special', hits:""", """        function specialInstance(f, m, key) {
            if (!m._built) {
                m._built = { ...m, id: 'special', slot: key, hits:""")

# ---------- Hint from the current keys ----------
sub("        let menuMsgT = 0;", """        const keyName = (c) => !c ? '—' : ({ Space: 'Space', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt',
            ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\\\', BracketLeft: '[', BracketRight: ']',
            Minus: '-', Equal: '=', Backquote: '`', Enter: 'Enter', Tab: 'Tab', CapsLock: 'Caps', Backspace: 'Bksp' })[c]
            || c.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
        const keysOf = (id, a) => settings.keys[id][a].map(keyName).join('/');
        function updateHint() {
            const line = (id, label) => {
                const k = (a) => `<b>${keysOf(id, a) || '—'}</b>`;
                const mv = ['up', 'left', 'down', 'right'].map(a => settings.keys[id][a][0]).map(keyName).join('');
                return `<b>${label}</b> ${mv.length <= 4 ? `<b>${mv}</b>` : 'move'} · ${k('jump')}${settings.tapJump[id] ? ' or up' : ''} jump · ${k('attack')} attack · ${k('special')} special · ${k('shield')} shield · ${k('grab')} grab`;
            };
            $('hint').innerHTML = `${line('keys1', 'Keys 1')} &nbsp;&nbsp; ${line('keys2', 'Keys 2')}<br>`
                + 'Tap a direction + attack to smash (hold to charge) · jump + attack = short-hop aerial · down in the air fast-falls · shield + direction rolls · shield in the air air-dodges · gamepads work too';
        }
        // ---------- Controls screen (remap keys) ----------
        let rebinding = null;
        function buildControls() {
            for (const id of ['keys1', 'keys2']) {
                const box = $('ctl-' + id), col = id === 'keys1' ? PCOL[0] : PCOL[1];
                box.style.borderColor = col;
                box.innerHTML = `<h3><span style="color:${col}">${id === 'keys1' ? 'KEYS 1' : 'KEYS 2'}</span><button class="chip ${settings.tapJump[id] ? 'active' : ''}" data-tj="${id}">Up also jumps: ${settings.tapJump[id] ? 'On' : 'Off'}</button></h3>`
                    + ACTIONS.map(([a, label]) => `<div class="ctl-row"><span>${label}</span>${[0, 1].map(k => {
                        const c = settings.keys[id][a][k], listen = rebinding && rebinding.id === id && rebinding.a === a && rebinding.k === k;
                        return `<button class="keybtn ${c ? '' : 'empty'} ${listen ? 'listening' : ''}" data-id="${id}" data-a="${a}" data-k="${k}">${listen ? 'press a key…' : (c ? keyName(c) : 'add')}</button>`;
                    }).join('')}</div>`).join('');
            }
            document.querySelectorAll('.keybtn').forEach(b => b.addEventListener('click', () => {
                Sound.init(); Sound.click();
                rebinding = { id: b.dataset.id, a: b.dataset.a, k: +b.dataset.k };
                buildControls();
            }));
            document.querySelectorAll('[data-tj]').forEach(b => b.addEventListener('click', () => {
                Sound.init(); Sound.click(); settings.tapJump[b.dataset.tj] = !settings.tapJump[b.dataset.tj]; saveSettings(); buildControls(); updateHint();
            }));
        }
        function onRebindKey(code) {
            const { id, a, k } = rebinding;
            rebinding = null;
            if (code === 'Escape') { buildControls(); return; }
            const list = settings.keys[id][a];
            if (code === 'Backspace') list.splice(k, 1);
            else {
                // one key does one thing: take it off any other action first
                for (const sid of ['keys1', 'keys2']) for (const [b] of ACTIONS) settings.keys[sid][b] = settings.keys[sid][b].filter(c => c !== code);
                const l2 = settings.keys[id][a];
                if (k < l2.length) l2[k] = code; else l2.push(code);
            }
            Sound.click(); saveSettings(); buildControls(); updateHint();
        }
        $('controls-btn').addEventListener('click', (e) => { Sound.init(); Sound.click(); e.currentTarget.blur(); rebinding = null; buildControls(); $('controls-screen').classList.remove('hidden'); });
        $('ctl-done').addEventListener('click', (e) => { e.currentTarget.blur(); rebinding = null; $('controls-screen').classList.add('hidden'); });
        $('ctl-reset').addEventListener('click', (e) => {
            e.currentTarget.blur(); rebinding = null;
            settings.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); settings.tapJump = { keys1: true, keys2: true };
            saveSettings(); buildControls(); updateHint();
        });
        let menuMsgT = 0;""")
sub("        buildSlots();\n        fit();", "        buildSlots();\n        updateHint();\n        fit();")
open(p,'w').write(s)
print('ok')
