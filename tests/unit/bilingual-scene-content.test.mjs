/**
 * Bilingual learner content in the scenes, and the authored error feedback.
 *
 * The manuscript (Paper 3, the platform section) makes two claims the data
 * must carry:
 *
 *   - "All learner-facing content is delivered bilingually, with English
 *     authoritative and Greek a full translation."
 *   - "Only the correct choice logs the observation whereas, a wrong choice
 *     returns feedback authored for that distractor." (124 observation tasks,
 *     each pairing a two-option professional judgement with a Finding
 *     Builder cloze.)
 *
 * At cdbe5ca four kinds of learner-facing text broke the first claim or had
 * nothing for the second:
 *
 *   1. character role titles in the catalogue were plain English strings,
 *      shown in the scene viewer's Characters panel and greeting;
 *   2. the 63 in-scene overlay tags (`mark.text`) were plain English;
 *   3. the 116 Tourism cloze distractors had no `why`;
 *   4. no wrong judgement option, in any scene, had a `why`.
 *
 * Every one is now `{ en, el }`. The checks below fail when any character
 * role, overlay tag, cloze distractor or wrong judgement option lacks a
 * non-empty `en` and `el`, or when the Greek is a copy of the English (an
 * overlay tag made only of codes, numbers and proper names is the one
 * legitimate exception). They also keep the feedback honest about its job:
 * it points to the right idea without printing the word the blank withholds.
 *
 * Fails against the unmodified tree (cdbe5ca): 7 of 12. Cases 1, 3, 5, 7
 * and 8 guard what already held: the task count, the viewer's role
 * readers, the reader inventory, tags that keep the cloze answer off the
 * scene, and the overlay's handling of a bilingual tag.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SCENE_DIR = resolve(repo, 'ar-app', 'js', 'ar-scenes');

// ── loaders ────────────────────────────────────────────────────────────────

/** The built catalogue, loaded the way the pages load it. */
function loadCatalogue() {
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    return ctx.window.SCENARIOS_DATA;
}

/** Every built-in scene config, once per scenario location. */
function loadScenes() {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    for (const f of readdirSync(SCENE_DIR).filter((x) => x.endsWith('.js')).sort()) {
        vm.runInContext(readFileSync(join(SCENE_DIR, f), 'utf8'), ctx, { filename: f });
    }
    const out = [];
    for (const [scenarioId, locs] of Object.entries(ctx.window.AR_SCENES || {})) {
        for (const [key, cfg] of Object.entries(locs)) {
            if (/^\d+$/.test(key) && cfg && cfg.visuals) out.push({ scenarioId, cfg });
        }
    }
    return out;
}

/**
 * One entry per observation task (scene visual), with a findable path. The
 * library's extension scenarios (`extension: true`, outside the six-week
 * sequence) are left out explicitly: the counts below are the manuscript's,
 * for the twelve scenarios and training. extension-scenarios.test.mjs holds
 * the extension scenes to the same rules.
 */
function tasks() {
    const extension = new Set();
    for (const entry of Object.values(loadCatalogue())) {
        for (const s of (entry && entry.scenarios) || []) if (s.extension === true) extension.add(s.id);
    }
    const out = [];
    for (const { scenarioId, cfg } of loadScenes()) {
        if (extension.has(scenarioId)) continue;
        for (const [id, v] of Object.entries(cfg.visuals)) {
            out.push({ where: `${scenarioId}#${cfg.locationId}#${id}`, scenarioId, v });
        }
    }
    return out;
}

const TASKS = tasks();
const isPair = (o) => !!o && typeof o === 'object' && typeof o.en === 'string' && typeof o.el === 'string'
    && o.en.trim() !== '' && o.el.trim() !== '';
/** Case- and accent-insensitive form, so «Ολοκληρώθηκε» and ολοκληρωθηκε compare equal. */
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const answerOf = (v) => v.note.options.find((o) => o.ok).word;

// ── the inventory ──────────────────────────────────────────────────────────

test('the scenes carry the 124 observation tasks the manuscript counts, each a judgement plus a cloze', () => {
    assert.equal(TASKS.length, 124, 'one observation task per scene visual');
    for (const { where, v } of TASKS) {
        assert.ok(v.judge && Array.isArray(v.judge.opts), `${where}: no judgement`);
        assert.equal(v.judge.opts.length, 2, `${where}: a professional judgement has two options`);
        assert.equal(v.judge.opts.filter((o) => o.ok).length, 1, `${where}: exactly one accurate call`);
        assert.ok(v.note && Array.isArray(v.note.options), `${where}: no Finding Builder cloze`);
        assert.equal(v.note.options.length, 3, `${where}: the word bank has three words`);
        assert.equal(v.note.options.filter((o) => o.ok).length, 1, `${where}: exactly one correct word`);
    }
});

// ── 1. character roles ─────────────────────────────────────────────────────

test('every character role in the catalogue is a bilingual pair with a real Greek translation', () => {
    const data = loadCatalogue();
    const seen = new Set();
    const bad = [];
    for (const [bucket, entry] of Object.entries(data)) {
        const list = Array.isArray(entry) ? entry : (entry && entry.scenarios) || [];
        for (const s of list) {
            for (const c of s.characters || []) {
                seen.add(`${s.id}|${c.id}`);
                if (!isPair(c.role)) bad.push(`${bucket}/${s.id}/${c.id}: ${JSON.stringify(c.role)}`);
                else if (c.role.el === c.role.en) bad.push(`${bucket}/${s.id}/${c.id}: Greek copies the English`);
            }
        }
    }
    assert.ok(seen.size >= 48, `expected the 48 authored characters, found ${seen.size}`);
    assert.deepEqual(bad, []);
});

test('the scene viewer resolves a character role in the active language and still takes a plain string', () => {
    const src = read('ar-app/scene-viewer.html');
    // Characters panel card.
    const card = src.match(/var role = (typeof char\.role === 'string' \? [^;]+);/);
    assert.ok(card, 'the Characters panel role expression moved; re-pin it');
    const evalCard = (role, currentLang) => vm.runInNewContext(card[1], { char: { role }, currentLang });
    const pair = { en: 'Hotel Owner', el: 'Ιδιοκτήτης Ξενοδοχείου' };
    assert.equal(evalCard(pair, 'el'), 'Ιδιοκτήτης Ξενοδοχείου');
    assert.equal(evalCard(pair, 'en'), 'Hotel Owner');
    assert.equal(evalCard('Supervisor', 'el'), 'Supervisor', 'a teacher-made plain string still renders');
    assert.equal(evalCard(undefined, 'el'), '');

    // Greeting: the role goes through the same `localized` helper as the description.
    const greet = src.match(/var localized = (function \(v\) \{[\s\S]*?\n\s*\});\s*\n[\s\S]*?var role = localized\(char\.role\);/);
    assert.ok(greet, 'the greeting no longer localises char.role; re-pin it');
    const localized = (v, currentLang) => vm.runInNewContext(`(${greet[1]})(v)`, { v, currentLang });
    assert.equal(localized(pair, 'el'), 'Ιδιοκτήτης Ξενοδοχείου');
    assert.equal(localized('Supervisor', 'el'), 'Supervisor');
});

test('the hub scenario editor shows a built-in role in English and a teacher-made role as typed', () => {
    const src = read('ar-app/hub.html');
    const m = src.match(/const charRole = (\(char\.role && typeof char\.role === 'object'\)[\s\S]*?);\n/);
    assert.ok(m, 'renderEditCharactersList no longer resolves a bilingual role; a pair would print [object Object]');
    const charRole = (role) => vm.runInNewContext(m[1], { char: { role } });
    assert.equal(charRole({ en: 'Night Auditor', el: 'Νυχτερινός Ελεγκτής' }), 'Night Auditor', 'the hub is English-only');
    assert.equal(charRole('Supervisor'), 'Supervisor');
    assert.equal(charRole(undefined), '');
});

test('no page reads scenario characters besides the readers pinned above', () => {
    // A new reader of `.characters` must resolve `role` as a pair (or a
    // teacher's plain string) too; adding the file here is the reminder.
    // js/dialogue-system.js reads them for the guide character's bubble
    // and resolves the role through getText (a pair or a plain string);
    // tests/unit/guide-character-wiring.test.mjs pins both shapes.
    const READERS = ['ar-app/hub.html', 'ar-app/js/dialogue-system.js', 'ar-app/scene-viewer.html'];
    const found = [];
    const walk = (dir) => {
        for (const ent of readdirSync(dir, { withFileTypes: true })) {
            const p = join(dir, ent.name);
            if (ent.isDirectory()) { if (ent.name !== 'vendor' && ent.name !== 'node_modules') walk(p); continue; }
            if (!/\.(js|html)$/.test(ent.name) || /^scenarios-(data|hvac|tourism)\.js$/.test(ent.name)) continue;
            const src = readFileSync(p, 'utf8');
            if (/[\w$)\]]\.characters\b(?![\w'"-])/.test(src)) found.push(relative(repo, p).replace(/\\/g, '/'));
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(found.sort(), READERS);
});

// ── 2. overlay tags ────────────────────────────────────────────────────────

// Words a Greek technician or receptionist reads as-is: a guest's surname and
// a metric acronym. A tag made only of these, codes and numbers keeps its
// English form in Greek (e.g. '23:15 HARRINGTON', '318-B · 11:15').
const PROPER = new Set(['HARRINGTON', 'PUE']);
const hasTranslatableWord = (s) => s.split(/[^A-Za-z]+/).some((w) => w.length >= 2 && !PROPER.has(w.toUpperCase()));

test('every in-scene overlay tag is a bilingual pair', () => {
    const tags = TASKS.filter(({ v }) => v.mark && v.mark.text != null);
    assert.equal(tags.length, 63, 'the scenes carry 63 overlay tags');
    const bad = [];
    for (const { where, v } of tags) {
        const t = v.mark.text;
        if (!isPair(t)) { bad.push(`${where}: ${JSON.stringify(t)}`); continue; }
        if (t.el === t.en && hasTranslatableWord(t.en)) bad.push(`${where}: Greek copies "${t.en}"`);
    }
    assert.deepEqual(bad, []);
});

test('no overlay tag prints the word its cloze withholds, in either language', () => {
    const leaks = [];
    for (const { where, v } of TASKS) {
        if (!v.mark || !v.mark.text || typeof v.mark.text !== 'object') continue;
        const ans = answerOf(v);
        for (const lang of ['en', 'el']) {
            if (fold(v.mark.text[lang]).includes(fold(ans[lang]))) leaks.push(`${where} [${lang}]: ${v.mark.text[lang]} ⊃ ${ans[lang]}`);
        }
    }
    assert.deepEqual(leaks, []);
});

test('the overlay renders a bilingual tag in the active language and re-resolves it on a language flip', () => {
    const src = read('ar-app/js/ar-overlay.js');
    assert.match(src, /function markText\(f\) \{[^\n]*typeof t === 'object' \? tr\(t\) : t/,
        'markText must resolve an { en, el } tag through tr()');
    assert.match(src, /var o = tags\[i\]\._i18n;\s*\n\s*if \(o && typeof o === 'object'\) tags\[i\]\.textContent = tr\(o\);/,
        'setLang must repaint bilingual tags in place');
});

// ── 3 and 4. authored feedback ─────────────────────────────────────────────

/** Every wrong choice with its feedback: both kinds, every scene. */
function wrongChoices() {
    const out = [];
    for (const { where, scenarioId, v } of TASKS) {
        const ans = answerOf(v);
        v.judge.opts.forEach((o, i) => {
            if (!o.ok) out.push({ kind: 'judgement', where: `${where} opts[${i}]`, scenarioId, label: o.label, why: o.why, ans });
        });
        v.note.options.forEach((o, i) => {
            if (!o.ok) out.push({ kind: 'cloze', where: `${where} options[${i}]`, scenarioId, label: o.word, why: o.why, ans });
        });
    }
    return out;
}
const WRONG = wrongChoices();

test('every cloze distractor and every wrong judgement option carries authored feedback in both languages', () => {
    assert.equal(WRONG.filter((w) => w.kind === 'cloze').length, 248, '124 tasks × 2 distractors');
    assert.equal(WRONG.filter((w) => w.kind === 'judgement').length, 124, '124 tasks × 1 wrong call');
    const bad = [];
    for (const w of WRONG) {
        if (!isPair(w.why)) bad.push(`${w.kind} ${w.where}: ${JSON.stringify(w.why)}`);
        else if (w.why.el === w.why.en) bad.push(`${w.kind} ${w.where}: Greek copies the English`);
    }
    assert.deepEqual(bad, []);
});

test('judgement feedback has exactly the shape of the cloze feedback, so one renderer reads both', () => {
    for (const w of WRONG) assert.deepEqual(Object.keys(w.why).sort(), ['el', 'en'], `${w.kind} ${w.where}`);
});

test('no feedback prints the word the cloze withholds', () => {
    // A judgement's feedback may quote its own option label (the student has
    // just tapped it); everything else must point to the idea, not the word.
    const leaks = [];
    for (const w of WRONG) {
        for (const lang of ['en', 'el']) {
            const text = fold(w.why[lang]).split(fold(w.label[lang])).join(' ');
            if (text.includes(fold(w.ans[lang]))) leaks.push(`${w.kind} ${w.where} [${lang}]: "${w.ans[lang]}" in "${w.why[lang]}"`);
        }
    }
    assert.deepEqual(leaks, []);
});

test('all feedback names the thing instead of saying this/these', () => {
    // The copy rule covers every learner-facing line: the judgement and
    // Tourism feedback was written under it, and the older HVAC and training
    // cloze feedback was reworded to it (the reading, the fins, the form).
    const hits = WRONG
        .filter((w) => /\b(this|these)\b/i.test(w.why.en))
        .map((w) => `${w.kind} ${w.where}: ${w.why.en}`);
    assert.deepEqual(hits, []);
});
