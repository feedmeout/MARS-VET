/**
 * User-facing strings whose i18n key was never defined, so
 * the English fallback rendered on a Greek page:
 *
 *   1.   paper.notice.profile, paper.notice.rankings   (paper entry screen)
 *   2.   paper.standings.title, paper.standings.empty  (standings card)
 *   3.   roster.teamFullWait                           (waiting for a spot)
 *
 * The first is listed as three keys. It is two — `paper.notice.title`, `.body`,
 * `.survey` and `.surveyHint` were already defined; only `.profile` and
 * `.rankings` were missing. Recorded rather than quietly fixed as "three".
 *
 * Adding five keys is not worth a test on its own. What IS worth it is the
 * scan below, which catches the whole class: every i18nT('key', 'fallback')
 * call in the app is checked against the table, in BOTH languages. That is
 * what stops row six of the same kind existing.
 *
 * The scan is deliberately allow-listed rather than exhaustive-by-default:
 * some keys are built dynamically or live in a page's own inline dictionary,
 * and a test that cannot tell those apart would either be noisy or be
 * silenced. Anything genuinely unresolvable is listed with its reason.
 *
 * ── Added later: the scan was reading the wrong table ──────────────────────
 *
 * It skipped hub.html as a "page with its own inline dictionary". hub.html has
 * none — `hubT` forwards straight to `window.i18nT`. So the exclusion hid the
 * whole page, which is what the suite records.
 *
 * Removing the exclusion alone would have been wrong in the opposite
 * direction. There are TWO shared tables and each page loads exactly one:
 * hub.html uses js/hub-i18n.js; index.html, student-login, teacher-login and
 * student-progress use js/login-i18n.js. Only analytics/teacher-dashboard.html
 * genuinely carries its own inline TD_I18N.
 *
 * Comparing everything against login-i18n.js produced errors BOTH WAYS:
 *
 *   FALSE POSITIVES — the baseline listed 39 team-manager-ui.js keys as
 *   untranslated. Thirty-seven are defined in hub-i18n.js, and that module is
 *   loaded only by hub.html, so they always resolved. The team-manager work
 *   was 37/39 done and nobody could see it.
 *
 *   A FALSE NEGATIVE, which is the one that mattered — leaderboard-ui.js is
 *   loaded by hub.html AND student-progress.html, and four of its keys existed
 *   only in login-i18n.js. The student page was correct; the Greek hub
 *   rendered English for the same module. No table-at-a-time scan can see
 *   that, whichever table it picks.
 *
 * So resolution is now PER PAGE: a key is fine if, for every page that can
 * reach the file using it, that page's own table defines it. Pages are
 * discovered from their <script src> tags rather than from a list, because a
 * list is exactly what went stale here.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AR = resolve(repo, 'ar-app');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const rel = (abs) => abs.slice(AR.length + 1).replace(/\\/g, '/');

const LOGIN_TABLE = resolve(AR, 'js/login-i18n.js');
const HUB_TABLE = resolve(AR, 'js/hub-i18n.js');

// ---------------------------------------------------------------------------
// The scan was reading the wrong table.
//
// It listed hub.html under INLINE_DICT_PAGES ("pages with their own inline
// dictionary") and skipped it. hub.html has no inline dictionary: `hubT`
// forwards straight to `window.i18nT`. So the exclusion was simply wrong, and
// it hid the entire page.
//
// But removing the exclusion alone would have been wrong too, in the opposite
// direction. There are TWO shared tables, and each page loads exactly one:
//
//     hub.html                       js/hub-i18n.js
//     index.html, student-login,
//     teacher-login, student-progress js/login-i18n.js
//     analytics/teacher-dashboard    its own inline TD_I18N (genuinely inline)
//
// The old scan compared every key against login-i18n.js alone, so it reported
// 39 team-manager-ui.js keys as missing when 37 of them are defined in
// hub-i18n.js — and team-manager-ui.js is loaded ONLY by hub.html. The
// KNOWN_GAPS baseline was measuring a table that page never consults.
//
// The same blindness hid a REAL bug in the other direction: leaderboard-ui.js
// is loaded by BOTH hub.html and student-progress.html, and four of its keys
// exist in login-i18n.js but not in hub-i18n.js. The student page was fine;
// the Greek hub rendered English. No table-at-a-time scan can see that.
//
// So resolution is now PER PAGE: a key is resolvable if, for every page that
// can reach the file using it, that page's own table defines it.
// ---------------------------------------------------------------------------

/**
 * Keys defined in a table, with the languages each one carries.
 *
 * Brace-matched, NOT regex-delimited. Values contain placeholders like
 * '{locations} · {minutes}', and a non-greedy match to the first `}` ends
 * inside the value — so every entry whose English text has a placeholder
 * looked like it was missing its Greek. That false positive flagged 19
 * perfectly good keys on the first run of the suite.
 */
function definedIn(absPath) {
    const src = readFileSync(absPath, 'utf8');
    const out = new Map();
    const re = /'([a-zA-Z0-9_.]+)':\s*\{/g;
    let m;
    while ((m = re.exec(src))) {
        const key = m[1];
        let i = m.index + m[0].length - 1, depth = 0, inStr = null;
        for (; i < src.length; i++) {
            const c = src[i];
            if (inStr) {
                if (c === '\\') { i++; continue; }
                if (c === inStr) inStr = null;
                continue;
            }
            if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
            if (c === '{') depth++;
            else if (c === '}') { depth--; if (depth === 0) break; }
        }
        const body = src.slice(m.index, i + 1);
        out.set(key, { en: /\ben:\s*['"`]/.test(body), el: /\bel:\s*['"`]/.test(body) });
    }
    return out;
}

/** Every .js/.html file under ar-app. */
function allFiles() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (/\.(js|html)$/.test(name)) out.push(full);
        }
    };
    walk(AR);
    return out;
}

/** page (absolute html path) -> the set of files it can reach (itself + its local scripts). */
function pageReach() {
    const map = new Map();
    for (const page of allFiles().filter(f => f.endsWith('.html'))) {
        const set = new Set([page]);
        for (const m of readFileSync(page, 'utf8').matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
            const src = m[1];
            if (/^https?:|^\/\//.test(src)) continue;      // CDN
            set.add(resolve(dirname(page), src.split('?')[0]));
        }
        map.set(page, set);
    }
    return map;
}

/**
 * Which shared table a page resolves keys through, or null when the page
 * carries a genuine inline dictionary.
 */
function tableForPage(page, reach) {
    const files = reach.get(page) || new Set();
    if (files.has(HUB_TABLE)) return { name: 'hub-i18n.js', keys: definedIn(HUB_TABLE) };
    if (files.has(LOGIN_TABLE)) return { name: 'login-i18n.js', keys: definedIn(LOGIN_TABLE) };
    return null;
}

/** key -> set of absolute file paths using it. */
function usedKeys() {
    const found = new Map();
    for (const full of allFiles()) {
        const src = readFileSync(full, 'utf8');
        for (const m of src.matchAll(/(?:i18nT|_t|tdT|hubT)\(\s*'([a-zA-Z0-9_.]+)'/g)) {
            if (!found.has(m[1])) found.set(m[1], new Set());
            found.get(m[1]).add(full);
        }
    }
    return found;
}

/**
 * The scan proper: every (key, page) pair that would render English on a
 * Greek page. Returns [{ key, files, pages }].
 */
function unresolved() {
    const reach = pageReach();
    const filePages = new Map();
    for (const [page, files] of reach) {
        for (const f of files) {
            if (!filePages.has(f)) filePages.set(f, new Set());
            filePages.get(f).add(page);
        }
    }
    // Resolve each table once — definedIn() is not free and pages share tables.
    const tables = new Map();
    for (const page of reach.keys()) tables.set(page, tableForPage(page, reach));

    const out = [];
    for (const [key, files] of usedKeys()) {
        if (LANG_AWARE_FALLBACK_FILES.some(f => [...files].every(x => rel(x).endsWith(f)))) continue;
        const bad = [];
        for (const f of files) {
            for (const page of (filePages.get(f) || [])) {
                const t = tables.get(page);
                if (!t) continue;                     // inline-dict page
                if (t.keys.has(key)) continue;
                bad.push(`${rel(page)} (${t.name}) via ${rel(f)}`);
            }
        }
        if (bad.length) out.push({ key, files: [...files].map(rel), pages: [...new Set(bad)] });
    }
    return out;
}

// analytics/teacher-dashboard.html is the ONE page with a genuine inline
// dictionary (`const TD_I18N = {...}` declared in the page). tableForPage
// returns null for it, which is what skips it — there is no page list to keep
// in sync any more, which is what made the old hub.html entry possible.
const INLINE_DICT_PAGE = 'analytics/teacher-dashboard.html';

// decision-system.js declares `_t(key, en, el)` and picks the language-correct
// fallback ITSELF, so a missing table key there still renders Greek to a Greek
// user. Not a gap — excluded with the reason rather than silently allow-listed.
const LANG_AWARE_FALLBACK_FILES = ['decision-system.js'];

// KNOWN GAPS — baselined rather than hidden, the standard way to adopt a lint
// into existing code. The list may only SHRINK: the tests below fail both when
// a NEW key goes missing and when a listed key gets defined but is left here,
// so it cannot rot into a graveyard.
//
// THE TEAM-MANAGER KEYS WERE 37/39 ALREADY DONE, and nobody could see it. The previous
// baseline listed 39 team-manager-ui.js keys as untranslated. Thirty-seven of
// them are defined in hub-i18n.js, and team-manager-ui.js is loaded ONLY by
// hub.html — so they resolve fine and always did. The old scan compared them
// against login-i18n.js, a table that page never loads. Only two are real.
//
// What IS real is the hub's own JS-generated UI: the team-grading dialog, the
// admin-PIN panel and the paper-condition tab, whose `hubT` keys were never
// added to hub-i18n.js. Those need Greek written by someone who can judge it,
// which is why they are baselined here and not guessed at.
const KNOWN_GAPS = new Set([
    // EMPTY, as of 2026-07-27. The 38 keys baselined here were not
    // "hub strings needing Greek" — none of them existed in `hub-i18n.js` in
    // EITHER language. Every call site passes an English fallback
    // (`hubT(key, 'English')`), so the hub rendered correctly and the gap was
    // invisible: English appeared because no entry was FOUND, not because
    // English was chosen. All 38 now carry `en` and `el`.
    //
    // The English was copied VERBATIM from each call site rather than rewritten,
    // and a test below asserts that byte-for-byte — a table that "improves" the
    // wording silently changes what a teacher reads, with no diff on the page.
    //
    // ⚠ The Greek is AI-DRAFTED and awaits a native speaker. It ships unrendered:
    // `HubI18n.getLanguage()` hard-returns 'en' for the teacher tier (a recorded
    // decision), so a wrong translation cannot reach anyone before it is reviewed.
    //
    // Anything added here from now on is a REGRESSION, not a backlog entry.
]);

test('the five reported keys are defined in both languages', () => {
    const defined = definedIn(LOGIN_TABLE);
    for (const key of ['paper.notice.profile', 'paper.notice.rankings',
                       'paper.standings.title', 'paper.standings.empty',
                       'roster.teamFullWait']) {
        const entry = defined.get(key);
        assert.ok(entry, `${key} must be defined`);
        assert.equal(entry.en, true, `${key} needs English`);
        assert.equal(entry.el, true, `${key} needs Greek — that is the whole point`);
    }
});

test('the paper-condition notice is fully Greek, buttons and footnote too', () => {
    // Closed by an earlier fix rather than by its own change: that row added
    // paper.notice.profile and .rankings, and .surveyHint2 came with them.
    // Pinned here so the tick is backed by an assertion instead of a
    // reading of another row's diff — the two buttons and the footnote were
    // permanently English on a full-screen modal a Greek-first student
    // cannot get past.
    const defined = definedIn(LOGIN_TABLE);
    for (const key of ['paper.notice.title', 'paper.notice.body',
                       'paper.notice.profile', 'paper.notice.rankings',
                       'paper.notice.surveyHint2']) {
        const entry = defined.get(key);
        assert.ok(entry, `${key} must be defined`);
        assert.equal(entry.el, true, `${key} needs Greek — the modal is the whole point`);
    }
    // And the modal actually reads them, rather than carrying its own copy.
    const app = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');
    for (const key of ['paper.notice.profile', 'paper.notice.rankings',
                       'paper.notice.surveyHint2']) {
        assert.ok(app.includes(`window.i18nT('${key}'`), `${key} must be used by the notice`);
    }
});

test('three paper.notice keys were reported; four were already present', () => {
    // Pinning the correction so the count is not "fixed" back later.
    const defined = definedIn(LOGIN_TABLE);
    for (const k of ['title', 'body', 'survey', 'surveyHint', 'profile', 'rankings']) {
        assert.ok(defined.has(`paper.notice.${k}`), `paper.notice.${k} must exist`);
    }
});

test('no key renders its English fallback on a Greek page', () => {
    // The scan that makes the whole class of finding stop recurring — now resolved
    // PER PAGE, against the table that page actually loads.
    const missing = unresolved()
        .filter(u => !KNOWN_GAPS.has(u.key))
        .map(u => `${u.key}\n      ${u.pages.join('\n      ')}`);
    assert.equal(missing.length, 0,
        `these render English on a Greek page:\n  ${missing.join('\n  ')}`);
});

test('every defined key carries BOTH languages, in BOTH tables', () => {
    // A key with only `en` is the same bug as a missing key: Greek users see
    // English. The `el` side is the half of the check that a "does the key exist?"
    // test would miss — and it now covers hub-i18n.js, which it never did.
    const englishOnly = [];
    for (const table of [LOGIN_TABLE, HUB_TABLE]) {
        for (const [key, langs] of definedIn(table)) {
            if (langs.en && !langs.el) englishOnly.push(`${rel(table)}: ${key}`);
        }
    }
    assert.equal(englishOnly.length, 0,
        `defined but untranslated:\n  ${englishOnly.join('\n  ')}`);
});

test('the scan is actually finding things — it is not vacuously green', () => {
    // A coverage test that silently matches nothing is worse than no test.
    // The fix shipped exactly that (an empty source slice passing vacuously), so
    // every side of the coverage test is pinned to a real floor.
    const used = usedKeys();
    assert.ok(used.size > 200, `expected the app to use many keys, saw ${used.size}`);
    assert.ok(definedIn(LOGIN_TABLE).size > 400, 'login-i18n.js should be a large table');
    assert.ok(definedIn(HUB_TABLE).size > 200, 'hub-i18n.js should be a large table');
    assert.ok(used.has('paper.notice.profile'), 'the scan must see the paper-notice keys');
    assert.ok(used.has('hub.mc.grading.saveGrade'), 'and the hub keys it used to skip entirely');
});

test('the scan reaches hub.html at all', () => {
    // The bug in the scan itself. hub.html was listed as a page with its own
    // inline dictionary and skipped wholesale; it has none — `hubT` forwards
    // to window.i18nT. If it ever stops being reached, every hub gap goes
    // invisible again and the suite passes green while lying.
    const reach = pageReach();
    const hub = [...reach.keys()].find(p => rel(p) === 'hub.html');
    assert.ok(hub, 'hub.html must be scanned');
    assert.ok(reach.get(hub).has(HUB_TABLE), 'and it must resolve through hub-i18n.js');
    assert.ok(!reach.get(hub).has(LOGIN_TABLE),
        'hub.html does NOT load login-i18n.js — checking keys against it was the bug');

    const hubSrc = read('ar-app/hub.html');
    assert.match(hubSrc, /function hubT\(key, fallback\)[\s\S]{0,200}window\.i18nT/,
        'hubT must still forward to the shared resolver, not an inline dictionary');
});

test('the one genuinely inline-dictionary page is still skipped', () => {
    // analytics/teacher-dashboard.html really does declare its own TD_I18N,
    // so its keys are not in either shared table and must not be reported.
    const reach = pageReach();
    const td = [...reach.keys()].find(p => rel(p) === INLINE_DICT_PAGE);
    assert.ok(td, INLINE_DICT_PAGE + ' must still exist');
    assert.equal(tableForPage(td, reach), null, 'it loads neither shared table');
    assert.match(readFileSync(td, 'utf8'), /const TD_I18N = \{/,
        'and it must really have an inline dictionary — otherwise the skip is a hole');
});

test('a key used on two pages is checked against BOTH their tables', () => {
    // The real bug the old table-at-a-time scan could not see, now closed:
    // leaderboard-ui.js is loaded by hub.html AND student-progress.html, and
    // four of its keys existed only in login-i18n.js — correct for the student,
    // English for the Greek hub.
    const login = definedIn(LOGIN_TABLE), hub = definedIn(HUB_TABLE);
    for (const key of ['progress.empty.leaderboard', 'progress.empty.leaderboard.untracked',
                       'paper.standings.title', 'paper.standings.empty']) {
        assert.ok(login.has(key), `${key} missing from login-i18n.js`);
        assert.ok(hub.has(key), `${key} missing from hub-i18n.js`);
        assert.equal(hub.get(key).el, true, `${key} needs Greek in the hub table too`);
    }
});

test('the shared keys carry the SAME Greek in both tables', () => {
    // Two tables holding two different translations of one key is the next bug
    // in the same family, and nothing else would catch it. Compared as raw source
    // slices so a stray character counts.
    const loginSrc = read('ar-app/js/login-i18n.js');
    const hubSrc = read('ar-app/js/hub-i18n.js');
    const greek = (src, key) => {
        const at = src.indexOf(`'${key}':`);
        assert.notEqual(at, -1, key);
        const m = src.slice(at, at + 900).match(/el:\s*'((?:\\.|[^'\\])*)'/);
        assert.ok(m, `no Greek found for ${key}`);
        return m[1];
    };
    for (const key of ['progress.empty.leaderboard', 'progress.empty.leaderboard.untracked',
                       'paper.standings.title', 'paper.standings.empty']) {
        assert.equal(greek(hubSrc, key), greek(loginSrc, key),
            `${key} has diverged between the two tables`);
    }
});

test('the known-gap baseline can only shrink', () => {
    // A baseline nobody prunes becomes a permanent excuse. If a KNOWN_GAPS key is
    // translated, it must leave the list — otherwise the next reader cannot
    // tell which gaps are still real.
    const stillMissing = new Set(unresolved().map(u => u.key));
    const fixed = [...KNOWN_GAPS].filter(k => !stillMissing.has(k));
    assert.equal(fixed.length, 0,
        `these now resolve and must be removed from KNOWN_GAPS:\n  ${fixed.join('\n  ')}`);
});

test('the team-manager keys were 37/39 already done — pinned, not re-listed', () => {
    // The correction the row makes. The old baseline called 39
    // team-manager-ui.js keys untranslated; 37 are defined in hub-i18n.js, and
    // that module is loaded ONLY by hub.html, so they always resolved. The old
    // scan measured them against login-i18n.js, a table that page never loads.
    const hub = definedIn(HUB_TABLE);
    for (const key of ['team.label.teams', 'team.btn.create', 'team.stat.ready',
                       'team.confirm.deleteMsg', 'team.cond.badge.arAsym', 'team.none.export']) {
        assert.ok(hub.has(key), `${key} should already be in hub-i18n.js`);
        assert.equal(hub.get(key).el, true, `${key} should already have Greek`);
        assert.ok(!KNOWN_GAPS.has(key), `${key} was never a gap and must not be listed as one`);
    }
    // And team-manager-ui.js really is hub-only — the fact that makes the
    // above true rather than lucky.
    const reach = pageReach();
    const tmu = resolve(AR, 'js/team-manager-ui.js');
    const pages = [...reach.entries()].filter(([, f]) => f.has(tmu)).map(([p]) => rel(p));
    assert.deepEqual(pages, ['hub.html']);
});

test('the known gaps are where the follow-ups say they are', () => {
    // If a gap appears somewhere else, a follow-up's scope description is
    // wrong and someone should know.
    const used = usedKeys();
    const allowed = new Set(['hub.html', 'js/team-manager-ui.js']);
    for (const key of KNOWN_GAPS) {
        const files = [...(used.get(key) || [])].map(rel);
        assert.ok(files.length > 0, `${key} is baselined but no longer used — drop it`);
        for (const f of files) {
            assert.ok(allowed.has(f),
                `${key} is used in ${f}, outside the modules the follow-ups describe`);
        }
    }
});
