/**
 * The sample sessions of the analytics page are never sent to the study's database.
 *
 * "Sample data" on analytics/teacher-dashboard.html writes made-up sessions and
 * events into the device's `la_sessions` list, where real sessions wait for
 * their upload. The next load of any page that starts firebase-service.js sent
 * them on: a session of "demo_p_0" under the teacher's account and, on every
 * load again, the made-up decisions and shares, which carry no session id and
 * so passed the exports' filter for sample sessions.
 *
 * Fails against the unmodified tree: 1 of 2 (the second holds the real session's
 * upload in place).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, method } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FS = readSource(resolve(here, '..', '..', 'ar-app/analytics/firebase-service.js'), 'utf8');

async function sync(ids) {
    const copy = (id) => JSON.stringify({
        session: { sessionId: id, startTime: '2026-12-25T07:20:06.557Z', endTime: null },
        events: [{ eventType: 'decision_made', teamId: 't', timestamp: '2026-12-25T07:24:06.557Z' }],
    });
    const m = new Map([['la_sessions', JSON.stringify(ids)], ...ids.map((id) => ['la_session_' + id, copy(id)])]);
    const store = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
    // eslint-disable-next-line no-new-func
    const Klass = new Function('localStorage', 'window', `return class { ${method(FS, 'syncLocalStorageToFirebase')} ${method(FS, '_readLocalSession')} ${method(FS, '_markSessionEvents')} };`)(store, {});
    const fs = new Klass();
    const sent = { sessions: [], events: 0 };
    Object.assign(fs, {
        db: {},
        _isWriteBlocked: () => false,
        _localSessionFinished: () => false,
        _pruneLocalSessions: () => {},
        saveSession: async (s) => { sent.sessions.push(s.sessionId); return true; },
        saveEventsBatch: async (e) => { sent.events += e.length; return true; },
    });
    await fs.syncLocalStorageToFirebase();
    return { sent, store };
}

test('a sample session and its events stay on the device', async () => {
    const { sent, store } = await sync(['demo_team_alpha_1798184406557', 'demo_team_beta_1798184406558_recorder']);
    assert.deepEqual(sent, { sessions: [], events: 0 });
    assert.ok(store.getItem('la_session_demo_team_alpha_1798184406557'), 'the page still shows it');
});

test('a real session beside them is sent as before', async () => {
    const { sent } = await sync(['demo_team_alpha_1798184406557', 'sess_1798183928931_f5guybiac']);
    assert.ok(sent.sessions.includes('sess_1798183928931_f5guybiac'));
    assert.ok(sent.events >= 1);
});
