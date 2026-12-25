/**
 * A double tap on × takes away one row, not two.
 *
 * Both lists are drawn again at once, so the next row stands under the finger for
 * the second tap. On the Teams tab a double click on × took the next student off
 * the team as well, with no question and no way back but the list below. In the
 * "Needs attention" panel it hid the next alert too, which the teacher had not
 * read and which does not return.
 *
 * Fails against the unmodified tree: 2 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadFn, loadMethod, repoSource } from './source.mjs';

test('Teams tab: the second tap of a double tap leaves the next student on the team', async () => {
    let now = 1_000_000;
    const roster = ['a@x.test', 'b@x.test', 'c@x.test'];
    const ui = { _rerenderLast() {}, _t: (_k, en) => en };
    ui.removeRoster = loadMethod(repoSource('ar-app/js/team-manager-ui.js'), 'removeRoster', {
        Date: { now: () => now }, mvAlert() {},
        TeamManager: { getAllTeams: () => [], removeFromRoster: (_code, email) => { roster.splice(roster.indexOf(email), 1); return { success: true, synced: true }; } },
    });
    const tap = () => ui.removeRoster('CODE', roster[0]);   // × of whoever stands first now
    await tap(); now += 180; await tap();
    assert.deepEqual(roster, ['b@x.test', 'c@x.test']);
    now += 900; await tap();
    assert.deepEqual(roster, ['c@x.test'], 'a second, later tap works');
});

test('Needs attention: the second tap of a double tap leaves the next alert', () => {
    let now = 1_000_000;
    const alerts = ['stuck:T1', 'paused:T2', 'stuck:T3'];
    const state = { mountEl: { contains: () => true } };
    const onClick = loadFn(repoSource('ar-app/teacher-dashboard/attention-queue.js'), 'onClick', {
        state, Date: { now: () => now }, api: { dismiss: (id) => alerts.splice(alerts.indexOf(id), 1) },
    });
    const tap = () => onClick({ target: { closest: () => ({ hasAttribute: (a) => a === 'data-attn-dismiss', getAttribute: () => alerts[0] }) } });
    tap(); now += 180; tap();
    assert.deepEqual(alerts, ['paused:T2', 'stuck:T3']);
    now += 900; tap();
    assert.deepEqual(alerts, ['stuck:T3']);
});
