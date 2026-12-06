/**
 * The 38 hub keys that were REFERENCED but never DEFINED.
 *
 * THE ROW'S PREMISE WAS WRONG, and checking it changed the work. It reads
 * *"36–38 Greek hub strings"*, i.e. entries carrying English and awaiting a
 * translation. **None of the 38 existed in `hub-i18n.js` in either language.**
 *
 * Every call site passes an English fallback — `hubT('hub.pp.grade', 'Writing
 * grade')` — so the hub rendered correctly in English and the gap was
 * invisible. English appeared because no entry was **found**, not because
 * English was **chosen**. A Greek hub would have shown exactly the same
 * English, and nothing anywhere would have said so.
 *
 * TWO PROPERTIES ARE PINNED HERE, and the first is the one with teeth:
 *
 *   1. THE ENGLISH IN THE TABLE IS THE CALL SITE'S FALLBACK, BYTE FOR BYTE.
 *      Copying a string into a table is an invitation to improve it — and an
 *      "improved" table entry silently replaces what the teacher reads, with
 *      no diff anywhere near the page. Curly apostrophes, the `—` in
 *      "estimate — no answer key", the ellipsis in "Refreshing roster…": all
 *      of it must match. The test compares against the fallbacks parsed out
 *      of `hub.html` and `team-manager-ui.js` themselves.
 *
 *   2. EVERY ONE OF THEM NOW CARRIES GREEK.
 *
 * ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER. That is recorded in
 * the table, in the PR, and here. It ships **unrendered**: `getLanguage()`
 * hard-returns `'en'` for the teacher tier (a recorded decision), so a clumsy
 * translation cannot reach a teacher before it has been read by someone who
 * can judge it. Every key the hub's call sites reference now resolves in the
 * table, so a new undefined key is a regression rather than a backlog entry.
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

/**
 * The 38 keys the row closed, by the panel they belong to, less two that went
 * with the second grading pop-up: grade and feedback are one dialog since R18
 * (user test, 3 Dec 2026), so 'hub.mc.grading.next' and
 * 'hub.mc.grading.feedbackTitle' have no call site and no table entry.
 */
const PANELS = {
    'the paper-arm banner': ['team.paper.banner.title', 'team.paper.banner.body'],
    'the team-grading dialog': [
        'hub.mc.grading.teamNote', 'hub.mc.grading.teamUnnamed', 'hub.mc.grading.submissions',
        'hub.mc.grading.submittedBy', 'hub.mc.grading.agFacts', 'hub.mc.grading.agOpen',
        'hub.mc.grading.agRoles', 'hub.mc.grading.agEstimate', 'hub.mc.grading.agSuggest',
        'hub.mc.grading.gradeTeamBtn', 'hub.mc.grading.enterTeamGradeSuggested',
        'hub.mc.grading.enterTeamGrade', 'hub.mc.grading.gradeTeamTitle',
        'hub.mc.grading.enterFeedback',
        'hub.mc.grading.saveGrade', 'hub.mc.grading.teamGraded'],
    'the paper-condition tab': [
        'hub.pp.intro3', 'hub.pp.refresh', 'hub.pp.empty2', 'hub.pp.grade',
        'hub.pp.notInRoster', 'hub.pp.gradePh', 'hub.pp.refreshing', 'hub.pp.refreshed'],
    'the admin-PIN panel': [
        'hub.admin.pin.isSet', 'hub.admin.pin.notSet', 'hub.admin.pin.adminOnly',
        'hub.admin.pin.invalid', 'hub.admin.pin.confirm', 'hub.admin.pin.set',
        'hub.admin.pin.saved', 'hub.admin.pin.failed'],
    'the condition-sync toasts': [
        'hub.mc.teams.condSyncFailed', 'hub.mc.settings.condSyncFailed'],
};
const KEYS = Object.values(PANELS).flat();

/** The live table, loaded the way the hub loads it. */
function table() {
    const ctx = {
        document: {
            addEventListener() {}, readyState: 'complete',
            querySelectorAll: () => [], querySelector: () => null, documentElement: {},
        },
        localStorage: { getItem: () => null, setItem() {} },
        console: { log() {}, warn() {}, error() {} },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/hub-i18n.js'), ctx);
    return ctx.HubI18n.map;
}

/**
 * The English fallback each call site passes, read from the SOURCE.
 *
 * Not a fixture. A hand-written copy of the strings is the same mistake as a
 * hand-written page list or a hand-counted 46 — it agrees with
 * the table because both came from the same typing, and stops describing the
 * page the moment the page changes. fallbacks() parses concatenated literals and
 * escapes so `\\'` in "student\\'s psychometrics" compares correctly.
 */
function fallbacks() {
    const out = new Map();
    for (const rel of ['ar-app/hub.html', 'ar-app/js/team-manager-ui.js']) {
        const s = read(rel);
        for (const key of KEYS) {
            if (out.has(key)) continue;
            const m = new RegExp(`(?:hubT|this\\._t)\\(\\s*'${key.replace(/\./g, '\\.')}'\\s*,`).exec(s);
            if (!m) continue;
            let i = m.index + m[0].length;
            const parts = [];
            for (;;) {
                while (i < s.length && /\s/.test(s[i])) i++;
                const q = s[i];
                if (q !== "'" && q !== '"' && q !== '`') break;
                i++;
                let buf = '';
                while (i < s.length) {
                    const c = s[i];
                    if (c === '\\') {
                        buf += ({ n: '\n', t: '\t', '\\': '\\', "'": "'", '"': '"', '`': '`', '\n': '' })[s[i + 1]]
                            ?? ('\\' + s[i + 1]);
                        i += 2; continue;
                    }
                    if (c === q) { i++; break; }
                    buf += c; i++;
                }
                parts.push(buf);
                let j = i;
                while (j < s.length && /\s/.test(s[j])) j++;
                if (s[j] === '+') { i = j + 1; continue; }
                break;
            }
            out.set(key, { text: parts.join(''), file: rel });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('all the row\'s keys are now defined — they were defined in NEITHER language', () => {
    const map = table();
    const missing = KEYS.filter((k) => !map[k]);
    assert.deepEqual(missing, [],
        `still referenced but undefined:\n  ${missing.join('\n  ')}`);
    assert.equal(KEYS.length, 36, 'the row is 38 keys less the two R18 retired; a changed count needs a changed row');
});

test('every one of them carries Greek', () => {
    const map = table();
    const noGreek = KEYS.filter((k) => !map[k] || typeof map[k].el !== 'string' || !map[k].el.trim());
    assert.deepEqual(noGreek, [],
        `defined but still English-only:\n  ${noGreek.join('\n  ')}`);
});

test('and the English is the call site\'s fallback, BYTE FOR BYTE', () => {
    // The one with teeth. Copying a string into a table invites improving it,
    // and an improved entry silently replaces what a teacher reads with no
    // diff near the page.
    const map = table();
    const found = fallbacks();
    const wrong = [];
    for (const k of KEYS) {
        const site = found.get(k);
        assert.ok(site, `${k}: no call site found — the key may have been renamed`);
        if (map[k].en !== site.text) {
            wrong.push(`${k} (${site.file})\n      table: ${JSON.stringify(map[k].en)}\n      site : ${JSON.stringify(site.text)}`);
        }
    }
    assert.deepEqual(wrong, [], `the table disagrees with the page:\n  ${wrong.join('\n  ')}`);
    assert.equal(found.size, 36, `parsed ${found.size} call sites, expected 36`);
});

test('a placeholder cannot be lost in translation', () => {
    // `{n}` in the suggested-grade prompt is substituted at render time. A
    // Greek string that dropped it would show the prompt with no number in it.
    const map = table();
    for (const k of KEYS) {
        const inEn = (map[k].en.match(/\{\w+\}/g) || []).sort().join(',');
        const inEl = (map[k].el.match(/\{\w+\}/g) || []).sort().join(',');
        assert.equal(inEl, inEn, `${k}: placeholders differ — en ${inEn || '(none)'}, el ${inEl || '(none)'}`);
    }
});

// ---------------------------------------------------------------------------
// The Greek ships unrendered, and that is what makes it safe to ship at all.
// ---------------------------------------------------------------------------

test('the teacher tier shows the Greek now, by the owner\'s decision', () => {
    // Until 2 Dec 2026 this pinned the hub to English, the safety argument
    // for landing AI-drafted Greek: "if the decision ever changes, the
    // strings need a native speaker BEFORE that change". The owner changed it
    // ("the teacher hub to be also in Greek"), and the pull request that
    // turned it on puts the most-seen Greek screens before the owner, a Greek
    // speaker, before he merges it. The table still marks the Greek as
    // AI-drafted (the test below).
    const src = read('ar-app/js/hub-i18n.js');
    assert.ok(!/function getLanguage\(\)\s*\{\s*return 'en';\s*\}/.test(src),
        'getLanguage() no longer pins English');
    const map = table();
    assert.ok(map['hub.pp.grade'].el, 'the Greek is present…');
    assert.notEqual(map['hub.pp.grade'].el, map['hub.pp.grade'].en, '…and is actually Greek');
});

test('the table says the Greek is unreviewed', () => {
    // A reviewer opening hub-i18n.js must not have to guess which entries a
    // person has read and which a model wrote.
    const src = read('ar-app/js/hub-i18n.js');
    assert.match(src, /AI-DRAFTED AND AWAITS A NATIVE SPEAKER/);
});

// ---------------------------------------------------------------------------
// No referenced key is undefined, and the gap cannot quietly reopen.
// ---------------------------------------------------------------------------

test('no hub key is referenced without being defined — a new undefined key is a regression now', () => {
    // Measured at the call sites, not in a baseline list: every key hub.html
    // and team-manager-ui.js pass to hubT / this._t must resolve in the table.
    const map = table();
    const missing = new Set();
    let refs = 0;
    for (const rel of ['ar-app/hub.html', 'ar-app/js/team-manager-ui.js']) {
        for (const m of read(rel).matchAll(/(?:\bhubT|this\._t)\(\s*'([a-zA-Z0-9_.]+)'/g)) {
            refs++;
            if (!map[m[1]]) missing.add(m[1]);
        }
    }
    assert.ok(refs > 300, `only ${refs} call sites parsed — the scan broke`);
    assert.deepEqual([...missing], [],
        `referenced but undefined in hub-i18n.js: ${[...missing].join(', ')}`);
});
