// The community rules people agree to when they make an account, and what we say to them about username
// review (src/server/names.ts). The sign-up form and the server both use this, so the wording matches.

export const RULES_INTRO =
    'We\'re sorry to be adding this step. Lately some people have been picking usernames that are hurtful or ' +
    'inappropriate, and Wobble Town is meant to be a friendly place for everyone, including younger players. ' +
    'So for now, a real person checks every new username before others can see it. Thank you for understanding.';

export const RULES: string[] = [
    'Pick a username and display name that are kind and fine for all ages: no swearing, rude or sexual words, slurs, hate, bullying, or names about drugs or violence, even with spelling tricks or numbers.',
    'Don\'t pretend to be someone else, like an admin or another player.',
    'Don\'t share your real name, address, school, phone number or passwords.',
    'Be kind in chat, in matches and in the Community Center.',
];

export const RULES_WARNING =
    'Your username waits for an admin before others can see it, and you\'ll show up as a Wobbler until then. ' +
    'If a username breaks these rules, the account will be removed, and the player may be banned from playing ' +
    'online. We really don\'t want to do that, so please choose with care.';

export const RULES_AGREE = 'I\'ve read the community rules and agree to follow them';

export const NAME_MSG = {
    /** right after signing up, and each time you join while you're waiting */
    waiting: 'Thanks for joining! A real person checks every new username before others can see it, so for now you\'ll show up as a Wobbler. It\'s usually quick, and we\'re sorry for the wait.',
    /** the reason shown when an admin rejects your username while you're online */
    rejected: 'We\'re really sorry, but your username didn\'t follow our community rules, so it wasn\'t approved. You\'re welcome to make a new account with a different username',
    /** logging in to a rejected account */
    rejectedLogin: 'We\'re sorry, but this username wasn\'t approved because it didn\'t follow our community rules. Please make a new account with a different username.',
    approved: (u: string): string => `Thanks so much for waiting! Your username was approved, so everyone now sees you as ${u}`,
    noSuggest: 'Your username is still waiting for a quick check · you can send ideas as soon as it\'s approved',
    changed: (u: string): string => `An admin changed your username to ${u}, because the old one didn't follow our community rules. Please log in as ${u} from now on. Your progress, Wobux and items came with you`,
    locked: 'An admin set your name, so it can\'t be changed here. Sorry about that',
    noFriends: 'Friend requests open up once your username is approved · sorry for the wait',
    mustAgree: 'Please read the community rules and tick the box to agree before making an account',
};
