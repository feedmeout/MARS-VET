/**
 * Custom-scenes.js advertised a subject+week lookup it never performs.
 *
 * The module header listed, as the second step of the student-side lookup
 * contract, resolution "by subjectWeekKey '<subjectId>::w<week>' for scenes
 * authored against a subject+week rather than a concrete scenario", and the
 * file exported CustomScenes.getForSubjectWeek to do it. Nothing in the repo
 * called it — not app.js, hub.html, scene-viewer.html, the dashboards, the
 * tests or the scripts. hub.html's sbBuildSceneDoc only WRITES the field, and
 * docs/DATA_MODEL.md called it a "lookup key".
 *
 * That was worse than a stale comment. The function was a bare
 * `.where('subjectWeekKey', '==', …).limit(1)` with no ownerUid filter, in a
 * file whose every other read is owner-keyed for the reason the scene-ownership fix spells out —
 * scenarioId/locationId are shipped constants shared by every teacher. Had a
 * reader followed the header and wired it in, it would have served whichever
 * teacher's scene Firestore returned first.
 *
 * FIXED by removing the function and its export, correcting the header to say
 * what is true (the Scene Builder stamps the key; resolution is by doc id
 * only), and correcting DATA_MODEL.md. The `subjectWeekKey` FIELD is still
 * written — docs in Firestore keep their shape, and the hub's own pins on
 * sbBuildSceneDoc are untouched.
 *
 * Fails against the unmodified tree: cases 1, 2, 3, 4, 5 and 7 (6 of 7).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');

const CS_SRC = read('ar-app/js/custom-scenes.js');
const HUB = read('ar-app/hub.html');
const DATA_MODEL = read('docs/DATA_MODEL.md');
const HEADER = CS_SRC.slice(0, CS_SRC.indexOf('(function (global)'));

/** Load custom-scenes.js against a fake Firestore holding exactly `docs`. */
function loadCustomScenes(docs, ownerUid) {
    const reads = [];
    const collection = (name) => {
        assert.equal(name, 'customScenes');
        return {
            doc: (id) => ({
                get: () => {
                    reads.push(id);
                    const data = docs[id];
                    return Promise.resolve({ exists: !!data, id, data: () => data });
                },
            }),
            where: () => { throw new Error('no reader may query customScenes by field'); },
        };
    };
    const store = { 'marsvet-active-class-session': JSON.stringify({ teacherUid: ownerUid }) };
    const win = {
        firebase: { apps: [{}], firestore: () => ({ collection }) },
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
        },
        console: { warn() {}, log() {} },
    };
    const ctx = { window: win, ...win };
    ctx.globalThis = ctx;
    vm.runInNewContext(CS_SRC, ctx);
    return { CS: ctx.window.CustomScenes, reads };
}

/** Every .js/.html/.mjs/.md file under the given repo dirs, skipping node_modules. */
function walk(dirs) {
    const out = [];
    const step = (d) => {
        for (const name of readdirSync(d)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const p = join(d, name);
            if (statSync(p).isDirectory()) step(p);
            else if (['.js', '.mjs', '.html', '.md'].includes(extname(name))) out.push(p);
        }
    };
    dirs.forEach((d) => step(resolve(repo, d)));
    return out;
}

test('case 1: getForSubjectWeek is gone from custom-scenes.js', () => {
    assert.ok(!/getForSubjectWeek/.test(CS_SRC), 'neither defined nor exported');
});

test('case 2: no read in custom-scenes.js queries customScenes by field', () => {
    assert.ok(!/\.where\(/.test(CS_SRC), 'every read is a doc-id get');
    assert.ok(!/subjectWeekKey'\s*,\s*'=='/.test(CS_SRC));
});

test('case 3: the header no longer presents subjectWeekKey as a lookup step', () => {
    assert.ok(!/or by subjectWeekKey/.test(HEADER),
        'the "or by subjectWeekKey …" contract sentence is gone');
    assert.match(HEADER, /no lookup queries it/,
        'and the header says what the field actually is');
    // The two real steps of the contract are still documented.
    assert.match(HEADER, /assets\/scenes-spec\.json by \(specialisation, week\)/);
    assert.match(HEADER, /cs__<ownerUid>__<scenarioId>__<locationId>/);
});

test('case 4: executed — the export has no subject-week lookup, and the doc-id lookup still works', async () => {
    const ownedId = 'cs__teacher-1__hvac-refrigeration-01__loc_1';
    const doc = { id: ownedId, image: 'data:image/jpeg;base64,AAAA', hotspots: [] };
    const { CS, reads } = loadCustomScenes({ [ownedId]: doc }, 'teacher-1');
    assert.ok(!('getForSubjectWeek' in CS), 'CustomScenes.getForSubjectWeek is not exported');
    assert.equal(typeof CS.getForLocation, 'function');
    assert.equal(typeof CS.docIdFor, 'function');
    const found = await CS.getForLocation('hvac-refrigeration-01', 'loc_1');
    assert.equal(found && found.id, ownedId, 'the owner-keyed doc-id read resolves as before');
    assert.deepEqual(reads, [ownedId], 'one get, by owned id — no field query was attempted');
});

test('case 5: DATA_MODEL.md no longer calls subjectWeekKey a lookup key', () => {
    const row = DATA_MODEL.split('\n').find((l) => /^\| `subjectWeekKey`/.test(l));
    assert.ok(row, 'the customScenes field table still lists subjectWeekKey');
    assert.ok(!/lookup key/.test(row), row);
    assert.match(row, /no reader queries it/);
});

test('case 6: the Scene Builder still stamps the field (stored docs keep their shape)', () => {
    const at = HUB.indexOf('function sbBuildSceneDoc()');
    assert.ok(at > 0);
    assert.match(HUB.slice(at, at + 1600), /subjectWeekKey: `\$\{subjectId\}::w\$\{week\}`/);
});

test('case 7: nothing anywhere in the repo references getForSubjectWeek', () => {
    const hits = walk(['ar-app', 'tests', 'scripts', 'docs'])
        .filter((p) => !p.endsWith('custom-scenes-no-subject-week-lookup.test.mjs'))
        .filter((p) => /getForSubjectWeek/.test(readFileSync(p, 'utf8')));
    assert.deepEqual(hits, [], 'a caller would have to be owner-scoped first');
});
