// The accounts that are admin as soon as they log in: the ADMIN_USERS variable (world.ts hello).
//
// Usernames are only letters, numbers and _ (shared/api.ts USER_RE), so anything else splits names: commas, spaces,
// new lines, and whatever a copy and paste brings along (quote marks, an @ in front, invisible characters). A setting
// pasted as "wobbler, @Someone" still means the accounts wobbler and someone.

/** the server's owners: admin as soon as they log in, like ADMIN_USERS, but only once their username has been approved
 *  (world.ts hello), so nobody can take one of these names before its owner signs up and walk in as admin */
export const BUILT_IN_ADMINS: ReadonlySet<string> = new Set(['wobblebloxowner', 'the_goat_jashan']);

/** ADMIN_USERS as a set of lower-case usernames */
export function parseAdminUsers(raw: string | undefined): ReadonlySet<string> {
    return new Set((raw ?? '').toLowerCase().split(/[^a-z0-9_]+/).filter((u) => u.length >= 3 && u.length <= 16));
}

let lastRaw: string | undefined, lastSet: ReadonlySet<string> = new Set();
let told = false;

/** the admin accounts this Worker is set up with (parsed once per value), said in the logs once per start */
export function adminUsers(env: Env): ReadonlySet<string> {
    if (env.ADMIN_USERS !== lastRaw || !told) {
        lastRaw = env.ADMIN_USERS;
        lastSet = parseAdminUsers(lastRaw);
        told = true;
        // so the Worker's logs show what the server reads, if an admin account isn't let in
        console.log(lastSet.size ? `ADMIN_USERS: ${[...lastSet].join(', ')}` : 'ADMIN_USERS is not set: admins log in with the password');
    }
    return lastSet;
}
