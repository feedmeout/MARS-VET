/**
 * The research archive survives every reset of the platform.
 *
 * researchArchive/{study} keeps the records of a finished study, written once
 * by scripts/import-research-archive.mjs from a folder that lives outside the
 * repository (docs/RESEARCH_ARCHIVE.md); researchStages/{stage} keeps how the
 * hub's Admin tab lays the research out, and goes wherever the records go.
 * Before they existed, every way of clearing Firestore would have taken them
 * along:
 *
 *   - wipe-firebase.mjs --firestore / --all deletes whatever
 *     listCollections() returns, so a new root collection is deleted by
 *     default, and --collections deletes any name it is given;
 *   - wipe-firestore.mjs --only=<name> deletes any name it is given, and a
 *     collection named in firestore.rules must be listed as wiped or kept.
 *
 * db.collection() ignores empty path segments and accepts subcollection
 * paths, so "researchArchive/", "/researchArchive" and
 * "researchArchive/PX/tasks" all reach it; the checks below match on the
 * path's first segment. wipe-firestore never deletes the archive (its
 * deleteCollection would leave every row behind, under the study documents'
 * subcollections). wipe-firebase keeps it unless --include-archive is
 * passed, and then deletes it recursively. The rules close it explicitly, and
 * the erasure cascade (which removes one student's records) never names it:
 * PX teachers are not platform users.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, mkdtempSync, symlinkSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const ARCHIVE = 'researchArchive';
const STAGES = 'researchStages';
// Every spelling db.collection() resolves into the archive.
const ARCHIVE_PATHS = [ARCHIVE, `${ARCHIVE}/`, `/${ARCHIVE}`, `${ARCHIVE}//`, `${ARCHIVE}/PX/tasks`, `/${ARCHIVE}/PX/participants/`,
    STAGES, `${STAGES}/`, `/${STAGES}`];
const rootOf = (path) => path.split('/').find((segment) => segment !== '');

const WIPE_SRC = read('scripts/wipe-firestore.mjs');
const listOf = (name) => {
    const m = WIPE_SRC.match(new RegExp('const ' + name + ' = \\[([\\s\\S]*?)\\];'));
    assert.ok(m, name + ' must still exist');
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
};

const wipeFirestore = await import(pathToFileURL(resolve(repo, 'scripts/wipe-firestore.mjs')).href);
const wipeFirebase = await import(pathToFileURL(resolve(repo, 'scripts/wipe-firebase.mjs')).href);

/** Runs fn with process.exit stubbed; returns the exit code it asked for (or null) and what it printed. */
function exitOf(fn) {
    const realExit = process.exit;
    const realError = console.error;
    let code = null;
    const printed = [];
    process.exit = (c) => { code = c; throw new Error('exit'); };
    console.error = (...a) => { printed.push(a.join(' ')); };
    try { fn(); } catch (e) { if (e.message !== 'exit') throw e; }
    finally { process.exit = realExit; console.error = realError; }
    return { code, printed: printed.join('\n') };
}
const exitCodeOf = (fn) => exitOf(fn).code;

test('firestore.rules gives the archive and its layout to the designated admin alone, and no wildcard reaches them', () => {
    const rules = read('firestore.rules');
    assert.match(rules,
        /\n {4}match \/researchArchive\/\{document=\*\*\} \{\n {6}allow read: if isDesignatedAdmin\(\);\n {6}allow write: if false;\n {4}\}\n/,
        'the archive needs its own match: read by the designated admin, written by no client, and nothing else');
    assert.match(rules,
        /\n {4}match \/researchStages\/\{stageId\} \{\n {6}allow read, delete: if isDesignatedAdmin\(\);\n {6}allow create, update: if isDesignatedAdmin\(\) &&\n {8}isValidResearchStage\(stageId, request\.resource\.data\);\n {4}\}\n/,
        'the layout needs its own match: the designated admin alone, every write in the one shape');
    // Rules are OR'ed, so a root wildcard or another recursive match could
    // open it whatever its own rule says.
    assert.doesNotMatch(rules, /match \/\{/, 'a root-level wildcard match would cover the archive');
    const recursive = [...rules.matchAll(/match (\/[^\s]*=\*\*\})/g)].map((m) => m[1]);
    assert.deepEqual(recursive, ['/researchArchive/{document=**}'],
        'a recursive match elsewhere could serve a collection-group read of an archive subcollection');
});

test('both wipe scripts treat the same two collections as the archive', () => {
    assert.deepEqual(wipeFirestore.ARCHIVE_COLLECTIONS, [ARCHIVE, STAGES]);
    assert.deepEqual(wipeFirebase.ARCHIVE_COLLECTIONS, [ARCHIVE, STAGES]);
});

test('wipe-firestore keeps the archive in the default wipe and the demo preset', () => {
    for (const name of [ARCHIVE, STAGES]) {
        assert.ok(!listOf('WIPE_COLLECTIONS').includes(name), `${name} never in the default wipe set`);
        assert.ok(listOf('PRESERVED_BY_DEFAULT').includes(name), `${name} declared kept, with a reason`);
        assert.ok(!listOf('DEMO_RESET_COLLECTIONS').includes(name), `${name} never in the demo preset`);
        assert.ok(listOf('DEMO_PRESERVED').includes(name), `${name} listed as kept when the demo preset runs`);

        const full = wipeFirestore.selectCollections({});
        assert.ok(!full.collections.includes(name));
        assert.ok(full.preserved.includes(name));
        const demo = wipeFirestore.selectCollections({ preset: 'demo' });
        assert.ok(!demo.collections.includes(name));
        assert.ok(demo.preserved.includes(name));
    }
});

test('wipe-firestore --only= refuses the archive and every path into it', () => {
    for (const path of ARCHIVE_PATHS) {
        const { code, printed } = exitOf(() => wipeFirestore.selectCollections({ only: path }));
        assert.equal(code, 2, `--only=${path} reached the archive`);
        assert.ok(printed.includes(`wipe-firebase.mjs --collections ${rootOf(path)} --include-archive`), printed);
    }
    // Other single collections, and look-alike names, are unaffected.
    assert.deepEqual(wipeFirestore.selectCollections({ only: 'events' }).collections, ['events']);
    assert.deepEqual(wipeFirestore.selectCollections({ only: 'researchArchives' }).collections, ['researchArchives']);
    assert.deepEqual(wipeFirestore.selectCollections({ only: 'researchStage' }).collections, ['researchStage']);
});

test('wipe-firestore never deletes the archive, so --include-archive is refused', () => {
    // Its deleteCollection clears top-level documents only: the archive's rows,
    // in subcollections of each study document, would all have survived.
    const { code, printed } = exitOf(() => wipeFirestore.parseArgs(['node', 'wipe', '--include-archive']));
    assert.equal(code, 2);
    assert.match(printed, /never deletes the research archive/);
    assert.ok(printed.includes(`--collections ${ARCHIVE},${STAGES} --include-archive`), printed);
    assert.equal(exitCodeOf(() => wipeFirestore.parseArgs(['node', 'wipe', '--confirm=wipe-it', '--include-archive'])), 2);
    for (const args of [{}, { includeSecure: true }, { preset: 'demo' }]) {
        assert.ok(!wipeFirestore.selectCollections(args).collections.includes(ARCHIVE));
        assert.ok(!wipeFirestore.selectCollections(args).collections.includes(STAGES));
    }
});

test('wipe-firebase --firestore and --all keep the archive unless --include-archive is passed', () => {
    const roots = ['teams', ARCHIVE, 'events', STAGES];
    assert.deepEqual(wipeFirebase.firestoreTargets(roots, {}), { targets: ['teams', 'events'], kept: [ARCHIVE, STAGES] });
    assert.deepEqual(wipeFirebase.firestoreTargets(roots, { includeArchive: true }),
        { targets: roots, kept: [] });
    const all = wipeFirebase.parseArgs(['--all']);
    assert.equal(all.doFirestore, true);
    assert.equal(all.includeArchive, false);
    assert.equal(wipeFirebase.parseArgs(['--firestore', '--include-archive']).includeArchive, true);
    // The live path takes its targets from firestoreTargets(), after listCollections().
    const src = read('scripts/wipe-firebase.mjs');
    const listing = src.indexOf('await db.listCollections()');
    const selecting = src.indexOf('firestoreTargets(rootIds, { only: ONLY, includeArchive: opts.includeArchive })');
    assert.ok(listing > 0 && selecting > listing, 'wipeFirestore must filter the listed collections');
});

test('wipe-firebase --collections refuses the archive and every path into it without --include-archive', () => {
    for (const path of ARCHIVE_PATHS) {
        assert.throws(() => wipeFirebase.firestoreTargets([], { only: ['teams', path] }), /research archive/,
            `--collections ${path} reached the archive`);
        assert.deepEqual(wipeFirebase.firestoreTargets([], { only: [path], includeArchive: true }).targets, [path]);
    }
    assert.deepEqual(wipeFirebase.firestoreTargets([], { only: ['teams'] }).targets, ['teams']);
    assert.deepEqual(wipeFirebase.firestoreTargets([], { only: ['researchArchives'] }).targets, ['researchArchives']);
    assert.deepEqual(wipeFirebase.firestoreTargets([], { only: ['researchStage'] }).targets, ['researchStage']);
    // From the command line, the refusal comes before a key is even asked for.
    const run = spawnSync(process.execPath, [resolve(repo, 'scripts/wipe-firebase.mjs'), '--collections', ARCHIVE], {
        encoding: 'utf8', env: { ...process.env, GOOGLE_APPLICATION_CREDENTIALS: '' },
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /research archive, which a wipe keeps/);
});

test('wipe-firebase builds every reference before it deletes anything', () => {
    // An invalid entry in --collections (a document path such as teams/T1)
    // throws in db.collection(). Building each reference inside the delete
    // loop let the entries before it go first.
    const src = read('scripts/wipe-firebase.mjs');
    assert.match(src, /const refs = targets\.map\(\(id\) => db\.collection\(id\)\);\n\s*for \(const col of refs\) \{/);
    assert.ok(!/db\.collection\(id\)[^;]*;[\s\S]*recursiveDelete/.test(src.slice(src.indexOf('for (const col of refs)'))),
        'no reference is built inside the loop');
});

test('importing wipe-firebase runs nothing, and running it through a symlink still runs it', () => {
    // It used to parse argv and exit at import time, so no test could load it.
    assert.equal(typeof wipeFirebase.parseArgs, 'function');
    assert.equal(typeof wipeFirebase.firestoreTargets, 'function');
    // The entry-point check compares real paths: through a symlinked folder,
    // a URL comparison saw two different files and the script did nothing.
    const dir = mkdtempSync(join(tmpdir(), 'wipe-link-'));
    try {
        // A junction on Windows, which needs neither admin rights nor Developer Mode.
        symlinkSync(resolve(repo, 'scripts'), join(dir, 'scripts'), process.platform === 'win32' ? 'junction' : 'dir');
        const run = spawnSync(process.execPath, [join(dir, 'scripts', 'wipe-firebase.mjs')], { encoding: 'utf8' });
        assert.equal(run.status, 1);
        assert.match(run.stderr, /Nothing to do/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the erasure cascade never reaches the archive', () => {
    for (const rel of ['scripts/process-deletion-requests.mjs', '.github/workflows/erasure-processor.yml']) {
        assert.ok(!read(rel).includes(ARCHIVE), `${rel} must not name the research archive`);
        assert.ok(!read(rel).includes(STAGES), `${rel} must not name the research stages`);
    }
});
