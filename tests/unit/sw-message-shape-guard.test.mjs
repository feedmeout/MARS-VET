/**
 * The service worker's message handler guards event.data.
 *
 * `self.addEventListener('message', ...)` is the worker's public surface: any same-origin client can postMessage anything (null, a
 * string, a number). The handler returns before reading `type` unless event.data is an object, and GET_CACHE_STATUS replies only when a
 * port was sent. Without the guard, a malformed message throws a TypeError inside the worker (observed by lifting the handler and
 * calling it with `{ data: null }`: "Cannot read properties of null (reading 'type')"). The app's own two senders (offline-manager.js:
 * SKIP_WAITING and GET_CACHE_STATUS) always send an object, so the two real messages behave as they always did; that is pinned below,
 * alongside the sw-update-prompt pin that asserts the literal SKIP_WAITING branch.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SW = read('ar-app/sw.js');

/** The real handler, registered against a fake `self`. */
function handler() {
    const start = SW.indexOf("self.addEventListener('message'");
    assert.notEqual(start, -1, 'the message handler must exist');
    const end = SW.indexOf('\n});', start);
    assert.notEqual(end, -1);
    const body = SW.slice(start, end + 4);
    const state = { skipWaiting: 0, fn: null };
    const self = {
        addEventListener: (_ev, fn) => { state.fn = fn; },
        skipWaiting: () => { state.skipWaiting++; },
    };
    const getCacheStatus = async () => ({ cached: 3, queuedForSync: 0, cacheVersion: 'test' });
    // eslint-disable-next-line no-new-func
    new Function('self', 'getCacheStatus', body)(self, getCacheStatus);
    assert.equal(typeof state.fn, 'function', 'the handler must have registered');
    return { state, fire: (event) => state.fn(event) };
}

test('a null message does not throw inside the worker', () => {
    const { fire } = handler();
    assert.doesNotThrow(() => fire({ data: null, ports: [] }));
});

test('a string message does not throw either', () => {
    const { fire } = handler();
    assert.doesNotThrow(() => fire({ data: 'hello', ports: [] }));
    assert.doesNotThrow(() => fire({ data: 42, ports: [] }));
});

test('SKIP_WAITING still promotes the worker', () => {
    const { state, fire } = handler();
    fire({ data: { type: 'SKIP_WAITING' }, ports: [] });
    assert.equal(state.skipWaiting, 1);
});

test('GET_CACHE_STATUS still answers on the port it was sent', async () => {
    const { fire } = handler();
    const replies = [];
    fire({ data: { type: 'GET_CACHE_STATUS' }, ports: [{ postMessage: (m) => replies.push(m) }] });
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(replies, [{ cached: 3, queuedForSync: 0, cacheVersion: 'test' }]);
});

test('GET_CACHE_STATUS with no reply port is ignored, not thrown on', async () => {
    const { fire } = handler();
    let unhandled = null;
    const trap = (e) => { unhandled = e; };
    process.on('unhandledRejection', trap);
    try {
        assert.doesNotThrow(() => fire({ data: { type: 'GET_CACHE_STATUS' }, ports: [] }));
        await new Promise((r) => setTimeout(r, 5));
    } finally {
        process.off('unhandledRejection', trap);
    }
    assert.equal(unhandled, null, 'no rejection escaped the reply path');
});
