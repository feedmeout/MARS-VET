/**
 * The five hand-run operator scripts, which had between zero and one
 * test each and perform irreversible operations on a live study database.
 *
 * THE BIG ONE: wipe-firestore's collection list had gone stale. firestore.rules
 * defines the collections that exist; the wipe script carries its own hand-kept
 * list; nothing tied the two together. Eleven collections had appeared in the
 * schema since the list was written and were in neither the wipe set nor the
 * declared-preserve set — among them `questionnaires`, which holds T1/T2/T3
 * (S-FLCAS, WTC, cognitive load): the study's primary dependent variables.
 *
 * The failure is worse than "some data survives a wipe". Every row in
 * `questionnaires` is keyed by the S### pseudonym minted by
 * `pseudonymised_ids` — and `pseudonymised_ids` WAS on the wipe list. So the
 * documented "clean start before go-live" deleted the registry and kept the
 * rows, leaving orphaned psychometric data whose pseudonyms the next cohort
 * would be issued afresh. Two children's responses, one id, silently merged in
 * every export. The same applies to `paperProgress`, `teamShares`,
 * `teamDecisions`, `teamDrafts`, `teacherConditions` and `teacherClasses`.
 *
 * The test below is the actual fix. A hand-kept list will go stale again; a
 * list checked against firestore.rules cannot, because adding a collection to
 * the schema now fails the build until someone decides, in writing, whether a
 * wipe should clear it.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const WIPE = read('scripts/wipe-firestore.mjs');
const PURGE = read('scripts/purge-auth-accounts.mjs');
const PIN = read('scripts/set-teacher-pin.mjs');
const RULES = read('firestore.rules');

const listOf = (src, name) => {
    const m = src.match(new RegExp('const ' + name + ' = \\[([\\s\\S]*?)\\];'));
    assert.ok(m, name + ' must still exist');
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
};

/** Top-level collections the security rules actually define. */
function ruleCollections() {
    const out = new Set(
        [...RULES.matchAll(/match \/([a-zA-Z_][a-zA-Z0-9_]*)\/\{/g)].map((m) => m[1])
    );
    // Not a collection — the Firestore root wrapper `match /databases/{db}`.
    out.delete('databases');
    assert.ok(out.size > 30, `only ${out.size} collections parsed from the rules`);
    return out;
}

test('every collection in firestore.rules is either wiped or explicitly preserved', () => {
    // THE PREVENTION. Nothing tied the two files together, so the list
    // silently fell eleven collections behind the schema.
    const wiped = new Set(listOf(WIPE, 'WIPE_COLLECTIONS'));
    const preserved = new Set(listOf(WIPE, 'PRESERVED_BY_DEFAULT'));
    const undeclared = [...ruleCollections()]
        .filter((c) => !wiped.has(c) && !preserved.has(c))
        .sort();
    assert.deepEqual(undeclared, [],
        'these collections exist in firestore.rules but the wipe script has never heard of ' +
        'them — add each to WIPE_COLLECTIONS, or to PRESERVED_BY_DEFAULT with a reason');
});

test('the participant-data collections that were missing are now wiped', () => {
    const wiped = new Set(listOf(WIPE, 'WIPE_COLLECTIONS'));
    for (const c of ['questionnaires', 'paperProgress', 'teamShares', 'teamDecisions',
                     'teamDrafts', 'teacherConditions', 'teacherClasses', 'customScenes',
                     'erasureAudit']) {
        assert.ok(wiped.has(c), `${c} holds participant data and must be cleared by a wipe`);
    }
});

test('the pseudonym registry is never cleared while data keyed by it survives', () => {
    // The invariant behind the whole finding: if the registry goes, everything
    // keyed by an S### must go with it, or the next cohort inherits the ids.
    const wiped = new Set(listOf(WIPE, 'WIPE_COLLECTIONS'));
    const preserved = new Set(listOf(WIPE, 'PRESERVED_BY_DEFAULT'));
    if (!wiped.has('pseudonymised_ids')) return;   // registry kept — nothing to check
    for (const keyed of ['questionnaires', 'sessions', 'events', 'paper_micro_surveys',
                         'paperProgress', 'writingSubmissions']) {
        assert.ok(!preserved.has(keyed),
            `${keyed} is keyed by pseudonym; preserving it while wiping the registry ` +
            'hands one student\'s id to another');
        assert.ok(wiped.has(keyed), `${keyed} must be wiped alongside the registry`);
    }
});

test('the demo preset keeps the pseudonym registry, because it keeps the people', () => {
    // It preserved `students`/`users`/`teachers` AND `consents`/
    // `deletionRequests` — both of the latter keyed by pseudonym — while
    // deleting the mapping that resolves them. A student rejoining after the
    // reset is re-minted an id, so a pending erasure request filed against the
    // old S001 would cascade onto whoever the new S001 turned out to be.
    const reset = new Set(listOf(WIPE, 'DEMO_RESET_COLLECTIONS'));
    const kept = new Set(listOf(WIPE, 'DEMO_PRESERVED'));
    for (const c of ['pseudonymised_ids', 'pseudonymised_ids_meta']) {
        assert.ok(!reset.has(c), `${c} must not be deleted while identities are preserved`);
        assert.ok(kept.has(c), `${c} must be declared preserved`);
    }
    // Identity is what makes that the right call — if it ever stops being
    // preserved, the reasoning needs revisiting rather than silently holding.
    for (const c of ['students', 'users']) {
        assert.ok(kept.has(c), `${c} is preserved; that is why the registry must be`);
    }
    // And the two pseudonym-keyed compliance records it keeps.
    for (const c of ['consents', 'deletionRequests']) {
        assert.ok(kept.has(c), `${c} is keyed by pseudonym and is preserved`);
    }
    const contradictory = [...reset].filter((c) => kept.has(c));
    assert.deepEqual(contradictory, [],
        'a collection cannot be both reset and preserved');
});

test('an empty --only= refuses instead of wiping everything', () => {
    // `if (args.only)` treated '' as absent and fell through to the full set,
    // so a wrapper passing an unset shell variable wiped the study.
    const sel = WIPE.slice(WIPE.indexOf('export function selectCollections'));
    const body = sel.slice(0, sel.indexOf('\n}'));
    assert.match(body, /args\.only !== null && args\.only !== undefined/,
        'presence must be tested, not truthiness');
    assert.match(body, /refusing to fall back to a full wipe/);
    assert.match(body, /process\.exit\(2\)/);
});

test('a partly-failed wipe exits non-zero and names what survived', () => {
    assert.match(WIPE, /const failures = \[\];/);
    assert.match(WIPE, /failures\.push\(\{ name, message: err\.message \}\)/);
    assert.match(WIPE, /INCOMPLETE: \$\{failures\.length\} collection\(s\) failed/);
    assert.match(WIPE, /process\.exitCode = 1;/,
        'exiting 0 let a half-finished wipe read as a clean database');
    // And the total must not claim every collection succeeded.
    assert.match(WIPE, /collections\.length - failures\.length\} of \$\{collections\.length\}/);
});

test('purge-auth-accounts accepts both flag forms and fails closed', () => {
    // `--email=addr` (the form its siblings require) silently meant "every
    // tombstoned student".
    assert.match(PURGE, /a\.startsWith\('--email='\)/, 'the = form must be understood');
    assert.match(PURGE, /if \(a === '--email'\) return \(argv\[i \+ 1\] \|\| ''\)/,
        'the space form must keep working');
    assert.match(PURGE, /unknown argument: \$\{a\}/, 'an unrecognised flag must stop the run');
    assert.match(PURGE, /refusing to fall back to every tombstoned account/,
        'an --email with no value must refuse, not widen');
});

test('no operator script echoes a secret it was handed', () => {
    // The firebase-admin-missing path printed a copy-paste command line with
    // the plaintext teacher PIN in it — into whatever terminal or CI log was
    // watching.
    const interpolatedPin = /\$\{(args\.)?pin\}/g;
    const hits = PIN.match(interpolatedPin) || [];
    assert.deepEqual(hits, [],
        'set-teacher-pin.mjs interpolates the raw PIN into output; print a placeholder');
    // Length and hash are fine to print; the PIN itself is not.
    assert.match(PIN, /\$\{pin\.length\}/, 'the length hint is still useful');
    // And it is never TAKEN as an argument, where it lands in shell history.
    assert.match(PIN, /The PIN is not taken as an argument/);
    assert.doesNotMatch(PIN, /args\.pin = a/);
});

test('the destructive scripts all still demand an explicit confirmation', () => {
    // Guard against a "fix" that makes any of the scripts easier to fire by accident.
    assert.match(WIPE, /const CONFIRM_PHRASE = 'wipe-it';/);
    assert.match(WIPE, /--confirm=/);
    // The confirmation names the project it confirms: a bare --confirm from
    // shell history no longer deletes anything.
    assert.match(PURGE, /confirm = confirmedLive\(ARGS, PROJECT_ID\);/);
    for (const [name, src] of [['wipe-firestore', WIPE], ['purge-auth-accounts', PURGE]]) {
        // The operator names the project (--project or FIREBASE_PROJECT_ID,
        // never a default), and a key file, if one is used, must belong to it
        // (adminCredential; with none the run signs in through gcloud).
        assert.match(src, /namedProject\(/, `${name} must make the operator name the project`);
        assert.match(src, /adminCredential\(/, `${name} must check a key belongs to that project`);
        assert.doesNotMatch(src, /\|\| 'ar-vet'/, `${name} must not fall back to the live project`);
    }
});
