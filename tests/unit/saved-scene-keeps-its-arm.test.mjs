/**
 * A scene opened again keeps the study arm of its team.
 *
 * On every return from the AR view, and on a reload, the app opens the saved
 * scene before DOMContentLoaded, and ConditionSystem read the stored arm only
 * at that event. The scene opened without an arm: a team with shared
 * information saw the role-divided page, and the session was recorded as
 * not_assigned, which the database refuses for a session that has an arm.
 *
 * Fails against the unmodified tree: 2 of 2. Passes with the fix: 2 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { appSource, loadMethod, repoSource } from './source.mjs';

const noop = () => {};

// The app opened on a phone that keeps `arm`, up to the point where the saved
// scene opens. No DOMContentLoaded has fired. Returns the arm in memory there.
async function armWhenTheSceneOpens(arm) {
    const store = new Map([['marsvet-condition', JSON.stringify({ condition: arm, teamId: 'T001' })]]);
    const localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
    const document = { addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
    const window = { localStorage, addEventListener: noop, dispatchEvent: noop, setTimeout: noop };
    vm.runInContext(repoSource('ar-app/js/condition-system.js'),
        vm.createContext({ window, localStorage, document, console: { log: noop, warn: noop, error: noop }, CustomEvent: class {} }));
    let seen;
    const opened = new Promise((resolve) => {
        const app = new Proxy({
            _isPaperStudent: () => false,
            _resolveConditionAuthoritative: async () => {},
            maybeResumeARScene() { seen = window.ConditionSystem.getCondition(); resolve(); }
        }, { get: (o, k) => (k in o ? o[k] : noop) });
        loadMethod(appSource(), 'init', { window, localStorage, document, console: { log: noop, warn: noop, error: noop },
            MV_BOOT_STALE_LOCAL_TIMER: false, updateLanguageToggleUI: noop, setTimeout: noop, setInterval: noop }).call(app);
    });
    await opened;
    return seen;
}

test('a team with shared information keeps its arm when its scene opens again', async () => {
    assert.equal(await armWhenTheSceneOpens('AR_SYMMETRIC'), 'AR_SYMMETRIC');
});

test('so does a team with role-divided information', async () => {
    assert.equal(await armWhenTheSceneOpens('AR_ASYMMETRIC'), 'AR_ASYMMETRIC');
});
