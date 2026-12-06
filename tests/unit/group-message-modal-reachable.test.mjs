/**
 * The "Send Message to <team>" dialog with its four Greek preset
 * messages could not be opened by any teacher.
 *
 * index.html ships #group-message-modal (quick-message buttons, a custom
 * textarea, a Send button), dashboard.js keeps selectQuickMessage,
 * sendModalGroupMessage and updates #modal-group-name on every
 * selectGroup, and two pins (dialog semantics, send-path honesty)
 * exercise it — but the only `openModal(` callers in dashboard.js were
 * 'broadcast-modal', 'alert-modal' and 'diagnostic-modal', and the only
 * references to the modal's id were its own two closeModal buttons. A
 * whole maintained control, unreachable from the page.
 *
 * Fixed by giving it an opener: a "Quick Message" action in the Team
 * Details intervention controls, wired to a new Dashboard.openGroupMessageModal
 * that gates on the same "Please select a team first" the other per-team
 * actions use, then calls the openModal. Nothing inside the modal, and
 * nothing the two pins assert, changed.
 *
 * Deliberately NOT done: removing the modal (the project rule is to
 * fix, not delete) or duplicating the inline "Send Message to Team"
 * textarea, which stays the plain-text path.
 *
 * Updated 2 Dec 2026 (live dashboard feedback, user test): the gate is the
 * shared _requireTeam, which says "Choose a team first: select one in the
 * Teams list." in a toast instead of a "Please select a team first" dialog,
 * and drops a chosen team that has left. The behaviour pinned here is the
 * same: with a team the opener opens the modal, without one it says so and
 * opens nothing. The Quick Actions caption is a caption now, not a <label>
 * without a control.
 *
 * Fails against the unmodified tree: 3 of 4.
 * (Case 4 pins the modal internals the opener reaches and passes either way.)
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
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const IDX = read('ar-app/teacher-dashboard/index.html');

/** Brace-match an object-literal method out of dashboard.js. */
function extractMethod(name) {
    const m = new RegExp(`\\n    (?:async )?${name}\\(([^)]*)\\)\\s*\\{`).exec(DASH);
    assert.ok(m, `${name} must exist`);
    const open = DASH.indexOf('{', m.index);
    let depth = 0;
    for (let i = open; i < DASH.length; i++) {
        if (DASH[i] === '{') depth++;
        else if (DASH[i] === '}') {
            depth--;
            if (depth === 0) return DASH.slice(m.index, i + 1);
        }
    }
    throw new Error(`unbalanced braces in ${name}`);
}

/** The real opener on a stub Dashboard that records what it reaches. */
function loadOpener(selectedGroupId) {
    const calls = { opened: [], alerts: [], told: [] };
    const ctx = { mvAlert: (msg) => calls.alerts.push(msg), console: { warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    const groups = selectedGroupId ? { [selectedGroupId]: { id: selectedGroupId } } : {};
    vm.runInContext(
        'globalThis.Dashboard = {\n' +
        '    selectedGroupId: ' + JSON.stringify(selectedGroupId) + ',\n' +
        '    groups: ' + JSON.stringify(groups) + ',\n' +
        '    openModal(id) { globalThis.__opened.push(id); },\n' +
        '    _toast(msg) { globalThis.__told.push(msg); },\n' +
        '    _clearSelection() { this.selectedGroupId = null; },\n' +
        extractMethod('_requireTeam') + ',\n' +
        extractMethod('openGroupMessageModal') + '\n};', ctx);
    ctx.__opened = calls.opened;
    ctx.__told = calls.told;
    return { D: ctx.Dashboard, calls };
}

test('case 1: the page has a control that opens the group message modal', () => {
    assert.match(IDX, /onclick="Dashboard\.openGroupMessageModal\(\)"/,
        'without an opener the modal, its presets and its two pins are dead UI');
    // It lives with the other per-team actions, not floating somewhere else.
    const at = IDX.indexOf('Dashboard.openGroupMessageModal()');
    const section = IDX.lastIndexOf('id="quick-actions-caption">Quick Actions<', at);
    assert.notEqual(section, -1, 'the opener sits in the Quick Actions row');
});

test('case 2: with a team selected the opener opens #group-message-modal', () => {
    const { D, calls } = loadOpener('Team Alpha');
    D.openGroupMessageModal();
    assert.deepEqual(calls.opened, ['group-message-modal']);
    assert.deepEqual(calls.alerts, []);
    assert.deepEqual(calls.told, []);
});

test('case 3: with no team selected it says so and opens nothing', () => {
    const { D, calls } = loadOpener(null);
    D.openGroupMessageModal();
    assert.deepEqual(calls.opened, [], 'sendModalGroupMessage returns silently without a team');
    assert.deepEqual(calls.told, ['Choose a team first: select one in the Teams list.'],
        'the same gate the other per-team interventions use');
    assert.deepEqual(calls.alerts, [], 'a toast, not a dialog');
});

test('case 3b: a chosen team that has left counts as none', () => {
    const { D, calls } = loadOpener('Team Alpha');
    D.groups = {};
    D.openGroupMessageModal();
    assert.deepEqual(calls.opened, []);
    assert.equal(D.selectedGroupId, null, 'the stale choice is dropped');
    assert.equal(calls.told.length, 1);
});

test('case 4: the modal the opener reaches is still the one the pins exercise', () => {
    assert.ok(IDX.includes('id="group-message-modal"'));
    assert.ok(IDX.includes('id="modal-group-send-btn"'));
    assert.ok(IDX.includes('onclick="Dashboard.sendModalGroupMessage()"'));
    assert.match(extractMethod('sendModalGroupMessage'), /closeModal\('group-message-modal'\)/);
});
