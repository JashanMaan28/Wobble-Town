// The admin panel's state: an admin account (ADMIN_USERS) is made admin straight after the welcome, usually before
// the lazily loaded UI binds its listeners, so bindAdmin picks up what the connection kept (NetClient.autoAdmin).

import { describe, expect, it, vi } from 'vitest';
import type { AdminMsg, NetClient } from '../../net/types';
import { adminStore, bindAdmin } from './admin';
import { powersStore } from '../../state/powers';

const fakeNet = (status: NetClient['status'], autoAdmin: AdminMsg | null) => {
    const adminAct = vi.fn();
    const net = { status, autoAdmin, on: () => () => {}, adminAct, adminLogin: vi.fn() } as unknown as NetClient;
    return { net, adminAct };
};

describe('bindAdmin', () => {
    it('is admin at once when the server said so before the panel was listening', () => {
        adminStore.setState({ on: false });
        powersStore.setState({ on: false });
        const { net, adminAct } = fakeNet('on', { ok: true, auto: true });
        const off = bindAdmin(net);
        expect(adminStore.getState().on).toBe(true);
        expect(powersStore.getState().on).toBe(true);
        expect(adminAct).toHaveBeenCalledWith('names');
        off();
    });

    it('stays logged out with nothing kept, or when offline', () => {
        for (const [st, kept] of [['on', null], ['retry', { ok: true, auto: true }]] as const) {
            adminStore.setState({ on: false });
            const off = bindAdmin(fakeNet(st, kept).net);
            expect(adminStore.getState().on).toBe(false);
            off();
        }
    });
});
