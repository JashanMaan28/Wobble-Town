// The Locker: you, big and turning, on the left; categories with icons and a grid of item cards with pictures on the
// right; colours as round swatches; your name. Changes show at once; Done (or leaving) wears them and saves them.
// "Extras" holds the face items (glasses, masks), neck items and shoulder pets, which share one colour.
// Shop items (src/shared/shop.ts) show their price in Wobux and a lock until bought. Picking one tries it on; the bar
// under you buys it. Anything not bought comes off when you leave (the server strips it from what others see too).
// The Wobble RNG drops are never sold: locked, they say where they come from instead of a price.

import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { profileStore } from '../../state/profile';
import { accountStore } from '../../state/account';
import { ui } from '../store';
import {
    AVATAR_ITEMS, BACKS, COLORS, FACEACCS, FACES, HAIRS, HAIR_COLORS, HATS, NECKS, NICE, PANTS, PANTS_COLORS, PKGS, SHIRTS, SHOE_COLORS, SHOULDERS, SKINS,
    avatarKey, randomAvatar, type AvatarConfig,
} from '../../engine';
import { nameIsBad } from '../../../shared/filter';
import { NAME_MSG } from '../../../shared/rules';
import { SHOP, premiumIn, type ShopItem } from '../../../shared/shop';
import { DROPS } from '../../../shared/rng/drops';
import { BIOMES } from '../../../shared/rng/biomes';
import { WobuxIcon, fmtWobux, useWobux } from '../common/Wobux';
import { useApp } from '../app';
import { useThumb } from '../common/thumbs';
import { Preview } from '../common/Preview';
import type { IconName } from '../../icons/core';
import { Button, Icon, Note, Seg, Swatches, Tag, cx } from '../kit';
import { SubScreen } from './SubScreen';

type Cat = 'face' | 'hair' | 'hat' | 'extras' | 'shirt' | 'pants' | 'back' | 'pkg' | 'name';
type ItemCat = keyof typeof AVATAR_ITEMS;
const CATS: [Cat, string, IconName][] = [
    ['face', 'Face', 'emote'], ['hair', 'Hair', 'scissors'], ['hat', 'Hats', 'cap'], ['extras', 'Extras', 'sparkle'],
    ['shirt', 'Shirts', 'shirt'], ['pants', 'Pants', 'pants'], ['back', 'Back', 'backpack'], ['pkg', 'Packages', 'body'], ['name', 'Name', 'tag'],
];
const copy = (a: AvatarConfig): AvatarConfig => JSON.parse(JSON.stringify(a)) as AvatarConfig;
const TIER: Record<ShopItem['tier'], string> = { common: 'Shop', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };
/** a Wobble RNG drop's odds, as a roll's chance */
const dropText = (id: string): string => {
    const drop = DROPS.find(item => item.id === id);
    if (!drop) return 'very rare';
    return `1 in ${drop.n.toLocaleString('en-US')} rolls${drop.biome ? ` during ${BIOMES[drop.biome].name}` : ''}`;
};

/** the shop items I own (none for guests) */
function useOwned(): readonly string[] {
    return useStore(accountStore, (s) => s.acct?.owned) ?? [];
}

function Item({ cat, id, base, on, owned, onPick }: { cat: ItemCat; id: string; base: AvatarConfig; on: boolean; owned: readonly string[]; onPick: () => void }) {
    const { engine } = useApp();
    const url = useThumb(`i${cat}:${id}:${avatarKey(base)}`, () => engine.thumbnails.item(cat, id, base, 96));
    const shop = SHOP.get(id), locked = !!shop && !owned.includes(id);
    return (
        <button type="button" className={cx('wk-card item', on && 'is-on', shop && `item--${shop.tier}`)} onClick={onPick} aria-pressed={on} data-item={id}
            title={locked ? (shop.drop ? `${shop.name}: only found in Wobble RNG (${dropText(id)}) · pick it to try it on` : `${shop.name}: ${fmtWobux(shop.price)} Wobux · pick it to try it on`) : undefined}>
            {url ? <img src={url} alt="" draggable={false} /> : <span className="item__ph" />}
            <span className="item__name">{NICE[id] ?? id}</span>
            {shop && (locked
                ? (shop.drop ? <span className="item__price item__price--rng">Wobble RNG</span> : <span className="item__price"><WobuxIcon sparkle={false} />{fmtWobux(shop.price)}</span>)
                : <span className="item__owned">Owned</span>)}
            {shop && shop.tier !== 'common' && <span className="item__tier">{TIER[shop.tier]}</span>}
            {locked && !on && <span className="item__lock" aria-hidden="true"><Icon name="lock" /></span>}
            {on && <span className="item__tick" aria-hidden="true"><Icon name="check" /></span>}
        </button>
    );
}

/** under you while you try on shop items you don't own: buy each one, or see what you're short */
function BuyBar({ A }: { A: AvatarConfig }) {
    const app = useApp();
    const owned = useOwned(), wobux = useWobux();
    const acct = useStore(accountStore, (s) => s.acct);
    const [busy, setBusy] = useState('');
    const [msg, setMsg] = useState('');
    const trying = premiumIn(A).filter((id) => !owned.includes(id)).map((id) => SHOP.get(id)!);
    if (!trying.length) return msg ? <div className="edbuy"><p className="edbuy__ok">{msg}</p></div> : null;
    const buy = async (it: ShopItem) => {
        setBusy(it.id); setMsg('');
        const e = await app.buy(it.id);
        setBusy('');
        if (e) setMsg(e);
        else { setMsg(`${it.name} is yours!`); app.engine.sound.pop(); }
    };
    return (
        <div className="edbuy" aria-live="polite">
            {trying.map((it) => (
                <div key={it.id} className="edbuy__row">
                    <span className="edbuy__name">Trying on <b>{it.name}</b></span>
                    {it.drop
                        ? <span className="edbuy__rng">Only found in Wobble RNG, {dropText(it.id)}</span>
                        : !acct
                        ? <Button size="sm" tone="sun" icon="account" onClick={() => ui.go('account')}>Make an account to buy</Button>
                        : <Button size="sm" tone={wobux >= it.price ? 'leaf' : 'berry'} disabled={!!busy || wobux < it.price} onClick={() => void buy(it)}>
                            {busy === it.id ? 'Buying…' : <><WobuxIcon sparkle={false} className="edbuy__gem" />{wobux >= it.price ? `Buy · ${fmtWobux(it.price)}` : `Need ${fmtWobux(it.price - wobux)} more`}</>}
                        </Button>}
                </div>
            ))}
            {msg && <p className="edbuy__err">{msg}</p>}
            <p className="edbuy__hint">Items you don't buy come off when you leave the Locker.</p>
        </div>
    );
}

function Colors({ label, list, value, onPick }: { label: string; list: readonly string[]; value: string; onPick: (c: string) => void }) {
    return (
        <div className="edcolors">
            <div className="wk-label">{label}</div>
            <Swatches label={label} list={list} value={value} onPick={onPick} />
        </div>
    );
}

function NameTab({ A, setA }: { A: AvatarConfig; setA: (a: AvatarConfig) => void }) {
    const acct = useStore(accountStore, (s) => s.acct);
    const [nameMsg, setNameMsg] = useState('');
    if (!acct) {
        return <Note icon="tag" tone="sun">Guests are <b>{A.name}</b>. Make a free account to pick your own name. <Button size="sm" tone="sun" onClick={() => ui.go('account')}>Make an account</Button></Note>;
    }
    if (acct.lock) {   // an admin set the name: it can't be changed here
        return (
            <div className="edname">
                <div className="wk-label">Display name</div>
                <p><Tag tone="sun">{acct.lock}</Tag></p>
                <p className="wk-muted">{NAME_MSG.locked}</p>
                <div className="wk-label">Username</div>
                <p><Tag tone="sky">@{acct.u}</Tag></p>
            </div>
        );
    }
    return (
        <div className="edname">
            <label className="wk-label" htmlFor="nameIn">Display name</label>
            <input id="nameIn" className={cx('wk-input', nameMsg && 'is-bad')} maxLength={20} defaultValue={A.name} onChange={(e) => {
                const v = e.currentTarget.value.replace(/[<>]/g, '').trim();
                if (!v) { setNameMsg('Type a name'); return; }
                if (nameIsBad(v)) { setNameMsg('That name isn\'t allowed'); return; }
                setNameMsg(''); setA({ ...A, name: v.slice(0, 20) });
            }} />
            <p className={nameMsg ? 'acmsg err' : 'wk-muted'}>{nameMsg || 'Shown above your head and in chat.'}</p>
            <div className="wk-label">Username</div>
            <p><Tag tone="sky">@{acct.u}</Tag></p>
            <p className="wk-muted">Your username is fixed. People find you by it.</p>
        </div>
    );
}

export function AvatarEditor() {
    const app = useApp();
    const saved = useStore(profileStore, (s) => s.avatar);
    const [cat, setCat] = useState<Cat>('hair');
    const [A, setA] = useState(() => copy(saved));
    const draft = useRef(A);
    draft.current = A;
    // someone else changed my look (the server renamed me, I logged in): start from that
    const savedKey = JSON.stringify(saved);
    const last = useRef(savedKey);
    useEffect(() => { if (last.current !== savedKey) { last.current = savedKey; setA(copy(saved)); } }, [savedKey, saved]);
    // leaving the editor wears and saves what's in it
    useEffect(() => () => {
        if (JSON.stringify(draft.current) !== last.current) app.setAvatar(draft.current);
    }, [app]);

    const set = (fn: (a: AvatarConfig) => void) => { const n = copy(A); fn(n); setA(n); };
    const done = () => {
        if (JSON.stringify(A) !== last.current) { last.current = JSON.stringify(A); app.setAvatar(A); }
        ui.closeMenu();
    };
    const random = () => { const r = randomAvatar(A.name); r.name = A.name; r.user = A.user; setA(r); app.engine.sound.pop(); };
    const owned = useOwned();
    const noHat = { ...A, hat: 'none', pkg: 'none' } as AvatarConfig;
    const base = { ...A, pkg: 'none' } as AvatarConfig;
    const grid = (c: ItemCat, list: readonly string[], cur: string, base: AvatarConfig, pick: (a: AvatarConfig, id: string) => void) => (
        <div className="items">{list.map((id) => <Item key={id} cat={c} id={id} base={base} on={id === cur} owned={owned} onPick={() => set((a) => pick(a, id))} />)}</div>
    );
    const foot = (
        <>
            <Button id="edRandom" tone="grape" size="lg" icon="dice" onClick={random}>Randomise</Button>
            <Button id="edDone" tone="sun" size="lg" icon="check" onClick={done}>Done</Button>
        </>
    );
    return (
        <SubScreen tab="avatar" foot={foot}>
            <div className="editor">
                <div className="edstage">
                    <Preview cfg={A} />
                    <div className="edplate wt-pill"><b>{A.name}</b></div>
                    <BuyBar A={A} />
                </div>
                <div className="edside">
                    <div className="cats" role="tablist" aria-label="Avatar parts">
                        {CATS.map(([k, l, i]) => (
                            <button key={k} type="button" role="tab" aria-selected={k === cat} className={cx('wk-tab', k === cat && 'is-on')} onClick={() => setCat(k)}>
                                <Icon name={i} className="cats__i" /><span className="cats__l">{l}</span>
                            </button>
                        ))}
                    </div>
                    <div className="edbody wk-panel" role="tabpanel">
                        {cat === 'face' && <>
                            <Colors label="Skin tone" list={SKINS} value={A.skin} onPick={(c) => set((a) => { a.skin = c; })} />
                            {grid('face', FACES, A.face, noHat, (a, id) => { a.face = id as AvatarConfig['face']; })}
                        </>}
                        {cat === 'extras' && <>
                            <div className="wk-label edhead">Glasses &amp; masks</div>
                            {grid('faceAcc', FACEACCS, A.faceAcc, noHat, (a, id) => { a.faceAcc = id as AvatarConfig['faceAcc']; })}
                            <div className="wk-label edhead">Neck</div>
                            {grid('neck', NECKS, A.neck, noHat, (a, id) => { a.neck = id as AvatarConfig['neck']; })}
                            <div className="wk-label edhead">Shoulder pets</div>
                            {grid('shoulder', SHOULDERS, A.shoulder, noHat, (a, id) => { a.shoulder = id as AvatarConfig['shoulder']; })}
                            <Colors label="Colour (goggles, scarf, phones, collar)" list={COLORS} value={A.accColor} onPick={(c) => set((a) => { a.accColor = c; })} />
                        </>}
                        {cat === 'hair' && <>{grid('hair', HAIRS, A.hair, noHat, (a, id) => { a.hair = id as AvatarConfig['hair']; })}<Colors label="Hair colour" list={HAIR_COLORS} value={A.hairColor} onPick={(c) => set((a) => { a.hairColor = c; })} /></>}
                        {cat === 'hat' && <>{grid('hat', HATS, A.hat, base, (a, id) => { a.hat = id as AvatarConfig['hat']; })}<Colors label="Hat colour" list={COLORS} value={A.hatColor} onPick={(c) => set((a) => { a.hatColor = c; })} /></>}
                        {cat === 'shirt' && <>
                            {grid('shirt', SHIRTS, A.shirt.style, base, (a, id) => { a.shirt.style = id as AvatarConfig['shirt']['style']; })}
                            <Colors label="Main colour" list={COLORS} value={A.shirt.color} onPick={(c) => set((a) => { a.shirt.color = c; })} />
                            <Colors label="Detail colour" list={COLORS} value={A.shirt.color2} onPick={(c) => set((a) => { a.shirt.color2 = c; })} />
                            <div className="edcolors">
                                <div className="wk-label">Sleeves</div>
                                <Seg label="Sleeves" value={A.shirt.sleeves} onChange={(v) => set((a) => { a.shirt.sleeves = v; })} options={[{ value: 'short', label: 'Short' }, { value: 'long', label: 'Long' }]} />
                            </div>
                        </>}
                        {cat === 'pants' && <>
                            {grid('pants', PANTS, A.pants.style, base, (a, id) => { a.pants.style = id as AvatarConfig['pants']['style']; })}
                            <Colors label="Pants colour" list={PANTS_COLORS} value={A.pants.color} onPick={(c) => set((a) => { a.pants.color = c; })} />
                            <Colors label="Shoes" list={SHOE_COLORS} value={A.shoes} onPick={(c) => set((a) => { a.shoes = c; })} />
                        </>}
                        {cat === 'back' && <>{grid('back', BACKS, A.back, base, (a, id) => { a.back = id as AvatarConfig['back']; })}<Colors label="Colour" list={COLORS} value={A.backColor} onPick={(c) => set((a) => { a.backColor = c; })} /></>}
                        {cat === 'pkg' && <>
                            <p className="wk-muted edhead">A package is a whole new body. Your back item and shoulder pet still show; hats, hair and face items wait underneath until you take it off.</p>
                            {grid('pkg', PKGS, A.pkg, base, (a, id) => { a.pkg = id; })}
                        </>}
                        {cat === 'name' && <NameTab A={A} setA={setA} />}
                    </div>
                </div>
            </div>
        </SubScreen>
    );
}
