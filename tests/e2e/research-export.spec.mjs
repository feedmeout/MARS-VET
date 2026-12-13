/**
 * Research-data export pipeline tests.
 *
 * The paper-grade exporters (learning_analytics, rashomon_sharing,
 * session_log) only back the studies if they are (a) actually loaded on the
 * teacher-facing pages and (b) able to build the correct tables from the
 * Firestore-sourced session data those pages hold. The regressions below guard
 * both: that `window.DataExport` is wired on the dashboard and hub, and that
 * the exported columns match the measures the papers specify (P1 §56
 * process battery incl. the Rashomon Stream-2 fields: sharing_order,
 * sharing_method, story_completeness).
 *
 * The exporters run entirely client-side over injected data, so the
 * assertions do not need Firebase Auth or any network round-trip.
 */

import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, its activated teacher signed in.
test.use({ fakeFirebase: true });

// A single AR_ASYMMETRIC session in the { session, events }[] shape the
// dashboard/hub feed to DataExport — including the persisted `rashomon_sharing`
// events that carry the full Stream-2 schema.
const INJECTED = [{
    session: {
        sessionId: 's1', participantId: 'P-AAA-001', teamId: 'T-1',
        condition: 'AR_ASYMMETRIC', sessionNumber: 2, startTime: '2026-05-01T10:00:00Z',
    },
    events: [
        { eventType: 'writing_submission', timestamp: '2026-05-01T10:05:00Z', data: { locationIndex: 0, wordCount: 42 } },
        { eventType: 'cases_info_sharing', timestamp: '2026-05-01T10:02:00Z', data: { locationIndex: 0, role: 'navigator', method: 'described_it' } },
        { eventType: 'hint_usage', timestamp: '2026-05-01T10:03:00Z', data: { locationIndex: 0, hintType: 'vocab' } },
        { eventType: 'rashomon_sharing', timestamp: '2026-05-01T10:02:30Z', data: {
            team_id: 'T-1', session_number: 2, location_index: 0, role_shared: 'navigator',
            sharing_timestamp: '2026-05-01T10:02:30Z', sharing_order: 1, sharing_method: 'described_it', story_completeness: 0.25 } },
        { eventType: 'rashomon_sharing', timestamp: '2026-05-01T10:04:30Z', data: {
            team_id: 'T-1', session_number: 2, location_index: 0, role_shared: 'critic',
            sharing_timestamp: '2026-05-01T10:04:30Z', sharing_order: 2, sharing_method: 'read_aloud', story_completeness: 0.5 } },
    ],
}];

// The export pipeline is loaded on the analytics teacher dashboard and on the
// hub. Both are auth-gated for real visitors (redirect to teacher-login.html);
// the analytics gate honors the same session-marker design as the student
// login gate, so the pure client-side pipeline tests enter the way a
// signed-in teacher's tab does: with the marker pre-set. The exporters run
// entirely over injected data — no Firestore reads are exercised here.
test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => {
        try { sessionStorage.setItem('marsvet-teacher-entered', '1'); } catch (e) {}
    });
});
test('DataExport pipeline is loaded on the teacher dashboard', async ({ page }) => {
    await page.goto('/analytics/teacher-dashboard.html');
    await expect.poll(
        () => page.evaluate(() => typeof window.DataExport),
        { timeout: 10_000 }
    ).toBe('object');

    const hasMethods = await page.evaluate(() => !!(
        window.DataExport &&
        typeof window.DataExport.exportLearningAnalytics === 'function' &&
        typeof window.DataExport.exportRashomonSharing === 'function' &&
        typeof window.DataExport.exportSessionLog === 'function' &&
        typeof window.DataExport.exportAllTables === 'function'
    ));
    expect(hasMethods).toBe(true);
});

test('Rashomon export carries the Stream-2 battery (order, modality, completeness)', async ({ page }) => {
    await page.goto('/analytics/teacher-dashboard.html');
    await expect.poll(() => page.evaluate(() => typeof window.DataExport)).toBe('object');

    const csv = await page.evaluate((injected) =>
        window.DataExport.exportRashomonSharing('csv', injected), INJECTED);

    const lines = csv.trim().split('\n');
    // Exact schema the papers reference for the sharing table, then the
    // appended scenario_kind (sequence or library extension).
    expect(lines[0]).toBe(
        'team_id,session_number,location_index,role_shared,sharing_timestamp,sharing_order,sharing_method,story_completeness,scenario_kind');
    expect(lines.length - 1).toBe(2); // two persisted shares
    // narrative-completeness + role-enactment order survive to the export
    expect(csv).toContain('0.25');
    expect(csv).toContain('0.5');
    expect(csv).toMatch(/,1,described_it,/);
    expect(csv).toMatch(/,2,read_aloud,/);
    // team_id must be pseudonymised, never the raw identifier
    expect(csv).not.toContain('T-1');
});

test('Learning-analytics export carries the P1 §56 core metrics', async ({ page }) => {
    await page.goto('/analytics/teacher-dashboard.html');
    await expect.poll(() => page.evaluate(() => typeof window.DataExport)).toBe('object');

    const csv = await page.evaluate((injected) =>
        window.DataExport.exportLearningAnalytics('csv', injected), INJECTED);

    const header = csv.split('\n')[0];
    for (const col of ['student_id', 'session_number', 'location_index', 'condition',
        'word_count', 'time_to_first_input', 'turn_balance', 'info_sharing_events',
        'consensus_reached', 'hints_used']) {
        expect(header).toContain(col);
    }
    const rows = csv.trim().split('\n').slice(1);
    expect(rows.length).toBe(1);
    expect(rows[0]).toContain('AR_ASYMMETRIC');
});

test('Non-AR condition produces no Rashomon sharing rows', async ({ page }) => {
    await page.goto('/analytics/teacher-dashboard.html');
    await expect.poll(() => page.evaluate(() => typeof window.DataExport)).toBe('object');

    const json = await page.evaluate(() => window.DataExport.exportRashomonSharing('json', [{
        session: { sessionId: 's2', condition: 'PAPER_SYMMETRIC' },
        events: [{ eventType: 'rashomon_sharing', timestamp: 't', data: { location_index: 0, role_shared: 'x', sharing_order: 1, story_completeness: 0.5 } }],
    }]));
    expect(JSON.parse(json)).toEqual([]);
});
