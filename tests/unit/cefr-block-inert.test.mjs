/**
 * The dashboard's CEFR management block is inert on the shipped page,
 * but it still ran on every init and presented itself as live.
 *
 * Still true after the CEFR content model went live at CLASS level (hub
 * Settings -> CEFR level; see cefr-header-dormant.test.mjs): the block below
 * is the PER-LEARNER half (a learner model, a content adapter, a diagnostic
 * quiz), which the manuscript states is specified and awaits implementation.
 * The class level reaches students through teacherClasses, not through the
 * block, so nothing here changes with it.
 *
 * Nothing under ar-app/ defines window.CEFRLearnerModel, CEFRContentAdapter
 * or CEFRDiagnosticQuiz, teacher-dashboard/index.html has no #cefr-panel,
 * and no diagnostic.html exists in the hosting root — yet init() awaited
 * initCEFRManagement, which logged "[Dashboard] Initializing CEFR
 * management...", registered four window listeners (cefr-suggestion,
 * cefr-mode-changed, cefr-autonomous-mode-changed, cefr-auto-adjustment)
 * that nothing in the tree dispatches, and logged "initialized". Observed in
 * node:vm with the real method on a stub Dashboard and an empty window: 4
 * addEventListener calls and 2 log lines, on a page where every method in
 * the block returns at its element guard. startDiagnosticQuiz, if it were
 * ever reached, copied `${origin}/diagnostic.html?quiz=…` to the clipboard
 * and told the teacher to share it — a link to a 404.
 *
 * Fixed by making the block honest rather than removing it (by
 * design): initCEFRManagement returns before the log and the listeners
 * when neither a CEFR module nor the panel is present (the three state
 * fields it would have resolved keep their defaults), the section header
 * says the block is inert, startDiagnosticQuiz refuses to hand out a
 * diagnostic.html link (the page does not ship, and the firebase.json
 * catch-all rewrite to /index.html means it cannot be probed for either),
 * and the empty "DEMO DATA" header now sits above loadDemoData, which had
 * been filed under CEFR.
 *
 * Deliberately NOT changed: the block's contents (a deployment that ships
 * the modules gets the same listeners and panel it always would — case 4
 * pins that), and the init() call site.
 *
 * Fails against the unmodified tree: 4 of 7.
 * (Cases 3, 4 and 6 pin preserved behaviour or a premise and pass either
 * way.)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const IDX = read('ar-app/teacher-dashboard/index.html');

/**
 * Brace-match an object-literal method out of dashboard.js, skipping
 * strings and comments (startDiagnosticQuiz carries template literals).
 */
function extractMethod(name) {
    const m = new RegExp(`\\n    (?:async )?${name}\\(([^)]*)\\)\\s*\\{`).exec(DASH);
    assert.ok(m, `${name} must exist`);
    const open = DASH.indexOf('{', m.index);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < DASH.length; i++) {
        const c = DASH[i], next = DASH[i + 1];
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
    assert.equal(depth, 0, `${name} braces did not balance`);
    return DASH.slice(m.index, i + 1);
}

/** The real initCEFRManagement on a stub Dashboard, against a given window. */
async function runInit(winExtras = {}, hasPanel = false) {
    const calls = { listeners: [], logs: [] };
    const ctx = {
        window: {
            addEventListener: (name) => calls.listeners.push(name),
            ...winExtras,
        },
        document: { getElementById: (id) => (hasPanel && id === 'cefr-panel' ? {} : null) },
        console: { log: (...a) => calls.logs.push(a.join(' ')), warn() {}, error() {} },
    };
    vm.createContext(ctx);
    vm.runInContext(
        'globalThis.Dashboard = {\n' +
        '    renderCEFRPanel() { this._rendered = true; },\n' +
        '    async loadStudentProfiles() { this._loaded = true; },\n' +
        '    updateCEFRToggleUI() {}, handleCEFRSuggestion() {}, handleCEFRAutoAdjustment() {},\n' +
        extractMethod('initCEFRManagement') + '\n};', ctx);
    await ctx.Dashboard.initCEFRManagement();
    return { D: ctx.Dashboard, calls };
}

test('case 1: with no CEFR module and no panel, no window listeners are registered', async () => {
    const { calls } = await runInit();
    assert.deepEqual(calls.listeners, [],
        'nothing in the tree dispatches cefr-* events; listeners for them are dead weight on every load');
});

test('case 2: ...and nothing is logged as "initializing"', async () => {
    const { calls } = await runInit();
    assert.deepEqual(calls.logs, [], 'a log line claiming CEFR management started is a lie on this page');
});

test('case 3: the three CEFR state fields still get their defaults', async () => {
    const { D } = await runInit();
    assert.equal(D.cefrAdaptiveModeEnabled, false);
    assert.equal(D.cefrAutonomousModeEnabled, false);
    assert.equal(D.cefrSessionOverride, null);
});

test('case 4: a deployment that ships a CEFR module gets the block as before', async () => {
    const { D, calls } = await runInit({
        CEFRLearnerModel: { init: async () => {}, autonomousMode: true },
    });
    assert.deepEqual(calls.listeners.slice().sort(), [
        'cefr-auto-adjustment', 'cefr-autonomous-mode-changed', 'cefr-mode-changed', 'cefr-suggestion',
    ]);
    assert.equal(D.cefrAutonomousModeEnabled, true, 'state is read from the module when it exists');
    assert.ok(D._rendered && D._loaded, 'the panel render and profile load still run');
    assert.ok(calls.logs.some((l) => /CEFR management/.test(l)));
});

/** The real startDiagnosticQuiz; `fetch` is a recorder proving no probe is made. */
async function runQuiz(probeOk) {
    const calls = { copied: [], alerts: [], activity: [], closed: [], probes: [] };
    const ctx = {
        window: { location: { origin: 'https://example.test' } },
        document: {
            getElementById: (id) => (id === 'diagnostic-quiz-select' ? { value: 'quiz_a1' }
                : id === 'diagnostic-send-link' ? { checked: true } : null),
        },
        navigator: { clipboard: { writeText: async (s) => { calls.copied.push(s); } } },
        fetch: async (url, opts) => { calls.probes.push([url, opts && opts.method]); return { ok: probeOk }; },
        mvAlert: (m) => calls.alerts.push(m),
        encodeURIComponent,
        console: { log() {}, warn() {}, error: (...a) => calls.alerts.push('ERR ' + a.join(' ')) },
    };
    vm.createContext(ctx);
    vm.runInContext(
        'globalThis.Dashboard = {\n' +
        '    currentDiagnosticStudent: "S01",\n' +
        '    addActivityItem(item) { globalThis.__activity.push(item); },\n' +
        '    closeModal(id) { globalThis.__closed.push(id); },\n' +
        extractMethod('startDiagnosticQuiz') + '\n};', ctx);
    ctx.__activity = calls.activity;
    ctx.__closed = calls.closed;
    await ctx.Dashboard.startDiagnosticQuiz();
    return calls;
}

test('case 5: with no diagnostic page the quiz link is not copied or logged as sent', async () => {
    const calls = await runQuiz(false);
    assert.deepEqual(calls.copied, [], 'a link to a 404 must not reach the clipboard');
    assert.deepEqual(calls.activity, [], 'and the feed must not say a quiz was initiated');
    assert.deepEqual(calls.closed, [], 'the dialog stays open so the teacher reads the reason');
    assert.equal(calls.alerts.length, 1);
    assert.match(calls.alerts[0], /diagnostic\.html/, 'the message names the missing page');
    assert.deepEqual(calls.probes, [], 'the firebase.json catch-all rewrite answers 200 for every path, so a probe cannot tell and must not be relied on');
});

test('case 6: the premise holds — no diagnostic.html ships in the hosting root', () => {
    assert.ok(!existsSync(resolve(repo, 'ar-app', 'diagnostic.html')));
    assert.ok(!IDX.includes('id="cefr-panel"'));
    assert.ok(!/window\.CEFR(LearnerModel|ContentAdapter|DiagnosticQuiz)\s*=/.test(DASH));
});

test('case 7: the section headers tell the truth about what sits under them', () => {
    const demo = DASH.indexOf('// ==================== DEMO DATA ====================');
    const cefr = DASH.indexOf('// ==================== CEFR MANAGEMENT ====================');
    const load = DASH.indexOf('\n    loadDemoData() {');
    assert.ok(demo !== -1 && cefr !== -1 && load !== -1);
    assert.ok(demo > cefr, 'the DEMO DATA header used to be an empty section above CEFR');
    const between = DASH.slice(demo, load);
    assert.ok(!/\n    (?:async )?\w+\([^)]*\)\s*\{/.test(between),
        'loadDemoData is the first method under the DEMO DATA header');
    const cefrHeader = DASH.slice(cefr, DASH.indexOf('async initCEFRManagement()', cefr));
    assert.match(cefrHeader, /[Ii]nert/, 'the CEFR header says the block is inert on the shipped page');
});
