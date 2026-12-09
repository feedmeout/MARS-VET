/**
 * The behavioural telemetry is an append-only event stream, and hints_used
 * counts a student's requests.
 *
 * The manuscript: "The behavioural telemetry is held as an immutable event
 * stream ... The event-sourced arrangement was chosen for research
 * integrity, since an append-only stream can be audited and replayed", and
 * hints used is one of the six core outcomes computed from it.
 *
 * Before: clients could not update an event, but an admin could delete one
 * (firestore.rules /events allowed delete for isAdmin teachers), and the LA
 * dashboard's Clear Data button batch-deleted the whole sessions and events
 * collections with it. And app.js switchScaffoldLevel logged a scaffold_hint
 * every time the hints list painted with the hints shown (on arrival, on a
 * language flip, on a teacher's "Add scaffolding"), so hints_used counted
 * screens as well as requests.
 *
 * After:
 *   - /events allows create and read only: no client deletes or changes an
 *     event, admins included (the emulator suite pins it:
 *     tests/firestore-rules/rules.test.mjs "events: append-only");
 *   - no client code path deletes an event; Clear Data clears the
 *     dashboard's copy on the device (the sample data and the copies of
 *     sessions the database holds) and keeps a session the device has not
 *     sent, whose events exist nowhere else;
 *   - the erasure processor (Admin SDK, which rules do not govern) still
 *     erases a withdrawn learner's events: the right to erasure;
 *   - every hint_usage is a student's act: opening the hints, a word-bank
 *     term, a sentence starter, a checklist tick. Nothing logs a render.
 *
 * Fails against the unmodified tree: 5 of 7 (the erasure pin and the
 * one-producer pin held before, and have to keep holding).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const RULES = read('firestore.rules');
const APP = read('ar-app/app.js');
const TD = read('ar-app/analytics/teacher-dashboard.html');

const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1 ');

/** A function's source, from its signature to its closing brace. */
function fnSource(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let depth = 0;
    for (let i = src.indexOf('{', at + sig.length - 1); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** Every client file: the pages and scripts the app serves (not the catalogue or vendor code). */
function clientFiles() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (statSync(p).isDirectory()) {
                if (name !== 'vendor' && name !== 'node_modules') walk(p);
            } else if (/\.(js|html)$/.test(name) && !/^scenarios-/.test(name)) {
                out.push(relative(repo, p).replace(/\\/g, '/'));
            }
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('firestore.rules: /events takes new events and reads them, and nothing else', () => {
    const at = RULES.indexOf('match /events/{eventId} {');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    // A signed-in caller and an event-shaped doc (it was `if true`).
    assert.match(block, /allow create: if request\.auth != null && isValidEvent\(\);/);
    assert.match(block, /allow read:/);
    assert.doesNotMatch(block, /allow (delete|update|write)\b/, 'append-only for every client, admins included');
});

test('no client code path deletes an event', () => {
    const files = clientFiles();
    assert.ok(files.length > 50, 'client files scanned: ' + files.length);
    for (const f of files) {
        const src = stripComments(read(f));
        // Every statement that names the events collection.
        const re = /(collection|_scopedCollection|_readResearchCollection)\(\s*['"]events['"]/g;
        let m;
        while ((m = re.exec(src))) {
            const stmt = src.slice(m.index, src.indexOf(';', m.index) + 1);
            assert.doesNotMatch(stmt, /\.delete\(|deleteDoc|batch\.delete/, `${f}: ${stmt.slice(0, 120)}`);
        }
        // A collection-wide wipe helper, handed 'events' by name.
        assert.doesNotMatch(src, /delete\w*\([^)]*['"]events['"]/, f + ': a delete helper handed the events collection');
    }
    // The dashboard's wipe helper and its batch deletes are gone.
    assert.doesNotMatch(stripComments(TD), /deleteCollectionInBatches|batch\.delete\(|\.delete\(\)/);
});

test('Clear Data clears the dashboard\'s copy on the device and calls nothing in the database', async () => {
    const helper = fnSource(TD, 'function laDeviceSessionsToClear(sessionIds, demoIds, syncedIds) {');
    const clear = fnSource(TD, 'async function clearDemoData() {');
    const parse = fnSource(TD, 'function safeParseStored(key, fallback) {');
    assert.doesNotMatch(stripComments(clear), /firebase|firestore|FirebaseService|\.delete\(/);

    const store = new Map(Object.entries({
        la_sessions: JSON.stringify(['demo_team_alpha_1', 'demo_x', 'sess_synced', 'sess_unsent']),
        la_demo_session_ids: JSON.stringify(['demo_team_alpha_1', 'demo_x']),
        la_synced_sessions: JSON.stringify(['sess_synced']),
        la_session_demo_team_alpha_1: '{}', la_session_demo_x: '{}',
        la_session_sess_synced: '{"session":{}}', la_session_sess_unsent: '{"session":{}}',
    }));
    const calls = [];
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        // Any touch of the database is a failure.
        firebase: new Proxy({}, { get() { throw new Error('the database was touched'); } }),
        appConfirm: async () => true,
        tdT: (k) => k,
        mvAlert: (m) => calls.push(['alert', m]),
        updateLADemoUI: () => calls.push(['ui']),
        loadData: () => calls.push(['load']),
        console: { error() {}, warn() {}, log() {} },
        JSON,
    };
    vm.createContext(ctx);
    vm.runInContext(`const LA_DEMO_IDS_KEY = 'la_demo_session_ids'; var _lastMergedData = [{ old: 1 }];
        ${parse}\n${helper}\n${clear}\nthis.run = clearDemoData; this.split = laDeviceSessionsToClear;
        this.cache = () => _lastMergedData;`, ctx);
    await ctx.run();
    assert.deepEqual(JSON.parse(store.get('la_sessions')), ['sess_unsent'], 'the unsent session stays');
    assert.ok(store.has('la_session_sess_unsent'), 'with its events, which exist nowhere else');
    for (const id of ['demo_team_alpha_1', 'demo_x', 'sess_synced']) assert.ok(!store.has('la_session_' + id), id);
    assert.ok(!store.has('la_demo_session_ids'), 'the sample data is off');
    assert.equal(ctx.cache().length, 0, 'the polling cache is reset');
    assert.deepEqual(calls, [['ui'], ['load']], 'the panels reload from what is left and from the database');
    // A demo_ id that never made the demo list is sample data too.
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.split(['demo_a', 'b', 'c'], [], ['c']))), { remove: ['demo_a', 'c'], keep: ['b'] });

    // The confirm says what happens, in both languages, and names no backend.
    for (const re of [/'td\.confirm\.clearData': '([^']*)'/g]) {
        const texts = [...TD.matchAll(re)].map((m) => m[1]);
        assert.equal(texts.length, 2, 'EN and EL');
        assert.match(texts[0], /Nothing in the database is deleted/);
        for (const t of texts) assert.doesNotMatch(t, /Firestore|Firebase|\bthis\b|\bthese\b/i);
    }
    assert.doesNotMatch(TD, /td\.alert\.clearAdminOnly/, 'no admin-only refusal to report: nothing is refused');
});

test('the right to erasure still removes a withdrawn learner\'s events, through the Admin SDK', () => {
    for (const f of ['functions/index.js', 'scripts/process-deletion-requests.mjs']) {
        const src = read(f);
        assert.match(src, /firebase-admin/, f + ' runs on the Admin SDK');
        assert.match(src, /\{ collection: 'events',\s+keyField: 'participantId' \}/, f + ' erases events');
    }
});

test('hints_used counts requests: every hint_usage call is a student\'s act', () => {
    // The class methods of app.js that call trackHintUsage.
    const callers = new Set();
    const lines = APP.split('\n');
    lines.forEach((line, i) => {
        if (!/trackHintUsage\(/.test(line) || /^\s*(\/\/|\*)/.test(line)) return;
        for (let j = i; j >= 0; j--) {
            const m = /^    (?:async )?([A-Za-z_]\w*)\([^)]*\) \{$/.exec(lines[j]);
            if (m) { callers.add(m[1]); return; }
        }
    });
    assert.deepEqual([...callers].sort(), ['insertStarter', 'toggleWritingSupport']);
    // Each runs from the student's own control, and from nothing automatic.
    assert.match(APP, /onclick="window\.app && window\.app\.toggleWritingSupport\('\$\{k\}'\)"/);
    const starterCalls = [...APP.matchAll(/\.insertStarter\(/g)].length;
    assert.equal(starterCalls, 2, 'insertStarter: from the word-bank chip and the starter chip only');
    assert.match(fnSource(APP, '    insertWordBankTerm(index) {'), /this\.insertStarter\(entry\.term, 'word_bank'\)/);
    assert.match(fnSource(APP, '    insertSentenceStarter(index) {'), /this\.insertStarter\(starter, 'sentence_starter'\)/);
    assert.match(APP, /onclick="window\.app && window\.app\.insertWordBankTerm\(\$\{i\}\)"/);
    assert.match(APP, /onclick="window\.app && window\.app\.insertSentenceStarter\(\$\{i\}\)"/);
    // Opening the hints logs; closing them does not.
    const toggle = fnSource(APP, '    toggleWritingSupport(name) {');
    assert.match(toggle, /if \(name === 'hints' && state\.shown\.hints && state\.hints\.length\)/);
    // The render logs nothing.
    assert.doesNotMatch(fnSource(APP, '    switchScaffoldLevel(level, opts = {}) {'), /trackHintUsage/);
});

test('a checklist tick is the student checking their text, not a hint: its own event', () => {
    // Owner decision, 30 October 2026: ticks stop counting toward hints_used.
    assert.match(APP, /onchange="window\.app\.trackChecklistItem\(\$\{idx\}, this\.checked\)"/);
    const tick = fnSource(APP, '    trackChecklistItem(index, checked) {');
    assert.doesNotMatch(tick, /trackHintUsage/);
    assert.match(tick, /window\.LA\.trackChecklistTick\(this\.currentLocationIndex, index, checked\)/);
    const LA = read('ar-app/analytics/la-module.js');
    const logger = fnSource(LA, '    trackChecklistTick(locationIndex, itemIndex, checked) {');
    assert.match(logger, /this\.logEvent\('checklist_tick', \{/);
    assert.doesNotMatch(logger, /hint_usage/);
    assert.doesNotMatch(fnSource(LA, '    trackHintUsage(locationIndex, hintType, hintContent = null) {'), /'checklist'/);
});

test('no other client module logs a hint use', () => {
    for (const f of clientFiles()) {
        if (f === 'ar-app/app.js' || f === 'ar-app/analytics/la-module.js') continue;
        assert.doesNotMatch(stripComments(read(f)), /trackHintUsage\(|logEvent\(\s*['"]hint_usage['"]/, f);
    }
    // la-module.js: the one producer, behind trackHintUsage.
    const LA = stripComments(read('ar-app/analytics/la-module.js'));
    assert.equal([...LA.matchAll(/logEvent\(\s*'hint_usage'/g)].length, 1);
});

test('the docs say so', () => {
    const doc = read('docs/architecture/06-research-analytics.md');
    assert.match(doc, /append-only/);
    assert.match(doc, /hints_used/);
});
