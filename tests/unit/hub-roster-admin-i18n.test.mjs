/**
 * Hardcoded English on two teacher surfaces, and one audit claim
 * that turned out to be wrong.
 *
 * MCStudentRoster rendered the entire "Logged-in students"
 * card in hardcoded English — loading, empty, summary, the no-teams notice,
 * the title, subtitle, Refresh button and its tooltip, the search
 * placeholder, "(no name)", "— Unassigned —", the joined pill, and both
 * _errorHtml branches. A Greek teacher met one English panel at the top of
 * the Teams tab: the panel they use to place every student.
 *
 * The audit made TWO claims:
 *
 *   1. TRUE. Four admin teacher-management dialogs did
 *        mvAlert('Error: ' + error.message, { title: 'Error' })
 *      — a raw backend message under a hardcoded English title. The correct
 *      pattern already existed a few thousand lines up (hub.students.*Fail),
 *      so the gap was inconsistency, not a missing mechanism.
 *
 *   2. The 'See console' live-session path: the catch of
 *      `await startClassSession(...)` inside mcV2StartLiveSession, which is
 *      exported as window.mcV2StartLiveSession. It runs whenever that call
 *      rejects. The header used to say the function was "wired to the
 *      'Start a live session' button" and call the audit's dead-code claim
 *      FALSE; that was true when the overview dashboard rendered the button,
 *      and stopped being true when that overview was removed. A later check found:
 *      no markup, handler or script in ar-app/ calls mcV2StartLiveSession or
 *      mcV2OpenLiveDashboard, and the #mc-v2-live-status element it writes to
 *      is not in the page. The launcher is unreachable today; its header says
 *      so, and tests/unit/live-session-launcher-unwired.test.mjs pins
 *      that the header and the code agree either way. (Later,
 *      mcV2OpenLiveDashboard alone was wired again, to the Session sub-tab's
 *      "Open live dashboard" button; that test pins the button too.)
 *
 *      The defect on that path that WAS fixed here is its copy: it told a
 *      teacher to open the browser console. Which exposed a third thing —
 *
 *   3. NEW: tests/audit-copy.mjs has a 'dev-console' rule whose whole purpose
 *      is to stop that, but its regex only matched "check the console". The
 *      rule was widened, and immediately caught the 'See console' string PLUS a
 *      pre-existing one in hub-i18n.js ("Open the browser console for the
 *      full stack trace") that had been shipping. Both are fixed.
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
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');
const I18N = readFileSync(resolve(repo, 'ar-app', 'js', 'hub-i18n.js'), 'utf8');
const LINT = readFileSync(resolve(repo, 'tests', 'audit-copy.mjs'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Every key the row introduced, and where it must be used. */
const ROSTER_KEYS = [
    'hub.roster.title', 'hub.roster.subtitle', 'hub.roster.loading',
    'hub.roster.none', 'hub.roster.summary', 'hub.roster.noTeams',
    'hub.roster.search', 'hub.roster.refresh', 'hub.roster.refresh.title',
    'hub.roster.noName', 'hub.roster.unassigned',
    // The accessible name for the per-student team select, which had
    // none. It is interpolated, so it needs the same both-languages
    // discipline as the confirm strings below.
    'hub.roster.assignAria',
    // The fix replaced the read-only 'hub.roster.joined' pill with a joined badge
    // beside a move-capable select (a joined member can now be moved or
    // removed from the roster panel); its keys join the same discipline checks.
    'hub.roster.joinedBadge', 'hub.roster.moveTitle', 'hub.roster.moveOk',
    'hub.roster.moveConfirm', 'hub.roster.unassignConfirm',
    'hub.roster.err.permission', 'hub.roster.err.network',
];
const ADMIN_KEYS = [
    'hub.admin.errTitle', 'hub.admin.revokeFail', 'hub.admin.adminFail',
    'hub.admin.approveFail', 'hub.admin.dismissFail',
    'hub.mc.live.starting', 'hub.mc.live.started', 'hub.mc.live.startFail',
];

/**
 * The dictionary entry for a key — brace-matched, NOT a fixed-width slice.
 * A slice bleeds into the next key and makes an assertion about one entry
 * fail on a neighbour's text, which is exactly what it did here first time.
 */
function entry(key) {
    const at = I18N.indexOf(`'${key}':`);
    assert.notEqual(at, -1, key + ' is not defined in hub-i18n.js');
    const open = I18N.indexOf('{', at);
    assert.notEqual(open, -1, key + ' has no value object');
    let depth = 0, i = open, inStr = null;
    for (; i < I18N.length; i++) {
        const c = I18N[i];
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, key + ' value object did not close');
    return I18N.slice(at, i + 1);
}

// ---------------------------------------------------------------------------
// Every new key exists in BOTH languages.
// ---------------------------------------------------------------------------

test('every new key has English and Greek', () => {
    // By a recorded project decision the automated i18n scan skips hub.html,
    // so the row cannot lean on it — the pairs are asserted here instead.
    for (const key of [...ROSTER_KEYS, ...ADMIN_KEYS]) {
        const e = entry(key);
        assert.match(e, /en: '/, key + ' needs English');
        assert.match(e, /el: '/, key + ' needs Greek');
        assert.match(e, /[Ͱ-Ͽ]/, key + "'s Greek must be real Greek");
    }
});

test('no new key was left with English in the Greek slot', () => {
    // A copy-paste that leaves el identical to en passes a "has el" check
    // while shipping English.
    for (const key of [...ROSTER_KEYS, ...ADMIN_KEYS]) {
        const e = entry(key);
        const en = (e.match(/en: '((?:[^'\\]|\\.)*)'/) || [])[1];
        const el = (e.match(/el: '((?:[^'\\]|\\.)*)'/) || [])[1];
        assert.ok(en && el, key + ' is malformed');
        assert.notEqual(el, en, key + ' has English in its Greek slot');
    }
});

test('every key is actually used', () => {
    // A defined-but-unreferenced key means the surface is still hardcoded.
    for (const key of [...ROSTER_KEYS, ...ADMIN_KEYS]) {
        assert.ok(HUB.includes(`'${key}'`), key + ' is defined but never used');
    }
});

// ---------------------------------------------------------------------------
// The roster card.
// ---------------------------------------------------------------------------

test('the roster card has no hardcoded English left', () => {
    // The finding, as a scan of the block itself.
    const at = HUB.indexOf('window.MCStudentRoster = {');
    assert.notEqual(at, -1, 'MCStudentRoster is gone');
    let block = code(HUB.slice(at, HUB.indexOf('_errorHtml()', at) + 900));
    // Strip the hubT(...) calls first: their second argument is the English
    // FALLBACK, which is where the strings are now supposed to live. Without
    // the strip, the scan finds the very text the fix moved and calls it a failure.
    const withoutFallbacks = block.replace(/hubT\(\s*'[^']+'\s*,\s*'(?:[^'\\]|\\.)*'\s*\)/g, 'HUBT');
    for (const gone of ['Loading students…', 'No students.', '>Logged-in students<',
                        'placeholder="Search name or email"', '↻ Refresh<',
                        '>(no name)<', '<option value="">— Unassigned —</option>']) {
        assert.ok(!withoutFallbacks.includes(gone), 'still hardcoded: ' + gone);
    }
    // And every one of those strings must still EXIST as a fallback, or the
    // scan above would pass simply by the text having been deleted.
    assert.ok(/hubT\(/.test(block), 'the card must route through hubT');
});

test('the summary is one template with named slots', () => {
    // NOT three translated fragments joined by "·" — Greek does not order or
    // punctuate the summary the same way, and a concatenation leaves a translator no
    // way to change either.
    const e = entry('hub.roster.summary');
    for (const slot of ['{n}', '{assigned}', '{toPlace}']) {
        assert.ok(e.includes(slot), 'the English template needs ' + slot);
    }
    const el = (e.match(/el: '((?:[^'\\]|\\.)*)'/) || [])[1];
    for (const slot of ['{n}', '{assigned}', '{toPlace}']) {
        assert.ok(el.includes(slot), 'the Greek template also needs ' + slot);
    }
});

test('a joined member gets a badge AND a move-capable select', () => {
    // The old read-only pill deferred removal "to the team card", which had
    // no control either — the two panels pointed at each other and the only
    // working path deleted the student's account. The row now renders a
    // joined badge beside the same select every other row gets, and the
    // member branch of assign() confirms, strips the old team in the cloud
    // (seat + roster + role claims via the shared TeamManager strip) and
    // falls through to the normal roster placement.
    const body = code(HUB);
    assert.match(body, /hub\.roster\.joinedBadge/);
    assert.ok(!/hub\.roster\.joined'/.test(body), 'the dead pill key must not linger');
    const at = body.indexOf('async assign(email, newCode) {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, at + 3500);
    assert.match(fn, /st\.kind === 'member'/);
    assert.match(fn, /stripMemberFromTeamCloud\(st\.team\.id, e\)/);
    // The confirms interpolate — never concatenate — all their slots.
    for (const key of ['hub.roster.moveConfirm', 'hub.roster.unassignConfirm']) {
        const e = entry(key);
        const el = (e.match(/el: '((?:[^'\\]|\\.)*)'/) || [])[1];
        for (const slot of ['{email}', '{from}']) {
            assert.ok(e.includes(slot), key + ' needs ' + slot);
            assert.ok(el.includes(slot), key + "'s Greek needs " + slot);
        }
    }
    assert.ok(entry('hub.roster.moveConfirm').includes('{to}'), 'the move confirm names the target');
});

test('the no-teams notice keeps its <strong> emphasis in both languages', () => {
    // It is injected as HTML, not escaped — a translation that dropped the
    // markup would render the tag as text or lose the emphasis.
    const e = entry('hub.roster.noTeams');
    const en = (e.match(/en: '((?:[^'\\]|\\.)*)'/) || [])[1];
    const el = (e.match(/el: '((?:[^'\\]|\\.)*)'/) || [])[1];
    for (const [lang, v] of [['en', en], ['el', el]]) {
        assert.ok(/<strong>[\s\S]*<\/strong>/.test(v), lang + ' lost the <strong>');
    }
});

// ---------------------------------------------------------------------------
// The admin dialogs.
// ---------------------------------------------------------------------------

test('no admin dialog echoes a raw backend message any more', () => {
    const src = code(HUB);
    assert.ok(!/mvAlert\('Error: ' \+ error\.message/.test(src));
    assert.ok(!/mvAlert\('Error: ' \+ \(e\.message \|\| e\)/.test(src));
    assert.ok(!/title: 'Error' \}/.test(src), "the hardcoded 'Error' title must be gone");
});

test('the raw reason still reaches the console for whoever debugs it', () => {
    // Replacing the dialog must not throw the diagnostic away.
    const src = code(HUB);
    for (const marker of ['Error revoking teacher:', 'Error approving teacher:',
                          'Error dismissing request:']) {
        assert.ok(src.includes(marker), 'lost the console.error for ' + marker);
    }
});

// ---------------------------------------------------------------------------
// The failure path's shape (its reachability is pinned in
// live-session-launcher-unwired.test.mjs; see the header).
// ---------------------------------------------------------------------------

test('the live-session failure path is the catch of an awaited start', () => {
    // The copy fix below lands in the startClassSession catch. Pinned as a shape so the
    // hub.mc.live.startFail key is not orphaned by a later edit — the test
    // says nothing about whether a button reaches the function.
    const src = code(HUB);
    assert.match(src, /window\.mcV2StartLiveSession = mcV2StartLiveSession/);
    assert.match(src, /await startClassSession\(\{/);
    assert.match(src, /catch \(err\) \{[\s\S]{0,400}hub\.mc\.live\.startFail/);
});

test('it no longer tells a teacher to open the console', () => {
    assert.ok(!code(HUB).includes('See console'));
    const e = entry('hub.mc.live.startFail');
    assert.ok(!/console/i.test(e), 'the replacement must not mention the console either');
    // And it says what to DO, not only what broke.
    assert.match(e, /try again|δοκίμασε/i);
});

// ---------------------------------------------------------------------------
// The lint gap that let it ship.
// ---------------------------------------------------------------------------

test('the copy lint now catches every phrasing of the console hint', () => {
    // It matched "check the console" only, which is why "See console." shipped.
    const at = LINT.indexOf("id: 'dev-console'");
    assert.notEqual(at, -1, 'the dev-console rule is gone');
    const rule = LINT.slice(at, at + 300);
    const m = rule.match(/re: (\/.*?\/i)/);
    assert.ok(m, 'could not read the rule regex');
    const re = new RegExp(m[1].slice(1, -2), 'i');
    for (const phrase of ['check the console', 'See console.', 'open the console',
                          'view the browser console', 'look at the developer console']) {
        assert.ok(re.test(phrase), 'rule misses: ' + phrase);
    }
});

test('the rule does not fire on ordinary prose', () => {
    // Widening it must not make every mention of a word unusable.
    const at = LINT.indexOf("id: 'dev-console'");
    const m = LINT.slice(at, at + 300).match(/re: (\/.*?\/i)/);
    const re = new RegExp(m[1].slice(1, -2), 'i');
    for (const ok of ['console the student', 'a games console', 'consolidate the teams']) {
        assert.ok(!re.test(ok), 'false positive on: ' + ok);
    }
});

test('the pre-existing console hint the widened rule found is fixed', () => {
    // hub.mc.cls.renderErrorHint had been shipping "Open the browser console
    // for the full stack trace." to teachers. Found by widening the rule, not
    // by the audit.
    const e = entry('hub.mc.cls.renderErrorHint');
    assert.ok(!/console/i.test(e));
    assert.match(e, /reload|ανανε/i, 'it should say what to do instead');
});

test('no user-facing string names the backend product', () => {
    // Moving the roster error into the dictionary made a pre-existing
    // "Firestore denied access" visible to the lint. Kept out.
    for (const key of ROSTER_KEYS) {
        assert.ok(!/Firestore|Firebase/i.test(entry(key)), key + ' names the backend');
    }
});
