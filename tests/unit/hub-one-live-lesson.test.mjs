/**
 * Starting a lesson in a class whose Teams tab had not been opened, and the
 * one-live-lesson rule said only at the last moment.
 *
 * WHAT WAS WRONG (user test of the demo, 2 Dec 2026; p6-01, p1, p2, p5):
 *
 *   1. The first "Start Session" in a class WITH teams said "The class has no
 *      teams … students will sit on the waiting screen"; after a visit to the
 *      Teams tab the same press gave the other dialog. startClassSession
 *      counted TeamManager.getAllTeams(classId), the device's copy of the
 *      class's teams, and only the Teams tab fills that copy
 *      (refreshClassTeamsFromCloud, once per class). On a fresh device, or
 *      before that tab was opened, a class with teams counted 0. A real-class
 *      bug, not only the demo's.
 *   2. The hub keeps one live lesson at a time (decision 29 of the demo
 *      review keeps it), and Start in another class ends the running one after
 *      asking. Nothing said so before that question, and the question read
 *      "will END the live session … Its students are locked out straight
 *      away, in the middle of whatever they are doing", which alarmed every
 *      tester.
 *
 * HOW IT WAS OBSERVED: the user-test driver on the demo at 1280 and 390 px
 * (sessions p1, p2, p5, p6), and here by running the real blocks.
 *
 * THE FIX (ar-app/hub.html, js/hub-i18n.js):
 *   1. The class's teams are read before the count, the way the Teams tab
 *      reads them, within HUB_TEAMS_CHECK_TIMEOUT_MS. A read that fails says
 *      nothing (we cannot count), except where no cloud is configured and the
 *      device's copy is all there is. What Start does is otherwise unchanged.
 *   2. The Session tab of every other class says it before any click ("One
 *      live lesson at a time. <class> is running a lesson now; starting one
 *      here ends it.") with a button that opens the running class; the
 *      question is calm and plain and still names both classes and what
 *      happens to the students. The rule itself is unchanged.
 *
 * Fails against the unmodified tree: 9 of 11.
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
const HUB = read('ar-app/hub.html');
const I18N = read('ar-app/js/hub-i18n.js');

/** Brace-match a function out of the source, skipping strings and comments. */
function lift(src, signature, from = 0) {
    const start = src.indexOf(signature, from);
    assert.notEqual(start, -1, `${signature} must exist`);
    const open = src.indexOf('{', start + signature.length - 1);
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

// ─── 1. Start reads the class's teams before it warns ────────────────────

/** The real "class has no teams" block of startClassSession, run with stubs. */
async function teamsCheck({ cache = [], cloud, db = {}, budgetMs = 200 }) {
    const fnAt = HUB.indexOf('async function startClassSession(opts)');
    assert.notEqual(fnAt, -1);
    const start = HUB.indexOf('            try {\n                const _teamClassId', fnAt);
    assert.notEqual(start, -1, 'the teams check moved');
    const endMarker = '} catch (e) { /* team lookup failed — never block the session on it */ }';
    const end = HUB.indexOf(endMarker, start);
    assert.notEqual(end, -1);
    const block = HUB.slice(start, end + endMarker.length);

    const asked = [];
    const reads = [];
    const TeamManager = {
        getAllTeams: (id) => cache.filter((t) => t.classId === id),
    };
    if (cloud !== 'none') {
        TeamManager.refreshClassTeamsFromCloud = (id) => {
            reads.push(id);
            if (cloud === 'never') return new Promise(() => {});
            if (cloud === 'fail') return Promise.reject(new Error('offline'));
            return Promise.resolve({ ok: true, teams: cloud });
        };
    }
    const window = { AppState: { getClassSpecId: (name) => (name === 'Β1 Ψύξη' ? 'C07' : null) }, TeamManager };
    const hubWithTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
    // eslint-disable-next-line no-new-func
    const run = new Function('window', 'AppState', 'TeamManager', 'db', 'hubWithTimeout', 'HUB_TEAMS_CHECK_TIMEOUT_MS',
        'mvConfirm', 'hubT', 'mcShowSessionMessage', 'className',
        `return (async function () { ${block}\n return 'went on'; })();`);
    const t0 = Date.now();
    const out = await run(window, window.AppState, TeamManager, db, hubWithTimeout, budgetMs,
        async (msg, opts) => { asked.push({ msg, opts }); return false; },
        (_k, fallback) => fallback, () => {}, 'Β1 Ψύξη');
    return { asked, reads, out, ms: Date.now() - t0 };
}

const TEAMS = ['T010', 'T011', 'T012'].map((id) => ({ id, classId: 'C07', name: id }));

test('a class with teams on the server is not told it has none, though the device holds none yet (p6-01)', async () => {
    const r = await teamsCheck({ cache: [], cloud: TEAMS });
    assert.deepEqual(r.asked, [], 'no "the class has no teams" question');
    assert.equal(r.out, 'went on');
});

test('the class’s teams are read first, for that class, as the Teams tab reads them', async () => {
    const r = await teamsCheck({ cache: [], cloud: TEAMS });
    assert.deepEqual(r.reads, ['C07']);
});

test('a class that really has no teams is still warned, with the same question', async () => {
    const r = await teamsCheck({ cache: [], cloud: [] });
    assert.equal(r.asked.length, 1);
    assert.equal(r.asked[0].opts.title, 'The class has no teams');
    assert.match(r.asked[0].msg, /Β1 Ψύξη has no teams yet/);
    assert.equal(r.out, undefined, 'declining still starts nothing');
});

test('a read that fails says nothing rather than guess from an empty copy', async () => {
    const r = await teamsCheck({ cache: [], cloud: 'fail' });
    assert.deepEqual(r.asked, []);
});

test('a read that never settles is given up after the budget, and says nothing', async () => {
    const r = await teamsCheck({ cache: [], cloud: 'never', budgetMs: 150 });
    assert.deepEqual(r.asked, []);
    assert.ok(r.ms < 1500, `Start waited ${r.ms} ms`);
    assert.match(HUB, /const HUB_TEAMS_CHECK_TIMEOUT_MS = \d+;/);
});

test('with no cloud configured the device’s copy is all there is, and counts', async () => {
    const none = await teamsCheck({ cache: [], cloud: 'none', db: null });
    assert.equal(none.asked.length, 1, 'an empty local class is warned');
    const some = await teamsCheck({ cache: TEAMS, cloud: 'none', db: null });
    assert.deepEqual(some.asked, [], 'a local class with teams is not');
});

// ─── 2. One live lesson at a time, said before any click ────────────────

// mcV2Escape's regexes hold a quote, which the brace matcher would read as
// a string: cut at its closing brace instead.
function escapeFn() {
    const at = HUB.indexOf('function mcV2Escape(s) {');
    assert.notEqual(at, -1);
    const close = '\n        }';
    return HUB.slice(at, HUB.indexOf(close, at) + close.length);
}

function noteFn(currentSession) {
    const code = [
        escapeFn(),
        lift(HUB, 'function mcOneLiveNoteHtml(selectedClass) {'),
        'return mcOneLiveNoteHtml;',
    ].join('\n');
    // eslint-disable-next-line no-new-func
    return new Function('currentSession', 'SESSION_STATES', 'hubT', code)(
        currentSession, { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' }, (_k, fallback) => fallback);
}

test('another class’s Session tab says one lesson runs at a time, names it, and opens it', () => {
    const html = noteFn({ className: 'Demo · Tourism & Hospitality', state: 'active', sessionId: 's1' })('Demo · HVAC & Refrigeration');
    assert.match(html, /One live lesson at a time\./);
    assert.match(html, /<strong>Demo · Tourism &amp; Hospitality<\/strong> is running a lesson now; starting one here ends it\./);
    assert.match(html, /<button[^>]*onclick="mcOpenLiveClass\(\)"[^>]*>Open Demo · Tourism &amp; Hospitality<\/button>/);
    assert.match(html, /min-height: 44px/, 'a touch-sized button');
});

test('nothing is said in the running class itself, for a locked session, or with none', () => {
    assert.equal(noteFn({ className: 'A', state: 'active' })('A'), '');
    assert.equal(noteFn({ className: 'A', state: 'locked' })('B'), '', 'Start does not end a locked session');
    assert.equal(noteFn(null)('B'), '');
    // A class name is text, never markup.
    assert.doesNotMatch(noteFn({ className: '<img src=x>', state: 'active' })('B'), /<img/);
});

test('the Session tab shows the note under "No active session", and the button opens the running class on its Session tab', () => {
    const ui = lift(HUB, 'function mcUpdateSessionUI() {');
    assert.match(ui, /\+ mcOneLiveNoteHtml\(_selectedClass\);/);
    const open = lift(HUB, 'function mcOpenLiveClass() {');
    assert.match(open, /mcSelectClass\(s\.className\);\s*mcV2ShowTab\('session'\);/);
    assert.match(HUB, /window\.mcOpenLiveClass = mcOpenLiveClass;/);
});

test('the question is calm and plain, and still names both classes and what happens to the students', () => {
    const fnAt = HUB.indexOf('const supersedeOk = await mvConfirm(');
    const call = HUB.slice(fnAt, fnAt + 900);
    assert.doesNotMatch(call, /will END|locked out straight away|in the middle of whatever/);
    assert.match(call, /'\{prior\} is running a lesson now\. Starting \{new\} ends that lesson: its students can no longer send work, and the work they have already sent is kept\.'/);
    assert.match(call, /title: hubT\('hub\.mc\.session\.supersedeTitle', 'One live lesson at a time'\)/);
    assert.match(call, /danger: true/, 'still styled as the action it is');
});

test('every new or changed string is in the shared table in both languages, placeholders kept', () => {
    for (const key of ['hub.mc.session.supersedeTitle', 'hub.mc.session.supersedeMsg', 'hub.mc.session.oneLive', 'hub.mc.session.openLive']) {
        const at = I18N.indexOf("'" + key + "':");
        assert.notEqual(at, -1, key);
        // To the entry's own end: a Greek value may hold "{new},".
        const entry = I18N.slice(at, I18N.indexOf("' },", at) + 1);
        assert.match(entry, /en: '/, key + ' English');
        assert.match(entry, /el: '/, key + ' Greek');
        const en = (entry.match(/en: '((?:[^'\\]|\\.)*)'/) || [])[1];
        const el = (entry.match(/el: '((?:[^'\\]|\\.)*)'/) || [])[1];
        for (const ph of (en.match(/\{\w+\}/g) || [])) assert.ok(el.includes(ph), `${key}: Greek keeps ${ph}`);
        assert.doesNotMatch(en, /\b(this|these)\b/i);
    }
    assert.doesNotMatch(I18N, /en: '[^'\n]*locked out straight away/, 'no English value says it any more');
});
