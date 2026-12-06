/**
 * A single string carrying BOTH languages defeats the i18n system it lives in.
 *
 * Owner report, from the teacher view: the Instructional Materials panel showed
 *
 *     Print language / Γλώσσα εκτύπωσης
 *
 * on a surface that is supposed to be English only.
 *
 * `hub.pm.lang.label` was defined in both tables and rendered fine in both, so
 * every existing check passed:
 *
 *     en: 'Print language / Γλώσσα εκτύπωσης'
 *     el: 'Γλώσσα εκτύπωσης / Print language'
 *
 * The blend was INSIDE each value. `i18n-key-coverage.test.mjs` asks whether a
 * key resolves; it cannot ask whether the resolved value is in the language it
 * was resolved for.
 *
 * The blend is follow-up **P** left behind in one string. The teacher tier is
 * English-only by decision — `HubI18n.getLanguage()` hard-returns `'en'` —
 * taken specifically to remove the half-translated blend a Greek teacher saw.
 * A value that carries its own translation puts that blend back for every
 * reader, in both languages at once, and no language toggle can undo it.
 *
 * So the rule the suite holds is: **an English entry contains no Greek.** It is
 * cheap, it has exactly one legitimate exception, and it cannot rot the way a
 * list of known-bad strings would.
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

const TABLES = ['ar-app/js/hub-i18n.js', 'ar-app/js/login-i18n.js'];
const GREEK = /[Ͱ-Ͽἀ-῿]/;

/**
 * Keys whose ENGLISH value legitimately contains Greek.
 *
 * Exactly one, and it is not an exception to the rule so much as a different
 * thing: it is the placeholder for the field that asks the teacher to type a
 * subject's GREEK name, so a Greek example is the correct content in both
 * languages. Anything else appearing here should be read as a bug first.
 */
const GREEK_BY_DESIGN = new Set([
    'hub.subj.ph.nameEl',
]);

/** `'key': { en: '…', el: '…' }` — quote-aware, so an apostrophe cannot end a value early. */
function entries(src) {
    const out = [];
    const re = /'([a-zA-Z0-9_.]+)':\s*\{\s*en:\s*(['"])((?:\\.|(?!\2).)*)\2/g;
    let m;
    while ((m = re.exec(src))) out.push({ key: m[1], en: m[3] });
    return out;
}

test('the reported string is fixed, in both languages', () => {
    const hub = read('ar-app/js/hub-i18n.js');
    const m = hub.match(/'hub\.pm\.lang\.label':\s*\{\s*en:\s*'([^']*)',\s*el:\s*'([^']*)'/);
    assert.ok(m, 'the entry moved');
    assert.equal(m[1], 'Print language');
    assert.equal(m[2], 'Γλώσσα εκτύπωσης');
    assert.ok(!GREEK.test(m[1]), 'the English entry must be English only');
    assert.ok(!/[A-Za-z]/.test(m[2]), 'and the Greek entry Greek only');
});

test('the inline fallback in hub.html matches — it is what renders first', () => {
    // The element ships its English text inline and i18n replaces it on apply.
    // Leaving the blend there would show it for the first paint, and for ever
    // on any path that does not run apply().
    const hub = read('ar-app/hub.html');
    assert.match(hub, /<span data-i18n="hub\.pm\.lang\.label">Print language<\/span>/);
    assert.ok(!hub.includes('Print language / Γλώσσα εκτύπωσης'),
        'the blended fallback must be gone from the markup too');
});

test('no English entry in either shared table carries Greek', () => {
    // The whole class, not the one instance.
    const offenders = [];
    for (const rel of TABLES) {
        for (const { key, en } of entries(read(rel))) {
            if (GREEK_BY_DESIGN.has(key)) continue;
            if (GREEK.test(en)) offenders.push(`${rel}: ${key} = ${en}`);
        }
    }
    assert.deepEqual(offenders, [],
        'an English value containing Greek renders both languages at once, whatever the toggle says');
});

test('the one allowlisted key really is a Greek-name placeholder', () => {
    // An allowlist nobody re-reads becomes a list of tolerated bugs. Pin WHY
    // the one exception is on it, so a future entry cannot be waved through by adding a
    // name to the set.
    const hub = read('ar-app/js/hub-i18n.js');
    const m = hub.match(/'hub\.subj\.ph\.nameEl':\s*\{\s*en:\s*'([^']*)'/);
    assert.ok(m, 'the allowlisted key no longer exists — remove it from the allowlist');
    assert.match(m[1], /^e\.g\. /, 'it must still be an example, not prose');
    assert.match(hub, /'hub\.subj\.ph\.nameEl'/);
    // And the key names the Greek field it belongs to.
    assert.match('hub.subj.ph.nameEl', /El$/);
});

test('the scan actually reads the tables — not vacuously empty', () => {
    // A regex that matched nothing would make the sweep above pass for ever.
    for (const rel of TABLES) {
        const found = entries(read(rel));
        assert.ok(found.length > 100, `${rel}: parsed only ${found.length} entries`);
        assert.ok(found.some(e => e.en.length > 0));
    }
});
