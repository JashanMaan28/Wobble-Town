// One lobby option drawn from a game's OptionDef: big pick cards when the choices have icons, pictures or colours,
// chips when they don't, a switch for on/off, a slider for a number. A choice sold in the Wobux shop (Choice.item)
// is locked with its price until bought; picking it offers to buy it, right here.

import { useId, useState } from 'react';
import { useStore } from 'zustand';
import type { Json } from '../../../shared/protocol';
import { SHOP } from '../../../shared/shop';
import type { Choice, OptionDef } from '../../games/types';
import { theApp } from '../app';
import { accountStore } from '../../state/account';
import { Button, ChoiceIcon, Chips, Icon, PickCards, Slider, Switch } from '../kit';

const fmt = (n: number) => n.toLocaleString('en-US');

export function OptionField({ o, value, onChange, readOnly }: { o: OptionDef; value: Json | undefined; onChange: (v: Json) => void; readOnly?: boolean }) {
    const v = value ?? o.default;
    const id = useId();
    const acct = useStore(accountStore, (s) => s.acct);
    const [buying, setBuying] = useState<Choice | null>(null);
    const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
    const owns = (c: Choice) => !c.item || (acct?.owned ?? []).includes(c.item);
    const pick = (x: Json) => {
        const c = o.choices?.find((cc) => cc.value === x);
        if (c && !owns(c)) { setBuying(c); setErr(null); return; }
        setBuying(null); onChange(x);
    };
    const buy = async (c: Choice) => {
        setBusy(true); setErr(null);
        const e = await theApp().buy(c.item!);
        setBusy(false);
        if (e) { setErr(e); return; }
        setBuying(null); onChange(c.value);
    };
    let input;
    if (o.type === 'toggle') {
        input = <Switch on={v === true} labelledBy={id} disabled={readOnly} onChange={(b) => onChange(b)} />;
    } else if (o.type === 'range') {
        const n = typeof v === 'number' ? v : Number(o.default);
        input = <Slider labelledBy={id} min={o.min ?? 0} max={o.max ?? 10} step={o.step ?? 1} value={n} disabled={readOnly} onChange={(x) => onChange(x)} />;
    } else {
        const choices = o.choices ?? [];
        const cur = v as string | number | boolean;
        input = choices.some((c) => c.icon)
            ? <PickCards labelledBy={id} value={cur} disabled={readOnly} onChange={pick}
                options={choices.map((c) => {
                    const item = c.item ? SHOP.get(c.item) : undefined, locked = !!item && !owns(c);
                    return {
                        value: c.value, label: c.label, title: c.hint, icon: <ChoiceIcon icon={c.icon} fallback={<Icon name="star" />} />, locked,
                        badge: !item ? undefined : locked ? <><Icon name="lock" />{fmt(item.price)}</> : 'Premium',
                    };
                })} />
            : <Chips labelledBy={id} value={cur} disabled={readOnly} onChange={pick} options={choices.map((c) => ({ value: c.value, label: c.label, title: c.hint }))} />;
    }
    const hint = o.type === 'select' ? o.choices?.find((c) => c.value === v)?.hint ?? o.hint : o.hint;
    const inline = o.type === 'toggle';
    return (
        <div className={'setrow opt' + (inline ? ' opt--inline' : '')} data-opt={o.key}>
            <div className="opt__text"><span id={id} className="opt__name">{o.label}</span>{hint && <small>{hint}</small>}</div>
            <div className="opt__ctl">{buying && <BuyBar c={buying} busy={busy} err={err} wobux={acct ? acct.wobux ?? 0 : null} onBuy={() => void buy(buying)} onCancel={() => setBuying(null)} />}{input}</div>
        </div>
    );
}

/** the options to draw now (OptionDef.when decides) */
export const visibleOptions = (opts: OptionDef[], values: Record<string, Json>): OptionDef[] => opts.filter((o) => !o.when || o.when(values));

/** under the picker: buy the locked choice just picked, for its price in Wobux */
function BuyBar({ c, busy, err, wobux, onBuy, onCancel }: { c: Choice; busy: boolean; err: string | null; wobux: number | null; onBuy: () => void; onCancel: () => void }) {
    const item = SHOP.get(c.item!)!;
    const can = wobux !== null && wobux >= item.price;
    const sub = wobux === null ? 'Make a free account from the menu to buy premium skins'
        : can ? `Yours for good, in every match · you have ${fmt(wobux)} Wobux` : `You have ${fmt(wobux)} Wobux · ${fmt(item.price - wobux)} more to go`;
    return (
        <div className="wt-buybar" role="group" aria-label={`Buy ${item.name}`}>
            <div className="wt-buybar__txt"><b>{item.name} · {item.tier[0]!.toUpperCase() + item.tier.slice(1)}</b><small>{sub}</small></div>
            <Button size="sm" tone={can ? 'grape' : 'paper'} icon="coins" disabled={!can || busy} onClick={onBuy}>{busy ? 'Buying…' : `${fmt(item.price)} Wobux`}</Button>
            <Button size="sm" tone="white" disabled={busy} onClick={onCancel}>Not now</Button>
            {err && <span className="wt-buybar__err">{err}</span>}
        </div>
    );
}
