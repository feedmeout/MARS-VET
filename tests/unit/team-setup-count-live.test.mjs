/**
 * Team Setup's "Members: n/m" follows the team record.
 *
 * Codex QA of 18 Dec 2026: in all 15 classes, once all four roles were
 * filled, the four devices showed four different Team Setup counts. The
 * line was written once, from the team record as it stood when each device
 * joined (showVerifiedTeamInfo), so the first to join read 1/4 and the last
 * 4/4. The team watch (_initConditionWatch) already receives every new copy
 * of the record; it now refreshes the count from it.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, methodBody } from './source.mjs';

const APP = appSource();

function page({ selectorShown = false } = {}) {
    const el = { textContent: '' };
    const selector = { style: { display: selectorShown ? 'block' : 'none' } };
    const document = { getElementById: (id) => (id === 'team-members-info' ? el : id === 'team-size-selector' ? selector : null) };
    const window = { i18nT: (k, f) => f };
    const app = {
        _setTeamMembersInfo: loadMethod(APP, '_setTeamMembersInfo', { document, window }),
        _refreshTeamMembersCount: loadMethod(APP, '_refreshTeamMembersCount', { document }),
    };
    return { app, el, selector };
}

const members = (n) => Array.from({ length: n }, (_, i) => ({ id: 'S00' + (i + 1) }));

test('the first to join reads the whole team once the others are in', () => {
    const { app, el } = page();
    app._setTeamMembersInfo({ kind: 'count', count: 1, maxSize: 4 });
    assert.equal(el.textContent, 'Members: 1/4');
    app._refreshTeamMembersCount({ members: members(3), maxSize: 4 });
    assert.equal(el.textContent, 'Members: 3/4');
    app._refreshTeamMembersCount({ members: members(4), maxSize: 4 });
    assert.equal(el.textContent, 'Members: 4/4');
});

test('a teammate leaving is counted too, and a record with no size keeps the size known', () => {
    const { app, el } = page();
    app._setTeamMembersInfo({ kind: 'count', count: 4, maxSize: 4 });
    app._refreshTeamMembersCount({ members: members(3) });
    assert.equal(el.textContent, 'Members: 3/4');
});

test('a captain still choosing the size keeps the captain line; once chosen, the count', () => {
    const choosing = page({ selectorShown: true });
    choosing.app._setTeamMembersInfo({ kind: 'captain' });
    choosing.app._refreshTeamMembersCount({ members: members(2), maxSize: 4 });
    assert.equal(choosing.el.textContent, 'You will be the team captain!');
    const chosen = page({ selectorShown: false });
    chosen.app._setTeamMembersInfo({ kind: 'captain' });
    chosen.app._refreshTeamMembersCount({ members: members(2), maxSize: 4 });
    assert.equal(chosen.el.textContent, 'Members: 2/4');
});

test('before the panel is shown, nothing is written', () => {
    const { app, el } = page();
    app._teamMembersInfoState = null;
    app._refreshTeamMembersCount({ members: members(2), maxSize: 4 });
    assert.equal(el.textContent, '');
});

test('the team watch hands every copy of the record to it', () => {
    const body = methodBody(APP, '_initConditionWatch');
    assert.match(body, /this\._refreshTeamMirrorFromDoc\(data\);\s*this\._refreshTeamMembersCount\(data\);/);
});
