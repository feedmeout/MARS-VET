/**
 * A student device follows only the live session of the teacher who created its
 * team, even when two classes share a research id.
 *
 * Two teachers' classes can both be C01 (class ids are device-local), so
 * _onLiveSessionSnapshot, which subscribes by classId only and takes the newest
 * session on its clock, keeps only the sessions of the teacher who created the
 * device's team (team.createdBy), when both are known. Otherwise a device in
 * class Alpha (C01) would drop in to another teacher's class Gamma (also C01)
 * while Alpha's session was still active.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, method } from './source.mjs';

const APP = appSource();

// eslint-disable-next-line no-new-func
const handler = new Function(`return ({ ${method(APP, '_onLiveSessionSnapshot')} });`)();

const MIN = 60 * 1000;
const session = (id, teacherId, state, startedAgoMs) => ({
    sessionId: id, teacherId, state, classId: 'C01', className: id,
    liveStartTimeMs: Date.now() - startedAgoMs, durationMs: 45 * MIN,
});

/** Drive the real handler for a device of `team`, recording what it decided. */
function run(docs, team) {
    const out = [];
    const priorWin = globalThis.window, priorLS = globalThis.localStorage, priorLog = console.log;
    globalThis.window = { TeamManager: { getTeamById: (id) => (team && id === team.id ? team : undefined) } };
    globalThis.localStorage = { getItem: () => null, removeItem() {} };
    console.log = () => {};
    const s = {
        ...handler,
        teamId: team ? team.id : null,
        _inLiveScenario: false, _liveSession: null, _liveDiag: null,
        _renderWaitingRoom: (state) => out.push('render:' + state),
        showScreen: (id) => out.push('show:' + id),
        _lockOutLiveSession: () => out.push('lockout'),
        _dropIntoLiveScenario: (live) => out.push('drop:' + live.sessionId),
        _courseComplete: () => false,
        _enterRevisionMode() {}, _cacheActiveSession() {}, _clearLiveSessionEnded() {}, _renderWaitingDiag() {},
    };
    try {
        s._onLiveSessionSnapshot({ forEach: (fn) => docs.forEach((d, i) => fn({ id: 'd' + i, data: () => d })) });
    } finally {
        globalThis.window = priorWin;
        globalThis.localStorage = priorLS;
        console.log = priorLog;
    }
    return out;
}

const ALPHA_TEAM = { id: 'T001', classId: 'C01', createdBy: 'teacherA' };

test('a newer live session of another teacher with the same classId is not followed', () => {
    const out = run([session('alpha', 'teacherA', 'active', 20 * MIN), session('gamma', 'teacherB', 'active', 5 * MIN)], ALPHA_TEAM);
    assert.deepEqual(out, ['drop:alpha'], 'the device dropped into a stranger\'s lesson');
});

test('another teacher ending their same-id session does not lock this class out', () => {
    const out = run([session('alpha', 'teacherA', 'active', 20 * MIN), session('gamma', 'teacherB', 'ended', 5 * MIN)], ALPHA_TEAM);
    assert.deepEqual(out, ['drop:alpha']);
});

test('a legacy team with no real owner keeps the newest-wins rule', () => {
    const out = run([session('alpha', 'teacherA', 'active', 20 * MIN), session('gamma', 'teacherB', 'active', 5 * MIN)],
        { id: 'T001', classId: 'C01', createdBy: 'teacher' });
    assert.deepEqual(out, ['drop:gamma']);
});

test('a session without a teacherId stays a candidate, and the own newest still wins', () => {
    const out = run([session('old', 'teacherA', 'ended', 60 * MIN), session('legacy', undefined, 'active', 10 * MIN), session('alpha', 'teacherA', 'active', 5 * MIN)], ALPHA_TEAM);
    assert.deepEqual(out, ['drop:alpha']);
});
