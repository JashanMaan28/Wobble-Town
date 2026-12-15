// The account's server, for the parts of the game that must ask it something (Wobble Gum's premium eggs). app.ts
// binds it; until then (and for guests) every call fails with a plain answer.

import type { Api, ApiName, ApiResult } from '../../shared/api';

export interface ServerBacking {
    /** an API call with my token added */
    call<K extends ApiName>(name: K, body: Omit<Api[K]['req'], 'tok'>): Promise<ApiResult<Api[K]['res']>>;
    signedIn(): boolean;
    /** upload saved progress that's still waiting */
    flush(): Promise<void>;
    /** read my account again (Wobux changed) */
    refresh(): Promise<void>;
}

let backing: ServerBacking | null = null;
export const bindServer = (b: ServerBacking): void => { backing = b; };

export const signedIn = (): boolean => !!backing?.signedIn();

export async function serverCall<K extends ApiName>(name: K, body: Omit<Api[K]['req'], 'tok'>): Promise<ApiResult<Api[K]['res']>> {
    if (!backing?.signedIn()) return { ok: false, e: 'Make a free account from the menu first' };
    try { return await backing.call(name, body); } catch { return { ok: false, e: 'Couldn\'t reach the server · try again' }; }
}
export const flushSave = async (): Promise<void> => { try { await backing?.flush(); } catch { /* it tries again later */ } };
export const refreshAccount = async (): Promise<void> => { try { await backing?.refresh(); } catch { /* fine */ } };
