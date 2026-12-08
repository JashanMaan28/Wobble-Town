// Teams the balance tests play with: the reference team per world (what a player is expected to own by
// then), the starter team, and one team per archetype from the plan (section 5).

/** unit levels a player is expected to have in each world */
export const EXPECTED_LEVEL = [8, 20, 35] as const;
export const EXPECTED_STARS = 2;

/** what a player is expected to own in each world: all Rares, then a couple of Epics */
export const REFERENCE: readonly (readonly string[])[] = [
    ['kenji', 'aya', 'bo', 'mina', 'taro'],
    ['kenji', 'aya', 'bo', 'taro', 'sora', 'gorou'],
    ['kenji', 'aya', 'bo', 'hana', 'sora', 'rei'],
];

export const STARTER: readonly string[] = ['kenji', 'aya', 'bo'];

export const ARCHETYPES: Readonly<Record<string, readonly string[]>> = {
    shatter: ['mina', 'taro', 'kenji', 'zero', 'daichi', 'aya'],
    storm: ['kaede', 'gorou', 'yuki', 'kenji', 'aya', 'bo'],
    blaze: ['hana', 'akari', 'yuki', 'aya', 'sora', 'bo'],
    steel: ['ryuu', 'taro', 'rei', 'kenji', 'daichi', 'sora'],
};
