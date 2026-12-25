/**
 * The four session controls report what the write actually did.
 *
 * Start / Lock / Unlock / End do not announce success until the Firestore write has landed. Two failures are covered:
 *
 *   rejected (rules, quota)  the teacher is told so, and the classSessions doc is not assumed to have changed
 *   offline                  a Firestore write promise settles on server ack, so an unbounded `await` never returns;
 *                            the write is bounded and the teacher gets a message either way
 *
 * An unconditional success message would say "Students can no longer submit" after a failed Lock, "Students join
 * automatically" when no doc exists after a failed Start, and "Session ended" with the doc still ACTIVE after a failed End.
 * End is the one that cannot be recovered from, since it also clears currentSession and localStorage and so drops the hub's
 * only handle on the session; so the ordering matters as much as the message: confirm the write BEFORE letting go of the
 * handle.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import vm from 'node:vm';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource, fn, loadFn, loadUmd } from './source.mjs';
import { startLesson } from './session-start.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const I18N = read('ar-app/js/hub-i18n.js');

const CONTROLS = {
    start: fn(HUB, 'startClassSession'),
    lock: fn(HUB, 'lockClassSession'),
    unlock: fn(HUB, 'unlockClassSession'),
    end: fn(HUB, 'endClassSession'),
};

// Comment-stripped, so a scan for "the old shape is gone" cannot match the
// fix's own explanation of it.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('End keeps the live lesson until the server confirms the local snapshot', () => {
    let emit, closed = false, removed = false;
    const ref = {
        onSnapshot(opts, next) {
            const metadata = opts.includeMetadataChanges;
            const listener = typeof opts === 'function' ? opts : next;
            emit = (pending, exists = true) => {
                if (!closed && (pending || metadata)) listener({
                    id: 'one', exists, data: () => ({ state: 'ended' }),
                    metadata: { hasPendingWrites: pending && exists, fromCache: pending },
                });
            };
            return () => { closed = true; };
        },
    };
    const ctx = {
        currentSession: { sessionId: 'one', state: 'active' }, SESSION_STATES: { ENDED: 'ended' },
        sessionDocUnsub: null, sessionAutoLockTimer: null, sessionUpdateInterval: null,
        localStorage: { removeItem() { removed = true; } }, mcUpdateSessionUI() {}, takeNextLesson() {},
        db: { collection: () => ({ doc: () => ref }) },
    };
    vm.runInNewContext(fn(HUB, 'watchClassSessionDoc') + '\nwatchClassSessionDoc();', ctx);
    emit(true);
    assert.equal(ctx.currentSession?.state, 'active');
    emit(true, false);
    assert.equal(removed, false, 'a cache miss is not a deletion');
    assert.equal(closed, false);
    emit(false);
    assert.equal(ctx.currentSession, null);
    assert.ok(removed && closed);
});

test('Start keeps an unconfirmed handle without announcing ACTIVE until the teacher hears back', async () => {
    const { p, published, saved, messages } = startLesson({ update: () => new Promise(() => {}) });
    await p;
    const live = {};
    const els = { style: {}, contains: () => false };
    const app = { getSelectedClassName: () => 'B3', lessonTimeIsUp: () => false };
    const ctx = {
        currentSession: saved[0], window: { AppState: app }, AppState: app,
        SESSION_STATES: { ACTIVE: 'active', LOCKED: 'locked' }, _mcLastAnnouncedState: null,
        mcRefreshAttnRail() {}, mcSyncAttnRail() {}, mcTabChosen: true,
        mcV2Escape: String, mcShownClassName: String, mcScenarioDisplayName: String,
        hubT: (_, fallback) => fallback,
        document: { getElementById: id => id === 'mc-session-state-live' ? live : els },
    };
    vm.runInNewContext(fn(HUB, 'mcUpdateSessionUI') + '\nmcUpdateSessionUI();', ctx);
    assert.match(live.textContent, /unconfirmed/i);
    assert.match(messages[messages.length - 1].msg, /keep the tab open/i);
    ctx.currentSession = published[0];
    ctx.mcUpdateSessionUI();
    assert.match(live.textContent, /ACTIVE/);
});

test('every control now checks whether the write landed', () => {
    for (const [name, body] of Object.entries(CONTROLS)) {
        assert.match(code(body), /_sessionWrite\(/,
            `${name} must route its write through the bounded helper`);
    }
});

test('the bounded helper reports rather than assumes', () => {
    const helper = fn(HUB, '_sessionWrite');
    assert.match(helper, /await hubWithTimeout\(run\(\), HUB_SAVE_TIMEOUT_MS\)/,
        'an offline write must not hang forever — the hubWithTimeout mechanism');
    assert.match(helper, /return true;/);
    assert.match(helper, /return false;/);
    assert.match(helper, /if \(!db\) return false;/,
        'with no cloud configured, local-only is the honest answer');
});

test('no control still swallows its write into a bare console.error', () => {
    // The unconditional-success shape, scanned over code only.
    for (const [name, body] of Object.entries(CONTROLS)) {
        assert.ok(!/catch \(error\) \{\s*console\.error\('Error updating session in Firebase:', error\);\s*\}/
            .test(code(body)), `${name} still swallows the failure`);
    }
});

test('Lock does not claim students are locked out when they are not', () => {
    const body = code(CONTROLS.lock);
    const writeAt = body.indexOf('_sessionWrite(');
    const stateAt = body.indexOf('currentSession.state = SESSION_STATES.LOCKED');
    assert.ok(writeAt !== -1 && stateAt !== -1);
    assert.ok(writeAt < stateAt,
        'the server must confirm before local state says LOCKED');
    assert.match(body, /if \(!ok\) \{[\s\S]{0,400}hub\.mc\.session\.lockFailed[\s\S]{0,400}return;/,
        'a failed lock must say so and stop');
});

test('a failed automatic lock and a failed End respect the lesson clock in the hub', async () => {
    const { AppState } = loadUmd('ar-app/js/app-state.js');
    const currentSession = { state: 'active', liveStartTimeMs: Date.now() - 60000, durationMs: 60000 };
    const messages = [];
    const scope = {
        currentSession, AppState, _sessionWrite: async () => false, hubT: (key, fallback) => fallback,
        mvConfirm: async () => true, mcShowSessionMessage: message => messages.push(message), mcUpdateSessionUI() {}
    };
    const lock = loadFn(HUB, 'lockClassSession', scope);
    await lock({ silent: true });
    assert.match(messages[0], /time is up.*phones.*stop/i);
    assert.match(messages[0], /lock.*not confirmed/i);
    await loadFn(HUB, 'endClassSession', scope)();
    assert.doesNotMatch(messages[1], /can still/i);
    assert.equal(currentSession.state, 'active');
    currentSession.liveStartTimeMs = Date.now();
    await lock();
    assert.match(messages[2], /can still submit/i);
});

test('a failed Lock leaves the auto-lock timer armed', () => {
    // Subtle, and it matters: the auto-lock is what still ends the class on
    // time. Clearing it after a lock that did not take would remove the only
    // remaining mechanism.
    const body = code(CONTROLS.lock);
    const failAt = body.indexOf('lockFailed');
    const timerAt = body.indexOf('clearTimeout(sessionAutoLockTimer)');
    assert.ok(failAt !== -1 && timerAt !== -1);
    assert.ok(failAt < timerAt, 'the early return must precede the timer clear');
});

test('Unlock does not claim students can submit when they still cannot', () => {
    const body = code(CONTROLS.unlock);
    const writeAt = body.indexOf('_sessionWrite(');
    const stateAt = body.indexOf('currentSession.state = SESSION_STATES.ACTIVE');
    assert.ok(writeAt < stateAt, 'confirm, then adopt');
    assert.match(body, /hub\.mc\.session\.unlockFailed/);
});

test('End confirms the write BEFORE dropping its own handle', () => {
    // The unrecoverable one. Clearing localStorage and currentSession first
    // meant a rejected End left a live session nothing could reach.
    const body = code(CONTROLS.end);
    const writeAt = body.indexOf('_sessionWrite(');
    const clearLocal = body.indexOf("localStorage.removeItem('marsvet-active-session')");
    const clearRef = body.indexOf('currentSession = null');
    assert.ok(writeAt !== -1 && clearLocal !== -1 && clearRef !== -1);
    assert.ok(writeAt < clearLocal, 'the handle must survive a failed End');
    assert.ok(writeAt < clearRef);
    assert.match(body, /if \(!ok\) \{[\s\S]{0,400}hub\.mc\.session\.endFailed[\s\S]{0,400}return;/);
});

test('a failed End keeps the session reachable for a retry', () => {
    // The property that makes the fix a fix: the early return happens while
    // currentSession is still set, so pressing End again works.
    const body = code(CONTROLS.end);
    const failReturn = body.indexOf('endFailed');
    const clearLocal = body.indexOf("localStorage.removeItem('marsvet-active-session')");
    assert.ok(failReturn < clearLocal,
        'End must bail out before it forgets the session');
});

test('Start does not tell the teacher students can join when no doc exists', () => {
    const body = code(CONTROLS.start);
    assert.match(body, /const published = await _sessionWrite\(/);
    assert.match(body, /if \(published\) \{[\s\S]{0,300}hub\.mc\.session\.started/,
        'the success message must be gated');
    assert.match(body, /hub\.mc\.session\.startUnconfirmed/,
        'and the failure must have its own message');
});

test('Start keeps the local record even when publishing failed', () => {
    // Deliberate, and the opposite of what Lock/Unlock/End do. On a TIMEOUT
    // the write may still land; dropping the record would leave a live session
    // on the server that the hub has no handle to end. Keeping it means End
    // still works, and the message is what tells the teacher the truth.
    const body = code(CONTROLS.start);
    const writeAt = body.indexOf('const published = await _sessionWrite(');
    const saveAt = body.indexOf("localStorage.setItem('marsvet-active-session'");
    assert.ok(writeAt !== -1 && saveAt !== -1);
    assert.ok(writeAt < saveAt);
    // And it is NOT inside a success branch.
    const between = body.slice(writeAt, saveAt);
    assert.ok(!/if \(published\)/.test(between),
        'the local record must be kept unconditionally, so End retains a handle');
});

test('each failure message names what the CLASS can do right now', () => {
    // Not "the write failed" — a teacher mid-lesson needs to know whether
    // their students can submit, and what to press.
    const cases = [
        ['hub.mc.session.startUnconfirmed', /cannot join/i, /press Start Session again/i],
        ['hub.mc.session.lockFailed', /can still submit/i, /try again/i],
        ['hub.mc.session.unlockFailed', /still cannot submit/i, /try again/i],
        ['hub.mc.session.endFailed', /can still join and submit/i, /press End Session again/i],
    ];
    for (const [key, state, action] of cases) {
        const at = I18N.indexOf(`'${key}':`);
        assert.notEqual(at, -1, `${key} must be defined`);
        const entry = I18N.slice(at, at + 900);
        assert.match(entry, state, `${key} must say what students can do`);
        assert.match(entry, action, `${key} must say what to press`);
    }
});

test('every new message exists in Greek', () => {
    // The hub is used by Greek teachers, and the Greek table was full of
    // keys referenced but never defined.
    for (const key of ['hub.mc.session.startUnconfirmed', 'hub.mc.session.lockFailed',
                       'hub.mc.session.unlockFailed', 'hub.mc.session.endFailed']) {
        const at = I18N.indexOf(`'${key}':`);
        const entry = I18N.slice(at, at + 900);
        assert.match(entry, /en: '/, `${key} needs English`);
        assert.match(entry, /el: '/, `${key} needs Greek`);
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ]/, `${key}'s Greek must be Greek`);
    }
});

test('the success messages are unchanged for the paths that succeed', () => {
    // A teacher whose controls work must see exactly what they saw before.
    assert.match(CONTROLS.lock, /Session locked! Students can no longer submit\./);
    assert.match(CONTROLS.unlock, /Session unlocked! Students can submit again\./);
    // Changed on purpose (12 Dec 2026): End hands in each team's unsent
    // report as it stands, and the message says so
    // (unit/session-end-message.test.mjs).
    assert.match(CONTROLS.end, /Session ended\. Sent reports are saved, and unsent ones are handed in as they stand\./);
    assert.match(CONTROLS.start, /hub\.mc\.session\.started/);
});

test('the confirm prompts still gate the destructive controls', () => {
    // Lock and End ask first. Reordering the write must not have moved the
    // write ahead of the confirmation.
    for (const name of ['lock', 'end']) {
        const body = code(CONTROLS[name]);
        const confirmAt = body.indexOf('mvConfirm(');
        const writeAt = body.indexOf('_sessionWrite(');
        assert.notEqual(confirmAt, -1, `${name} must still confirm`);
        assert.ok(confirmAt < writeAt, `${name} must confirm before it writes`);
    }
});
