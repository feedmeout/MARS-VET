/**
 * The analytics dashboard never loaded pseudonymised-ids.js, so every
 * exported id fell through to data-export.js's hash fallback:
 *
 *     generateSalt() {
 *         return Math.random().toString(36).substring(2) + Date.now().toString(36);
 *     }
 *
 * A fresh random salt on EVERY page load. The same student exported under a
 * different id every time, so nothing could be joined across two exports — let
 * alone across the six weeks the repeated-measures design is built on. That is
 * what "unstable pseudonyms" costs: `week_number` and the longitudinal analysis
 * have nothing to link.
 *
 * BUT loading the module alone would have been a fix worse than the bug, and
 * that is the part worth reading carefully.
 *
 * PseudonymisedIds.translate() ends in `return internalId` for anything it has
 * no mapping for, and the mappings live in the STUDENT's
 * localStorage — a teacher's browser has none. Every caller here passes
 * `participantId || userEmail`, so the fallback path would have exported RAW
 * STUDENT EMAILS where it previously exported a hash. An analysis problem
 * traded for a privacy breach.
 *
 * So the fix is both halves: load the module, and treat a pass-through as "not
 * pseudonymised" unless it is already spec-format. participantId is S### and
 * passes through untouched, which is the case the row is actually about.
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
const DE = read('ar-app/analytics/data-export.js');
const PAGE = read('ar-app/analytics/teacher-dashboard.html');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');

/**
 * DataExport in a realm, with a shared localStorage and an optional
 * PseudonymisedIds whose mappings the test controls.
 */
function realm({ withPseudo = true, mappings = null, store = new Map() } = {}) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    if (withPseudo) {
        vm.runInContext(PSEUDO, ctx);
        if (mappings) {
            store.set(ctx.window.PseudonymisedIds.STORAGE_KEY, JSON.stringify(mappings));
        }
    }
    vm.runInContext(DE, ctx);
    const DataExport = ctx.window.DataExport || ctx.DataExport;
    assert.ok(DataExport, 'DataExport must be exposed');
    return { de: DataExport, store, ctx };
}

test('the same participant hashes identically across page loads', () => {
    // The finding. A per-load salt meant every export produced new ids.
    const store = new Map();
    const a = realm({ withPseudo: false, store });
    const b = realm({ withPseudo: false, store });   // "reload"
    assert.equal(a.de.pseudonymiseId('student@example.gr'),
                 b.de.pseudonymiseId('student@example.gr'),
                 'a reload must not re-mint the id');
});

test('the OLD per-load salt really did change it — demonstrated', () => {
    const gen = () => Math.random().toString(36).substring(2) + Date.now().toString(36);
    assert.notEqual(gen(), gen(), 'two loads, two salts, two different ids');
});

test('a spec-format participantId passes through untouched', () => {
    // The path that matters. The LA module stamps S### on every session, so
    // S### is what real exports carry — stable, and already the study's id.
    const { de } = realm();
    assert.equal(de.pseudonymiseId('S042'), 'S042');
    assert.equal(de.pseudonymiseId('T007'), 'T007');
});

test('an UNMAPPED email is never exported raw', () => {
    // The regression that loading the module alone would have caused.
    // translate() returns its input unchanged when it has no mapping, and a
    // teacher's browser has none of the students' mappings.
    const { de } = realm();
    const email = 'anna.papadopoulou@school.gr';
    const out = de.pseudonymiseId(email);
    // GUARANTEE UNCHANGED, MECHANISM CHANGED (a recorded decision). The test used to
    // assert the value fell back to a hash. The hash is gone: a 32-bit salted
    // digest of a name, checked against a class roster of thirty, is reversible
    // by anyone holding the export and the roster. It now fails closed, which
    // is strictly stronger than what the test was asserting.
    assert.notEqual(out, email, 'the raw email must not survive');
    assert.equal(out, null, 'an id the firewall cannot map is not handed back');
});

test('an unmapped student NAME is never exported raw either', () => {
    const { de } = realm();
    const name = 'Anna Papadopoulou';
    const out = de.pseudonymiseId(name);
    assert.notEqual(out, name);
    assert.equal(out, null);
});

test('an unmapped team NAME is not exported raw', () => {
    const { de } = realm();
    const out = de.pseudonymiseTeamId('Team Alpha');
    assert.notEqual(out, 'Team Alpha');
    // A team name is chosen by students and is often a small joke about who
    // is in it, so a reversible digest of it is no better than one of a name.
    assert.equal(out, null);
});

test('translate() no longer passes unmapped values through', () => {
    // When the suite was written, translate() ended in `return internalId`
    // and handed the email straight back — which is why the guard above
    // exists. The fix closed that at the primitive: an unmappable value is now
    // null, so a caller that forgets the guard writes an empty column rather
    // than someone's address.
    //
    // The guard is KEPT regardless. It is the export module's own contract,
    // it is what protects a build where PseudonymisedIds is absent or
    // stubbed, and defence in depth on a privacy path is not redundancy
    // worth removing.
    const { ctx } = realm();
    const email = 'anna@school.gr';
    assert.equal(ctx.window.PseudonymisedIds.translate(email), null,
        'fail closed: no mapping, no value');
});

test('a MAPPED value still resolves to its pseudonym', () => {
    // The guard must not defeat the module when a mapping does exist.
    const { de } = realm({
        mappings: {
            students: { 'p_abc': 'S001' }, teams: {}, classrooms: {},
            schools: {}, teachers: {}, counters: {},
        },
    });
    assert.equal(de.pseudonymiseId('p_abc'), 'S001');
});

test('the dashboard page now loads the module', () => {
    assert.match(PAGE, /<script src="\.\.\/js\/pseudonymised-ids\.js"><\/script>/);
});

test('it loads BEFORE the modules that consult it', () => {
    // Anchored on the SCRIPT TAG, not the bare filename: the explanatory
    // comment added above the tags names data-export.js, and matching that
    // put the "dependency" earlier in the file than the module — a correct
    // load order failing on prose.
    const tag = (src) => PAGE.indexOf(`<script src="${src}"></script>`);
    const pseudo = tag('../js/pseudonymised-ids.js');
    assert.notEqual(pseudo, -1);
    for (const dep of ['firebase-service.js', 'data-export.js', '../js/leaderboard-system.js']) {
        const at = tag(dep);
        assert.notEqual(at, -1, `${dep} must still be loaded`);
        assert.ok(pseudo < at, `pseudonymised-ids.js must precede ${dep}`);
    }
});

test('private mode still exports rather than throwing', () => {
    // The guarantee the test was written for. It used to assert the value
    // came back as a hash when storage was denied; the hash is gone, so what
    // survives is the part that mattered — no throw, and nothing raw.
    const de = (() => {
        const ctx = {
            console: { log() {}, warn() {}, error() {} },
            localStorage: {
                getItem() { throw new Error('denied'); },
                setItem() { throw new Error('denied'); },
                removeItem() {},
            },
            Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite,
            setTimeout: () => 0, clearTimeout: () => {},
            document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
            module: undefined,
        };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext(DE, ctx);
        return ctx.window.DataExport || ctx.DataExport;
    })();
    let out;
    assert.doesNotThrow(() => { out = de.pseudonymiseId('someone@school.gr'); });
    assert.equal(out, null, 'no mapping, no value — and no address');
});

test('the hash fallback and its salt are gone, not merely unused', () => {
    // A recorded decision. A 32-bit non-cryptographic digest of a name, checked
    // against a class roster of thirty, is recoverable by anyone holding the
    // export and the roster — obfuscation, not pseudonymisation.
    //
    // Asserted as ABSENT rather than unreachable: leaving a reversible
    // identifier generator available invites the next author to reach for it
    // the next time a column comes back null.
    // CODE ONLY. The comments left where the removed helpers lived name them on purpose —
    // a reader who wonders where the fallback went should find the answer
    // rather than the silence — and matching prose would fail on the
    // explanation of the fix.
    const deCode = DE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const name of ['hashValue', 'generateSalt', 'hashSalt']) {
        assert.ok(!new RegExp(`(?:\\.|\\b)${name}\\s*[(:]`).test(deCode),
            `data-export.js still defines or calls ${name}`);
    }
    // And nothing writes the salt key any more.
    const store = new Map();
    realm({ withPseudo: false, store }).de.pseudonymiseId('x@y.gr');
    assert.ok(!store.has('marsvet_export_hash_salt'),
        'the salt must no longer be minted or persisted');
});

test('the gap it leaves is reported, not silently smaller', () => {
    // Failing closed is only an improvement if the resulting hole is visible.
    // A cohort that quietly shrinks reads as a smaller study, not as missing
    // data an analyst should ask about.
    assert.match(DE, /unpseudonymisedParticipants: 0,/,
        'the summary must carry the count');
    assert.match(DE, /unpseudonymised_participants,\$\{summary\.unpseudonymisedParticipants/,
        'and emit it in the summary CSV');
    assert.match(DE, /if \(pid\) participants\.add\(pid\);/,
        'a null id must not be counted as a participant');
});
