/**
 * Who may read the research archive and its stage layout, and that nobody
 * writes the archive.
 *
 * researchArchive/{study} holds the records of a finished study (the PX
 * teacher evaluation first), with participants, tasks, openResponses,
 * taskCoding, q1Coding and codebook beneath it. Only
 * scripts/import-research-archive.mjs writes it, through the Admin SDK, which
 * the rules do not bind. Its one reader is the designated admin, on the hub's
 * Admin tab (js/research-archive.js), which the owner asked for with their own
 * account only. The cases below pin that:
 *
 *   - the designated admin can read every archive document, at every depth,
 *     and list the studies and each study's subcollections;
 *   - a stranger, an anonymous student device, an activated teacher, an admin
 *     the owner promoted, the owner's address without the claim (verified or
 *     not), and a claim the client could fake (a string, or another name) can
 *     read and list none of it;
 *   - no client writes any of it, the designated admin included;
 *   - a collection-group query is refused for everyone: the archive's match
 *     covers paths under researchArchive only, so no rule serves one.
 *
 * Access is granted when ANY matching rule allows it, so a wildcard or a
 * broadened match added later would open the archive despite its own rule;
 * the cases are the alarm for that. The match itself is pinned by
 * tests/unit/research-archive-protection.test.mjs.
 *
 * researchStages/{stageId} is how that page lays the research out: one
 * document per stage, labels and notes only. Same reader, and the only
 * writer, with the one shape isValidResearchStage allows.
 *
 * Fixtures are synthetic (study TEST, codes TEST01 and TEST02), never study
 * data.
 *
 * Run via:  cd tests && npm run test:rules
 */
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, collectionGroup,
    serverTimestamp, Timestamp,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES = readFileSync(resolve(here, '..', '..', 'firestore.rules'), 'utf8');
// The designated admin holds the `admin` custom claim (isDesignatedAdmin);
// the address is any, and decides nothing.
const ADMIN_EMAIL = 'owner@example.org';

const STUDY = 'researchArchive/TEST';
const ROWS = {
    [STUDY]: { schemaVersion: 1, study: { id: 'TEST', participants: 2 } },
    [`${STUDY}/participants/TEST01`]: { pid: 'TEST01', order: 'GP', T1_time_s: 95 },
    [`${STUDY}/tasks/TEST01_T1`]: { pid: 'TEST01', task: 'T1', code: 'C0', observer_notes: 'synthetic' },
    [`${STUDY}/openResponses/TEST02`]: { pid: 'TEST02', Q1_concerns: 'synthetic', Q2_hardest: null },
    [`${STUDY}/taskCoding/TEST02_T4`]: { pid: 'TEST02', task: 'T4', help_type: null },
    [`${STUDY}/q1Coding/TEST02`]: { pid: 'TEST02', theme_coder_A: 'time' },
    [`${STUDY}/codebook/001`]: { row: 1, tab: 'all tabs', variable: 'pid' },
};
const PATHS = Object.keys(ROWS);
const SUBCOLLECTIONS = ['participants', 'tasks', 'openResponses', 'taskCoding', 'q1Coding', 'codebook'];

const ADMIN_UID = 'arch-owner';
const SAVED_STAGE = 'researchStages/stage-saved';

let env;
before(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-research-archive',
        firestore: { rules: RULES, host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (env) await env.cleanup(); });
beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'teachers/arch-teacher'), { activated: true });
        await setDoc(doc(db, 'teachers/arch-promoted'), { activated: true, isAdmin: true });
        await setDoc(doc(db, `teachers/${ADMIN_UID}`), { activated: true, isAdmin: true });
        await setDoc(doc(db, 'teachers/arch-unverified'), { activated: true });
        for (const p of PATHS) await setDoc(doc(db, p), ROWS[p]);
        await setDoc(doc(db, SAVED_STAGE), {
            kind: 'platform', label: 'Saved stage', note: '', order: 1, visible: true,
            updatedAt: Timestamp.fromDate(new Date('2026-10-24T12:00:00Z')), updatedBy: ADMIN_UID,
        });
    });
});

const owner = () => env.authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true, admin: true }).firestore();

// Everyone but the owner's account with the claim.
const OTHERS = {
    'an unauthenticated client': () => env.unauthenticatedContext().firestore(),
    'an anonymous student device': () => env.authenticatedContext('arch-student', {
        firebase: { sign_in_provider: 'anonymous' },
    }).firestore(),
    'an activated teacher': () => env.authenticatedContext('arch-teacher', {
        email: 'arch-teacher@example.org', email_verified: true,
    }).firestore(),
    'an admin the owner promoted': () => env.authenticatedContext('arch-promoted', {
        email: 'arch-promoted@example.org', email_verified: true,
    }).firestore(),
    "an unverified token with the owner's address": () => env.authenticatedContext('arch-unverified', {
        email: ADMIN_EMAIL, email_verified: false,
    }).firestore(),
    "a verified token with the owner's address but no claim": () => env.authenticatedContext('arch-unverified', {
        email: ADMIN_EMAIL, email_verified: true,
    }).firestore(),
    'a claim that is not the boolean true': () => env.authenticatedContext('arch-unverified', {
        email: ADMIN_EMAIL, email_verified: true, admin: 'true', isAdmin: true,
    }).firestore(),
};

const without = (data, ...keys) => Object.fromEntries(Object.entries(data).filter(([k]) => !keys.includes(k)));
/** A stage document as js/research-archive.js stageDocument writes it. */
const stage = (over = {}) => ({
    kind: 'platform', label: 'P3 pilot', note: 'On MARS-VET.', from: '2026-10-30', to: '2026-10-31',
    order: 2, visible: true, updatedAt: serverTimestamp(), updatedBy: ADMIN_UID, ...over,
});
const archiveStage = (over = {}) => ({
    kind: 'archive', label: '', note: '', order: 0, visible: true, hiddenTables: ['codebook'],
    updatedAt: serverTimestamp(), updatedBy: ADMIN_UID, ...over,
});

// ─── The archive ────────────────────────────────────────────────────────────

test('the designated admin can read every archive document', async () => {
    const db = owner();
    for (const p of PATHS) {
        const snap = await assertSucceeds(getDoc(doc(db, p)));
        if (!snap.exists()) throw new Error(`${p} did not come back`);
    }
});

test('the designated admin can list the studies and every subcollection of one', async () => {
    const db = owner();
    const studies = await assertSucceeds(getDocs(collection(db, 'researchArchive')));
    if (studies.size !== 1 || studies.docs[0].id !== 'TEST') throw new Error('the study list is wrong');
    for (const sub of SUBCOLLECTIONS) {
        const rows = await assertSucceeds(getDocs(collection(db, `${STUDY}/${sub}`)));
        if (rows.size !== 1) throw new Error(`${sub}: ${rows.size} documents`);
    }
});

test('a collection-group query over an archive subcollection is refused, the designated admin included', async () => {
    for (const client of [owner, ...Object.values(OTHERS)]) {
        const db = client();
        for (const sub of SUBCOLLECTIONS) await assertFails(getDocs(collectionGroup(db, sub)));
    }
});

for (const [who, client] of Object.entries(OTHERS)) {
    test(`${who} cannot read any archive document`, async () => {
        const db = client();
        for (const p of PATHS) await assertFails(getDoc(doc(db, p)));
    });

    test(`${who} cannot list the archive or a study's subcollections`, async () => {
        const db = client();
        await assertFails(getDocs(collection(db, 'researchArchive')));
        for (const sub of SUBCOLLECTIONS) await assertFails(getDocs(collection(db, `${STUDY}/${sub}`)));
    });
}

for (const [who, client] of Object.entries({ 'the designated admin': owner, ...OTHERS })) {
    test(`${who} cannot create, overwrite, update or delete archive documents`, async () => {
        const db = client();
        await assertFails(setDoc(doc(db, 'researchArchive/TEST2'), { schemaVersion: 1 }));
        await assertFails(setDoc(doc(db, `${STUDY}/participants/TEST03`), { pid: 'TEST03' }));
        for (const p of PATHS) {
            await assertFails(setDoc(doc(db, p), { tampered: true }));
            await assertFails(updateDoc(doc(db, p), { tampered: true }));
            await assertFails(deleteDoc(doc(db, p)));
        }
    });
}

// ─── The stage layout ───────────────────────────────────────────────────────

test('the designated admin can save, read, list, change and delete stages', async () => {
    const db = owner();
    await assertSucceeds(setDoc(doc(db, 'researchStages/TEST'), archiveStage()));
    await assertSucceeds(setDoc(doc(db, 'researchStages/stage-p3pilot'), stage()));
    // Without dates, and with an archive study renamed and hidden.
    await assertSucceeds(setDoc(doc(db, 'researchStages/stage-p3'), without(stage(), 'from', 'to')));
    await assertSucceeds(setDoc(doc(db, 'researchStages/TEST'), archiveStage({ label: 'Teacher evaluation', visible: false, hiddenTables: [] })));
    await assertSucceeds(updateDoc(doc(db, SAVED_STAGE), { order: 5, updatedAt: serverTimestamp(), updatedBy: ADMIN_UID }));
    await assertSucceeds(getDoc(doc(db, SAVED_STAGE)));
    const all = await assertSucceeds(getDocs(collection(db, 'researchStages')));
    if (all.size !== 4) throw new Error(`${all.size} stages`);
    await assertSucceeds(deleteDoc(doc(db, 'researchStages/stage-p3pilot')));
    await assertSucceeds(deleteDoc(doc(db, 'researchStages/TEST')));
});

test('a stage has the one shape the page writes', async () => {
    const db = owner();
    const PLATFORM = 'researchStages/stage-p3pilot';
    const ARCHIVE = 'researchStages/TEST';
    const refused = [
        ['an unknown key', PLATFORM, stage({ extra: 1 })],
        ['no note', PLATFORM, without(stage(), 'note')],
        ['no order', PLATFORM, without(stage(), 'order')],
        ['no updatedBy', PLATFORM, without(stage(), 'updatedBy')],
        ['an unknown kind', PLATFORM, stage({ kind: 'notes' })],
        ['a label of 121 characters', PLATFORM, stage({ label: 'x'.repeat(121) })],
        ['a label that is not text', PLATFORM, stage({ label: 7 })],
        ['a note of 2001 characters', PLATFORM, stage({ note: 'x'.repeat(2001) })],
        ['an order that is not whole', PLATFORM, stage({ order: 1.5 })],
        ['a negative order', PLATFORM, stage({ order: -1 })],
        ['an order of 1000', PLATFORM, stage({ order: 1000 })],
        ['visible that is not true or false', PLATFORM, stage({ visible: 'yes' })],
        ['a first day that is not YYYY-MM-DD', PLATFORM, stage({ from: '30/10/2026' })],
        ['a last day that is not text', PLATFORM, stage({ to: 20261031 })],
        ['an updatedAt that is not the write time', PLATFORM, stage({ updatedAt: Timestamp.fromDate(new Date('2026-10-24T12:00:00Z')) })],
        ['an updatedBy that is not the writer', PLATFORM, stage({ updatedBy: 'someone-else' })],
        ['a platform stage with no name', PLATFORM, stage({ label: '' })],
        // Each kind carries only its own fields.
        ['a platform stage with tables', PLATFORM, stage({ hiddenTables: [] })],
        ['an archive stage with a first day', ARCHIVE, archiveStage({ from: '2026-01-10' })],
        ['an archive stage with a last day', ARCHIVE, archiveStage({ to: '2026-01-13' })],
        ['a hiddenTables that is not a list', ARCHIVE, archiveStage({ hiddenTables: 'codebook' })],
        ['a hiddenTables of 51 names', ARCHIVE, archiveStage({ hiddenTables: Array.from({ length: 51 }, (_, k) => `t${k}`) })],
    ];
    for (const [why, path, data] of refused) {
        try { await assertFails(setDoc(doc(db, path), data)); }
        catch (e) { throw new Error(`${why}: ${e.message}`); }
    }
    await assertSucceeds(setDoc(doc(db, ARCHIVE), archiveStage({ hiddenTables: Array.from({ length: 50 }, (_, k) => `t${k}`) })));
    // The kind decides the id: a study id for the archive, stage-… for the rest.
    await assertFails(setDoc(doc(db, 'researchStages/stage-test'), archiveStage()));
    await assertFails(setDoc(doc(db, 'researchStages/TEST_1'), archiveStage()));
    await assertFails(setDoc(doc(db, 'researchStages/P3'), stage()));
    await assertFails(setDoc(doc(db, 'researchStages/stage-P3'), stage()));
    await assertFails(setDoc(doc(db, `researchStages/stage-${'a'.repeat(25)}`), stage()));
    await assertSucceeds(setDoc(doc(db, `researchStages/stage-${'a'.repeat(24)}`), stage()));
    // The research programme's studies run on the platform keep their fixed ids;
    // the teacher evaluation is an archive study, so its id takes no platform card.
    for (const id of ['formative-evaluation', 'classroom-evaluation-1', 'classroom-evaluation-2']) {
        await assertSucceeds(setDoc(doc(db, `researchStages/${id}`), stage({ label: id })));
        await assertSucceeds(setDoc(doc(db, `researchStages/${id}`), without(stage({ label: id }), 'from', 'to')));
        await assertFails(setDoc(doc(db, `researchStages/${id}`), archiveStage()));
    }
    await assertFails(setDoc(doc(db, 'researchStages/teacher-evaluation'), stage()));
    await assertFails(setDoc(doc(db, 'researchStages/classroom-evaluation-3'), stage()));
    await assertFails(setDoc(doc(db, 'researchStages/Formative-evaluation'), stage()));
    // An update is checked as the whole document it leaves behind.
    await assertFails(updateDoc(doc(db, SAVED_STAGE), { order: 'first', updatedAt: serverTimestamp(), updatedBy: ADMIN_UID }));
    await assertFails(updateDoc(doc(db, SAVED_STAGE), { order: 3 }));
});

for (const [who, client] of Object.entries(OTHERS)) {
    test(`${who} cannot read, list, save or delete stages`, async () => {
        const db = client();
        await assertFails(getDoc(doc(db, SAVED_STAGE)));
        await assertFails(getDocs(collection(db, 'researchStages')));
        await assertFails(setDoc(doc(db, 'researchStages/stage-p3pilot'), stage()));
        await assertFails(setDoc(doc(db, 'researchStages/TEST'), archiveStage()));
        await assertFails(updateDoc(doc(db, SAVED_STAGE), { order: 3, updatedAt: serverTimestamp() }));
        await assertFails(deleteDoc(doc(db, SAVED_STAGE)));
    });
}
