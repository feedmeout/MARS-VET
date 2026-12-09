/**
 * The survey's fieldset comment states the one visible difference the <fieldset> markup makes.
 *
 * The three `.survey-question` elements of the paper micro-survey are <fieldset>s, and the CSS rule
 * `.survey-question:last-of-type { border-bottom: none; }` matches the third one: the error box is a <div> and the submit a
 * <button>, so the third question IS the last of its type and loses its 1px #eee separator above the submit button. (With <div>s the
 * form's last <div> was #survey-error, so the rule never matched.) Observed by evaluating :last-of-type over the form's children in both
 * markups: div,div,div,div,button -> no match; fieldset x3,div,button -> match.
 *
 * That is what the rule was written to do, so the styling stays, and the comment above the CSS says so instead of claiming the layout is
 * unchanged. Case 1 pins the fact the comment describes; case 2 pins the comment. The markup, the rule and the chrome reset that
 * paper-survey-dialog-a11y pins are unchanged.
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
const PMS = readFileSync(resolve(repo, 'ar-app/components/paper-micro-survey.js'), 'utf8');

/** The <form> template, opening tag to closing tag. */
function formMarkup() {
    const at = PMS.indexOf('<form id="paper-micro-survey-form">');
    const end = PMS.indexOf('</form>', at);
    assert.ok(at !== -1 && end > at, 'the survey form template moved — re-anchor');
    return PMS.slice(at, end);
}

test('case 1: the fact — the third question is the last fieldset in the form', () => {
    const form = formMarkup();
    const tags = [...form.matchAll(/<(fieldset|div|button)\b[^>]*class="([^"]*)"/g)]
        .map((m) => `${m[1]}.${m[2]}`);
    const fieldsets = tags.filter((t) => t.startsWith('fieldset.'));
    assert.equal(fieldsets.length, 3, 'three question fieldsets');
    assert.ok(fieldsets.every((t) => t === 'fieldset.survey-question'));
    // Nothing after the third question is a fieldset, so :last-of-type
    // resolves to it.
    const lastQ = form.lastIndexOf('<fieldset class="survey-question"');
    assert.doesNotMatch(form.slice(lastQ + 1), /<fieldset\b/);
    assert.match(form.slice(lastQ), /<div class="survey-error"/);
    assert.match(form.slice(lastQ), /<button type="submit"/);
    assert.match(PMS, /\.survey-question:last-of-type \{\s*border-bottom: none;\s*\}/);
});

test('case 2: the comment names the difference instead of denying one', () => {
    const at = PMS.indexOf('\n            .survey-question {');
    assert.notEqual(at, -1, 'the .survey-question rule moved — re-anchor');
    const comment = PMS.slice(PMS.lastIndexOf('/*', at), at);
    assert.doesNotMatch(comment, /visible layout is as before/,
        'the :last-of-type rule now reaches the third question — that is visible');
    assert.match(comment, /:last-of-type rule below now reaches the[\s\S]*third question/);
});
