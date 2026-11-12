// The names the TV's CPU players go by (the old TV's list), and a fair shuffle.

export const TV_NAMES = ['Ace Wobbles', 'Captain Loop', 'Mango Muffin', 'Pixel Panda', 'Sky Noodle', 'Frosty Fern', 'Toasty', 'Luna', 'Zoomy', 'Nova'];

export function shuffled<T>(a: readonly T[]): T[] {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [b[i], b[j]] = [b[j]!, b[i]!]; }
    return b;
}
