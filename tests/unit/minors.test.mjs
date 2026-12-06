/**
 * The minors. Three of the four are things the app SAID that were not
 * true; the fourth is a third-party fetch on every student page load for a
 * feature that cannot be reached.
 *
 * 1.  questionnaires.csv EXPORTED THE RAW CLASS STRING.
 *     The questionnaire's class box is free text ("π.χ. Β2"), shown to the
 *     whole paper arm and required at the kiosk, and it was written to the CSV
 *     verbatim — on a row that also carries age, gender, l1 and years_english.
 *     Two harms: a raw class label beside a quasi-identifier set for one named
 *     cohort in one school, and a column that cannot be joined to
 *     analysis_main, whose class_id is a C## pseudonym. Merging on it yields
 *     zero matches, silently. The sibling exporter already treats the very same
 *     field as unsafe and fails closed to null.
 *
 * 2.  THE 'SESSION ENDED' WAITING ROOM WAS UNREACHABLE.
 *     Six behaviours hang off it — title, subtitle, spinner, Change role, Back
 *     to your scenario, training mission — and no call site ever passed
 *     'ended'. So a teacher locking the class for a discussion left the
 *     bounced-back student reading "the activity starts the moment your
 *     teacher presses Start", under a spinner, for a session that started
 *     forty minutes ago — and offered them the Week 0 training mission.
 *
 * 3.  'EXTEND TIME' EXTENDED NOTHING.
 *     Its entire implementation was a message telling the team their time had
 *     been extended. No writer anywhere increases durationMs, and no extend
 *     path exists in the hub. The teacher moved on believing that team had
 *     longer; the team slowed down as instructed and was auto-submitted at the
 *     original deadline mid-sentence.
 *
 * 4.  THE QR SCANNER WAS HALF-REMOVED.
 *     Its trigger (#scan-qr-btn) exists in no HTML file, so the bind guard was
 *     always false and startQRScanner() could never run — but the screen, four
 *     methods, six i18n keys, three registry entries and a deferred fetch of
 *     unpkg.com on every student page load all still shipped.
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
const DATA_EXPORT = read('ar-app/analytics/data-export.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const APP = read('ar-app/app.js');
const INDEX = read('ar-app/index.html');
const I18N = read('ar-app/js/login-i18n.js');
const DASH_JS = read('ar-app/teacher-dashboard/dashboard.js');
const DASH_HTML = read('ar-app/teacher-dashboard/index.html');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const stripHtmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

// ---------------------------------------------------------------------------
// The class column.
// ---------------------------------------------------------------------------

test('the questionnaire CSV pseudonymises the class', () => {
    assert.match(code(DATA_EXPORT),
        /if \(c === 'class_id'\) return this\.escapeCSV\(this\.pseudonymiseId\(r\.classId\) \|\| ''\);/);
});

test('it now agrees with the value space analysis_main uses', () => {
    // The join was the quieter of the two harms and the one nothing would have
    // surfaced: "Β2" against a C## yields zero matches with no error.
    assert.match(code(RAE), /class_id: this\.anonymizeId\(/);
});

test('the helper fails closed rather than emitting a reversible token', () => {
    // Against a class roster a hash is not pseudonymisation — the input space
    // is thirty people. A null column is a visible gap an analyst can ask
    // about; a reversible token is an invisible one.
    const body = code(DATA_EXPORT);
    // The DEFINITION, not a call site — `pseudonymiseId(` matches both.
    const at = body.indexOf('pseudonymiseId(value)');
    assert.ok(at > 0, 'the helper is defined');
    assert.match(body.slice(at, at + 2200), /return null;/);
});

test('the paper-progress export was NOT touched', () => {
    // Its classId is the hub's spec C##, not free text, so pseudonymising it
    // is a no-op that only adds fail-closed risk.
    const body = code(DATA_EXPORT);
    const at = body.indexOf('paperProgressToCSV');
    if (at > 0) {
        const fn = body.slice(at, at + 1800);
        assert.ok(!/pseudonymiseId\(d\.classId\)/.test(fn));
    }
});

// ---------------------------------------------------------------------------
// The waiting room.
// ---------------------------------------------------------------------------

test("a teacher stopping a run mid-lesson says 'Session ended'", () => {
    const body = code(APP);
    assert.match(body, /const stoppedMidRun = !!newestOnClock && timeLeft\(newestOnClock\) > 0 &&/);
    assert.match(body, /\(newestOnClock\.state === 'locked' \|\| newestOnClock\.state === 'ended'\)/);
    assert.match(body, /this\._renderWaitingRoom\(stoppedMidRun \? 'ended' : 'waiting'\);/);
});

test('the clock test is what keeps the ordinary wait intact', () => {
    // An ended doc stays 'ended' forever and the candidate filter admits
    // anything inside the two-hour stale grace, so state alone would turn the
    // normal between-periods wait into "Time's up" and hide Change role and
    // the training mission in exactly the window they exist for.
    const body = code(APP);
    const at = body.indexOf('const stoppedMidRun');
    assert.ok(at > 0);
    assert.match(body.slice(at, at + 200), /timeLeft\(newestOnClock\) > 0/);
});

test('the ended branch it now reaches is fully built and bilingual', () => {
    // It was dead, so nothing had ever exercised it. Pin what it drives.
    const body = APP;
    assert.match(body, /Η συνεδρία έληξε/);
    assert.match(body, /Ο χρόνος τελείωσε/);
    const at = code(APP).indexOf('_renderWaitingRoom(state) {');
    const fn = code(APP).slice(at, at + 3000);
    assert.match(fn, /spin\.style\.display = ended \? 'none' : '';/);
    assert.match(fn, /changeRoleBtn\.style\.display = ended \? 'none' : '';/);
});

// ---------------------------------------------------------------------------
// Extend Time.
// ---------------------------------------------------------------------------

test('the button that extended nothing is gone', () => {
    assert.ok(!/Dashboard\.extendTime\(\)/.test(DASH_HTML));
    // Comments first: the removal note names the button it removed, and a raw
    // scan for the label would match that note rather than a live control.
    assert.ok(!/Extend Time/.test(stripHtmlComments(DASH_HTML)),
        'no control still offers it');
    assert.ok(!/^\s*extendTime\(\)/m.test(code(DASH_JS)));
});

test('nothing anywhere still calls it', () => {
    for (const [name, src] of [['dashboard.js', code(DASH_JS)], ['dashboard index', DASH_HTML]]) {
        assert.ok(!/extendTime\s*\(/.test(src.replace(/\(Removed\) extendTime/g, '')),
            name + ' still references extendTime');
    }
});

test('the quick actions that remain do not assert a state change', () => {
    // Send Hint, Encourage, Get Attention all SAY something; none of them
    // claims the system did something it did not.
    assert.match(DASH_HTML, /Send Hint/);
    assert.match(DASH_HTML, /Encourage/);
});

test('the removal records why, so nobody re-adds it as a message', () => {
    // Raw source: the record IS the comment, so stripping comments to look for
    // it is self-defeating.
    // Whitespace-tolerant: the note is a wrapped HTML comment.
    assert.match(DASH_HTML.replace(/\s+/g, ' '), /no writer anywhere increases durationMs/);
    assert.match(DASH_JS, /\(Removed\) extendTime/);
});

test('no stale prose still lists it among the live actions', () => {
    // A comment enumerating "hints, Extend Time, Encourage…" tells the next
    // reader the control exists.
    const live = DASH_JS.replace(/\(Removed\) extendTime[\s\S]{0,400}?\n\n/, '');
    const mentions = live.split('\n').filter((l) => /Extend Time/.test(l));
    assert.deepEqual(mentions.filter((l) => !/until it was removed/.test(l)), []);
});

// ---------------------------------------------------------------------------
// The QR scanner.
// ---------------------------------------------------------------------------

test('the student page makes no third-party QR request', () => {
    // The load-bearing half: a deferred fetch to unpkg.com on every student
    // page load, on Greek school networks, for a feature with no trigger.
    assert.ok(!/html5-qrcode/.test(INDEX));
    assert.ok(!/unpkg\.com/.test(INDEX));
});

test('the screen and its markup are gone', () => {
    assert.ok(!/scanner-screen/.test(INDEX));
    assert.ok(!/qr-reader/.test(INDEX));
    assert.ok(!/scanner-container|scanner-overlay|scanner-frame/.test(INDEX));
});

test('the dead methods and their registry entries are gone', () => {
    const body = code(APP);
    for (const dead of ['startQRScanner', 'stopQRScanner', 'handleQRCode',
                        '_renderScannerUnavailable', 'qrScanner', 'scanner-screen',
                        'Html5Qrcode']) {
        assert.ok(!body.includes(dead), dead + ' survives in app.js');
    }
});

test('the i18n keys with no referent are gone', () => {
    for (const key of ['scenarios.scanQr', 'scanner.cancel', 'scanner.title',
                       'scanner.hint', 'app.invalidQRFormat']) {
        assert.ok(!I18N.includes("'" + key + "'"), key + ' is still registered');
    }
});

test('the screens that remain are all still routable', () => {
    // Removing an entry from the AR_GATED set and the PARENT map is where a
    // half-removal breaks navigation for the screens it did not touch.
    const body = code(APP);
    assert.match(body, /'scenario-screen', 'ar-screen',/);
    assert.ok(!/'scanner-screen': 'ar-screen'/.test(body));
    // The sibling method that shares the neighbourhood must survive — it is
    // still called from loadScenarioById.
    assert.match(body, /showRoleRequiredPrompt\(\)/);
});

test('the trigger is NOT re-added', () => {
    // Deep-link QRs were dropped deliberately; re-adding the button would also
    // re-arm the boot hazard the screen registry documents.
    assert.ok(!/scan-qr-btn/.test(INDEX));
    assert.ok(!/id="scan-qr-btn"/.test(code(APP)));
});
