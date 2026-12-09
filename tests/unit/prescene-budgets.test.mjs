/**
 * The station texts of every built-in scenario keep the limits the owner set
 * for them (seam PRESCENE-TEXT-V2), each scenario says so with
 * `textVersion: 2`, and the AR finding card's explanations are short.
 *
 * The station texts: scripts/prescene-lint.mjs in catalogue mode, over every
 * station and decision option of ar-app/scenarios-data.js, finds no error. It
 * holds the limits: a student meets at most 90 words before the scene and a
 * Symmetric brief at most 150 (in English and in Greek), no sentence runs past
 * 15 words (a key detail's first past 20), a piece tells at most two numbers
 * and speaks in the two frames «My record shows…» and «It does not show…»
 * («Το αρχείο μου δείχνει…», «Δεν δείχνει…»), no station keeps the
 * keyInformation panel, and a decision option is at most 15 words (17 in
 * Greek); with them the rules the lint has kept since the rewrite began (the
 * role marker, the same numbers in both languages, the copy rules, the kit,
 * the grading terms).
 *
 * The findings: in every scene config (ar-app/js/ar-scenes/), each wrong
 * answer's explanation (a judgement's `why`, a word's `why`) and each hint is
 * at most 15 words in English and 17 in Greek, and the sentence with its
 * missing word too.
 *
 * Against main as it stood on 8 Dec 2026 (6ebf5ef), with the lint of this
 * change: the catalogue has 5,691 errors (every station over its caps) and
 * the findings 699 texts over the limit (English and Greek counted apart), so
 * both cases fail.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLintContext, lintCatalogue } from '../../scripts/prescene-lint.mjs';
import { parseScenariosData, loadSceneConfigs, repoPaths } from '../../scripts/prescene-sources.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');

test('every station and decision option keeps the pre-scene limits, in English and Greek', () => {
    const ctx = loadLintContext(repo);
    const data = parseScenariosData(readFileSync(resolve(repo, 'ar-app', 'scenarios-data.js'), 'utf8'));
    const r = lintCatalogue(ctx, data);
    const errors = r.issues.filter((i) => i.sev === 'E');
    const byCode = {};
    for (const i of errors) byCode[i.code] = (byCode[i.code] || 0) + 1;
    assert.equal(errors.length, 0, `${errors.length} errors ${JSON.stringify(byCode)}; first: `
        + errors.slice(0, 8).map((i) => `${i.code} ${i.address}${i.lang ? ' [' + i.lang + ']' : ''}: ${i.msg}`).join(' | '));
    assert.ok(r.stations.length >= 30, 'the walk read ' + r.stations.length + ' stations');
});

test('every built-in scenario carries textVersion 2, the marker the research export reads', () => {
    // app.js _textVersion() logs it as `text` on station_content_delivered;
    // a scenario without it (a teacher's own) logs no `text`.
    const data = parseScenariosData(readFileSync(resolve(repo, 'ar-app', 'scenarios-data.js'), 'utf8'));
    const all = Object.values(data).flatMap((b) => (b && b.scenarios) || []);
    assert.ok(all.length >= 16, 'the walk read ' + all.length + ' catalogue entries');
    for (const sc of all) assert.equal(sc.textVersion, 2, sc.id);
});

const LIMIT = { en: 15, el: 17 };
const words = (s) => String(s || '').split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length;
const pick = (v, lang) => (v == null ? '' : typeof v === 'string' ? v : (v[lang] || ''));

test('every explanation, hint and sentence of the AR finding card is short, in English and Greek', () => {
    const scenes = loadSceneConfigs(repoPaths(repo));
    const keys = Object.keys(scenes);
    assert.ok(keys.length >= 30, 'the walk read ' + keys.length + ' scene configs');
    const over = [];
    let read = 0;
    for (const key of keys) {
        for (const [clue, v] of Object.entries(scenes[key].visuals || {})) {
            const texts = [];
            if (v.judge) (v.judge.opts || []).forEach((o, i) => { if (o.why) texts.push([`judge.opts[${i}].why`, o.why]); });
            if (v.note) {
                if (v.note.hint) texts.push(['note.hint', v.note.hint]);
                (v.note.options || []).forEach((o, i) => { if (o.why) texts.push([`note.options[${i}].why`, o.why]); });
                const ok = (v.note.options || []).find((o) => o.ok);
                if (ok) {
                    const sentence = {};
                    for (const lang of ['en', 'el']) sentence[lang] = [pick(v.note.pre, lang), pick(ok.word, lang), pick(v.note.post, lang)].join(' ');
                    texts.push(['note.pre + word + note.post', sentence]);
                }
            }
            for (const [path, val] of texts) {
                for (const lang of ['en', 'el']) {
                    read++;
                    const n = words(pick(val, lang));
                    if (n > LIMIT[lang]) over.push(`${key} ${clue} ${path} [${lang}] ${n} words`);
                }
            }
        }
    }
    assert.ok(read > 1000, 'the walk read ' + read + ' texts');
    assert.deepEqual(over.slice(0, 12), [], `${over.length} texts over the limit`);
});
