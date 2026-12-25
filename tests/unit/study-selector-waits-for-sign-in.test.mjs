/**
 * The study selector of the research export waits for the sign-in.
 *
 * The live dashboard links to the analytics page with #research-export, which
 * opens the panel as the page arrives. The account was still being restored
 * then, so mayRead() found no user and answered no: the owner's Study selector
 * offered All dates alone, the export could not be cut to a study, and the
 * list of learners seen in two studies was left out without a word.
 *
 * BEHAVIOURAL: the real analytics/study-windows.js runs in a vm realm.
 *
 * Fails against the unmodified tree: 1 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../../ar-app/analytics/study-windows.js', import.meta.url), 'utf8');
const owner = { getIdTokenResult: async () => ({ claims: { admin: true } }) };
const teacher = { getIdTokenResult: async () => ({ claims: {} }) };

/** The module beside an auth service whose account arrives `later` (null: signed out). */
function windows({ now = null, later }) {
    let listeners = 0;
    const auth = {
        currentUser: now,
        onAuthStateChanged(cb) {
            listeners++;
            setTimeout(() => { auth.currentUser = later; cb(later); }, 5);
            return () => { listeners--; };
        },
    };
    const ctx = { console, setTimeout, firebase: { apps: [{}], auth: () => auth } };
    ctx.window = ctx;
    vm.runInContext(SRC, vm.createContext(ctx));
    return { SW: ctx.MARSVET_StudyWindows, listening: () => listeners };
}

test('the owner may read the studies while the page is still restoring the sign-in', async () => {
    const { SW, listening } = windows({ later: owner });
    assert.equal(await SW.mayRead(), true);
    assert.equal(listening(), 0, 'and the page stops listening once it knows');
});

test('another teacher, and no one signed in, may not', async () => {
    assert.equal(await windows({ later: teacher }).SW.mayRead(), false);
    assert.equal(await windows({ later: null }).SW.mayRead(), false);
});

test('an account already there is asked at once', async () => {
    const { SW, listening } = windows({ now: owner, later: null });
    assert.equal(await SW.mayRead(), true);
    assert.equal(listening(), 0);
});
