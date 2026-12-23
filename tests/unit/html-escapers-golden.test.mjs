/**
 * Every HTML escaper in the app, run for real over the shared inputs, gives
 * exactly the output recorded in goldens/html-escapers.json.
 *
 * The app escapes text for innerHTML in about forty places, each with its own
 * copy: a method (_esc, _escapeHtml, escapeHTML), a function (escapeHtml,
 * escHtml, mcV2Escape, attr), a lambda inside one renderer (esc, escC,
 * escape), and two expressions written inline. The copies are not the same.
 * Some leave the apostrophe alone, some leave the quote alone too; some write
 * '' for null and undefined and some write 'null'; one throws on anything that
 * is not text. A change that merges them into one shared helper (planned for
 * ar-app/js/shared/) must show what it changes, copy by copy: this test runs
 * each one as it stands (found with fn() and method() from source.mjs and
 * compiled from the app's own text) over goldens/inputs.mjs and compares the
 * outputs with the committed golden file byte for byte.
 *
 * The golden file was generated from main as it stood when this test was
 * added, and records today's behaviour, quirks included; it is not a
 * specification. When a merge changes an output on purpose, regenerate it with
 * UPDATE_GOLDENS=1 and list the changed entries in the pull request.
 *
 * Fails against the unmodified tree: every case (2 of 2), as the golden file
 * did not exist.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import * as acorn from 'acorn';
import { appSource, hubSource, repoSource, fn, method, loadFn, loadMethod, loadUmd } from './source.mjs';
import { outputs, matchGolden } from './goldens/inputs.mjs';

const APP = appSource();
const HUB = hubSource();
const read = (rel) => repoSource(rel);
// The scope each copy is compiled with: MV, for the copies that now call
// js/shared/mv-core.js's MV.html.escape.
const S = { MV: loadUmd('ar-app/js/shared/mv-core.js').MV };

/**
 * An escape written inline, not as a function: the first node in the code of
 * `holder` (a function's text) whose source `pick` accepts, compiled as the
 * body of `(param) => …`.
 */
function inline(holder, param, pick) {
    let found = null;
    const visit = (node) => {
        if (found || !node || typeof node.type !== 'string') return;
        const text = holder.slice(node.start, node.end);
        if (pick(node, text)) { found = text; return; }
        for (const k of Object.keys(node)) {
            const v = node[k];
            if (Array.isArray(v)) v.forEach(visit);
            else if (v && typeof v.type === 'string') visit(v);
        }
    };
    visit(acorn.parse(holder, { ecmaVersion: 'latest' }));
    assert.ok(found, 'the inline escape moved: re-point this entry');
    return new Function(param, `return (${found});`);
}

/** Each escaper by a stable name: where it lives, and how to get it as a function. */
const ESCAPERS = {
    // ── app.js ───────────────────────────────────────────────────────────
    'app.js MARSVETApp._escapeHtml': () => loadMethod(APP, '_escapeHtml', S),
    'app.js MARSVETApp.escapeHTML': () => loadMethod(APP, 'escapeHTML', S),
    'app.js renderStructuredTemplate escape': () => loadFn(APP, 'escape', S, { in: 'renderStructuredTemplate' }),
    // ── hub.html (js/pages/hub/) ─────────────────────────────────────────
    'hub MCAllStudents._esc': () => loadMethod(HUB, '_esc', S, { in: 'MCAllStudents' }),
    'hub MCStudentRoster._esc': () => loadMethod(HUB, '_esc', S, { in: 'MCStudentRoster' }),
    'hub renderOverviewGlance esc': () => loadFn(HUB, 'esc', S, { in: 'renderOverviewGlance' }),
    'hub mcClassWeekBadge esc': () => loadFn(HUB, 'esc', S, { in: 'mcClassWeekBadge' }),
    'hub mcClassLabelHtml esc': () => loadFn(HUB, 'esc', S, { in: 'mcClassLabelHtml' }),
    'hub mcRenderDetailHeader research id (inline)': () => inline(fn(HUB, 'mcRenderDetailHeader'), 'specId',
        (n, t) => n.type === 'CallExpression' && /^String\(specId\)(\.replace\([^()]*\))+$/.test(t)),
    'hub mcRenderSettingsSubtab safeSelected (inline)': () => inline(fn(HUB, 'mcRenderSettingsSubtab'), 'selected',
        (n, t) => n.type === 'CallExpression' && /^String\(selected\)\s*(\.replace\([^()]*\)\s*)+$/.test(t)),
    'hub mcRenderPaperProgress esc': () => loadFn(HUB, 'esc', S, { in: 'mcRenderPaperProgress' }),
    'hub mcPpoInit esc': () => loadFn(HUB, 'esc', S, { in: 'mcPpoFillTeams' }),
    'hub mcPpoPaintFields esc': () => loadFn(HUB, 'esc', S, { in: 'mcPpoPaintFields' }),
    'hub mcPpPaintGrid esc': () => loadFn(HUB, 'esc', S, { in: 'mcPpPaintGrid' }),
    'hub mcRenderAnswerMirror esc': () => loadFn(HUB, 'esc', S, { in: 'mcRenderAnswerMirror' }),
    'hub mcLoadPendingSubmissions esc': () => loadFn(HUB, 'esc', S, { in: 'mcLoadPendingSubmissions' }),
    'hub mcV2Escape': () => loadFn(HUB, 'mcV2Escape', S),
    'hub loadTeacherList esc': () => loadFn(HUB, 'esc', S, { in: 'loadTeacherList' }),
    'hub loadPendingTeachers esc': () => loadFn(HUB, 'esc', S, { in: 'loadPendingTeachers' }),
    'hub previewFullStory esc': () => loadFn(HUB, 'esc', S, { in: 'previewFullStory' }),
    // ── shared scripts ───────────────────────────────────────────────────
    'js/team-manager-ui.js _esc': () => loadMethod(read('ar-app/js/team-manager-ui.js'), '_esc', S),
    'js/leaderboard-ui.js _esc': () => loadMethod(read('ar-app/js/leaderboard-ui.js'), '_esc', S),
    'js/ms-states.js escapeHtml': () => loadFn(read('ar-app/js/ms-states.js'), 'escapeHtml', S),
    'js/session-resume.js escapeHtml': () => loadFn(read('ar-app/js/session-resume.js'), 'escapeHtml', S),
    'js/briefing-v3.js esc': () => loadFn(read('ar-app/js/briefing-v3.js'), 'esc', S),
    'js/ui-dialogs.js mvDialog esc': () => loadFn(read('ar-app/js/ui-dialogs.js'), 'esc', S, { in: 'mvDialog' }),
    'js/object-pool.js attr': () => loadFn(read('ar-app/js/object-pool.js'), 'attr', S),
    'js/collaboration-ui.js createIntegrationFeedback esc': () => loadFn(read('ar-app/js/collaboration-ui.js'), 'esc', S, { in: 'createIntegrationFeedback' }),
    'js/collaboration-ui.js showNudge esc': () => loadFn(read('ar-app/js/collaboration-ui.js'), 'esc', S, { in: 'showNudge' }),
    'teacher-dashboard/attention-queue.js escapeHtml': () => loadFn(read('ar-app/teacher-dashboard/attention-queue.js'), 'escapeHtml', S),
    'teacher-dashboard/dashboard.js _escapeHtml': () => loadMethod(read('ar-app/teacher-dashboard/dashboard.js'), '_escapeHtml', S),
    // ── page code (ar-app/js/pages/), read through its page ──────────────
    'index.html me-panel esc': () => loadFn(read('ar-app/index.html'), 'esc', S),
    'student-progress.html escHtml': () => loadFn(read('ar-app/student-progress.html'), 'escHtml', S),
    'research-questionnaire.html attr': () => loadFn(read('ar-app/research-questionnaire.html'), 'attr', S),
    'scene-viewer.html populateInfoPanel esc': () => loadFn(read('ar-app/scene-viewer.html'), 'esc', S, { in: 'populateInfoPanel' }),
    'scene-viewer.html escC': () => loadFn(read('ar-app/scene-viewer.html'), 'escC', S),
    'analytics/teacher-dashboard.html escapeHtml': () => loadFn(read('ar-app/analytics/teacher-dashboard.html'), 'escapeHtml', S),
};

test('every escaper is found and is a function', () => {
    for (const [id, load] of Object.entries(ESCAPERS)) {
        assert.equal(typeof load(), 'function', id);
    }
    // The ones that write the five entities agree on the plain cases; this
    // keeps a mis-pointed entry (one that found some other function) from
    // being recorded as a golden.
    for (const [id, load] of Object.entries(ESCAPERS)) {
        assert.equal(load()('a<b'), 'a&lt;b', id);
    }
});

test('every escaper gives exactly its golden output for every input', () => {
    const data = {};
    for (const [id, load] of Object.entries(ESCAPERS)) data[id] = outputs(load());
    matchGolden(new URL('./goldens/html-escapers.json', import.meta.url), data);
});
