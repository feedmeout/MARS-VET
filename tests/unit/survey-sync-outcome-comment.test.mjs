/**
 * _syncToCloud's contract comment charged a try the code does not.
 *
 * The tri-state comment added in r43 said 'failed' covers "rejected … or
 * never started. Both failures count a try." Two of the three 'failed'
 * paths do increment _tries — the catch around a write that could not be
 * started, and the rejection handler — but the first branch, taken when
 * there is no Firebase app at all, returns 'failed' without touching the
 * stored response. Observed by booting the real component in a realm with
 * no `firebase` global and a stored {id:'A', _synced:false, _tries:0}:
 * _syncToCloud resolved 'failed' and _tries stayed 0.
 *
 * The behaviour is right and unchanged: with no app nothing was attempted,
 * _flushPass() returns 0 before its loop in that state, and charging a try
 * there would burn PMS_MAX_SYNC_TRIES on a page that never had a chance.
 * Fixed by making the comment say which 'failed' outcomes count a try and
 * which does not. NOT changed: any code in _syncToCloud or _flushPass.
 *
 * Fails against the unmodified tree: case 3 (1 of 3). Cases 1 and 2 pin
 * the bookkeeping the comment now describes and pass either way.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const PMS = readFileSync(resolve(repo, 'ar-app/components/paper-micro-survey.js'), 'utf8');
const KEY = 'marsvet-paper-micro-surveys';

/** The real component booted over a minimal realm; `firebase` optional. */
function boot({ firebase } = {}) {
    const store = {};
    const ctx = {
        console: { log() {}, warn() {} },
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; },
        },
        sessionStorage: { getItem: () => null },
        document: {
            documentElement: { lang: 'en' },
            getElementById: () => null,
            createElement: () => ({ style: {} }),
            body: { appendChild() {} },
            head: { appendChild() {} },
            addEventListener() {},
        },
        setTimeout, clearTimeout, module: undefined,
    };
    if (firebase) ctx.firebase = firebase;
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    vm.createContext(ctx);
    vm.runInContext(PMS, ctx);
    // Seeded after boot so nothing at load time touches the entry.
    store[KEY] = JSON.stringify([{ id: 'A', stationId: 's1', _synced: false, _tries: 0 }]);
    return { pms: ctx.window.PaperMicroSurvey, tries: () => JSON.parse(store[KEY])[0]._tries };
}

test('case 1: no Firebase app — "failed", and no try is charged', async () => {
    const { pms, tries } = boot();
    assert.equal(await pms._syncToCloud({ id: 'A' }), 'failed');
    assert.equal(tries(), 0, 'nothing was attempted, so nothing is counted');
    assert.equal(await pms.flushUnsynced(), 0, 'and the flush pass stops before its loop');
});

test('case 2: a write that could not be started — "failed", and a try IS charged', async () => {
    const { pms, tries } = boot({
        firebase: { apps: [{}], firestore() { throw new Error('SDK not initialised'); } },
    });
    assert.equal(await pms._syncToCloud({ id: 'A' }), 'failed');
    assert.equal(tries(), 1);
});

test('case 3: the contract comment matches that bookkeeping', () => {
    const at = PMS.indexOf('\n    _syncToCloud(response) {');
    assert.notEqual(at, -1, '_syncToCloud is gone — re-anchor');
    const head = PMS.slice(PMS.lastIndexOf('/**', at), at);
    assert.doesNotMatch(head, /Both failures count a try/,
        'the no-app branch returns "failed" without counting a try');
    assert.match(head, /the no-Firebase-app case[\s\S]*does not/);
    assert.match(head, /A rejection or a[\s\S]*failed start counts a try/);
});
