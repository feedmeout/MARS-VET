/**
 * The teacher's "stuck" card blamed a marker that does not exist.
 *
 * The AR view is a 2D scene (js/ar-overlay.js, scene-viewer.html): it tracks
 * no marker and opens no camera. Yet the attention rail's team-stuck card
 * told the teacher "They may not be finding the AR marker", and its only
 * action, Send hint, told the team "Teacher hint: check the AR marker again".
 * In a lesson that is a teacher walking over to look for a marker problem,
 * and a team looking for a marker that is not there. The card fires on two
 * measured facts — no location advance for 10 minutes and no hotspot
 * activity for 5 — so its copy now says exactly that, and the hint sends the
 * team back into AR View.
 *
 * Three more things travelled with it:
 *
 *   - The hint was written in ONE language, chosen by the teacher's chrome
 *     (which the hub pins to English), so a Greek student read English. The
 *     student app already prefers `textEl` when its UI is Greek; the rail now
 *     writes both, through writeHintDoc, and the hints rule has no key lock
 *     that would refuse the extra field. The idle-writer card's nudge had
 *     the same defect and now writes both as well.
 *   - The permission-denied card fires on ANY NotAllowedError, and nothing in
 *     the app opens a camera, so "camera permission blocked" and "Enable the
 *     camera" named the one permission it could not be.
 *   - Cards named teams by their MARS-XXXX code, which the Teams tab no
 *     longer shows. Every team-addressed card now leads with the team name
 *     and falls back to the code only for a team without one.
 *
 * The same contradiction sat in other copy a teacher or student can read
 * (the AR View button's spoken label, the scenario editor, the Data
 * Collection cards, the standalone dashboard's canned hint and quick
 * message) and in hidden legacy copy. tests/audit-copy.mjs now carries a
 * `no-markers` rule and scans the attention spec, the standalone dashboard
 * and HTML attribute values; the tests below pin that rule's reach, including the
 * two hint payloads it could not see while they were ternaries.
 *
 * Fails against the unmodified tree: cases 1-9 and 11 (10 of 11); case 10
 * is a sanity case (the student app's textEl read and the hints rule) that
 * held before the change.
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

const SPEC = JSON.parse(read('ar-app/teacher-dashboard/attention-spec.json'));
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const DASH_HTML = read('ar-app/teacher-dashboard/index.html');
const LOGIN = read('ar-app/js/login-i18n.js');
const HUB_I18N = read('ar-app/js/hub-i18n.js');
const HUB = read('ar-app/hub.html');
const INDEX = read('ar-app/index.html');
const APP = read('ar-app/app.js');
const RULES = read('firestore.rules');
const LINT = read('tests/audit-copy.mjs');

// Wording that describes a marker or a camera, in either language. Greek:
// δείκτ- (marker), κάμερ- (camera), σαρωτ- (scanner), στρέψε/στόχευσε (point).
const EN_BAD = /\bmarkers?\b|\bcamera\b/i;
const EL_BAD = /δείκτ|κάμερ|σαρωτ|στρέψε|στόχευσε/i;

/** Brace-match a function out of the source, skipping strings and comments. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/** One catalogue entry's { en, el } by key, read from the source text. */
function entry(src, key) {
    const at = src.indexOf(`'${key}'`);
    assert.notEqual(at, -1, `${key} must still be registered`);
    const slice = src.slice(at, src.indexOf('},', at));
    const en = slice.match(/en:\s*(['"])((?:(?!\1)[^\\]|\\.)*)\1/);
    const el = slice.match(/el:\s*(['"])((?:(?!\1)[^\\]|\\.)*)\1/);
    assert.ok(en && el, `${key} must carry en and el`);
    return { en: en[2], el: el[2] };
}

/** The no-markers rule, compiled from the linter's own source. */
function noMarkersRule() {
    const at = LINT.indexOf("id: 'no-markers'");
    assert.notEqual(at, -1, "audit-copy.mjs must carry the 'no-markers' rule");
    const m = LINT.slice(at, at + 800).match(/re: \/(.*?)\/([a-z]*),\n/);
    assert.ok(m, 'the rule regex moved');
    return new RegExp(m[1], m[2]);
}

/** Run handleAction for real, recording every hints and nudges doc it writes. */
function runAction(actionId, signal, teams) {
    const writes = [];
    const fakeDb = {
        collection: (name) => ({
            doc: (id) => ({
                set: (data) => { writes.push({ name, id, data }); return Promise.resolve(); },
            }),
            add: (data) => { writes.push({ name, id: null, data }); return Promise.resolve(); },
        }),
    };
    const parts = [lift(AQ, 'function writeHintDoc(teamId, payload) {'),
        lift(AQ, 'function handleAction(actionId, signal) {')].join('\n');
    // eslint-disable-next-line no-new-func
    const handleAction = new Function('getDb', 'currentLang', 'toast', 'getTeams', 'getCurrentSession', 'stubbed',
        `${parts}; return handleAction;`)(
        () => fakeDb, () => 'en', () => {}, () => teams || [], () => ({}), () => {});
    handleAction(actionId, signal);
    return writes;
}

test('case 1: the team-stuck card says what the evaluator measured, in both languages', () => {
    const stuck = SPEC.signals['team-stuck'];
    // Re-test 3 Dec: the rule reads any activity, not time at a station,
    // and the copy says so without "location advance" or "hotspot".
    assert.equal(stuck.detail.en,
        'Nothing from the team for {minutes} minutes: no clue opened, nothing shared, no writing. They may need help.');
    assert.equal(stuck.detail.el,
        'Καμία κίνηση της ομάδας εδώ και {minutes} λεπτά: κανένα στοιχείο, καμία κοινοποίηση, καθόλου γράψιμο. Ίσως χρειάζονται βοήθεια.');
    for (const s of [stuck.headline.en, stuck.detail.en]) assert.ok(!/location advance|hotspot/i.test(s), s);
    for (const s of [stuck.headline.en, stuck.detail.en]) assert.ok(!EN_BAD.test(s), s);
    for (const s of [stuck.headline.el, stuck.detail.el]) assert.ok(!EL_BAD.test(s), s);
    // The minutes the copy quotes are the evaluator's idle time.
    const ev = lift(AQ, 'function evalTeamStuck(session, teams, now) {');
    assert.match(ev, /var IDLE_MIN = 5;/);
    assert.match(ev, /tokens: \{ minutes: String\(idleMin\) \}/);
    // The spec's own usage notes no longer describe a marker re-acquiring.
    for (const line of SPEC['$how-to-use']) assert.ok(!/marker/i.test(line), line);
});

test('case 2: Send hint writes English and Greek, sends the team to AR View, and names no marker', async () => {
    const writes = runAction('send-hint', { meta: { teamId: 'team-c' } });
    await Promise.resolve();
    assert.equal(writes.length, 1, 'one hints doc');
    const { name, id, data } = writes[0];
    assert.equal(name, 'hints');
    assert.match(id, /^team-c__\d+$/);
    assert.equal(data.teamId, 'team-c');
    assert.equal(data.kind, 'location');
    assert.equal(data.text, 'Teacher hint: open AR View again and look closely — there may be clues you missed.');
    assert.equal(data.textEl, 'Υπόδειξη εκπαιδευτικού: ανοίξτε ξανά την Προβολή AR και κοιτάξτε προσεκτικά — ίσως υπάρχουν στοιχεία που σας ξέφυγαν.');
    assert.ok(!EN_BAD.test(data.text) && !EL_BAD.test(data.textEl));
    // "AR View" / "Προβολή AR" are the labels the student sees on the button.
    assert.equal(entry(LOGIN, 'ar.nav.arView').en, 'AR View');
    assert.equal(entry(LOGIN, 'ar.nav.arView').el, 'Προβολή AR');
});

test('case 3: writeHintDoc carries textEl, and a hint without one stores null rather than nothing', async () => {
    const writes = [];
    const fakeDb = { collection: (name) => ({ doc: (id) => ({
        set: (data) => { writes.push({ name, id, data }); return Promise.resolve(); } }) }) };
    // eslint-disable-next-line no-new-func
    const writeHintDoc = new Function('getDb',
        `${lift(AQ, 'function writeHintDoc(teamId, payload) {')}; return writeHintDoc;`)(() => fakeDb);
    assert.equal(await writeHintDoc('t1', { text: 'a', textEl: 'α', kind: 'hint' }), true);
    assert.equal(await writeHintDoc('t2', { text: 'b' }), true);
    assert.equal(writes[0].data.textEl, 'α');
    assert.ok('textEl' in writes[1].data, 'the field is always present');
    assert.equal(writes[1].data.textEl, null, 'a hint without Greek falls back to text on the device');
});

test('case 4: permission-denied names no camera — card, fix steps, support link and icon', async () => {
    const pd = SPEC.signals['permission-denied'];
    assert.equal(pd.headline.en, 'browser permission blocked');
    assert.equal(pd.detail.en,
        'The browser on the student\'s device refused a permission the app asked for, so part of the activity may not work for them.');
    for (const s of [pd.headline.en, pd.detail.en, pd.trigger]) assert.ok(!EN_BAD.test(s), s);
    for (const s of [pd.headline.el, pd.detail.el]) assert.ok(!EL_BAD.test(s), s);
    assert.notEqual(pd.icon, 'camera-off');
    assert.match(AQ, /'permission-denied': 'shield-alert',/);

    const writes = runAction('send-fix-link', { meta: { teamId: 'team-b' } });
    await Promise.resolve();
    assert.equal(writes.length, 1);
    const { data } = writes[0];
    assert.equal(data.text, "Allow the site in your browser's site settings, then reload the page.");
    assert.equal(data.textEl, 'Δώστε άδεια σε αυτόν τον ιστότοπο στις ρυθμίσεις ιστότοπου του περιηγητή σας και μετά φορτώστε ξανά τη σελίδα.');
    assert.ok(!EN_BAD.test(data.text) && !EL_BAD.test(data.textEl));
    // Chrome's "change site settings permissions" page, not its camera page.
    assert.equal(data.url, 'https://support.google.com/chrome/answer/114662');
    // The stored kind is an identifier; it keeps its value.
    assert.equal(data.kind, 'camera-permission');
});

test('case 5: every team-addressed card leads with the team name and falls back to the code', () => {
    assert.ok(!/team\.code \|\| team\.name/.test(AQ), 'no card may prefer the code');
    const now = Date.parse('2026-10-20T10:30:00Z');
    const session = { state: 'active', startTime: '2026-10-20T10:00:00Z', className: 'Demo' };
    const named = { id: 'px-px01-C', code: 'MARS-PXC1', name: 'Team C', maxSize: 4,
        roster: ['a', 'b', 'c', 'd'], members: [{ id: 'S1' }] };
    const unnamed = Object.assign({}, named, { id: 'px-px01-D', code: 'MARS-PXD1', name: '' });
    // A team that has moved once (15 min ago), done nothing since, and has
    // empty slots: it carries not-joined and team-stuck at the same time.
    const visited = (teamId) => ({ teamId, eventType: 'location_visit',
        timestamp: new Date(now - 15 * 60000).toISOString() });
    const caches = {
        recentEvents: [visited('px-px01-C'), visited('px-px01-D')],
        teamDrafts: [], helpRequests: [], submissions: [],
    };
    const parts = [
        lift(AQ, 'function sessionIsOpen(session) {'),
        lift(AQ, 'function isPaperArmTeam(team) {'),
        lift(AQ, 'function evalNotJoined(session, teams, now) {'),
        lift(AQ, 'function evalTeamStuck(session, teams, now) {'),
        lift(AQ, 'function evalIdleWriter(session, teams, now) {'),
        lift(AQ, 'function evalHelpRequested(session, teams, now) {'),
        lift(AQ, 'function evalSubmissionFlagged(session, teams, now) {'),
    ].join('\n');
    // eslint-disable-next-line no-new-func
    const ev = new Function('caches', 'contentText', 'L',
        `var SESSION_START_GRACE_MIN = 8; var IDLE_WRITER_THRESHOLD_MIN = 5; ${parts};
         return { evalNotJoined, evalTeamStuck, evalIdleWriter, evalHelpRequested, evalSubmissionFlagged };`)(
        caches, (v) => (v == null ? '' : String(v)), (o) => (o && o.en) || '');
    const who = (sigs, id) => sigs.filter((s) => s.meta.teamId === id).map((s) => s.who);
    const teams = [named, unnamed];

    assert.deepEqual(who(ev.evalNotJoined(session, teams, now), 'px-px01-C'), ['Team C']);
    assert.deepEqual(who(ev.evalNotJoined(session, teams, now), 'px-px01-D'), ['MARS-PXD1']);
    assert.deepEqual(who(ev.evalTeamStuck(session, teams, now), 'px-px01-C'), ['Team C']);
    assert.deepEqual(who(ev.evalTeamStuck(session, teams, now), 'px-px01-D'), ['MARS-PXD1']);
    // At work again (a clue two minutes ago), with the Recorder's draft idle
    // for six minutes, a help request and a report: the other cards.
    const tapped = (teamId) => ({ teamId, eventType: 'hotspot_tap', timestamp: new Date(now - 2 * 60000).toISOString() });
    Object.assign(caches, {
        recentEvents: [tapped('px-px01-C'), tapped('px-px01-D')],
        teamDrafts: [{ id: 'd1', teamKey: 'px-px01-C', text: 'one two', updatedAtMs: now - 6 * 60000 },
            { id: 'd2', teamKey: 'px-px01-D', text: 'three', updatedAtMs: now - 6 * 60000 }],
        helpRequests: [{ id: 'h1', teamId: 'px-px01-C', role: 'Navigator', createdAtMs: now - 60000 }],
        submissions: [{ id: 's1', teamId: 'px-px01-C', status: 'final', wordCount: 3, finalizedAtMs: now - 60000 }],
    });
    assert.deepEqual(who(ev.evalIdleWriter(session, teams, now), 'px-px01-C'), ['Team C · Recorder']);
    assert.deepEqual(who(ev.evalIdleWriter(session, teams, now), 'px-px01-D'), ['MARS-PXD1 · Recorder']);
    assert.deepEqual(who(ev.evalHelpRequested(session, teams, now), 'px-px01-C'), ['Team C · Navigator']);
    assert.deepEqual(who(ev.evalSubmissionFlagged(session, teams, now), 'px-px01-C'), ['Team C']);
});

test('case 6: the student-facing AR copy names AR View, not a camera or a marker', () => {
    // The AR View button's spoken label. It reuses the visible label's words
    // (WCAG 2.5.3), as a11y.writingTask does. Since 7 Dec 2026 the station
    // page's one way into the AR view is the scene doorway (js/briefing-v3.js,
    // its visible text is its name), so the key is registered but unreachable.
    const arView = entry(LOGIN, 'a11y.arView');
    assert.deepEqual(arView, { en: 'Open AR View', el: 'Άνοιγμα Προβολής AR' });
    assert.doesNotMatch(INDEX, /id="ar-camera-btn"/);
    assert.match(read('ar-app/js/briefing-v3.js'), /door:\s*\{ en: 'Open AR View', el: 'Άνοιξε την Προβολή AR' \}/);
    // Unreachable today but registered: none may describe a camera or marker.
    for (const key of ['a11y.arView', 'app.obsRemainingAR', 'state-permission.eyebrow',
        'state-permission.title', 'state-permission.body', 'tracking-strip.msg', 'arcam.guideDefault',
        'arcam.markers', 'ar.camControls.region', 'ar.scanBtn', 'ar.closeCam']) {
        const { en, el } = entry(LOGIN, key);
        assert.ok(!EN_BAD.test(en), `${key} en: ${en}`);
        assert.ok(!EL_BAD.test(el), `${key} el: ${el}`);
    }
    // The permission card no longer names one host: the build is served
    // from more than one.
    assert.ok(!/web\.app/.test(entry(LOGIN, 'state-permission.body').en));
    // app.js's inline fallback matches the catalogue.
    assert.ok(APP.includes(`window.i18nT('app.obsRemainingAR', '${entry(LOGIN, 'app.obsRemainingAR').en}')`));
    // The hidden screen's markup stays (ar-camera-screen-legacy.test.mjs);
    // only its words changed.
    const block = INDEX.slice(INDEX.indexOf('<div id="ar-camera-screen"'), INDEX.indexOf('<div id="writing-screen"'));
    assert.ok(block.length > 500);
    assert.ok(!EN_BAD.test(block.replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\s(class|id|onclick|data-[\w-]+)="[^"]*"/g, '')),
        'no visible or spoken text in the hidden screen names a camera or marker');
});

test('case 7: hub copy — the scenario editor and the Data Collection cards', () => {
    const vis = entry(HUB_I18N, 'hub.ce.s6.arVisual.p');
    const eng = entry(HUB_I18N, 'hub.an.data.c.arEngage.p');
    const mov = entry(HUB_I18N, 'hub.an.data.c.movement.p');
    assert.equal(vis.en, 'Add images, diagrams, and videos that appear in the AR view at each scene.');
    // Only logged events: ar_view_opened, ar_overlay_activated, hotspot_tap.
    assert.equal(eng.en, 'AR view openings, overlay views, hotspot taps');
    assert.ok(!/\bzoom/i.test(eng.en) && !/ζουμ/.test(eng.el), 'no zoom event is logged');
    // No QR scan is logged anywhere, so the card no longer lists one.
    assert.equal(mov.en, 'Location sequence, time at stations');
    for (const e of [vis, eng, mov]) {
        assert.ok(!EN_BAD.test(e.en) && !/\bscans?\b/i.test(e.en), e.en);
        assert.ok(!EL_BAD.test(e.el) && !/σάρωσ|σαρώσ/i.test(e.el), e.el);
        // The static fallback in hub.html says the same.
        assert.ok(HUB.includes(e.en), `hub.html fallback for "${e.en}"`);
    }
});

test('case 8: the standalone dashboard sends no marker hint', () => {
    // The hints live in _quickWords since 2 Dec 2026 (live dashboard
    // feedback): one table that the Send Hint button's preview and the send
    // both read, so the teacher sees the words before they go.
    const at = DASH.indexOf('_quickWords(kind, group) {');
    assert.notEqual(at, -1);
    assert.match(DASH, /const hint = this\._quickWords\('hint', group\);/, 'Send Hint sends from the table');
    // Code only: the comment above the array explains why no hint names a
    // marker, and says the word doing so.
    const hints = DASH.slice(at, DASH.indexOf("if (kind === 'encourage')", at))
        .replace(/\/\/[^\n]*/g, '');
    assert.match(hints, /en: 'Look at the scene again - there might be clues you missed\.'/);
    assert.match(hints, /el: 'Κοιτάξτε ξανά τη σκηνή - ίσως υπάρχουν στοιχεία που σας ξέφυγαν\.'/);
    assert.ok(!/marker/i.test(hints) && !EL_BAD.test(hints));
    const qm = DASH_HTML.slice(DASH_HTML.indexOf('<div class="quick-messages">'),
        DASH_HTML.indexOf('</div>', DASH_HTML.indexOf('<div class="quick-messages">')));
    assert.match(qm, /selectQuickMessage\('Κοιτάξτε ξανά τη σκηνή για στοιχεία που ίσως σας ξέφυγαν\.'\)/);
    assert.match(qm, /Look at the scene again/);
    assert.ok(!/marker/i.test(qm) && !EL_BAD.test(qm));
});

test('case 9: the copy linter carries the no-markers rule and reaches every surface above', () => {
    const rule = noMarkersRule();
    const surfaces = LINT.slice(LINT.indexOf('const SURFACE_FILES = ['), LINT.indexOf('];', LINT.indexOf('const SURFACE_FILES = [')));
    for (const f of ['teacher-dashboard/attention-queue.js', 'teacher-dashboard/dashboard.js',
        'teacher-dashboard/index.html', 'hub.html', 'index.html']) {
        assert.ok(surfaces.includes(`'${f}'`), `audit-copy must scan ${f}`);
    }
    assert.match(LINT, /const SPEC_FILES = \['teacher-dashboard\/attention-spec\.json'\];/);
    assert.match(LINT, /JSON\.parse\(fs\.readFileSync\(new URL\(rel, ROOT\)/, 'the spec is read as JSON');
    assert.match(LINT, /\(\?:aria-label\|title\|alt\|placeholder\)/, 'attribute values are scanned');
    assert.match(LINT, /\\b\(\?:text\|en\):/, 'text:/en: payload values are scanned');
    // Every string the change replaced trips the rule ...
    for (const old of [
        'No location advance in {minutes} minutes. They may not be finding the AR marker.',
        'Teacher hint: check the AR marker again',
        'You still have 2 observation(s) to mark in the AR scene before you can submit the report. Point your camera at the marker and tap each pending item.',
        'Open augmented reality camera view',
        'camera permission blocked',
        "Tried to open the AR view but the browser denied camera access. They can't see the scene.",
        'Enable the camera in your browser settings',
        'Add images, diagrams, and videos that appear in the AR camera view at each scene.',
        'Camera activations, overlay views, zoom interactions',
        'Check the AR marker again - there might be clues you missed.',
        'Check AR markers',
        'Tracking lost · point at the marker again',
        'Point your camera at the equipment to see augmented information...',
        'Launch AR marker scanner',
        'Close AR camera view',
        'AR camera controls',
        'MARS-VET needs camera access for the AR scene',
    ]) assert.ok(rule.test(old), `the rule must flag: ${old}`);
    // ... and story content, QR wording and the new copy do not.
    for (const fine of [
        'The third-floor corridor camera was offline for a scheduled firmware update',
        'Check the thermal camera image of the outdoor unit area.',
        'VIP special request marker',
        'Scan to open MARS-VET',
        'Teacher hint: open AR View again and look closely — there may be clues you missed.',
        "Allow the site in your browser's site settings, then reload the page.",
        SPEC.signals['team-stuck'].detail.en,
        SPEC.signals['permission-denied'].detail.en,
    ]) assert.ok(!rule.test(fine), `the rule must not flag: ${fine}`);
});

test('case 10: the student app reads textEl for Greek, and the hints rule accepts it', () => {
    const listener = lift(APP, '_initTeacherHintsListener() {');
    assert.match(listener,
        /const hintText = \(this\.currentLanguage === 'el' && data\.textEl\) \? data\.textEl : data\.text;/);
    assert.match(listener, /_listenTeacherChannel\(db, 'hints'/);
    // No key allowlist on hints: textEl (and the dashboard's own textEl)
    // write without a rules change. A future allowlist must list it.
    const at = RULES.indexOf('match /hints/{hintId} {');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    // Written by the team's own teacher (teacherOwnsTeam via teamStaff).
    assert.match(block, /allow create: if teamStaff\(request\.resource\.data\.get\('teamId', ''\)\);/);
    assert.ok(!/hasOnly|hasAll|keys\(\)/.test(block));
});

test('case 11: Send nudge writes English and Greek, whatever the teacher\'s chrome language', async () => {
    const writes = runAction('send-nudge', { meta: { teamId: 'team-d' } });
    await Promise.resolve();
    assert.equal(writes.length, 1, 'one nudges doc');
    const { name, data } = writes[0];
    assert.equal(name, 'nudges');
    assert.equal(data.teamId, 'team-d');
    assert.equal(data.text, 'Keep going — you are on the right track.');
    assert.equal(data.textEl, 'Συνεχίστε να γράφετε — είστε σε καλό δρόμο!');
    // The payload no longer depends on the chrome language.
    const nudge = AQ.slice(AQ.indexOf("case 'send-nudge':"), AQ.indexOf("case 'add-scaffolding':"));
    assert.ok(!/text: lang ===/.test(nudge), 'text is not chosen by the teacher\'s language');
    // The student app reads nudges docs through the same handler, and the
    // nudges rule has no key lock that would refuse textEl.
    const listener = lift(APP, '_initTeacherHintsListener() {');
    assert.match(listener, /_listenTeacherChannel\(db, 'nudges'[\s\S]*?forEach\(handle\)/);
    const at = RULES.indexOf('match /nudges/{');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.ok(!/hasOnly|hasAll|keys\(\)/.test(block));
});
