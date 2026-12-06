/**
 * A class id that is not unique, and a Greek sentence that did not
 * decline.
 *
 * ── One teacher's class driving another teacher's students ──────────────────
 *
 * _applyClassWeek resolved the student's class with
 * `classes.find(c => c.specId === teamClassId)` — first hit wins, no ambiguity
 * guard, while the legacy name branch a few lines below explicitly refuses to
 * guess, for the same stakes and in the same function.
 *
 * Classroom spec ids are not globally unique. pseudonymised-ids.js mints them
 * from a DEVICE-LOCAL counter, so every teacher's first class is C01 and every
 * sandbox is C00 — hub.html and team-manager.js both say so in their own
 * comments, and the collision is exactly why team-manager filters teams by
 * createdBy. With no class-session link, _initWeekWatch and refreshClassWeek read
 * the WHOLE teacherClasses collection, so the array really does hold several
 * classes with specId 'C01'.
 *
 * A student in teacher B's C01 therefore matched teacher A's C01 record, and
 * silently: _applyClassTrack sets the subject picker to A's track, disables it
 * AND hides it, so the student is locked into the wrong specialisation with no
 * way back, studying A's week.
 *
 * Teams carry createdBy and class records carry ownerUid, so the collision is
 * resolvable. Where it is not, match nothing — an unlocked picker is
 * recoverable and the caller already returns without a confirmed week, which
 * is the choice the legacy branch already made.
 *
 * ── "Οι βασικές πληροφορίες του/της Πλοηγός" ────────────────────────────────
 *
 * Every Greek line in _integrationMessage puts the role after «του/της», which
 * governs the genitive, and was handed _roleName's nominative. One such line
 * is emitted per role whose key terms were matched, and the success lines are
 * exactly the ones collaboration-ui renders on the submitting device.
 *
 * MEASURED by running the real builder:
 *
 *              before                                after
 *   navigator  … του/της Πλοηγός ενσωματώθηκαν.      … του/της Πλοηγού …
 *   narrator   … του/της Αφηγητής …                  … του/της Αφηγητή …
 *   recorder   … του/της Καταγραφέας …               … του/της Καταγραφέα …
 *   critic     … του/της Κριτικός …                  … του/της Κριτικού …
 *   English    Navigator's key information was integrated.   (unchanged)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const APP = read('ar-app/app.js');
const CASES_SRC = read('ar-app/js/cases-framework.js');

// ── the class matcher ───────────────────────────────────────────────────────

/**
 * The real specId-matching block, lifted and run. Only the block: the rest of
 * _applyClassWeek reaches into the app, and what is under test is which class
 * the student is bound to.
 */
function matchClass(classes, teamClassId, teamOwnerUid) {
    const at = APP.indexOf('const specHits = classes.filter');
    assert.notEqual(at, -1, 'the specId branch moved — re-point this test');
    // Walk to the brace that closes the enclosing `if (teamClassId) {` — a
    // fixed window or an indexOf on the next comment slices mid-block and
    // yields source that will not parse.
    let depth = 0, endAt = -1;
    for (let i = at; i < APP.length; i++) {
        const ch = APP[i];
        if (ch === '{') depth++;
        else if (ch === '}') {
            if (depth === 0) { endAt = i; break; }
            depth--;
        }
    }
    assert.notEqual(endAt, -1, 'unbalanced block');
    const src = 'let matched = null;\n' + APP.slice(at, endAt) + '\nreturn matched;';
    const warnings = [];
    const run = new Function('classes', 'teamClassId', 'teamOwnerUid', 'console', src);
    return {
        matched: run(classes, teamClassId, teamOwnerUid, { warn: (m) => warnings.push(m) }),
        warnings,
    };
}

const A = { name: 'A1', specId: 'C01', ownerUid: 'teacher-A', track: 'hvac', week: 2 };
const B = { name: 'B1', specId: 'C01', ownerUid: 'teacher-B', track: 'electrical', week: 5 };

test('an unambiguous class id still matches', () => {
    const r = matchClass([A], 'C01', 'teacher-A');
    assert.equal(r.matched && r.matched.name, 'A1');
    assert.deepEqual(r.warnings, []);
});

test('a colliding id is resolved by whose team it is', () => {
    // Both classes are C01 — the normal state once two teachers exist.
    const r = matchClass([A, B], 'C01', 'teacher-B');
    assert.equal(r.matched && r.matched.name, 'B1',
        'the student belongs to teacher B, not to whoever is first in the array');
    assert.equal(r.matched.track, 'electrical');
    assert.equal(r.matched.week, 5);
});

test('and the other way round, so it is not just array order', () => {
    const r = matchClass([A, B], 'C01', 'teacher-A');
    assert.equal(r.matched && r.matched.name, 'A1');
    const flipped = matchClass([B, A], 'C01', 'teacher-A');
    assert.equal(flipped.matched && flipped.matched.name, 'A1');
});

test('with no owner to go on, it matches NOTHING rather than guessing', () => {
    // An unlocked picker is recoverable; being locked and hidden into another
    // teacher's specialisation is not.
    const r = matchClass([A, B], 'C01', null);
    assert.equal(r.matched, null);
    assert.equal(r.warnings.length, 1, 'and it says so');
    assert.match(r.warnings[0], /class id "C01" is held by 2 classes/);
});

test('nor when the owner matches neither record', () => {
    const r = matchClass([A, B], 'C01', 'teacher-C');
    assert.equal(r.matched, null);
});

test('the first-hit find() is gone', () => {
    assert.ok(!/classes\.find\(c => c && c\.specId && c\.specId === teamClassId\)/.test(APP),
        'the unguarded matcher is back');
});

test('the team owner is read alongside the class id', () => {
    const at = APP.indexOf('let teamOwnerUid = null;');
    assert.notEqual(at, -1, 'nothing reads the owner — the guard can never resolve');
    const around = APP.slice(at, at + 500);
    assert.match(around, /if \(team && team\.createdBy\) teamOwnerUid = team\.createdBy;/);
});

// ── the Greek declines ──────────────────────────────────────────────────────

/** The real CASES framework, with the page set to one language. */
function cases(lang, role = 'recorder') {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        JSON, Math, Number, Array, Object, String, Set, Map, Date, isFinite,
        document: {
            addEventListener() {}, dispatchEvent: () => true,
            getElementById: () => null, querySelectorAll: () => [],
        },
        addEventListener() {}, dispatchEvent: () => true,
        localStorage: { getItem: () => null, setItem() {} },
        setTimeout: () => 0, module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(CASES_SRC, ctx);
    ctx.window.app = { currentLanguage: lang, currentRole: role };
    const C = ctx.window.CASES;
    assert.ok(C, 'the CASES global is gone');
    return C;
}

test('the Greek success line takes the genitive', () => {
    const C = cases('el');
    const want = {
        navigator: 'Πλοηγού', narrator: 'Αφηγητή',
        recorder: 'Καταγραφέα', critic: 'Κριτικού',
    };
    for (const [role, gen] of Object.entries(want)) {
        const msg = C._integrationMessage('success', role, 'key_information');
        assert.match(msg, new RegExp('του/της ' + gen + ' '), role + ': ' + msg);
    }
});

test('and no nominative survives after «του/της»', () => {
    const C = cases('el');
    const NOMINATIVE = ['Πλοηγός', 'Αφηγητής', 'Καταγραφέας', 'Κριτικός'];
    for (const role of ['navigator', 'narrator', 'recorder', 'critic']) {
        // Every Greek branch: success, and both missing variants for a role
        // that is not the reader's own.
        for (const type of ['success', 'missing']) {
            const msg = C._integrationMessage(type, role, 'key_information');
            for (const nom of NOMINATIVE) {
                assert.ok(!msg.includes('του/της ' + nom),
                    type + '/' + role + ' still reads: ' + msg);
            }
        }
    }
});

test('the reader\'s own missing line is untouched — it has no article', () => {
    const C = cases('el', 'navigator');
    const msg = C._integrationMessage('missing', 'navigator', 'key_information');
    assert.match(msg, /Λείπουν οι δικές σου/, msg);
    assert.ok(!/του\/της/.test(msg), 'this one addresses the student directly');
});

test('English is unchanged', () => {
    const C = cases('en');
    assert.equal(C._integrationMessage('success', 'navigator', 'key_information'),
        "Navigator's key information was integrated.");
    assert.equal(C._integrationMessage('missing', 'critic', 'key_information'),
        "Missing Critic's key information — did they share it?");
});

test('an unknown role still renders something', () => {
    const C = cases('el');
    const msg = C._integrationMessage('success', 'chronicler', 'key_information');
    assert.match(msg, /ενσωματώθηκαν/, msg);
    assert.ok(msg.includes('chronicler'), 'falls back to the raw role, as before');
});
