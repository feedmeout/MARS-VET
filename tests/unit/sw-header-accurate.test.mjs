/**
 * sw.js described an offline analytics queue it neither writes nor
 * preserves.
 *
 * The file header listed "Queues analytics for sync when back online" and
 * "Shows offline indicator" among the things the worker provides. The fix removed
 * QUEUE_ANALYTICS and queueData(), and the indicator has always been
 * js/offline-manager.js. Deeper in, the note inside processOfflineQueue
 * said a device that ran an older build "still holds" malformed entries in
 * the 'marsvet-offline-queue' cache and that the drop-guard exists for them —
 * but the activate handler deletes EVERY cache whose name is not CACHE_NAME,
 * OFFLINE_QUEUE_NAME included, on every activation, and bump-version.mjs
 * changes CACHE_NAME on every deploy. Nothing from an older build survives to
 * reach that guard; the only thing that cache can ever hold is the empty
 * cache caches.open() re-creates.
 *
 * OBSERVED by lifting the activate handler and giving caches.keys() both
 * names: caches.delete('marsvet-offline-queue') is called.
 *
 * FIXED: the header says what the worker does (precache, network-first with a
 * timeout) and what it does not (queue analytics, draw the indicator); the
 * two cache comments say the cache is deleted on activation and that the guard
 * covers a re-created empty cache. The code is unchanged: the sync handler,
 * processOfflineQueue and getCacheStatus stay as the documented diagnostic
 * surface, per the convention to correct a comment rather than delete a block.
 *
 * Fails against the unmodified tree: 2 of 3.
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
const SW = readFileSync(resolve(repo, 'ar-app/sw.js'), 'utf8');

test('the premise — activation deletes the legacy queue cache', async () => {
    const start = SW.indexOf("self.addEventListener('activate'");
    assert.notEqual(start, -1);
    const end = SW.indexOf('\n});', start);
    const body = SW.slice(start, end + 4);
    const deleted = [];
    let handler = null;
    const self = {
        addEventListener: (_ev, fn) => { handler = fn; },
        clients: { claim: async () => {} },
    };
    const caches = {
        keys: async () => ['marsvet-test', 'marsvet-offline-queue', 'marsvet-old'],
        delete: async (n) => { deleted.push(n); return true; },
    };
    // eslint-disable-next-line no-new-func
    new Function('self', 'caches', 'CACHE_NAME', body)(self, caches, 'marsvet-test');
    let waited = null;
    handler({ waitUntil: (p) => { waited = p; } });
    await waited;
    assert.deepEqual(deleted.sort(), ['marsvet-offline-queue', 'marsvet-old']);
});

test('the file header no longer claims a queue or an indicator', () => {
    const header = SW.slice(0, SW.indexOf('*/') + 2);
    assert.ok(!/- Queues analytics/.test(header), 'nothing queues analytics here');
    assert.ok(!/- Shows offline indicator/.test(header), 'the indicator is offline-manager.js');
    assert.match(header, /Caches essential app files/, 'the true claim stays');
    assert.match(header, /does NOT queue analytics/i, 'and the non-claim is stated');
});

test('the drop-guard comment no longer claims older-build entries survive', () => {
    const at = SW.indexOf('async function processOfflineQueue');
    assert.notEqual(at, -1);
    const body = SW.slice(at, SW.indexOf("self.addEventListener('message'", at));
    assert.ok(!/older build still holds them/.test(body),
        'the activate handler deletes the cache before any such entry is read');
    assert.match(body, /activate handler/, 'the comment must name the mechanism that empties it');
    assert.match(body, /typeof data\.url !== 'string'/, 'the guard itself is kept');
});
