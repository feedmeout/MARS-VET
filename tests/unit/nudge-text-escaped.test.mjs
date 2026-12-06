/**
 * Teacher-typed hints and broadcasts were parsed as markup on the
 * student page.
 *
 * CollabUI.showNudge is the renderer for every doc in the teacher-only
 * `hints` and `nudges` collections: app.js `_showTeacherHint` prefers it and
 * only falls back to its own toast (which uses textContent) when CollabUI is
 * absent — and index.html always loads CollabUI. It interpolated nudgeText
 * straight into the toast's innerHTML template. The dashboard's Broadcast
 * form and per-group "Send message" box deliver the teacher's words as a
 * plain string via sendMessageToGroup ("delivered as-is"), so anything typed
 * there — a "<b>" for emphasis, a "<head of dept>" placeholder, or a script
 * payload from a compromised teacher account — was executed or eaten on
 * every device of the team.
 *
 * Observed by running collaboration-ui.js in node:vm with a fake document
 * and calling showNudge('Teacher: <img src=x onerror=alert(1)>',
 * 'suggestion'): the built element's innerHTML carried the <img> tag.
 *
 * Fixed: showNudge escapes nudgeText with the same &<> replacer the file's
 * createIntegrationFeedback already uses, before the template is assembled.
 * The Living Story coaching nudges and the dashboard's canned messages are
 * plain sentences, so they render exactly as before; the icon, colours,
 * dismiss button and announcement semantics are untouched.
 *
 * DELIBERATELY NOT CHANGED: the hints/nudges Firestore rules (any activated
 * teacher may write to any teamId) — a separate rules decision, not
 * the renderer's defect.
 *
 * Fails against the unmodified tree: 2 of 4.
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

const SRC = read('ar-app/js/collaboration-ui.js');

/** Run the real showNudge against a fake DOM and return the element it built (as r42 does). */
function renderNudge(text, type) {
    let built = null;
    const mkEl = () => {
        const attrs = new Map();
        const el = {
            style: { cssText: '' },
            set innerHTML(v) { el._html = v; },
            get innerHTML() { return el._html || ''; },
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
            appendChild: () => {}, remove: () => {}, addEventListener: () => {},
            querySelector: () => null, querySelectorAll: () => [],
        };
        return el;
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout: () => {},
        document: {
            createElement: () => { built = mkEl(); return built; },
            getElementById: () => null,
            body: { appendChild: () => {} },
            head: { appendChild: () => {} },
            querySelector: () => null, querySelectorAll: () => [],
            addEventListener: () => {},
        },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx, { filename: 'collaboration-ui.js' });
    ctx.window.CollabUI.showNudge(text, type);
    assert.ok(built, 'showNudge must build an element');
    return built;
}

test('case 1: a script payload in a teacher message is shown as text, not parsed', () => {
    const el = renderNudge('Teacher: <img src=x onerror=alert(1)>', 'suggestion');
    assert.ok(!el.innerHTML.includes('<img'), 'no tag from the message text');
    assert.ok(el.innerHTML.includes('Teacher: &lt;img src=x onerror=alert(1)&gt;'));
});

test('case 2: an angle-bracket placeholder no longer swallows the rest of the message', () => {
    const el = renderNudge('Send it to <head of department> before noon', 'concern');
    assert.ok(el.innerHTML.includes('Send it to &lt;head of department&gt; before noon'));
});

test('case 3: plain and Greek messages render exactly as before', () => {
    const en = renderNudge('Great teamwork! Keep it up!', 'encouragement');
    assert.ok(en.innerHTML.includes('Great teamwork! Keep it up!'));
    const el = renderNudge('Θυμηθείτε, κάθε μέλος είδε μια διαφορετική στιγμή. Μοιραστείτε τι είδατε!', 'suggestion');
    assert.ok(el.innerHTML.includes('Θυμηθείτε, κάθε μέλος είδε μια διαφορετική στιγμή. Μοιραστείτε τι είδατε!'));
});

test('case 4: the toast keeps its icon and dismiss button', () => {
    const el = renderNudge('A hint from your teacher', 'suggestion');
    assert.ok(el.innerHTML.includes('micon micon-lightbulb'), 'type icon still drawn');
    assert.match(el.innerHTML, /<button[^>]*aria-label="Dismiss">&times;<\/button>/);
});
