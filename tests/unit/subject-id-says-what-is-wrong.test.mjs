/**
 * The subject form refused a Greek name and blamed the wrong thing, and
 * one Greek name got through as a meaningless id.
 *
 * js/subjects-registry.js had ZERO test references and is loaded on three
 * pages. slugifyId reads the ENGLISH name field and is Latin-only by
 * construction: NFD strips accents so 'Café Service' resolves, but Greek has
 * nothing to decompose to.
 *
 * MEASURED, running the real module:
 *
 *   'Automotive Service'    -> 'subj-automotive-service'
 *   'Café Service'          -> 'subj-cafe-service'
 *   'Tourism & Hospitality' -> 'subj-tourism-hospitality'
 *   'Τουρισμός'             -> ''            <- refused
 *   'Ηλεκτρολογία'          -> ''            <- refused
 *   'Μηχανολογία 2'         -> 'subj-2'      <- ACCEPTED, and meaningless
 *
 * ── Defect 1: the refusal misidentified its own cause ───────────────────────
 *
 * hub.html folded `!id` into the built-in-clash branch, so a teacher who typed
 * a Greek name into the English field read "That name clashes with a built-in
 * subject. Choose another." It clashes with nothing. They would go looking
 * through HVAC and Tourism for a conflict that does not exist, try another
 * Greek name, and get the same message again.
 *
 * Defect 1 is the THIRD instance of the shape in the project: a refusal that
 * names a cause the user cannot act on. An earlier fix's PIN gate said "check your
 * connection" when the account was a student account; an earlier fix's help request said
 * nothing at all. Worth naming as a class, because it keeps recurring.
 *
 * ── Defect 2: 'subj-2' ──────────────────────────────────────────────────────
 *
 * Every Greek character stripped, the digit kept. A valid-LOOKING id that
 * means nothing, and that collides with any other Greek name ending in the
 * same digit — reported to the teacher as "A subject with this name already
 * exists", about two subjects whose names have nothing in common. slugifyId
 * now requires at least one Latin LETTER, so a digits-only name joins the refused set.
 *
 * ── What is deliberately NOT done ───────────────────────────────────────────
 *
 * No Greek transliteration. It would need a policy (σ/ς, θ→th, χ→ch, …) that
 * nobody has asked for, and the form has separate English and Greek name
 * fields with validateDraft already requiring both — so the English field
 * holding English is the design, not an accident. The fix is to say so.
 *
 * The message is ENGLISH-ONLY, and correctly. HubI18n.getLanguage() hard-
 * returns 'en' by decision, and the recorded decision is explicit:
 * "TEACHERS NEVER NEEDED AND NEVER WILL NEED GREEK VIEW." An earlier version
 * of the driver asserted the message rendered in Greek — applying a student-app rule
 * to a teacher surface, against a recorded instruction. The Greek string is
 * still added to the map, matching every sibling key in that file, so a future
 * re-enable needs no second pass.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const HUB = read('ar-app/hub.html');
const I18N = read('ar-app/js/hub-i18n.js');

/** The real registry module. */
function registry() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        JSON, Set, String, Array, Object, Boolean,
        localStorage: { getItem: () => null, setItem() {} },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/subjects-registry.js'), ctx);
    return ctx.window.SubjectsRegistry;
}

// ── slugifyId ───────────────────────────────────────────────────────────────

test('an English name still slugs exactly as before', () => {
    const R = registry();
    assert.equal(R.slugifyId('Automotive Service'), 'subj-automotive-service');
    assert.equal(R.slugifyId('Tourism & Hospitality'), 'subj-tourism-hospitality');
    assert.equal(R.slugifyId('Level 2 Plumbing'), 'subj-level-2-plumbing',
        'a digit alongside letters is fine — it is digits ALONE that are not an id');
});

test('accented Latin still resolves', () => {
    // The NFD strip is the reason accented Latin works, and the reason Greek does not.
    assert.equal(registry().slugifyId('Café Service'), 'subj-cafe-service');
});

test('a Greek name yields no id rather than a wrong one', () => {
    const R = registry();
    for (const n of ['Τουρισμός', 'Ηλεκτρολογία', 'Μηχανολογία']) {
        assert.equal(R.slugifyId(n), '', n + ' produced an id');
    }
});

test('and a Greek name with a digit no longer becomes subj-<digit>', () => {
    // The silent one. 'Μηχανολογία 2' and 'Τμήμα 2' both used to be 'subj-2',
    // so the second was refused as a duplicate of the first.
    const R = registry();
    assert.equal(R.slugifyId('Μηχανολογία 2'), '');
    assert.equal(R.slugifyId('Τμήμα 2'), '');
    assert.equal(R.slugifyId('2'), '');
    assert.equal(R.slugifyId('2024'), '');
});

test('the letter requirement is what does it', () => {
    const src = read('ar-app/js/subjects-registry.js');
    assert.match(src, /if \(!slug \|\| !\/\[a-z\]\/\.test\(slug\)\) return '';/,
        'a slug with no letters is not an id');
});

test('the accent strip still targets the combining marks', () => {
    // Written as a literal range of invisible characters. If the file is ever
    // re-encoded and the range mangles, 'Café' silently stops resolving.
    const src = read('ar-app/js/subjects-registry.js');
    const m = src.match(/normalize\('NFD'\)\.replace\(\/\[(.)-(.)\]\/g, ''\)/u);
    assert.ok(m, 'the NFD strip changed shape — re-check it');
    assert.equal(m[1].codePointAt(0), 0x300);
    assert.equal(m[2].codePointAt(0), 0x36f);
});

// ── the two refusals are now two branches ───────────────────────────────────

test('an unusable name and a reserved name are told apart', () => {
    const at = HUB.indexOf('const id = subjectEditingId || SubjectsRegistry.slugifyId(draft.name.en);');
    assert.notEqual(at, -1, 'the subject save path moved');
    const region = HUB.slice(at, at + 2200);
    assert.match(region, /if \(!id\) \{/, 'the empty-id case needs its own branch');
    assert.match(region, /hub\.subj\.err\.nameEnLatin/, 'and its own message');
    assert.match(region, /if \(SubjectsRegistry\.isBuiltinId\(id\)\) \{/,
        'the genuine clash keeps its own branch');
    assert.match(region, /hub\.subj\.err\.reserved/, 'and its own message');
    // Order matters only in that the empty case must not fall into the other.
    assert.ok(region.indexOf('if (!id) {') < region.indexOf('isBuiltinId(id)) {'));
});

test('the new message names the field and the remedy', () => {
    const at = I18N.indexOf("'hub.subj.err.nameEnLatin'");
    assert.notEqual(at, -1, 'the key is missing');
    const entry = I18N.slice(at, I18N.indexOf('},', at) + 2);
    assert.match(entry, /Latin letters/, 'say what is wrong');
    assert.match(entry, /Greek name in the Greek field/, 'and what to do instead');
    assert.match(entry, /en: '/);
    assert.match(entry, /el: '/,
        'the hub renders English only, but this file keeps Greek on every key');
});

test('the old message no longer covers the empty case', () => {
    // The regression that matters: folding the two messages back together restores a
    // refusal that points at a conflict which does not exist.
    const at = HUB.indexOf('const id = subjectEditingId || SubjectsRegistry.slugifyId(draft.name.en);');
    const region = HUB.slice(at, at + 2200);
    assert.ok(!/if \(!id \|\| SubjectsRegistry\.isBuiltinId\(id\)\)/.test(region),
        'the two causes share one message again');
});

// ── the premise ─────────────────────────────────────────────────────────────

test('the form still demands BOTH names, which is why English-only is fair', () => {
    // The English field holding English is the design, not an accident — so
    // telling the teacher to use the Greek field is actionable advice rather
    // than a shrug.
    const R = registry();
    assert.deepEqual(R.validateDraft({
        name: { en: '', el: 'Τουρισμός' }, shortCode: 'TOUR',
        trackColor: R.TRACK_PALETTE[0].hex,
    }).includes('nameEn'), true);
    assert.deepEqual(R.validateDraft({
        name: { en: 'Tourism', el: '' }, shortCode: 'TOUR',
        trackColor: R.TRACK_PALETTE[0].hex,
    }).includes('nameEl'), true);
});
