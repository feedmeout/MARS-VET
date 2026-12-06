/**
 * The survey's fieldset comment said the visible layout was unchanged;
 * the switch woke a rule that had never matched.
 *
 * r43 turned the three `.survey-question` <div>s of the paper micro-survey
 * into <fieldset>s and wrote above the CSS: "the visible layout is as
 * before". But the pre-existing rule `.survey-question:last-of-type
 * { border-bottom: none; }` never matched the old markup — the form's last
 * <div> was #survey-error, so the third question was not the last of its
 * type and kept its 1px #eee separator. As <fieldset>s, the third question
 * IS the last of its type (the error box is a <div>, the submit a
 * <button>), the rule matches, and the separator above the submit button is
 * gone. Observed by evaluating :last-of-type over the form's children in
 * both markups: div,div,div,div,button → no match; fieldset×3,div,button →
 * match.
 *
 * That is what the rule was always written to do, so the styling stays.
 * Fixed by making the comment state the one visible difference. NOT
 * changed: the markup, the rule, or the chrome reset that
 * paper-survey-dialog-a11y pins.
 *
 * Fails against the unmodified tree: case 2 (1 of 2). Case 1 pins the fact
 * the comment now describes and passes either way.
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
