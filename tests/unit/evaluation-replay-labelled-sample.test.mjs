/**
 * The research archive's teacher-evaluation card links to a re-creation of
 * the evaluation on sample data (demo.html?walkthrough=teacher-evaluation),
 * and says so.
 *
 * Its button read "Replay the teachers' session", which reads as a
 * recording of the study: an examiner could take what it shows for the
 * teachers' own data. The owner kept the button and asked for a label that
 * nobody could mistake for study data. Pinned, in English and Greek, in the
 * string table and in research-archive.js's fallbacks:
 *   1. the label says re-create and sample data;
 *   2. the note says no participant data is shown;
 *   3. the link still goes to the walkthrough, in a new tab.
 *
 * Fails against the unmodified tree: 2 of 3 (cases 1 and 2; the link held).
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
const RA = read('ar-app/js/research-archive.js');
const I18N = read('ar-app/js/hub-i18n.js');

function entry(key) {
    const at = I18N.indexOf(`'${key}': {`);
    assert.notEqual(at, -1, `${key} is gone from hub-i18n.js`);
    const body = I18N.slice(at, I18N.indexOf('},', at));
    return { en: body.match(/en: '([^']*)'/)[1], el: body.match(/el: '([^']*)'/)[1] };
}
const fallback = (key) => RA.match(new RegExp(`_t\\('${key.replace('.', '\\.')}', '([^']*)'\\)`))[1];

test('the label says it is a re-creation on sample data', () => {
    const label = entry('hub.ra.replay');
    assert.equal(label.en, 'Re-create the evaluation session (sample data)');
    assert.match(label.el, /Αναπαράσταση/);
    assert.match(label.el, /δείγμα δεδομένων/);
    assert.equal(fallback('hub.ra.replay'), label.en);
    assert.doesNotMatch(label.en + label.el, /Replay|Αναπαραγωγή της συνεδρίας/);
});

test('the note says no participant data is shown', () => {
    const note = entry('hub.ra.replayNote');
    assert.match(note.en, /No participant data is shown\.$/);
    assert.match(note.el, /Δεν εμφανίζονται δεδομένα συμμετεχόντων\.$/);
    assert.equal(fallback('hub.ra.replayNote'), note.en);
});

test('the link still opens the walkthrough in a new tab', () => {
    assert.match(RA, /const REPLAYS = \{ 'teacher-evaluation': 'demo\.html\?walkthrough=teacher-evaluation' \};/);
    const fn = RA.slice(RA.indexOf('function replayLink(stage) {'), RA.indexOf('function archiveCard('));
    assert.match(fn, /target: '_blank', rel: 'noopener'/);
});
