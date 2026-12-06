/**
 * The LOW-scaffolding checklist fallbacks were hard-coded English on a
 * student surface that is otherwise translated.
 *
 * extractChecklistFromTemplate returns two literal paragraphs: one when there
 * is no HIGH template at all, one when the template has no heading lines.
 * hvac-refrigeration-05 and -06 (weeks 5-6, LOW by ResearchConfig) author
 * lowScaffolding only — verified by loading scenarios-data.js in node: no
 * scaffolding.high.template on any of their locations — so every Greek-UI
 * HVAC student in those weeks read "Follow the task instruction to complete
 * your response." under a Greek "What to Include:" heading. The neighbouring
 * strings on the same branch ('writing.noScaffolding', 'writing.noTemplate',
 * 'writing.hintsHeading') all resolve through window.i18nT; the two fallbacks did
 * not, and no key existed for them.
 *
 * Fixed by routing both through window.i18nT with new catalogue entries
 * ('writing.checklistFollowTask', 'writing.checklistIncludeAll') in
 * login-i18n.js, English fallbacks unchanged. The paragraphs are escaped like
 * the sibling 'writing.noTemplate' notice.
 *
 * Fails against the unmodified tree: 4 of 5 (case 3, the English fallback,
 * passed before as well).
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
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');
const I18N = readFileSync(resolve(repo, 'ar-app/js/login-i18n.js'), 'utf8');

/** Brace-matched source of a class method (no regex literals with quotes/braces inside). */
function methodSource(signature) {
    const start = APP.indexOf('\n    ' + signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    let i = start + 5 + signature.length - 1;
    let depth = 0, inStr = null;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { i = APP.indexOf('\n', i); continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return APP.slice(start + 5, i + 1); }
    }
    assert.fail(`unbalanced braces extracting ${signature}`);
}

const SRC = methodSource('extractChecklistFromTemplate(template) {');

const GREEK = {
    'writing.checklistFollowTask': 'Ακολουθήστε την οδηγία της εργασίας.',
    'writing.checklistIncludeAll': 'Συμπεριλάβετε όλες τις πληροφορίες.',
};

function lifted(window_) {
    return new Function('window', `return {
        ${SRC},
        escapeHTML(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
    };`)(window_);
}

test('case 1: no HIGH template → the fallback is translated', () => {
    const app = lifted({ i18nT: (k, d) => GREEK[k] || d });
    const html = app.extractChecklistFromTemplate(undefined);
    assert.ok(html.includes(GREEK['writing.checklistFollowTask']), html);
    assert.ok(!html.includes('Follow the task instruction'), 'English fallback rendered on a Greek page');
});

test('case 2: a template with no heading lines → the fallback is translated', () => {
    const app = lifted({ i18nT: (k, d) => GREEK[k] || d });
    const html = app.extractChecklistFromTemplate('just prose ___ and more ___');
    assert.ok(html.includes(GREEK['writing.checklistIncludeAll']), html);
    assert.ok(!html.includes('Include all required information'));
});

test('case 3: without i18nT the English wording is unchanged', () => {
    const app = lifted({});
    assert.ok(app.extractChecklistFromTemplate(undefined)
        .includes('Follow the task instruction to complete your response.'));
    assert.ok(app.extractChecklistFromTemplate('prose ___')
        .includes('Include all required information from the task.'));
});

test('case 4: the catalogue carries both keys in both languages', () => {
    for (const key of ['writing.checklistFollowTask', 'writing.checklistIncludeAll']) {
        const at = I18N.indexOf(`'${key}':`);
        assert.notEqual(at, -1, `${key} missing from login-i18n.js`);
        const entry = I18N.slice(at, I18N.indexOf('\n', at));
        assert.match(entry, /en: '[^']+'/, `${key} has no English`);
        assert.match(entry, /el: '[^']*[Α-Ωα-ωίύέόάήώ][^']*'/, `${key} has no Greek`);
    }
});

test('case 5: the source asks i18nT with the English text as the fallback', () => {
    assert.ok(SRC.includes("window.i18nT('writing.checklistFollowTask', 'Follow the task instruction to complete your response.')"));
    assert.ok(SRC.includes("window.i18nT('writing.checklistIncludeAll', 'Include all required information from the task.')"));
});
