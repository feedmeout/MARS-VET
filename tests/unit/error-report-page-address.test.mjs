/**
 * What an error report says about its page and its class.
 *
 * js/error-reporting.js must not send `location.href` in full: every AR round
 * trip opens scene-viewer.html with the student's role and study arm in the
 * query string (app.js), and a report is readable by teachers. It sends the
 * page without its query string and fragment, and stamps the teacher whose
 * class session the device joined (the marsvet-active-class-session link
 * js/session-join.js keeps), whom firestore.rules let read the report beside
 * the admin (tests/firestore-rules/client-errors.test.mjs).
 *
 * The tests drive the real module against a stubbed, signed-in Firebase and
 * read what it writes.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readSource(resolve(repo, 'ar-app', 'js', 'error-reporting.js'), 'utf8');

const BUILD = '2027-01-12T08:00:00Z-abc1234';   // as scripts/bump-version.mjs stamps it

/** Load the reporter on a consented, signed-in page and file one error. */
function reportFrom(href, storage = {}) {
    const store = new Map(Object.entries({
        marsvet_research_consent: JSON.stringify({ dataCollection: true }),
        ...storage,
    }));
    const writes = [];
    const listeners = {};
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const firestore = () => ({
        collection: (name) => ({ add: async (payload) => { writes.push({ name, payload }); return { id: 'x' }; } }),
    });
    const window = {
        firebase: { apps: [{}], firestore, auth: () => ({ currentUser: { uid: 'stu-1' }, onAuthStateChanged() {} }) },
        addEventListener: (evt, fn) => { listeners[evt] = fn; },
        LA: { sessionId: 'la_1' },
        localStorage,
    };
    const ctx = {
        window, firebase: window.firebase, localStorage,
        sessionStorage: { getItem: () => null, setItem() {} },
        document: { documentElement: { lang: 'el' }, querySelector: (s) => (s === 'meta[name="marsvet-build"]' ? { content: BUILD } : null) },
        location: { href },
        navigator: { userAgent: 'test-agent' },
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0,
        JSON, Date, Object, String, Promise, Math,
    };
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    listeners.error({ message: 'NotAllowedError: Permission denied', error: null, filename: 'x', lineno: 1, colno: 1 });
    assert.equal(writes.length, 1, 'one report is filed');
    assert.equal(writes[0].name, 'client_errors');
    return writes[0].payload;
}

// It read a global that nothing sets, so every report said "unknown" (fails there).
test('a report names the build that the page was stamped with', () => {
    assert.equal(reportFrom('https://ar-vet.web.app/index.html').appVersion, BUILD);
    assert.ok(BUILD.length <= 64, 'what the rules allow');
    for (const page of ['index.html', 'scene-viewer.html', 'student-login.html', 'student-progress.html', 'hub.html']) {
        assert.match(readSource(resolve(repo, 'ar-app', page), 'utf8'), /<meta name="marsvet-build" content="dev">/, page);
    }
});

const LINK = { 'marsvet-active-class-session': JSON.stringify({ sessionId: 'cs1', classCode: 'MARS-AB12', teacherUid: 'teacher-uid-1' }) };

test('the page is sent without its query string and fragment', () => {
    const p = reportFrom('https://ar-vet.web.app/scene-viewer.html?scenario=s1&location=0&role=critic&condition=AR_ASYMMETRIC#top', LINK);
    assert.equal(p.url, 'https://ar-vet.web.app/scene-viewer.html');
    assert.equal(reportFrom('https://ar-vet.web.app/index.html#station-2').url, 'https://ar-vet.web.app/index.html');
    assert.equal(reportFrom('https://ar-vet.web.app/').url, 'https://ar-vet.web.app/');
    for (const v of [p.url, p.message, p.stack]) assert.doesNotMatch(String(v), /AR_ASYMMETRIC|role=/);
});

test('a joined device stamps its class teacher; any other carries no stamp', () => {
    assert.equal(reportFrom('https://ar-vet.web.app/index.html', LINK).teacherUid, 'teacher-uid-1');
    // No link, a legacy placeholder, a malformed link: no stamp (admin-only).
    assert.equal('teacherUid' in reportFrom('https://ar-vet.web.app/index.html'), false);
    for (const link of [JSON.stringify({ teacherUid: 'unknown' }), JSON.stringify({ teacherUid: 'teacher' }),
        JSON.stringify({ teacherUid: 42 }), JSON.stringify({ teacherUid: 'x'.repeat(129) }), '{not json']) {
        const p = reportFrom('https://ar-vet.web.app/index.html', { 'marsvet-active-class-session': link });
        assert.equal('teacherUid' in p, false, link);
    }
});

test('the payload keeps to the keys the rules take', () => {
    const rules = readSource(resolve(repo, 'firestore.rules'), 'utf8');
    const block = rules.slice(rules.indexOf('match /client_errors/{errorId}'));
    const keys = JSON.parse(block.match(/hasOnly\(\s*(\[[^\]]*\])/)[1].replace(/'/g, '"'));
    const p = reportFrom('https://ar-vet.web.app/index.html', LINK);
    for (const k of Object.keys(p)) assert.ok(keys.includes(k), `${k} is not a key the rules take`);
    assert.ok(keys.includes('teacherUid'));
});

test('the attention rail asks for its own teacher\'s reports, as the rules require', () => {
    const aq = readSource(resolve(repo, 'ar-app', 'teacher-dashboard', 'attention-queue.js'), 'utf8');
    assert.match(aq, /db\.collection\('client_errors'\)\s*\.where\('teacherUid', '==', authUid\(\) \|\| '__none__'\)\s*\.where\('timestamp', '>=', /);
});
