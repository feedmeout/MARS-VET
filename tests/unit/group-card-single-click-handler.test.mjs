/**
 * An incrementally re-rendered group card ran selectGroup TWICE per
 * click.
 *
 * createGroupCardHTML emits the card with an inline
 * `onclick="Dashboard.selectGroup(this.dataset.groupId)"` — the single
 * definition of activation that an earlier fix's key handler dispatches a click into.
 * renderGroupCard then queried the freshly inserted card and, under
 * "Re-attach click listener", ALSO added `addEventListener('click', …)`.
 * Cards painted by renderGroups() had one handler; cards repainted by
 * renderGroupCard() (every live heartbeat) had two, so a click — or
 * Enter/Space via _activateOnKey → el.click() — rebuilt the detail panel
 * and updated the chart twice.
 *
 * Observed in node:vm: renderGroupCard over a stubbed grid registered one
 * click listener on a card whose markup already carried the inline onclick.
 *
 * Fixed by removing the re-attachment. The inline handler is the one
 * definition; nothing else changed in the card or its markup.
 *
 * Fails against the unmodified tree: 2 of 3.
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
const DASH = readFileSync(resolve(repo, 'ar-app', 'teacher-dashboard', 'dashboard.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A dashboard with one group and a grid that hands back the card it holds. */
function loadDashboard() {
    const card = { listeners: [], outerHTML: '', remove() {},
        addEventListener(type, fn) { card.listeners.push({ type, fn }); } };
    const grid = { querySelector: (sel) => (/data-group-id/.test(sel) ? card : null), insertAdjacentHTML() {} };
    const win = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {} };
    const ctx = {
        window: win, localStorage: win.localStorage,
        document: { addEventListener() {}, getElementById: (id) => (id === 'groups-grid' ? grid : null),
            querySelector: () => null, querySelectorAll: () => [] },
        console: { log() {}, info() {}, warn() {}, error() {} },
        Date, JSON, Math, Number, Object, Array, String, Set, Map, Promise, isFinite, parseInt,
        setTimeout: () => 1, clearTimeout() {}, setInterval: () => 0,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(DASH, ctx);
    const D = win.Dashboard;
    D.groups['Team A'] = { id: 'Team A', sessions: [], color: '#000', status: 'active',
        hasProgress: false, progress: null, lastSignalMs: 0 };
    D._groupMatchesFilter = () => true;
    return { D, card };
}

// ---------------------------------------------------------------------------

test('case 1: an incremental re-render registers no second click handler', () => {
    // The finding.
    const { D, card } = loadDashboard();
    D.renderGroupCard('Team A');
    assert.deepEqual(card.listeners, [], 'the inline onclick is the only handler');
});

test('case 2: the re-attachment is gone from the source', () => {
    const at = code(DASH).indexOf('renderGroupCard(groupId) {');
    assert.notEqual(at, -1);
    const fn = code(DASH).slice(at, code(DASH).indexOf('\n    },', at));
    assert.ok(!/addEventListener\('click'/.test(fn), 'renderGroupCard must not bind a click listener');
    assert.ok(!/newCard/.test(fn));
});

test('case 3: the card still carries the inline handler the dialog fix keys into', () => {
    // What activation still means — unchanged, and the reason the second
    // listener was redundant rather than load-bearing.
    const { D } = loadDashboard();
    const html = D.createGroupCardHTML('Team A');
    assert.match(html, /onclick="Dashboard\.selectGroup\(this\.dataset\.groupId\)"/);
    assert.match(html, /onkeydown="Dashboard\._activateOnKey\(event, this\)"/);
    assert.equal((html.match(/onclick=/g) || []).length, 1, 'one handler, on the card');
});
