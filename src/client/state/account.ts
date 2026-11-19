// The logged-in account, for the UI. The net layer writes it (see bindNetToStores in session.ts).

import { createStore } from 'zustand/vanilla';
import type { AccountView } from '../../shared/api';

export interface AccountState {
    /** the account, or null while playing as a guest */
    acct: AccountView | null;
    guest: boolean;
}

export const accountStore = createStore<AccountState>(() => ({ acct: null, guest: true }));

export function setAccount(acct: AccountView | null): void {
    accountStore.setState({ acct, guest: !acct });
}
