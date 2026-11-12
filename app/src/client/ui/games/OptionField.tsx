// One lobby option drawn from a game's OptionDef: big pick cards when the choices have icons, pictures or colours,
// chips when they don't, a switch for on/off, a slider for a number.

import { useId } from 'react';
import type { Json } from '../../../shared/protocol';
import type { OptionDef } from '../../games/types';
import { ChoiceIcon, Chips, Icon, PickCards, Slider, Switch } from '../kit';

export function OptionField({ o, value, onChange, readOnly }: { o: OptionDef; value: Json | undefined; onChange: (v: Json) => void; readOnly?: boolean }) {
    const v = value ?? o.default;
    const id = useId();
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
            ? <PickCards labelledBy={id} value={cur} disabled={readOnly} onChange={(x) => onChange(x)}
                options={choices.map((c) => ({ value: c.value, label: c.label, title: c.hint, icon: <ChoiceIcon icon={c.icon} fallback={<Icon name="star" />} /> }))} />
            : <Chips labelledBy={id} value={cur} disabled={readOnly} onChange={(x) => onChange(x)} options={choices.map((c) => ({ value: c.value, label: c.label, title: c.hint }))} />;
    }
    const hint = o.type === 'select' ? o.choices?.find((c) => c.value === v)?.hint ?? o.hint : o.hint;
    const inline = o.type === 'toggle';
    return (
        <div className={'setrow opt' + (inline ? ' opt--inline' : '')} data-opt={o.key}>
            <div className="opt__text"><span id={id} className="opt__name">{o.label}</span>{hint && <small>{hint}</small>}</div>
            <div className="opt__ctl">{input}</div>
        </div>
    );
}

/** the options to draw now (OptionDef.when decides) */
export const visibleOptions = (opts: OptionDef[], values: Record<string, Json>): OptionDef[] => opts.filter((o) => !o.when || o.when(values));
