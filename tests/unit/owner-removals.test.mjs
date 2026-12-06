/**
 * Removals decided 2026-07-23 after hands-on testing.
 *
 * Several surfaces were REMOVED outright rather than improved. The
 * removals are pure deletions, so the regression risk is not that the
 * feature comes back — it is that the deletion took a live neighbour with it.
 * Each case therefore asserts BOTH that the feature is gone AND that the
 * things sitting next to it in the same file survived.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

// Load collaboration-ui.js against a minimal DOM stub and hand back the
// global CollabUI instance, so the feedback panel can be rendered for real
// rather than pattern-matched in source.
function loadCollabUI({ lang = 'en' } = {}) {
    const makeEl = () => ({
        className: '', id: '', innerHTML: '', textContent: '',
        style: {}, dataset: {}, appendChild() {}, addEventListener() {},
    });
    const document = {
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: makeEl,
        head: { appendChild() {} },
        body: { appendChild() {} },
        addEventListener() {},
    };
    const window = {
        document,
        app: { currentLanguage: lang },
        LoginI18n: null,
        ConditionSystem: null,
        addEventListener() {},
    };
    const ctx = { window, document, console };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/collaboration-ui.js')}\nthis.__ui = window.CollabUI;`, ctx);
    return ctx.__ui;
}

// A low-score result carrying both per-blank recheck hints and a missing
// role — exactly the input that used to produce the "Next steps" box.
const LOW_SCORE_RESULT = {
    score: 0.2,
    feedback: [
        { type: 'recheck', blankIndex: 0, message: 'Does not match the scene: look again at the condenser coils.' },
        { type: 'recheck', blankIndex: 1, message: '4 more item(s) also need re-checking against the scene.' },
        { type: 'missing', role: null, message: 'Response is too short to assess.' },
        { type: 'success', role: null, message: 'The report uses the template.' },
    ],
    missingElements: [{ role: 'navigator' }, { role: 'recorder' }],
    breakdown: null,
};

// The Help tab's "Live URLs" block (Student Login / Teacher Login
// links) is useless to teachers; remove the block and the six i18n keys that
// only it used.
//
// The trap: `hub.help.urls.*` is NOT a contiguous namespace in hub-i18n.js.
// The `hub.pp.*` keys (Paper progress log — the PAPER classes' Grading pane,
// 18 live references in hub.html) sit INSIDE it. Deleting "the block" as one
// range silently breaks paper-class grading in both languages.

test('the Help tab no longer renders the Live URLs block', () => {
    const hub = read('ar-app/hub.html');
    for (const key of [
        'hub.help.urls.title',
        'hub.help.urls.intro',
        'hub.help.urls.studentLogin',
        'hub.help.urls.studentLogin.d',
        'hub.help.urls.teacherHub',
        'hub.help.urls.teacherHub.d',
    ]) {
        assert.ok(!hub.includes(`data-i18n="${key}"`), `${key} must no longer be rendered`);
    }
    assert.ok(!hub.includes('>Live URLs<'), 'the "Live URLs" heading must be gone');
    // The literal login URLs the block advertised are gone from the Help tab.
    assert.ok(!hub.includes('>https://ar-vet.web.app/student-login.html<'),
        'the student-login URL row must be gone');
});

test('the six Live URLs i18n keys are removed', () => {
    const i18n = read('ar-app/js/hub-i18n.js');
    for (const key of [
        'hub.help.urls.title',
        'hub.help.urls.intro',
        'hub.help.urls.studentLogin',
        'hub.help.urls.teacherHub',
    ]) {
        assert.ok(!i18n.includes(`'${key}'`), `${key} must be deleted from hub-i18n.js`);
    }
});

test('collateral guard: the interleaved hub.pp.* Paper-grading keys survive', () => {
    const i18n = read('ar-app/js/hub-i18n.js');

    // The keys live in the middle of the hub.help.urls namespace and drive the
    // PAPER classes' Grading pane. A range-delete of "the Live URLs block"
    // would take them out. The list is the full set defined before the fix landed.
    //
    // (Some other hub.pp.* keys are referenced via hubT(key, 'fallback') with
    // an inline English default and were never in the table — that is a
    // separate, pre-existing localisation gap, not something the fix touches.)
    for (const key of [
        'hub.pp.title', 'hub.pp.intro', 'hub.pp.week', 'hub.pp.week0',
        'hub.pp.addPh', 'hub.pp.add', 'hub.pp.empty', 'hub.pp.student',
        'hub.pp.attended', 'hub.pp.s1', 'hub.pp.s2', 'hub.pp.note',
        'hub.pp.remove', 'hub.pp.removeConfirm', 'hub.pp.save',
        'hub.pp.saved', 'hub.pp.saveFail',
    ]) {
        assert.ok(i18n.includes(`'${key}'`), `${key} must still exist — paper grading depends on it`);
    }
});

// The student-facing "Export Responses" button dumped a raw developer
// JSON blob (CASES_<team>_<id>.json). Beyond being unreadable, it
// leaked the student's blind experimental condition — `condition:
// 'AR_ASYMMETRIC'` — straight to the participant. It was removed outright
// rather than improved.
//
// The trap: exportResponses() was the LAST method in the class body, so its
// closing brace sits immediately above the class's own closing brace. An
// off-by-one deletion makes app.js fail to parse, which kills the entire
// student app.

test('the student "Export Responses" button is gone from the completion screen', () => {
    const html = read('ar-app/index.html');
    assert.ok(!html.includes('exportResponses()'), 'no element may call exportResponses()');
    assert.ok(!html.includes('completion.exportResponses'), 'the i18n key must not be referenced');
    assert.ok(!html.includes('>Export Responses<'), 'the button label must be gone');
});

test('exportResponses is removed from app.js and its i18n key from login-i18n.js', () => {
    assert.ok(!read('ar-app/app.js').includes('exportResponses'),
        'both the class method and the global shim must be deleted');
    assert.ok(!read('ar-app/js/login-i18n.js').includes('completion.exportResponses'),
        'the orphaned i18n key must be deleted');
});

test('collateral guard: app.js still parses and the completion actions survive', async () => {
    // The deletion sat against the class-body brace — if the boundary is wrong
    // app.js does not parse and the whole student app is dead. Parse it for real.
    const { execFileSync } = await import('node:child_process');
    execFileSync(process.execPath, ['--check', resolve(repo, 'ar-app/app.js')]);

    // The two sibling buttons on the completion screen must remain.
    const html = read('ar-app/index.html');
    assert.ok(html.includes('viewWeeklyLeaderboard()'), 'View leaderboard button must survive');
    assert.ok(html.includes('startNewScenario()'), 'Start New Scenario button must survive');
    // Their global shims must still exist in app.js.
    const app = read('ar-app/app.js');
    assert.ok(app.includes('function startNewScenario()'), 'startNewScenario shim must survive');
    assert.ok(app.includes('function speakContent()'), 'the shim above the deleted one must survive');
});

// The teacher's "Ask to revise" action on a flagged submission. There
// is no revision concept: students submit once and that is final. Worse, the
// action never did what its label said — it flipped the doc to
// status:'pending' + pendingUntilMs, which on the student side renders the
// Undo countdown strip, sets `ta.readOnly = true`, disables Submit and
// relabels it "✓ Submitted", then auto-commits the submission 30 minutes
// later. It LOCKED the students out while toasting the teacher "Sent back to
// draft". Only the action is removed; the low-word-count flag stays.

const SPECS = [
    'ar-app/teacher-dashboard/attention-spec.json',
];

test('"Ask to revise" is gone from the attention spec', () => {
    for (const rel of SPECS) {
        const raw = read(rel);
        assert.ok(!raw.includes('ask-revise'), `${rel} must not offer the ask-revise action`);
        assert.ok(!raw.includes('Ask to revise'), `${rel} must not carry the EN label`);
        assert.ok(!raw.includes('Ζήτα διόρθωση'), `${rel} must not carry the EL label`);
        JSON.parse(raw); // must still be valid JSON after the line removal
    }
});

test('the ask-revise handler is removed from attention-queue.js', () => {
    const src = read('ar-app/teacher-dashboard/attention-queue.js');
    assert.ok(!src.includes("case 'ask-revise'"), 'the handler case must be deleted');
    assert.ok(!src.includes('Sent back to draft'), 'its toast must be deleted');
    // The action wrote two control fields; nothing in the queue should now.
    assert.ok(!src.includes('pendingUntilMs'), 'the queue must no longer write pendingUntilMs');
});

test('collateral guard: Review survives and the low-word-count flag still fires', () => {
    for (const rel of SPECS) {
        const spec = JSON.parse(read(rel));
        const flagged = JSON.stringify(spec);
        assert.ok(flagged.includes('open-submission'), `${rel} must keep the Review action`);
    }
    // The flag itself is fine — only the action was removed (the fix keeps it).
    const src = read('ar-app/teacher-dashboard/attention-queue.js');
    assert.ok(src.includes('low word count'), 'the low-word-count auto-flag must survive');
});

// The post-submit panel rendered a "Next steps for your team:" to-do
// list ("Does not match the scene: …", "Ask your Navigator for …"). Once a
// team submits there is no way back: app.js disables submit and sets
// dataset.submitted='true', and the only control appended afterwards is
// "Continue →". Remediation advice on a screen you can never act on is a dead
// end, so it was removed from all experiences.

test('the post-submit panel renders no "Next steps" box', () => {
    const html = loadCollabUI().createIntegrationFeedback(LOW_SCORE_RESULT).innerHTML;
    assert.ok(!html.includes('Next steps for your team'), 'the Next steps heading must be gone');
    assert.ok(!html.includes('integration-recheck'), 'the Next steps container must be gone');
    assert.ok(!html.includes('Does not match the scene'), 'per-blank recheck hints must not render');
    assert.ok(!html.includes('also need re-checking'), 'the overflow recheck line must not render');
    assert.ok(!html.includes('Ask your Navigator'), 'role feedforward prompts must not render');
});

test('no "Next steps" box in Greek either', () => {
    const html = loadCollabUI({ lang: 'el' }).createIntegrationFeedback(LOW_SCORE_RESULT).innerHTML;
    assert.ok(!html.includes('Επόμενα βήματα'), 'the EL Next steps heading must be gone');
    assert.ok(!html.includes('integration-recheck'), 'the EL Next steps container must be gone');
});

test('collateral guard: score, headline and general items still render', () => {
    // `esc` and `generalItems` are declared inside the tempting sweep range and
    // are consumed by the parts of the panel that must survive. If a future
    // edit deletes them the function throws BEFORE app.js appends the
    // "Continue" button, soft-locking the student on the writing screen with a
    // disabled submit and no way forward. Rendering for real catches that.
    const html = loadCollabUI().createIntegrationFeedback(LOW_SCORE_RESULT).innerHTML;
    assert.ok(html.includes('score-circle'), 'the score circle must survive');
    assert.ok(html.includes('20%'), 'the score percentage must still render');
    // The low tier's headline, labelled for what it measures since the user
    // test of 2 Dec 2026 (it read "More Collaboration Needed").
    assert.ok(html.includes('Report check: few answers match'), 'the headline must survive');
    assert.ok(html.includes('integration-items'), 'the general items list must survive');
    // Role-less 'missing' items are the panel's only stated reason for a 0%.
    assert.ok(html.includes('Response is too short to assess.'), 'guard-path explanations must survive');
    assert.ok(html.includes('The report uses the template.'), 'success items must survive');
});

test('cases-framework still generates recheck feedback (only the render was removed)', () => {
    // The addendum also suggested stopping the generation in cases-framework.js.
    // That is wrong: tests/unit/structured-grading.test.mjs asserts
    // recheck.length > 0. The strings are simply unreachable now.
    const src = read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/cases-framework.js');
    assert.ok(src.includes('Does not match the scene:'), 'the generator must be left intact');
    assert.ok(src.includes('more item(s) also need re-checking'), 'the overflow generator must be left intact');
});

test('every hub.help.* key still used by hub.html is still defined', () => {
    const i18n = read('ar-app/js/hub-i18n.js');
    const hub = read('ar-app/hub.html');
    const referenced = new Set(
        [...hub.matchAll(/data-i18n(?:-[a-z]+)?="(hub\.help\.[A-Za-z0-9_.]+)"/g)].map((m) => m[1])
    );
    assert.ok(referenced.size > 0, 'hub.html should still reference hub.help.* keys');
    for (const key of referenced) {
        assert.ok(i18n.includes(`'${key}'`), `hub.html references ${key} but hub-i18n.js does not define it`);
    }
});
