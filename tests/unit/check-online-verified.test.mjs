/**
 * OfflineManager.checkOnline() agrees with the probe-verified state.
 *
 * On the machines _confirmOffline() exists for (navigator.onLine falsely false,
 * probe verified the network works) the module decides the device is online
 * (isOnline = true, banner cleared, queue drained). checkOnline() is exposed on
 * window.OfflineManager as the public answer to the question, so it returns the
 * verified `isOnline`, not `this.isOnline && navigator.onLine`. Its comment says
 * so and records that it has no caller. getCacheStatus(), the other uncalled
 * public method, is kept and labelled as the console diagnostic it is: it is the
 * only sender of the worker's GET_CACHE_STATUS message.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const OM = readFileSync(resolve(repo, 'ar-app/js/offline-manager.js'), 'utf8');

function checkOnlineWith({ isOnline, onLine }) {
    const at = OM.indexOf('checkOnline() {');
    assert.notEqual(at, -1, 'checkOnline must still exist');
    const body = OM.slice(at, OM.indexOf('\n    }', at) + 6);
    // eslint-disable-next-line no-new-func
    const holder = new Function('navigator', `return ({ ${body} });`)({ onLine });
    holder.isOnline = isOnline;
    return holder.checkOnline();
}

test('a verified online state is reported as online even when the flag lies', () => {
    assert.equal(checkOnlineWith({ isOnline: true, onLine: false }), true,
        'the probe proved the network; the raw flag must not veto it');
});

test('a verified offline state is still reported as offline', () => {
    assert.equal(checkOnlineWith({ isOnline: false, onLine: true }), false);
    assert.equal(checkOnlineWith({ isOnline: false, onLine: false }), false);
    assert.equal(checkOnlineWith({ isOnline: true, onLine: true }), true);
});
