/**
 * The subject form names the real reason it refused a Greek name, and a Greek name never
 * becomes a meaningless id.
 *
 * js/subjects-registry.js is loaded on three pages. slugifyId reads the ENGLISH name field and is Latin-only by construction: NFD
 * strips accents so 'Café Service' resolves, but Greek has nothing to decompose to. Measured, running the real module:
 *
 *   'Automotive Service'    -> 'subj-automotive-service'
 *   'Café Service'          -> 'subj-cafe-service'
 *   'Tourism & Hospitality' -> 'subj-tourism-hospitality'
 *   'Τουρισμός'             -> ''            refused
 *   'Ηλεκτρολογία'          -> ''            refused
 *   'Μηχανολογία 2'         -> ''            refused (the digit alone is not an id)
 *
 * Defect 1: the refusal must name its own cause. hub.html must not fold `!id` into the built-in-clash branch: a teacher who typed a
 * Greek name into the English field would read "That name clashes with a built-in subject. Choose another." It clashes with nothing,
 * and they would go looking through HVAC and Tourism for a conflict that does not exist. This is a general shape worth naming: a
 * refusal that names a cause the user cannot act on (a PIN gate saying "check your connection" for a student account is another).
 *
 * Defect 2: 'subj-2'. With every Greek character stripped and the digit kept, the id looks valid but means nothing, and collides with
 * any other Greek name ending in the same digit, reported as "A subject with this name already exists" about two subjects that have
 * nothing in common. slugifyId requires at least one Latin LETTER, so a digits-only name joins the refused set.
 *
 * Deliberately no Greek transliteration. It would need a policy (σ/ς, θ->th, χ->ch, ...) that nobody has asked for, and the form has
 * separate English and Greek name fields with validateDraft requiring both, so the English field holding English is the design. The
 * message says so.
 *
 * The message is ENGLISH-ONLY, and correctly: HubI18n.getLanguage() returns 'en' by decision, and teachers do not need a Greek view.
 * The Greek string is still added to the map, matching every sibling key in that file, so a future re-enable needs no second pass.
 *
 * The short code is the same: only A–Z and digits count, so the Greek "ΗΛ" was refused with "2–6 letters/numbers", which it has. The
 * message says Latin letters in both languages (the last test, which fails with the message as it was).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const HUB = hubSource();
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
    // The silent one. 'Μηχανολογία 2' and 'Τμήμα 2' must not both become 'subj-2',
    // or the second would be refused as a duplicate of the first.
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

test('the short code message says that only Latin letters count', () => {
    const REG = registry();
    const draft = { name: { en: 'Electricians', el: 'Ηλεκτρολόγοι' }, trackColor: '#0B5CC2' };
    assert.ok(REG.validateDraft({ ...draft, shortCode: REG.normalizeShortCode('ΗΛ') }).includes('shortCode'), 'the Greek letters are refused');
    assert.ok(!REG.validateDraft({ ...draft, shortCode: REG.normalizeShortCode('el2') }).includes('shortCode'));
    const line = I18N.split('\n').find((l) => l.includes("'hub.subj.err.shortCode'"));
    assert.match(line, /en: '[^']*Latin letters/);
    assert.match(line, /el: '[^']*λατινικά γράμματα/);
    assert.match(HUB, /'hub\.subj\.err\.shortCode', 'Short code needs 2–6 Latin letters/);
});
