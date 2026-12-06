/**
 * Team sizes in plain words in the teacher hub: "Pair", "Team of 3",
 * "Team of 4" (the demo review, decision 5; display only, every class).
 *
 * What was wrong: the Teams tab's bulk tool read "Form teams of [4 ▾]" with
 * bare numbers, and a team card said nothing about the team's size: it showed
 * "0/4" over four grey circles, which the Greek teacher of the user test of
 * 2 Dec 2026 could not read as full or empty (p2-08).
 *
 * How it was seen: the user test (sessions/p2-greek-teacher, Teams tab) and
 * the decision taken on the dyad option (the dyad review, decision 5).
 *
 * The fix: one plain label per size, from hub-i18n.js. The Form teams menu is
 * "Team size [Team of 4 / Team of 3 / Pair]" (the values stay 4, 3, 2), and a
 * team card names the seats it draws once the team has a size (the teacher's
 * Form teams, or its first student) or a roster. The student app's own size
 * question keeps its strings (login-i18n.js, the student app's file).
 *
 * Fails against the unmodified tree: 3 of 4 (the last passes there: no card
 * named a size at all).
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
const HUB = read('ar-app/hub.html');

/** A top-level function of hub.html, as source, from its signature to its brace. */
function fn(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, `${sig} must still be in hub.html`);
    let depth = 0, i = HUB.indexOf('{', at), inStr = null;
    for (; i < HUB.length; i++) {
        const c = HUB[i];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return HUB.slice(at, i + 1);
}

/** The hub's i18n table. */
function table() {
    const ctx = {
        document: { addEventListener() {}, readyState: 'complete', querySelectorAll: () => [], querySelector: () => null, documentElement: {} },
        localStorage: { getItem: () => null, setItem() {} },
        console: { log() {}, warn() {}, error() {} },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/hub-i18n.js'), ctx);
    return ctx.HubI18n.map;
}

/** TeamManagerUI with the hub's English, as the hub resolves its keys. */
function cardUi() {
    const map = table();
    const win = { i18nT: (k, fallback) => (map[k] && map[k].en) || fallback };
    const ctx = { window: win, console: { log() {}, warn() {} }, document: { getElementById: () => null }, Object, Array, String, JSON, Math };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/team-manager-ui.js'), ctx);
    return win.TeamManagerUI || ctx.TeamManagerUI;
}

test('one plain label per size, in English and Greek', () => {
    const map = table();
    assert.deepEqual([2, 3, 4].map((n) => map[`hub.team.size.${n}`] && map[`hub.team.size.${n}`].en), ['Pair', 'Team of 3', 'Team of 4']);
    for (const n of [2, 3, 4]) assert.ok(map[`hub.team.size.${n}`].el, `size ${n} has Greek`);
    const ctx = { hubT: (k, fallback) => (map[k] && map[k].en) || fallback };
    vm.createContext(ctx);
    vm.runInContext(fn('function mcTeamSizeLabel(n) {') + '\nthis.label = mcTeamSizeLabel;', ctx);
    assert.deepEqual(['2', '3', '4', 4].map((n) => ctx.label(n)), ['Pair', 'Team of 3', 'Team of 4', 'Team of 4']);
});

test('the Form teams menu offers the sizes by name, its values unchanged', () => {
    assert.match(HUB, /<label for="mcsr-form-size">\$\{this\._esc\(hubT\('hub\.roster\.formSize', 'Team size'\)\)\}<\/label>/);
    assert.match(HUB, /\$\{\['4', '3', '2'\]\.map\(v => opt\(v, mcTeamSizeLabel\(v\), formSize === v\)\)\.join\(''\)\}/);
    assert.doesNotMatch(HUB, /hub\.roster\.formOf/, 'the bare-number label is gone');
});

test('a team card names the seats it draws, once the team has a size or a roster', () => {
    const ui = cardUi();
    const card = (t) => ui._renderCard(Object.assign({ id: 'T1', code: 'C1', name: 'Team Atlas', members: [], roster: [] }, t));
    const seats = (html) => (html.match(/tm8-avatar--empty/g) || []).length;
    assert.match(card({ maxSize: 2, isConfigured: true }), /class="tm8-card-size"[^>]*>Pair</);
    assert.match(card({ maxSize: 3, isConfigured: true, roster: ['a@x', 'b@x', 'c@x'] }), /class="tm8-card-size"[^>]*>Team of 3</);
    const raised = card({ maxSize: 3, isConfigured: true, roster: ['a@x', 'b@x', 'c@x', 'd@x'] });
    assert.match(raised, /class="tm8-card-size"[^>]*>Team of 4</, 'a longer roster raises it, as it raises the seats');
    assert.equal(seats(raised), 4);
    assert.match(card({ maxSize: 4, isConfigured: true, captainId: 'teacher' }), /class="tm8-card-size"[^>]*>Team of 4</);
    // A rostered team nobody has sized yet: the four seats the card draws.
    const rostered = card({ maxSize: null, roster: ['a@x', 'b@x', 'c@x', 'd@x'] });
    assert.match(rostered, /class="tm8-card-size"[^>]*>Team of 4</);
    assert.equal(seats(rostered), 4);
});

test('an empty team nobody has sized says nothing about a size', () => {
    const ui = cardUi();
    const html = ui._renderCard({ id: 'T1', code: 'C1', name: 'Team Atlas', members: [], roster: [], maxSize: null, isConfigured: false });
    assert.doesNotMatch(html, /tm8-card-size/);
});
