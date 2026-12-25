/**
 * A word without a space (a web address, "aaaaaaaa…", a pasted code) breaks
 * inside its box and pushes nothing off the screen.
 *
 * Case 1, a teacher's message on the student page: CollabUI.showNudge drew the
 * text in a flex item that could not become narrower than its longest word, so
 * a form's web address made the notice about 1000 px wide on a phone. The end
 * of the message was cut and the × stood off the screen, and a call for
 * attention, which stays until it is closed, could not be closed. The line
 * breaks the teacher typed are kept too.
 * Case 2, the team's report on the Grading tab: a long answer made the report
 * and the answer key as wide as the word, and the page scrolled sideways.
 * Case 3, the teacher's own comment under a graded report did the same, and case
 * 4, a class name of one long word on the Live tab. Case 5, the report the
 * analytics page opens scrolled sideways too.
 *
 * Fails against the unmodified tree: 5 of 5.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, hubSource, withMV } from './source.mjs';

/** The markup the real showNudge writes for a message. */
function nudgeHtml(text) {
    const made = [];
    const mk = () => {
        const el = { style: {}, innerHTML: '', setAttribute() {}, appendChild() {}, remove() {}, querySelector: () => null };
        made.push(el);
        return el;
    };
    const ctx = {
        console, setTimeout: () => 0,
        document: {
            createElement: mk, getElementById: () => null, addEventListener() {},
            querySelector: () => null, querySelectorAll: () => [],
            body: { appendChild() {} }, head: { appendChild() {} },
        },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(repoSource('ar-app/js/collaboration-ui.js'), ctx);
    ctx.CollabUI.showNudge(text, 'concern');
    return made.map((e) => e.innerHTML).find((h) => h.includes('&times;'));
}

test('a long address in a teacher\'s message leaves the × on the screen', () => {
    const link = 'https://forms.example/d/e/' + 'x'.repeat(80);
    const html = nudgeHtml(link);
    const at = html.indexOf(link);
    assert.ok(at > 0, 'the whole message is there');
    const [outer, inner] = html.slice(0, at).split('<div style="').slice(1).map((s) => s.slice(0, s.indexOf('"')));
    assert.match(outer, /min-width:\s*0/, 'the flex item may be narrower than the word');
    assert.match(inner, /overflow-wrap:\s*anywhere/, 'and the word breaks');
    assert.match(inner, /white-space:\s*pre-line/, 'typed line breaks are kept');
});

test('a long answer breaks inside the report on the Grading tab', () => {
    const rule = /\.mc-grading-report\s*\{([^}]*)\}/.exec(hubSource())[1];
    assert.match(rule, /overflow-wrap:\s*anywhere/);
});

test('a long address in a comment breaks inside its graded report', () => {
    const src = hubSource();
    const at = src.indexOf("hubT('hub.mc.grading.lblFeedback'");
    assert.match(src.slice(src.lastIndexOf('<div', at), at), /overflow-wrap:\s*anywhere/);
});

test('a long class name breaks beside "Session active for"', () => {
    assert.match(repoSource('ar-app/hub.html'), /\n {8}\.mc-session-name \{ overflow-wrap: anywhere; \}/);
});

test('a long word breaks inside the report the analytics page opens', () => {
    const page = repoSource('ar-app/analytics/teacher-dashboard.html');
    for (const id of ['grade-team-grade-note', 'grade-content']) {
        assert.match(new RegExp(`id="${id}"[^>]*style="([^"]*)"`).exec(page)[1], /overflow-wrap:\s*anywhere/, id);
    }
});
