/**
 * The Research programme section of the hub's Admin tab, driven in the page.
 *
 * The section shows the studies of the research programme inside MARS-VET to
 * the owner's account only, the records collected outside the platform among
 * them, and lets the owner choose what it shows
 * (ar-app/js/research-archive.js). The specs open it the way the owner does,
 * on the fake-Firebase fixture with a synthetic study in its store (codes
 * TEST01 to TEST03, never study data), and check that:
 *
 *   - the study shows as a numbered card with its tables, and a table opens
 *     with its rows, the codebook's hints on its columns, and an integrity
 *     line that says "identical" because the hash proves it;
 *   - the programme's studies not yet run show as planned cards, under their
 *     names and never their paper codes, with "Dates to be set" until the
 *     owner sets their days in Arrange (the programme books none);
 *   - the CSV download is the original file, byte for byte;
 *   - a changed row is reported, not passed;
 *   - Arrange studies renames, notes, hides a table, adds a study run on the
 *     platform, reorders, hides a study, and the layout is saved in the shape
 *     the rules allow and survives a reload;
 *   - a card made for a programme study before the names becomes the study;
 *   - the teacher evaluation's accounts follow the owner's roster under
 *     Activated Teachers;
 *   - an admin the owner promoted sees the Admin tab but not the section,
 *     nor the teacher evaluation's accounts.
 *
 * The rules themselves are tests/firestore-rules/research-archive-access.test.mjs.
 */
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');
const lib = await import(pathToFileURL(resolve(here, '..', '..', 'scripts', 'research-archive-lib.mjs')).href);
// The owner's account in the fake. The hub knows no designated admin's
// address: it asks the rules (MARSVET_isDesignatedAdmin), which check the
// `admin` custom claim, and the fake answers from the user's designatedAdmin
// flag, which stands for that claim.
const OWNER_EMAIL = 'owner@example.org';
const UID = 'fake-teacher-uid';

// ─── A synthetic study, stored as the import stores it ──────────────────────

const sha = (text) => createHash('sha256').update(text).digest('hex');
const TABLES = {
    participants: {
        path: 'data/TEST_participants.csv', id: ['pid'], ints: ['ar_familiarity'],
        text: 'pid,session_date,order,teach_exp,ar_familiarity\nTEST01,2026-01-10,GP,1-3,3\nTEST02,2026-01-12,PG,,4\n',
    },
    tasks: {
        path: 'data/TEST_tasks.csv', id: ['pid', 'task'], ints: ['time_s', 'help_requests'],
        text: 'pid,task,code,time_s,help_requests,observer_notes\nTEST01,T1,C1,150,2,"looked ""here"", then\nthere"\nTEST01,T2,C0,60,0,ok\nTEST02,T1,NC,240,1,\n',
    },
    codebook: {
        path: 'data/TEST_codebook.csv', id: 'row', ints: [],
        text: 'tab,variable,label,values,notes\nall tabs,pid,Participant code,TEST01-TEST03,\nTasks,code,Task outcome,C0 = done; C1 = done with help; NC = not done,\nTasks,time_s,Time on task (s),0 to the cap,\nParticipants,ar_familiarity,AR familiarity,1 to 5,\n',
    },
};
function stored(spec) {
    const [header, ...records] = lib.parseCsv(spec.text);
    return records.map((r, k) => {
        const data = {};
        header.forEach((c, j) => { data[c] = r[j] === '' ? null : spec.ints.includes(c) ? Number(r[j]) : r[j]; });
        if (spec.id === 'row') data.row = k + 1;
        return { id: spec.id === 'row' ? String(k + 1).padStart(3, '0') : spec.id.map((c) => data[c]).join('_'), data };
    });
}
const DOCS = Object.fromEntries(Object.entries(TABLES).map(([t, spec]) => [t, stored(spec)]));
const STUDY_DOC = {
    schemaVersion: 1, manifestVersion: 1, prepared: '2026-01-20',
    study: {
        id: 'TEST', title: 'A synthetic evaluation', venue: 'Test venue', researcher: 'Test researcher',
        participants: 2, participant_codes: 'TEST01-TEST02',
        sessions: { first: '2026-01-10', last: '2026-01-12' },
    },
    format: 'UTF-8, LF, RFC 4180', corrections: [], knownFlags: ['TEST02 left teach_exp empty'], notIncluded: [], updates: [],
    files: Object.entries(TABLES).map(([table, spec]) => ({
        path: spec.path, table, subcollection: table, primaryKey: spec.id === 'row' ? ['tab', 'variable'] : spec.id,
        rows: DOCS[table].length, columns: lib.parseCsv(spec.text)[0], sha256: sha(spec.text),
    })),
    subcollections: Object.fromEntries(Object.keys(TABLES).map((t) => [t, { documents: DOCS[t].length, sha256: lib.collectionHash(DOCS[t]) }])),
    importedAt: '2026-01-21T09:00:00.000Z',
};

/** The fake store, flat: a collection path -> { id: data }. */
function seedStore({ designated = true, tamper = false, archive = true, selfFlag = false, stages = null } = {}) {
    const store = {
        teachers: { [UID]: { activated: true, isAdmin: true, name: 'Owner', email: designated ? OWNER_EMAIL : 'promoted@example.org' } },
    };
    // A field the teacher wrote on their own doc, which the rules let them do.
    if (selfFlag) store.teachers[UID].isDesignatedAdmin = true;
    if (archive) {
        store.researchArchive = { TEST: STUDY_DOC };
        for (const [t, docs] of Object.entries(DOCS)) {
            store[`researchArchive/TEST/${t}`] = Object.fromEntries(docs.map((d) => [d.id, d.data]));
        }
        if (tamper) store['researchArchive/TEST/tasks'].TEST01_T2.time_s = 61;
    }
    if (stages) store.researchStages = stages;
    return store;
}

async function openHub(context, page, options = {}) {
    const designated = options.designated !== false;
    // The fixture's signed-in user, as the owner (holding the claim, so the
    // rules would say isDesignatedAdmin()) or as an admin the owner promoted.
    const user = designated
        ? `email: '${OWNER_EMAIL}', emailVerified: true, designatedAdmin: true }`
        : "email: 'promoted@example.org', emailVerified: true }";
    const fake = FAKE_FIREBASE.replace("email: 'teacher@test.local' }", user);
    if (fake === FAKE_FIREBASE) throw new Error('the fake user line moved; update this spec');
    await context.route('**/firebase-config.js', (route) => route.fulfill({ contentType: 'application/javascript', body: fake }));
    await context.route('**/vendor/firebase/**', (route) => route.fulfill({
        contentType: 'application/javascript', body: '/* stubbed by research-archive.spec */',
    }));
    await context.addInitScript((seed) => {
        // Once per context: a reload keeps what the page saved.
        if (!sessionStorage.getItem('__ra_seeded')) {
            localStorage.setItem('__fakefs', JSON.stringify(seed));
            sessionStorage.setItem('__ra_seeded', '1');
        }
    }, seedStore(options));
    await page.goto('/hub.html', { waitUntil: 'load' });
    await expect(page.locator('#admin-tab-btn')).toBeVisible();
    if (options.before) await options.before(page);
    await page.evaluate(() => window.gotoTab('admin'));
}

/** Holds every batch commit until the test calls window.__raRelease(). */
const holdCommits = (page) => page.evaluate(() => {
    const db = firebase.firestore();
    const batch = db.batch.bind(db);
    db.batch = () => {
        const b = batch();
        const commit = b.commit.bind(b);
        b.commit = () => new Promise((resolve, reject) => { window.__raRelease = () => commit().then(resolve, reject); });
        return b;
    };
});

const readStore = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('__fakefs') || '{}'));

test('the owner sees the study as a card, opens a table, and downloads the original file', async ({ context, page }) => {
    await openHub(context, page);
    const card = page.locator('#ra-card');
    await expect(card).toBeVisible();
    const stage = card.locator('.ra-stage[data-stage="TEST"]');
    await expect(stage.locator('.ra-stage-num')).toHaveText('Study 1');
    await expect(stage.locator('.ra-stage-title')).toHaveText('A synthetic evaluation');
    await expect(stage.locator('.ra-badge')).toHaveText('Completed');
    await expect(stage.locator('.ra-meta')).toHaveText(['Test venue', '2 participants · data collected 10–12 Jan 2026']);
    // No study code, participant codes or import date for an examiner to wade through.
    await expect(stage.locator('.ra-stage-head, .ra-meta')).not.toContainText(['TEST01']);
    await expect(stage.locator('.ra-table-btn')).toHaveText(['Participants2', 'Tasks3', 'Codebook4']);

    // Under Activated Teachers, after the owner's own row, the teacher evaluation's accounts.
    await expect(page.locator('#teachers-list')).toContainText(OWNER_EMAIL);
    const accounts = page.locator('#teachers-list #study-accounts .study-account');
    await expect(accounts).toHaveCount(18);
    await expect(accounts.first()).toContainText('Teacher 01');
    await expect(accounts.last()).toContainText('Teacher 18');
    await expect(page.locator('#study-accounts')).not.toContainText(/PX|@/);
    await expect(page.locator('#study-accounts button')).toHaveCount(0);

    // The programme's studies not yet run follow as planned cards, by name and never by paper code.
    await expect(card.locator('.ra-stage-title')).toHaveText(['A synthetic evaluation', 'Formative evaluation (experts and learners)', 'Classroom evaluation 1', 'Classroom evaluation 2']);
    const planned = card.locator('.ra-stage[data-stage="formative-evaluation"]');
    await expect(planned.locator('.ra-stage-num')).toHaveText('Study 2');
    await expect(planned.locator('.ra-badge')).toHaveText('Planned');
    await expect(planned.locator('.ra-meta')).toHaveText('Dates to be set');
    await expect(planned.locator('.ra-actions')).toHaveCount(0);
    await expect(card.locator('#ra-body')).not.toContainText(/Paper|\bP[345X]\b/);

    await stage.locator('.ra-table-btn[data-sub="tasks"]').click();
    const view = stage.locator('.ra-table-view');
    await expect(view.locator('.ra-check')).toHaveText('✓ Verified: the 3 rows match the original data file.');
    await expect(view.locator('.ra-table-head')).not.toContainText('data/');
    await expect(view.locator('th')).toHaveText(['pid', 'task', 'code', 'time_s', 'help_requests', 'observer_notes']);
    await expect(view.locator('th', { hasText: 'code' }).first()).toHaveAttribute('title', 'Task outcome — C0 = done; C1 = done with help; NC = not done');
    await expect(view.locator('tbody tr')).toHaveCount(3);
    await expect(view.locator('tbody tr').first().locator('td').last()).toHaveText('looked "here", then\nthere');
    // An empty cell is empty, and nothing else on the page says "null".
    await expect(view.locator('tbody tr').nth(2).locator('td').last()).toHaveText('');
    await expect(view).not.toContainText('null');

    const [download] = await Promise.all([page.waitForEvent('download'), view.locator('#ra-download').click()]);
    expect(download.suggestedFilename()).toBe('TEST_tasks.csv');
    expect(readFileSync(await download.path(), 'utf8')).toBe(TABLES.tasks.text);

    // About the study: the design and who ran it, not the import's provenance.
    await stage.locator('.ra-details summary').click();
    await expect(stage.locator('.ra-details dt')).toHaveText(['Researcher']);
    await expect(stage.locator('.ra-details')).toContainText('Test researcher');
    for (const noise of ['TEST02 left teach_exp empty', 'SHA-256', 'data/TEST_tasks.csv', 'UTF-8']) {
        await expect(stage.locator('.ra-details')).not.toContainText(noise);
    }
    // Nothing on the page wrote to the archive.
    const after = await readStore(page);
    expect(after['researchArchive/TEST/tasks']).toEqual(seedStore()['researchArchive/TEST/tasks']);
    expect(after.researchStages).toBeUndefined();
});

test('a changed row is reported, not passed', async ({ context, page }) => {
    await openHub(context, page, { tamper: true });
    const stage = page.locator('.ra-stage[data-stage="TEST"]');
    await stage.locator('.ra-table-btn[data-sub="tasks"]').click();
    await expect(stage.locator('.ra-check')).toHaveText('⚠ The rows have changed since the import: check the data before using them.');
    await stage.locator('.ra-table-btn[data-sub="participants"]').click();
    await expect(stage.locator('.ra-check')).toHaveText('✓ Verified: the 2 rows match the original data file.');
});

test('Arrange studies lays the programme out, saves it in the rules\' shape, and keeps it', async ({ context, page }) => {
    await openHub(context, page);
    const card = page.locator('#ra-card');
    await card.locator('#ra-arrange').click();

    const study = card.locator('.ra-arrange-row[data-stage="TEST"]');
    await study.locator('.ra-label').fill('Teacher evaluation (synthetic)');
    await study.locator('.ra-note-input').fill('Ran on a separate deployment.');
    await study.locator('.ra-table-choice input[data-sub="codebook"]').uncheck();

    // A programme study keeps its name, shows its paper code in Arrange only, and stays in the list.
    const formative = card.locator('.ra-arrange-row[data-stage="formative-evaluation"]');
    await expect(formative.locator('.ra-programme-name')).toHaveText('Formative evaluation (experts and learners) Paper P3');
    await expect(formative.locator('.ra-label, .ra-remove')).toHaveCount(0);

    // A study the owner adds, named, dated, and moved first.
    await card.locator('#ra-add').click();
    const added = card.locator('.ra-arrange-row').last();
    await expect(added.locator('.ra-label')).toBeFocused();
    const platformId = await added.getAttribute('data-stage');
    expect(platformId).toMatch(/^stage-[a-z0-9]{1,24}$/);
    const platform = card.locator(`.ra-arrange-row[data-stage="${platformId}"]`);
    // Unnamed, it cannot be saved.
    await card.locator('#ra-save').click();
    await expect(card.locator('#ra-status')).toHaveText('Give every study you add a name.');
    await platform.locator('.ra-label').fill('Teacher workshop');
    // Days far ahead, so the study reads as planned whenever the spec runs.
    await platform.locator('.ra-from').fill('2099-10-30');
    await platform.locator('.ra-to').fill('2099-10-31');
    for (let k = 0; k < 4; k++) await platform.locator('.ra-move[data-move="up"]').click();
    await expect(card.locator('.ra-arrange-row').first()).toHaveAttribute('data-stage', platformId);
    await card.locator('#ra-save').click();

    await expect(card.locator('#ra-status')).toHaveText('Layout saved.');
    const stages = card.locator('.ra-stage');
    await expect(stages.locator('.ra-stage-title')).toHaveText(['Teacher workshop', 'Teacher evaluation (synthetic)', 'Formative evaluation (experts and learners)', 'Classroom evaluation 1', 'Classroom evaluation 2']);
    await expect(stages.nth(0).locator('.ra-badge')).toHaveText('Planned');
    await expect(stages.nth(0)).toContainText('30–31 Oct 2099');
    await expect(stages.nth(1).locator('.ra-stage-num')).toHaveText('Study 2');
    await expect(stages.nth(1)).toContainText('A synthetic evaluation · Test venue');
    await expect(stages.nth(1).locator('.ra-note')).toHaveText('Ran on a separate deployment.');
    await expect(stages.nth(1).locator('.ra-table-btn')).toHaveText(['Participants2', 'Tasks3']);

    // Saved in the one shape isValidResearchStage allows, the programme's
    // studies under their fixed ids and names.
    let saved = (await readStore(page)).researchStages;
    expect(Object.keys(saved).sort()).toEqual(['TEST', 'classroom-evaluation-1', 'classroom-evaluation-2', 'formative-evaluation', platformId].sort());
    expect(saved.TEST).toMatchObject({ kind: 'archive', label: 'Teacher evaluation (synthetic)', note: 'Ran on a separate deployment.', order: 1, visible: true, hiddenTables: ['codebook'], updatedBy: UID });
    expect(Object.keys(saved.TEST).sort()).toEqual(['hiddenTables', 'kind', 'label', 'note', 'order', 'updatedAt', 'updatedBy', 'visible']);
    expect(saved[platformId]).toMatchObject({ kind: 'platform', label: 'Teacher workshop', note: '', from: '2099-10-30', to: '2099-10-31', order: 0, visible: true, updatedBy: UID });
    expect(Object.keys(saved[platformId]).sort()).toEqual(['from', 'kind', 'label', 'note', 'order', 'to', 'updatedAt', 'updatedBy', 'visible']);
    expect(saved['formative-evaluation']).toMatchObject({ kind: 'platform', label: 'Formative evaluation (experts and learners)', note: '', order: 2, visible: true, updatedBy: UID });
    expect(Object.keys(saved['formative-evaluation']).sort()).toEqual(['kind', 'label', 'note', 'order', 'updatedAt', 'updatedBy', 'visible']);

    // Hide a study: it leaves the page, and the page says so.
    await card.locator('#ra-arrange').click();
    await platform.locator('.ra-visible').uncheck();
    await card.locator('#ra-save').click();
    await expect(card.locator('#ra-status')).toHaveText('Layout saved.');
    await expect(stages).toHaveCount(4);
    await expect(stages.first().locator('.ra-stage-num')).toHaveText('Study 1');
    await expect(card.locator('.ra-hidden-note')).toHaveText('1 study is hidden. Arrange studies shows it again.');
    saved = (await readStore(page)).researchStages;
    expect(saved[platformId].visible).toBe(false);

    // The layout is the store's, not the page's.
    await page.reload({ waitUntil: 'load' });
    await page.evaluate(() => window.gotoTab('admin'));
    await expect(card.locator('.ra-stage-title')).toHaveText(['Teacher evaluation (synthetic)', 'Formative evaluation (experts and learners)', 'Classroom evaluation 1', 'Classroom evaluation 2']);
    await expect(card.locator('.ra-hidden-note')).toBeVisible();

    // Removing a study takes only the layout entry.
    await card.locator('#ra-arrange').click();
    await platform.locator('.ra-remove').click();
    await expect(page.locator('.mv-dialog')).toContainText('no research data is deleted');
    await page.locator('.mv-dialog [data-act="ok"]').click();
    await expect(platform).toHaveCount(0);
    await card.locator('#ra-save').click();
    await expect(card.locator('#ra-status')).toHaveText('Layout saved.');
    await expect(card.locator('.ra-hidden-note')).toHaveCount(0);
    saved = (await readStore(page)).researchStages;
    expect(Object.keys(saved).sort()).toEqual(['TEST', 'classroom-evaluation-1', 'classroom-evaluation-2', 'formative-evaluation']);
    expect((await readStore(page))['researchArchive/TEST/tasks']).toEqual(seedStore()['researchArchive/TEST/tasks']);
});

test('a card made for a programme study before the names becomes the study, filed under its id on the next save', async ({ context, page }) => {
    await openHub(context, page, {
        stages: {
            TEST: { kind: 'archive', label: '', note: '', order: 0, visible: true, hiddenTables: [], updatedBy: UID },
            'stage-mgx2k1a': { kind: 'platform', label: 'P3 pilot', note: 'Two lyceum classes.', from: '2099-10-30', to: '2099-10-31', order: 1, visible: true, updatedBy: UID },
        },
    });
    const card = page.locator('#ra-card');
    await expect(card.locator('.ra-stage-title')).toHaveText(['A synthetic evaluation', 'Formative evaluation (experts and learners)', 'Classroom evaluation 1', 'Classroom evaluation 2']);
    const formative = card.locator('.ra-stage[data-stage="formative-evaluation"]');
    await expect(formative.locator('.ra-note')).toHaveText('Two lyceum classes.');
    await expect(formative).toContainText('30–31 Oct 2099');
    await card.locator('#ra-arrange').click();
    await card.locator('#ra-save').click();
    await expect(card.locator('#ra-status')).toHaveText('Layout saved.');
    const saved = (await readStore(page)).researchStages;
    expect(saved['stage-mgx2k1a']).toBeUndefined();
    expect(saved['formative-evaluation']).toMatchObject({ kind: 'platform', label: 'Formative evaluation (experts and learners)', note: 'Two lyceum classes.', from: '2099-10-30', to: '2099-10-31', order: 1, visible: true, updatedBy: UID });
});

test('with nothing imported, the programme\'s studies show as planned', async ({ context, page }) => {
    await openHub(context, page, { archive: false });
    const card = page.locator('#ra-card');
    await expect(card.locator('.ra-stage-title')).toHaveText(['Formative evaluation (experts and learners)', 'Classroom evaluation 1', 'Classroom evaluation 2']);
    await expect(card.locator('.ra-badge')).toHaveText(['Planned', 'Planned', 'Planned']);
    await expect(card.locator('.ra-meta')).toHaveText(['Dates to be set', 'Dates to be set', 'Dates to be set']);
    await expect(card.locator('.ra-actions, .ra-where')).toHaveCount(0);
});

test('an admin the owner promoted sees the Admin tab, but not the research programme, and reads none of it', async ({ context, page }) => {
    // Their own doc even claims the flag: a field they may write themselves.
    await openHub(context, page, {
        designated: false, selfFlag: true,
        before: (p) => p.evaluate(() => {
            const db = firebase.firestore();
            const collection = db.collection.bind(db);
            window.__raReads = [];
            db.collection = (path) => { window.__raReads.push(String(path)); return collection(path); };
            // The card starts hidden in the markup; only the module hiding it
            // again proves the gate.
            document.getElementById('ra-card').hidden = false;
        }),
    });
    await expect(page.locator('#admin')).toBeVisible();
    expect(await page.evaluate(() => typeof window.MARSVET_ResearchArchive)).toBe('object');
    await expect(page.locator('#ra-card')).toBeHidden();
    await expect(page.locator('#ra-card .ra-stage')).toHaveCount(0);
    expect(await page.evaluate(() => window.currentTeacher.isDesignatedAdmin)).toBe(false);
    await expect(page.locator('#teachers-list')).toContainText('promoted@example.org');
    await expect(page.locator('#study-accounts')).toHaveCount(0);
    const reads = await page.evaluate(() => window.__raReads);
    expect(reads.filter((path) => /^research(Archive|Stages)/.test(path))).toEqual([]);
});

test('every read goes to the server, and an unreachable archive says so instead of showing an empty programme', async ({ context, page }) => {
    await openHub(context, page, {
        before: (p) => p.evaluate(() => {
            const db = firebase.firestore();
            const collection = db.collection.bind(db);
            window.__raOffline = true;
            window.__raGets = [];
            db.collection = (path) => {
                const ref = collection(path);
                if (!/^researchArchive|^researchStages/.test(String(path))) return ref;
                const get = ref.get.bind(ref);
                ref.get = (options) => {
                    window.__raGets.push(options && options.source);
                    return window.__raOffline ? Promise.reject(Object.assign(new Error('Failed to get documents from server.'), { code: 'unavailable' })) : get(options);
                };
                return ref;
            };
        }),
    });
    const card = page.locator('#ra-card');
    await expect(card.locator('.ra-status.error')).toHaveText('The research programme could not be loaded. Check your connection, then choose Refresh.');
    await expect(card.locator('.ra-stage')).toHaveCount(0);
    await page.evaluate(() => { window.__raOffline = false; });
    await card.locator('#ra-refresh').click();
    await expect(card.locator('.ra-stage[data-stage="TEST"]')).toBeVisible();
    const gets = await page.evaluate(() => window.__raGets);
    expect(gets.length).toBeGreaterThanOrEqual(4);
    expect(gets.every((source) => source === 'server')).toBe(true);
});

test('while a save is on its way the list is locked, and the page shows what was sent', async ({ context, page }) => {
    await openHub(context, page);
    const card = page.locator('#ra-card');
    await card.locator('#ra-arrange').click();
    const row = card.locator('.ra-arrange-row[data-stage="TEST"]');
    await row.locator('.ra-label').fill('Sent name');
    await holdCommits(page);
    await card.locator('#ra-save').click();
    await expect(card.locator('#ra-save')).toBeDisabled();
    await expect(card.locator('#ra-save')).toContainText('Saving…');
    for (const control of [row.locator('.ra-label'), row.locator('.ra-note-input'), row.locator('.ra-visible'),
        row.locator('.ra-move').first(), row.locator('.ra-table-choice input').first(), card.locator('#ra-add'), card.locator('#ra-cancel')]) {
        await expect(control).toBeDisabled();
    }
    await page.evaluate(() => window.__raRelease());
    await expect(card.locator('#ra-status')).toHaveText('Layout saved.');
    await expect(card.locator('.ra-stage[data-stage="TEST"] .ra-stage-title')).toHaveText('Sent name');
    expect((await readStore(page)).researchStages.TEST.label).toBe('Sent name');
});

test('a save the connection holds up says so, shows what was sent, and confirms when it lands', async ({ context, page }) => {
    await openHub(context, page);
    const card = page.locator('#ra-card');
    await card.locator('#ra-arrange').click();
    await card.locator('.ra-arrange-row[data-stage="TEST"] .ra-label').fill('Queued name');
    await holdCommits(page);
    await page.clock.install();
    await card.locator('#ra-save').click();
    await expect(card.locator('#ra-save')).toContainText('Saving…');
    await page.clock.runFor(10_500);
    await expect(card.locator('#ra-status')).toHaveText('Not saved yet — the connection is not responding. Keep the tab open and the layout will finish saving once you are back online.');
    await expect(card.locator('.ra-stage[data-stage="TEST"] .ra-stage-title')).toHaveText('Queued name');
    expect((await readStore(page)).researchStages).toBeUndefined();
    await page.evaluate(() => window.__raRelease());
    await expect(card.locator('#ra-status')).toHaveText('Layout saved.');
    expect((await readStore(page)).researchStages.TEST.label).toBe('Queued name');
});

test('a table hidden in Arrange closes', async ({ context, page }) => {
    await openHub(context, page);
    const stage = page.locator('.ra-stage[data-stage="TEST"]');
    await stage.locator('.ra-table-btn[data-sub="tasks"]').click();
    await expect(stage.locator('.ra-table-view')).toBeVisible();
    await page.locator('#ra-arrange').click();
    await page.locator('.ra-arrange-row[data-stage="TEST"] .ra-table-choice input[data-sub="tasks"]').uncheck();
    await page.locator('#ra-save').click();
    await expect(page.locator('#ra-status')).toHaveText('Layout saved.');
    await expect(stage.locator('.ra-table-btn')).toHaveText(['Participants2', 'Codebook4']);
    await expect(stage.locator('.ra-table-view')).toHaveCount(0);
});
