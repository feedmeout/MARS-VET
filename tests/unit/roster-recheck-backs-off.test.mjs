/**
 * The student app's roster retry ladder re-armed a refused listener every
 * 8 s, forever.
 *
 * A refused listen still bills the rules' document reads (verifiedPerson's
 * students/{uid} lookup, isTeacher's teachers/{uid}). Since firestore.rules
 * requires a proved e-mail for a roster match, a new e-mail/password student
 * who has not opened the verification link is refused on every try: at a
 * flat 8 s that is ~15 reads a minute each, so one class of them could spend
 * the free plan's 50k daily reads in a single lesson and lock every class
 * out until the quota reset.
 *
 * Fixed: the ladder doubles from 8 s to a 2-minute cap and never gives up
 * (the teacher may still assign the student mid-lesson). A server-confirmed
 * snapshot resets it, a cache-served one does not (with persistence, a
 * refused listen can fire from cache first). Returning to the tab retries at
 * once, with a fresh token, so confirming the e-mail is not followed by a
 * two-minute wait. The ladder's methods are lifted from source and driven
 * with a fake clock.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 4).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const APP = readFileSync(resolve(here, '..', '..', 'ar-app', 'app.js'), 'utf8');

function ladder() {
    const start = APP.indexOf('    _scheduleRosterRecheck() {');
    assert.notEqual(start, -1, 'the retry ladder must still exist');
    const end = APP.indexOf('    // ── Role rotation', start);
    assert.notEqual(end, -1);
    const delays = [];
    const listeners = {};
    const fakeDocument = {
        visibilityState: 'hidden',
        addEventListener: (type, fn) => { listeners[type] = fn; },
    };
    const fakeFirebase = { auth: () => ({ currentUser: { email: 'Kid@School.gr' } }) };
    // eslint-disable-next-line no-new-func
    const Ladder = new Function('setTimeout', 'clearTimeout', 'firebase', 'document',
        `return class Ladder { ${APP.slice(start, end)} };`)(
        (fn, ms) => { delays.push(ms); return delays.length; }, () => {}, fakeFirebase, fakeDocument);
    const app = new Ladder();
    app.armed = [];
    // Every arm is refused, as for an unconfirmed address: the listener's
    // error path schedules the next retry.
    app._armRosterWatch = (email) => { app.armed.push(email); app._scheduleRosterRecheck(); };
    app._refreshVerifiedToken = async () => { app.refreshed = (app.refreshed || 0) + 1; };
    return { app, delays, listeners, fakeDocument };
}

test('refused retries back off from 8 s to a 2-minute cap, and never stop', () => {
    const { app, delays } = ladder();
    app._scheduleRosterRecheck();
    for (let i = 0; i < 6; i++) app._runRosterRecheck();
    assert.deepEqual(delays, [8000, 16000, 32000, 64000, 120000, 120000, 120000]);
    assert.equal(app.armed.length, 6, 'each retry re-arms the listener');
    assert.deepEqual([...new Set(app.armed)], ['kid@school.gr'], 'with the live, normalised e-mail');
});

test('only a server-confirmed snapshot resets the ladder', () => {
    const body = APP.slice(APP.indexOf('    _onRosterSnapshot(snap, email) {'));
    assert.match(body.slice(0, 600),
        /if \(snap && snap\.metadata && !snap\.metadata\.fromCache\) this\._rosterRetryDelay = 8000;/);
});

test('coming back to the tab retries at once, with a fresh token, from the bottom of the ladder', async () => {
    const { app, delays, listeners, fakeDocument } = ladder();
    app._scheduleRosterRecheck();
    app._runRosterRecheck();
    app._runRosterRecheck();
    assert.equal(delays.at(-1), 32000);
    assert.ok(listeners.visibilitychange, 'a visibility listener is registered');
    fakeDocument.visibilityState = 'visible';
    const armedBefore = app.armed.length;
    listeners.visibilitychange();
    await new Promise((r) => setImmediate(r));
    assert.equal(app.refreshed, 1, 'the token is refreshed first');
    assert.equal(app.armed.length, armedBefore + 1, 'and the listener re-armed now');
    assert.equal(delays.at(-1), 8000, 'and the ladder starts low again');
});

test('a placed student schedules nothing', () => {
    const { app, delays } = ladder();
    app.teamId = 'T001';
    app._scheduleRosterRecheck();
    assert.deepEqual(delays, []);
});
