/**
 * A shared key detail is never markup on the Story Timeline, and now never
 * on it at all.
 *
 * The hub's Scene Builder lets a teacher type a hotspot label and key detail
 * into plain textareas and saves them, joined, as
 * customScenarios/{id}.locations[].content.narrativePerspectives[role].keyDetail.
 * loadCustomScenarios overlays that document into SCENARIOS_DATA on every
 * student device in the class; RashomonNarrative hands the string on
 * verbatim; and renderTimelineAssembly interpolated `${entry.timeframe}` and
 * `${entry.keyDetail.substring(0, 80)}` straight into the timeline panel's
 * innerHTML. OBSERVED by lifting the method against fakes: a key detail of
 * 'Door: <img src=x onerror=alert(1)>' reached innerHTML byte for byte —
 * on every teammate's device, the moment that perspective was shared.
 *
 * Every other authored field on the student surface — scenario text, role
 * instructions, exclusive info, vocabulary — already goes through
 * _escapeHtml, so the raw keyDetail was a gap in the file's own rule, not a policy. The
 * catalogue carries no markup in any keyDetail/timeframe (none contains < or
 * >), and the Scene Builder writes plain text, so escaping changes nothing a
 * student was meant to see. Some built-in timeframe/keyDetail strings carry
 * a bare & or a double quote (the "F&B DEPARTMENT — …" timeframes among
 * them), and many more carry an apostrophe — all now ship as entities the
 * browser paints identically. Case 5 holds one of them, "F&B DEPARTMENT —
 * The Staffing Budget", and shows it still displays as F&B.
 *
 * The excerpt was TRUNCATED FIRST, THEN ESCAPED: the other order can cut an
 * entity in half and leave a dangling "&am" on screen.
 *
 * REWRITTEN when the timeline stopped printing perspective text at all.
 * The row now shows the sharer's role and a tick: the timeframe and key
 * detail are the sharer's private piece in the asymmetric arm, and the panel
 * is on every teammate's device (tests/unit/share-shows-role-only.test.mjs).
 * Cases 1, 2, 3, 5 and 6 pinned that the printed text was escaped; they now
 * pin that none of it, escaped or raw, reaches the panel, which is the
 * stronger guarantee the escaping existed for.
 *
 * The legacy asymmetric card in app.js (renderAsymmetricConditionContent,
 * which briefing-v2 overrides on index.html but which remains the fallback
 * if that script never lands) interpolated the same four perspective fields
 * raw; case 4 pins its escaping statically — the method's dependencies are
 * too wide to lift usefully. Deliberately NOT touched here: the equivalent
 * '<p>' + k.text + '</p>' in js/briefing-v2.js, which is a separate file.
 *
 * Fails against the tree before the escaping: cases 1 through 5 (5 of 6).
 * Against the tree before the role-only row: cases 1, 2, 3, 5 and 6.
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

function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** A method body, brace-matched from its signature (never byte offsets). */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

const escape = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

/**
 * Run the real renderTimelineAssembly with one shared perspective and return
 * what it put into the timeline panel's innerHTML. window/document are the
 * method's free variables; the app instance is the minimum it reads.
 */
function renderTimeline(entry) {
    const fn = new Function('window', 'document',
        'return function ' + body(APP, '    renderTimelineAssembly() {'));
    const panel = { id: '', innerHTML: '' };
    const document = {
        getElementById: (id) => (id === 'narrator-actions' ? { appendChild() {} } : null),
        createElement: () => panel,
    };
    const window = {
        ConditionSystem: { shouldShowTimelineAssembly: () => true },
        RashomonNarrative: {
            isActive: () => true,
            assemblePerspectives: () => ({
                timeline: [{ role: 'narrator', ...entry }],
                missingRoles: ['navigator', 'recorder', 'critic'],
                completeness: 25,
            }),
        },
    };
    const app = {
        currentLanguage: 'en', currentRole: 'narrator',
        _rosterMembers: () => [], _getTeamSize: () => 4,
        _escapeHtml: escape,
    };
    fn(window, document).call(app);
    return panel.innerHTML;
}

const PAYLOAD = '<img src=x onerror=alert(1)>';

test('case 1: a key detail carrying markup never reaches the timeline, raw or escaped', () => {
    const html = renderTimeline({ timeframe: '12:15 PM', keyDetail: 'Door: ' + PAYLOAD });
    assert.ok(!html.includes(PAYLOAD), 'raw markup reached innerHTML');
    assert.ok(!html.includes('Door: '), 'the key detail is printed at all');
    assert.ok(!html.includes('&lt;img'), 'not even escaped');
});

test('case 2: nor does the timeframe', () => {
    const html = renderTimeline({ timeframe: '<b>12:15 PM</b>', keyDetail: 'plain' });
    assert.ok(!html.includes('<b>12:15 PM</b>'));
    assert.ok(!html.includes('12:15 PM'), 'the timeframe is printed at all');
});

test('case 3: no excerpt of the key detail is printed, at any length', () => {
    // The row printed the first 80 characters. A short key detail fitted
    // whole, a long one was cut; neither appears now.
    for (const keyDetail of ['short one', 'x'.repeat(79) + '<' + 'y'.repeat(30)]) {
        const html = renderTimeline({ timeframe: 'T', keyDetail });
        assert.ok(!html.includes(keyDetail.slice(0, 9)), 'an excerpt reached the timeline');
        assert.ok(!html.includes(keyDetail.slice(-9)), 'or its end');
    }
});

test('case 4: the legacy asymmetric card escapes all four perspective fields', () => {
    const src = code(body(APP, '    renderAsymmetricConditionContent(location, roleName) {'));
    for (const field of ['timeframe', 'witness', 'scene', 'keyDetail']) {
        assert.doesNotMatch(src, new RegExp('\\$\\{perspective\\.' + field + '\\}'),
            'perspective.' + field + ' is interpolated raw');
        assert.match(src, new RegExp('\\$\\{this\\._escapeHtml\\(perspective\\.' + field + '\\)\\}'),
            'perspective.' + field + ' must go through _escapeHtml');
    }
});

test('case 5: a real catalogue timeframe is not shown either; the role is', () => {
    const html = renderTimeline({ timeframe: 'F&B DEPARTMENT — The Staffing Budget', keyDetail: 'ok' });
    assert.ok(!html.includes('F&amp;B DEPARTMENT') && !html.includes('F&B DEPARTMENT'));
    assert.match(html, />Narrator<\/div>/, 'the row names the role that shared');
});

test('case 6: the count and the waiting rows are unchanged; the row is the role and a tick', () => {
    const html = renderTimeline({ timeframe: '12:15 PM', keyDetail: 'The door was open.' });
    assert.ok(html.includes('1/4 perspectives shared'));
    assert.ok(!html.includes('12:15 PM'));
    assert.ok(!html.includes('The door was open.'));
    assert.match(html, /Narrator<\/div>\s*<\/div>\s*<span[^>]*>✓<\/span>/);
    assert.ok(html.includes('Waiting for Navigator...'));
    assert.ok(html.includes('Waiting for Critic...'));
});
