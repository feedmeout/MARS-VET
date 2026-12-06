/**
 * Three AR events were logged against an object that does not exist,
 * using a method that does not exist.
 *
 *     if (window.laModule) {
 *         window.laModule.trackEvent('ar_view_opened', { ... });
 *     }
 *
 * Nothing anywhere assigns `window.laModule` — the global is `window.LA` — and
 * the LearningAnalytics class has no `trackEvent`; the method is `logEvent`.
 *
 * So the guard was always false, the body never ran, and `ar_view_opened`,
 * `ar_markers_launched` and `ar_capture` were silently dropped. Two errors
 * covering for each other: the wrong object made the guard fail closed, which
 * is precisely why the wrong method never surfaced as a TypeError. There was
 * nothing in the console to notice.
 *
 * A detail that matters for the fix: two of the three fire immediately before
 * `window.location.href = arViewerUrl`. logEvent() calls saveToLocalStorage()
 * SYNCHRONOUSLY, so the event survives the unload even though its Firestore
 * write may not finish — no flush-before-navigate needed.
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
const APP = read('ar-app/app.js');
const LA = read('ar-app/analytics/la-module.js');

const AR_EVENTS = ['ar_view_opened', 'ar_markers_launched', 'ar_capture'];

// Code only — the fix's comment quotes the broken call to explain it.
const CODE = APP.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('window.laModule is assigned nowhere — the object never existed', () => {
    // The premise. If something ever starts defining it, the row's reasoning
    // changes and the row deserves revisiting.
    const everywhere = ['ar-app/app.js', 'ar-app/analytics/la-module.js',
                        'ar-app/analytics/firebase-service.js', 'ar-app/index.html']
        .map(read).join('\n');
    assert.ok(!/window\.laModule\s*=/.test(everywhere),
        'nothing assigns window.laModule');
});

test('the LA class has no trackEvent — the method never existed either', () => {
    assert.ok(!/^\s{4}trackEvent\s*\(/m.test(LA), 'trackEvent is not a method on LearningAnalytics');
    assert.match(LA, /^\s{4}logEvent\(eventType, data\) \{/m, 'logEvent is');
    assert.match(LA, /^window\.LA = new LearningAnalytics\(\);/m, 'and the global is window.LA');
});

test('no call site still uses the phantom object', () => {
    assert.ok(!/window\.laModule/.test(CODE),
        'window.laModule must not appear in code any more');
});

test('all three AR events now go through window.LA.logEvent', () => {
    for (const ev of AR_EVENTS) {
        const re = new RegExp(`window\\.LA\\.logEvent\\('${ev}'`);
        assert.match(CODE, re, `${ev} must be logged against the real global`);
    }
});

test('each is still guarded, so a missing LA cannot throw', () => {
    // The AR surface can load before/without the analytics module; an
    // unguarded call would replace a dropped event with a crash.
    for (const ev of AR_EVENTS) {
        const at = CODE.indexOf(`window.LA.logEvent('${ev}'`);
        assert.notEqual(at, -1);
        const before = CODE.slice(Math.max(0, at - 120), at);
        assert.match(before, /if \(window\.LA\) \{/, `${ev} must be guarded`);
    }
});

test('the payloads are unchanged', () => {
    // The fix is which object and which method — not what is recorded. A
    // changed payload would quietly alter the dataset the AR events feed.
    for (const ev of AR_EVENTS) {
        const at = CODE.indexOf(`window.LA.logEvent('${ev}'`);
        const body = CODE.slice(at, at + 220);
        assert.match(body, /scenarioId: window\.app\.currentScenario\?\.id/, `${ev} scenarioId`);
        assert.match(body, /locationIndex: window\.app\.currentLocationIndex/, `${ev} locationIndex`);
    }
});

test('logEvent persists synchronously, so a pre-navigation call survives', () => {
    // Why no flush-before-navigate is needed. Two of the three fire
    // immediately before window.location.href is reassigned.
    const at = LA.indexOf('logEvent(eventType, data) {');
    // Anchored on the DEFINITION. `generateEventId()` is CALLED inside
    // logEvent (`eventId: this.generateEventId()`), so slicing to the bare
    // name truncated the body before the lines under test and every index
    // came back -1.
    const end = LA.indexOf('\n    generateEventId() {', at);
    assert.notEqual(end, -1, 'generateEventId must still follow logEvent');
    const body = LA.slice(at, end);
    assert.ok(body.length > 400, 'the extracted body must not be truncated');
    const push = body.indexOf('this.events.push(event);');
    const save = body.indexOf('this.saveToLocalStorage();');
    const firebase = body.indexOf('window.FirebaseService.saveEvent(event)');
    assert.ok(push !== -1 && save !== -1 && firebase !== -1);
    assert.ok(save < firebase,
        'the local write must happen before the async Firestore write');
    assert.ok(!/await /.test(body.slice(0, save)),
        'and nothing may await ahead of it');
});

test('two of the three really do fire just before a navigation', () => {
    // Pinned because it is the reason the synchronous-persist property above
    // matters. If the two events stop navigating, the constraint relaxes.
    let navigating = 0;
    for (const ev of AR_EVENTS) {
        const at = CODE.indexOf(`window.LA.logEvent('${ev}'`);
        const after = CODE.slice(at, at + 700);
        if (/window\.location\.href = arViewerUrl;/.test(after)) navigating++;
    }
    assert.equal(navigating, 2, 'ar_view_opened and ar_markers_launched navigate');
});

test('the guard failing closed is why nothing ever errored', () => {
    // The finding's shape, demonstrated: an undefined object short-circuits
    // the guard, so the wrong method name never got a chance to throw.
    const win = {};
    let ran = false;
    if (win.laModule) { win.laModule.trackEvent('x', {}); ran = true; }
    assert.equal(ran, false, 'silently skipped — no TypeError, no console line');
    // Whereas the method really would have thrown, had it been reached.
    assert.throws(() => ({}).trackEvent('x', {}), TypeError);
});
