/**
 * A help request written in Greek reached the teacher with an empty note.
 *
 * index.html builds the note as a bilingual object with only ONE side filled:
 *
 *     note: { en: lang === 'en' ? note : '', el: lang === 'el' ? note : '' }
 *
 * so a Greek student sends { en: '', el: 'Δεν καταλαβαίνω…' }.
 *
 * The attention queue resolved it with L(), the UI-chrome resolver:
 *
 *     return obj[lang] || obj.en || '';
 *
 * and the queue deliberately pins itself to English (so the panel is never
 * half-Greek). So it read obj.en — '' — fell back to obj.en again, and rendered
 * BLANK. The teacher got a high-priority "student needs help" alert with the
 * question stripped out: the one piece of information the student sent.
 *
 * The fix is not to change L(). Chrome must stay single-language, which is what
 * that pinning is for. User-authored content is a different question — it is
 * shown in whatever language it was written in, because a reader's language
 * preference cannot translate what someone else typed.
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
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const INDEX = read('ar-app/index.html');

// The real resolver, lifted with a controllable reader language.
function makeResolver(readerLang) {
    const at = AQ.indexOf('function contentText(v) {');
    assert.notEqual(at, -1, 'contentText must exist');
    const end = AQ.indexOf('\n    function interpolate', at);
    assert.notEqual(end, -1);
    const body = AQ.slice(at, end);
    assert.ok(body.length > 200, 'the extracted resolver must not be empty');
    // eslint-disable-next-line no-new-func
    return new Function('currentLang', `${body}; return contentText;`)(() => readerLang);
}

// L(), lifted too — the assertions below compare the two deliberately.
function makeL(readerLang) {
    const at = AQ.indexOf('function L(obj) {');
    assert.notEqual(at, -1);
    const end = AQ.indexOf('\n    }', at) + 6;
    const body = AQ.slice(at, end);
    // eslint-disable-next-line no-new-func
    return new Function('currentLang', `${body}; return L;`)(() => readerLang);
}

const GREEK_NOTE = { en: '', el: 'Δεν καταλαβαίνω την ερώτηση για τον συμπυκνωτή.' };
const ENGLISH_NOTE = { en: 'We cannot find the pressure gauge.', el: '' };

test('a Greek note reaches an English-reading teacher', () => {
    // The finding. GREEK_NOTE is the exact shape index.html sends and 'en' the exact
    // reader language the queue pins itself to.
    const contentText = makeResolver('en');
    assert.equal(contentText(GREEK_NOTE), 'Δεν καταλαβαίνω την ερώτηση για τον συμπυκνωτή.');
});

test('L() really did render it blank — the finding, demonstrated', () => {
    const L = makeL('en');
    assert.equal(L(GREEK_NOTE), '', 'obj.en was empty and the fallback was obj.en again');
});

test('an English note still reaches a Greek-reading teacher', () => {
    // The mirror case, which was equally broken: obj.el is '' and obj.en held
    // the text, so L() happened to work here — but only by accident of the
    // fallback order. Pinned so the fix is symmetric rather than lucky.
    const contentText = makeResolver('el');
    assert.equal(contentText(ENGLISH_NOTE), 'We cannot find the pressure gauge.');
});

test('the reader\'s own language still wins when both sides are filled', () => {
    const both = { en: 'English text', el: 'Ελληνικό κείμενο' };
    assert.equal(makeResolver('en')(both), 'English text');
    assert.equal(makeResolver('el')(both), 'Ελληνικό κείμενο');
});

test('whitespace-only counts as empty', () => {
    // '   ' is truthy, so a note of spaces would have satisfied the old check
    // and rendered as nothing anyway.
    const contentText = makeResolver('en');
    assert.equal(contentText({ en: '   ', el: 'Βοήθεια' }), 'Βοήθεια');
});

test('a plain string note is handled', () => {
    // Not every writer past or future builds the bilingual object.
    const contentText = makeResolver('en');
    assert.equal(contentText('just a string'), 'just a string');
});

test('an unexpected shape is shown rather than swallowed', () => {
    // Rendering blank because the shape was unfamiliar IS the finding, so an
    // unknown key is better surfaced than dropped.
    const contentText = makeResolver('en');
    assert.equal(contentText({ text: 'from some other writer' }), 'from some other writer');
});

test('genuinely empty input yields empty, so the placeholder can take over', () => {
    const contentText = makeResolver('en');
    for (const v of [null, undefined, '', {}, { en: '', el: '' }, { en: '  ' }]) {
        assert.equal(contentText(v), '', `${JSON.stringify(v)} must resolve empty`);
    }
});

test('the "(no note)" placeholder is still CHROME, in the reader\'s language', () => {
    // The one part that should follow the reader rather than the writer —
    // nobody typed it.
    assert.match(AQ, /note: contentText\(req\.note\) \|\| L\(\{ en: '\(no note\)', el: '\(χωρίς σημείωση\)' \}\)/,
        'content resolver for the note, L() for the placeholder');
});

test('L() itself is unchanged — chrome stays single-language', () => {
    // The queue pins to one language on purpose so the panel is never
    // half-Greek. "Fixing" L() to fall through would have broken that.
    assert.match(AQ, /function L\(obj\) \{[\s\S]{0,200}return obj\[lang\] \|\| obj\.en \|\| '';/,
        'L must keep its reader-language contract');
});

test('the note no longer goes through interpolate as an object', () => {
    // interpolate routes objects to L(), so leaving it as an object would
    // reintroduce the bug one layer down.
    const at = AQ.indexOf('function evalHelpRequested');
    const body = AQ.slice(at, AQ.indexOf('function evalSubmissionFlagged', at));
    assert.ok(!/note: req\.note \|\|/.test(body), 'the raw object must not be passed through');
    assert.match(body, /note: contentText\(/);
});

test('the writer really does send a half-empty object', () => {
    // The premise. If index.html ever fills both sides, the fix becomes
    // belt-and-braces rather than load-bearing — worth knowing.
    assert.match(INDEX, /en: lang === 'en' \? note : '',/);
    assert.match(INDEX, /el: lang === 'el' \? note : '',/);
});

test('no other user-authored field is routed through L()', () => {
    // The scan. Every other token is a String(...) number or authored chrome;
    // if a future signal adds a typed field it must use contentText too.
    const tokenBlocks = [...AQ.matchAll(/tokens: \{([\s\S]{0,220}?)\}/g)].map((m) => m[1]);
    assert.ok(tokenBlocks.length >= 5, `expected the signal payloads, saw ${tokenBlocks.length}`);
    for (const block of tokenBlocks) {
        const objectValued = block.match(/(\w+):\s*\{/g) || [];
        assert.deepEqual(objectValued, [],
            `a token is still passed as a bilingual object: ${block.trim()}`);
    }
});
