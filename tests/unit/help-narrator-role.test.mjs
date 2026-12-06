/**
 * The teacher Help describes the Narrator as the app defines the role.
 *
 * The hub's Help tab has a table, "Role Responsibilities During Writing",
 * and its Narrator row said "Suggests phrasing, ensures professional
 * language" ("Προτείνει διατύπωση, διασφαλίζει επαγγελματική γλώσσα"), in
 * the catalogue (js/hub-i18n.js hub.help.role.narrator.d) and in the English
 * fallback in hub.html. The app defines the role as "Reads content aloud to
 * team" (js/team-composition.js ROLES.narrator.description), and the student
 * reads the same when picking it (js/login-i18n.js onboard.role.narrator,
 * in both languages). A teacher who followed the Help would brief the
 * Narrator for a job the app never gives them.
 *
 * The row now reads "Reads content aloud to the team", and in Greek the
 * wording of the student's own role picker.
 *
 * Fails against the unmodified tree: cases 1 to 3 (3 of 4). Case 4 pins that
 * the other three rows were left as they were.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB_I18N = read('ar-app/js/hub-i18n.js');
const LOGIN = read('ar-app/js/login-i18n.js');
const HUB = read('ar-app/hub.html');

/** One catalogue entry's { en, el } by key, read from the source text. */
function entry(src, key) {
    const at = src.indexOf(`'${key}'`);
    assert.notEqual(at, -1, `${key} must still be registered`);
    const slice = src.slice(at, src.indexOf('},', at));
    const en = slice.match(/en:\s*(['"])((?:(?!\1)[^\\]|\\.)*)\1/);
    const el = slice.match(/el:\s*(['"])((?:(?!\1)[^\\]|\\.)*)\1/);
    assert.ok(en && el, `${key} must carry en and el`);
    return { en: en[2], el: el[2] };
}

/** The role definitions, from the real module. */
function roles() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, localStorage: { getItem: () => null, setItem() {} },
        document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/team-composition.js') + '\n;this.__TC = TeamComposition;', ctx);
    return ctx.__TC.ROLES;
}

/** The text of the Help table cell for a key, as hub.html ships it before i18n runs. */
function helpCell(key) {
    const m = HUB.match(new RegExp(`data-i18n="${key.replace(/\./g, '\\.')}">([^<]*)</td>`));
    assert.ok(m, `the Help table must still carry ${key}`);
    return m[1];
}

test('case 1: the Help row says what the role definition says', () => {
    const help = entry(HUB_I18N, 'hub.help.role.narrator.d');
    const defined = roles().narrator.description;
    assert.equal(defined, 'Reads content aloud to team', 'the definition the row follows');
    assert.equal(help.en, 'Reads content aloud to the team');
    assert.equal(help.en.replace(/ the /, ' '), defined, 'the same words as the role definition');
});

test('case 2: in Greek it is the student\'s own role-picker wording', () => {
    const help = entry(HUB_I18N, 'hub.help.role.narrator.d');
    const picker = entry(LOGIN, 'onboard.role.narrator');
    assert.equal(picker.en, 'Narrator - Reads content aloud to team');
    assert.equal(help.el, picker.el.split(' - ')[1]);
    assert.equal(help.el, 'Διαβάζει το περιεχόμενο φωναχτά στην ομάδα');
});

test('case 3: the page\'s own fallback text agrees, and the old job is gone everywhere', () => {
    const help = entry(HUB_I18N, 'hub.help.role.narrator.d');
    assert.equal(helpCell('hub.help.role.narrator.d'), help.en,
        'hub.html shows its inline English until the catalogue applies');
    for (const [name, src] of [['hub-i18n.js', HUB_I18N], ['hub.html', HUB]]) {
        assert.ok(!/Suggests phrasing/.test(src), `${name} still gives the Narrator the phrasing job`);
        assert.ok(!/Προτείνει διατύπωση/.test(src), `${name} still gives the Narrator the phrasing job in Greek`);
    }
});

test('case 4: the other three rows are as they were', () => {
    const rows = {
        'hub.help.role.navigator.d': 'Ensures all parts of the template are addressed, manages time',
        // Plain words since 2 Dec 2026: "writing help", not "scaffolding".
        'hub.help.role.recorder.d': 'Types the response, using the writing help',
        'hub.help.role.critic.d': 'Reviews for completeness and accuracy before submission',
    };
    for (const [key, en] of Object.entries(rows)) {
        assert.equal(entry(HUB_I18N, key).en, en, key);
        assert.equal(helpCell(key), en, key + ' (hub.html)');
    }
});
