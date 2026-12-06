/**
 * The paper kiosk's four controls had no names, and its one feedback
 * surface was silent.
 *
 * paper-survey.html has four form controls — #class-name, #week-select,
 * #station-select and #student-name — and each sat after a bare <label>
 * with no `for` and wrapping nothing, so none had an accessible name. The
 * student-facing "Your name or student number" box, which mints the
 * research code, announced as an unlabelled edit field.
 *
 * The page's single status surface, `<div class="status" id="status">`,
 * carried no role and no aria-live. Everything written to it was silent:
 * "Enter your name or number first", "Enter the class first — it is part of
 * the research code", "✓ Saved — ready for the next student (N)" and
 * "Closed without answering — nothing was saved". The save-honesty wording
 * paper-survey-save-status.test.mjs pins was inaudible on paper-survey.html.
 *
 * The fix corrected exactly the gap on research-questionnaire.html (role="status"
 * aria-live="polite" aria-atomic="true") and the fix added `for` to that page's
 * labels. paper-survey.html was not touched and is not in the axe page list.
 *
 * Fails against the unmodified tree: 3 of 4
 * (case 4 pins the questionnaire precedent and passes either way)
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

const KIOSK = read('ar-app/paper-survey.html');
const CONTROLS = ['class-name', 'week-select', 'station-select', 'student-name'];

/** The one status div, with its attributes. */
function statusTag(page) {
    const m = /<div class="status" id="status"[^>]*>/.exec(page);
    assert.ok(m, 'the kiosk must still have its single status surface');
    return m[0];
}

test('case 1: every control on the kiosk has a label pointing at it', () => {
    for (const id of CONTROLS) {
        assert.match(KIOSK, new RegExp(`<(input|select)[^>]*\\bid="${id}"`), `${id} must still exist`);
        assert.match(KIOSK, new RegExp(`<label for="${id}"`),
            `${id} has no accessible name — the label beside it points at nothing`);
    }
});

test('case 2: no label on the kiosk is left orphaned', () => {
    const labels = [...KIOSK.matchAll(/<label\b([^>]*)>/g)];
    assert.ok(labels.length >= CONTROLS.length, 'the labels must still be there');
    for (const l of labels) {
        assert.match(l[1], /\bfor="/, `orphan label: <label${l[1]}>`);
    }
});

test('case 3: the status surface is a live region', () => {
    const tag = statusTag(KIOSK);
    assert.match(tag, /role="status"/);
    assert.match(tag, /aria-live="polite"/);
    assert.match(tag, /aria-atomic="true"/,
        'a partially re-read "nothing was saved" is worse than none');
});

test('case 4: the questionnaire still carries the pattern being matched', () => {
    const q = read('ar-app/research-questionnaire.html');
    assert.match(statusTag(q), /aria-live="polite"/);
    assert.match(q, /<label for="student-name"/);
});
