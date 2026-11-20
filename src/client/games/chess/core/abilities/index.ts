import { Ability } from './ability';
import { ArrowVolley } from './arrowVolley';
import { FireBreath } from './fireBreath';
import { Mend } from './mend';
import { Reassemble } from './reassemble';
import { ShadowZone } from './shadowZone';
import { SoulTithe } from './soulTithe';
import { StoneSkin } from './stoneSkin';

// The built-in abilities, registered once on first import (the C# static registry).
for (const a of [new ShadowZone(), new ArrowVolley(), new Mend(), new StoneSkin(), new SoulTithe(), new Reassemble(), new FireBreath()])
    Ability.register(a);

export { Ability, ArrowVolley, FireBreath, Mend, Reassemble, ShadowZone, SoulTithe, StoneSkin };
