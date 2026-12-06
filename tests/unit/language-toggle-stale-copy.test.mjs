/**
 * Three places in the student app that stayed in the old language after
 * the EN/EL toggle, and one that was never translated at all.
 *
 * The toggle re-applies every static [data-i18n] attribute, so anything the
 * attribute walker can reach flips correctly. The four below could not be reached:
 * they are written from JavaScript, into elements with no data-i18n, by
 * functions that setLanguage did not re-run.
 *
 *   • #task-type, the genre badge above the writing form. Not translated in
 *     ANY language — it showed the author's raw slug, "GUEST INCIDENT REPORT",
 *     on a screen where every other word is translated.
 *
 *   • #team-members-info, which holds one of two unrelated messages.
 *
 *   • #consent-status-text on the landing screen, written from i18nT by a
 *     function nothing re-ran.
 *
 * TWO THINGS HERE ARE EASY TO GET WRONG, and both are pinned below.
 *
 * (1) THE BADGE MUST NOT UPPERCASE IN JAVASCRIPT. .task-badge already carries
 *     text-transform:uppercase, so String.prototype.toUpperCase was redundant
 *     for English — and wrong for Greek, which drops accents in all-caps.
 *     toUpperCase keeps the tonos ("Έκθεση" → "ΈΚΘΕΣΗ"); browsers implement
 *     the language-specific rule for CSS text-transform. The casing therefore
 *     belongs to the stylesheet, and the test asserts BOTH halves — no
 *     toUpperCase in the writer, and the rule still present in the CSS. Fixing
 *     one without the other gives lower-case badges or accented capitals.
 *
 * (2) #team-members-info CANNOT BE RE-STAMPED WITH ONE STRING. Its two
 *     messages are "You will be the team captain!" and "Members: 2/4";
 *     whichever you pick on a toggle overwrites the other, and the element's
 *     text does not say which one it currently holds. So the state is recorded
 *     and replayed. The test drives a joiner through a toggle and asserts they
 *     are not suddenly told they are the captain.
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
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');
const INDEX = readFileSync(resolve(repo, 'ar-app', 'index.html'), 'utf8');
const CSS = readFileSync(resolve(repo, 'ar-app', 'app-styles.css'), 'utf8');
const I18N = readFileSync(resolve(repo, 'ar-app', 'js', 'login-i18n.js'), 'utf8');

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function member(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = APP.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return APP.slice(at, i + 1).trim();
}

/** The REAL translation for a key, straight out of login-i18n.js. */
function real(key, lang) {
    const at = I18N.indexOf("'" + key + "'");
    assert.notEqual(at, -1, key + ' is not in login-i18n.js');
    const seg = I18N.slice(at, at + 900);
    const re = new RegExp(lang + ":\\s*('((?:[^'\\\\]|\\\\.)*)'|\"((?:[^\"\\\\]|\\\\.)*)\")");
    const m = re.exec(seg);
    assert.ok(m, 'no ' + lang + ' text for ' + key);
    return (m[2] !== undefined ? m[2] : m[3]).replace(/\\'/g, "'").replace(/\\"/g, '"');
}

/**
 * Run the real writers against a minimal DOM, with a real i18nT.
 */
function studentApp(lang) {
    const els = {};
    const el = (id) => (els[id] = els[id] || { id, textContent: '' });
    // Pre-create the ones under test so a writer that silently no-ops on a
    // missing element cannot pass by accident.
    ['task-type', 'team-members-info'].forEach(el);

    const sandbox = {
        document: { getElementById: (id) => els[id] || null },
        i18nT: (key, fallback) => {
            try { return real(key, sandbox.lang); } catch (_) { return fallback; }
        },
        lang
    };

    const src = [member('_renderTaskTypeBadge(type)'),
                 member('_setTeamMembersInfo(state)'),
                 member('_retranslateTeamMembersInfo()')].join('\n');
    const C = new Function('document', 'window', 'return class S {\n' + src + '\n}')(
        sandbox.document, sandbox);
    return { app: new C(), els, setLang: (l) => { sandbox.lang = l; } };
}

// ---------------------------------------------------------------------------
// The genre badge.
// ---------------------------------------------------------------------------

test('the genre badge is translated, not the raw slug', () => {
    const { app, els } = studentApp('el');
    app._renderTaskTypeBadge('guest_incident_report');
    assert.equal(els['task-type'].textContent, real('taskType.guest_incident_report', 'el'));
    assert.notEqual(els['task-type'].textContent, 'guest incident report');
});

test('and in English it reads as a label, not a slug', () => {
    const { app, els } = studentApp('en');
    app._renderTaskTypeBadge('guest_incident_report');
    assert.equal(els['task-type'].textContent, real('taskType.guest_incident_report', 'en'));
    assert.ok(!els['task-type'].textContent.includes('_'));
});

test('the Greek label keeps its accents — the badge does NOT uppercase', () => {
    // The whole point of (1). If the assertion ever fails with an all-caps value, the
    // JS uppercasing is back and Greek capitals are being formed wrongly.
    const { app, els } = studentApp('el');
    app._renderTaskTypeBadge('decision_report');
    const shown = els['task-type'].textContent;
    assert.equal(shown, real('taskType.decision_report', 'el'));
    assert.notEqual(shown, shown.toUpperCase(), 'the badge was uppercased in JavaScript');
    assert.match(shown, /[άέήίόύώΆΈΉΊΌΎΏ]/, 'expected an accented Greek label to test with');
});

test('the writer contains no toUpperCase at all', () => {
    assert.ok(!/toUpperCase/.test(strip(member('_renderTaskTypeBadge(type)'))),
        'casing belongs to the stylesheet, which applies the Greek rule');
});

test('.task-badge still uppercases in CSS', () => {
    // The other half. Dropping toUpperCase is only correct while the CSS rule holds.
    const at = CSS.indexOf('.task-badge {');
    assert.notEqual(at, -1, '.task-badge rule is gone');
    const rule = CSS.slice(at, CSS.indexOf('}', at));
    assert.match(rule, /text-transform:\s*uppercase/,
        'the badge no longer uppercases anywhere — JS stopped and CSS never started');
});

test('the badge element really carries that class', () => {
    const at = INDEX.indexOf('id="task-type"');
    assert.notEqual(at, -1, '#task-type is gone');
    const tag = INDEX.slice(INDEX.lastIndexOf('<', at), INDEX.indexOf('>', at));
    assert.match(tag, /class="[^"]*\btask-badge\b/);
});

test('an unknown slug degrades to the de-slugged English it showed before', () => {
    // Scenario authors add genres. An untranslated one must not render a raw
    // key or an empty badge.
    const { app, els } = studentApp('el');
    app._renderTaskTypeBadge('some_new_genre_nobody_translated');
    assert.equal(els['task-type'].textContent, 'some new genre nobody translated');
});

test('a missing or empty type leaves the badge blank, not "undefined"', () => {
    const { app, els } = studentApp('en');
    app._renderTaskTypeBadge(undefined);
    assert.equal(els['task-type'].textContent, '');
    app._renderTaskTypeBadge(null);
    assert.equal(els['task-type'].textContent, '');
});

test('every genre the scenarios actually use has a translation', () => {
    // Measured against the shipped scenario data, so adding a genre without a
    // label is caught here rather than by a student seeing a slug.
    const have = new Set([...I18N.matchAll(/'taskType\.([a-z0-9_]+)'/g)].map((m) => m[1]));
    const found = new Set();
    for (const f of ['app.js']) {
        const s = readFileSync(resolve(repo, 'ar-app', f), 'utf8');
        for (const m of s.matchAll(/writingTask["']?\s*:\s*\{/g)) {
            const win = s.slice(m.index, m.index + 800);
            const t = /["']?(?:type|genre)["']?\s*:\s*["']([^"']+)["']/.exec(win);
            if (t) found.add(t[1].toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''));
        }
    }
    const missing = [...found].filter((t) => !have.has(t));
    assert.deepEqual(missing, [], 'writing-task genres with no label: ' + missing.join(', '));
});

test('every taskType label exists in BOTH languages', () => {
    const keys = [...new Set([...I18N.matchAll(/'taskType\.([a-z0-9_]+)'/g)].map((m) => m[1]))];
    assert.ok(keys.length >= 20, 'expected the genre vocabulary, found ' + keys.length);
    for (const k of keys) {
        const en = real('taskType.' + k, 'en');
        const el = real('taskType.' + k, 'el');
        assert.ok(en.trim().length > 0, 'taskType.' + k + ' has empty English');
        assert.ok(el.trim().length > 0, 'taskType.' + k + ' has empty Greek');
        assert.notEqual(el, en, 'taskType.' + k + ' Greek is a copy of the English');
    }
});

// ---------------------------------------------------------------------------
// #team-members-info — the two-message element.
// ---------------------------------------------------------------------------

test('there is exactly ONE writer for #team-members-info', () => {
    // Two writers is how it became untranslatable. A third would reintroduce
    // the problem.
    // Counted as ELEMENT LOOKUPS, not as assignment lines: the writer reads the
    // element once and assigns through a local, so a line-oriented count sees
    // zero writers and passes for the wrong reason.
    const lookups = strip(APP).match(/getElementById\('team-members-info'\)/g) || [];
    assert.equal(lookups.length, 1,
        'expected a single place to reach that element, found ' + lookups.length);
    assert.ok(strip(member('_setTeamMembersInfo(state)')).includes("getElementById('team-members-info')"),
        'the one writer is not _setTeamMembersInfo');
    // And it does assign text there.
    assert.match(strip(member('_setTeamMembersInfo(state)')), /el\.textContent\s*=/);
});

test('the captain message is translated on the way in', () => {
    const { app, els } = studentApp('el');
    app._setTeamMembersInfo({ kind: 'captain' });
    assert.equal(els['team-members-info'].textContent, real('onboard.captainMsg', 'el'));
});

test('the member count is translated and keeps its numbers', () => {
    const { app, els } = studentApp('el');
    app._setTeamMembersInfo({ kind: 'count', count: 2, maxSize: 4 });
    assert.equal(els['team-members-info'].textContent, real('onboard.teamMembers', 'el') + ' 2/4');
});

test('an unconfigured team shows a bare count, no "/null"', () => {
    const { app, els } = studentApp('en');
    app._setTeamMembersInfo({ kind: 'count', count: 3, maxSize: null });
    assert.equal(els['team-members-info'].textContent, 'Members: 3');
});

test('a JOINER toggling language is not told they are the captain', () => {
    // The failure mode of the obvious one-line fix. The assertion below is the one that
    // distinguishes replaying state from re-stamping a chosen string.
    const { app, els, setLang } = studentApp('en');
    app._setTeamMembersInfo({ kind: 'count', count: 2, maxSize: 4 });
    setLang('el');
    app._retranslateTeamMembersInfo();
    assert.equal(els['team-members-info'].textContent, real('onboard.teamMembers', 'el') + ' 2/4');
    assert.notEqual(els['team-members-info'].textContent, real('onboard.captainMsg', 'el'));
});

test('a CAPTAIN toggling language does not lose the prompt to "Members: 0"', () => {
    // The mirror image, and the other way round the one-line fix fails.
    const { app, els, setLang } = studentApp('en');
    app._setTeamMembersInfo({ kind: 'captain' });
    setLang('el');
    app._retranslateTeamMembersInfo();
    assert.equal(els['team-members-info'].textContent, real('onboard.captainMsg', 'el'));
    assert.ok(!/\d/.test(els['team-members-info'].textContent), 'a count leaked into the captain prompt');
});

test('re-translating before any team is known does nothing', () => {
    // setLanguage runs on the landing screen too, long before a team exists.
    // Painting "Members: undefined" into a hidden panel would be a new bug.
    const { app, els } = studentApp('el');
    app._retranslateTeamMembersInfo();
    assert.equal(els['team-members-info'].textContent, '');
});

test('the toggle survives being used twice, in both directions', () => {
    const { app, els, setLang } = studentApp('en');
    app._setTeamMembersInfo({ kind: 'count', count: 1, maxSize: 3 });
    setLang('el'); app._retranslateTeamMembersInfo();
    setLang('en'); app._retranslateTeamMembersInfo();
    assert.equal(els['team-members-info'].textContent, 'Members: 1/3');
    setLang('el'); app._retranslateTeamMembersInfo();
    assert.equal(els['team-members-info'].textContent, real('onboard.teamMembers', 'el') + ' 1/3');
});

// ---------------------------------------------------------------------------
// Wiring: setLanguage has to actually call the three re-translators.
// ---------------------------------------------------------------------------

test('setLanguage re-translates all three surfaces', () => {
    const s = strip(member('setLanguage(lang)'));
    assert.match(s, /_retranslateTeamMembersInfo\(\)/, 'the members line is not re-translated');
    assert.match(s, /updateConsentManagementUI\(\)/, 'the consent line is not re-translated');
    assert.match(s, /_renderTaskTypeBadge\(/, 'the genre badge is not re-translated');
});

test('the badge re-stamp is guarded by a remembered type', () => {
    // setLanguage runs on screens where no writing task has ever opened.
    // Calling the writer with undefined there would blank a badge that is not
    // showing, which is harmless — but the guard also documents that the type
    // is state, not something re-derivable from the DOM.
    const s = strip(member('setLanguage(lang)'));
    assert.match(s, /if \(this\._taskTypeShown\) this\._renderTaskTypeBadge\(this\._taskTypeShown\)/);
    assert.match(strip(member('_renderTaskTypeBadge(type)')), /this\._taskTypeShown = type/,
        'the writer does not record the type it painted');
});

test('the consent re-translate cannot break the toggle', () => {
    // updateConsentManagementUI is a free function reaching into the DOM and
    // into ConsentManager. If it throws, the language toggle must still finish
    // — a half-applied toggle is worse than a stale consent line.
    const s = strip(member('setLanguage(lang)'));
    const at = s.indexOf('updateConsentManagementUI()');
    const line = s.slice(s.lastIndexOf('\n', at), s.indexOf('\n', at));
    assert.match(line, /try \{/, 'not guarded');
    assert.match(line, /catch/, 'not guarded');
});

test('the consent writer itself translates both of its states', () => {
    const s = strip(APP);
    const at = s.indexOf('function updateConsentManagementUI()');
    assert.notEqual(at, -1, 'updateConsentManagementUI is gone — renamed?');
    const body = s.slice(at, at + 1400);
    assert.match(body, /i18nT\('app\.consentStatus\.guest'/);
    assert.match(body, /i18nT\('app\.consentStatus\.active'/);
    for (const k of ['app.consentStatus.guest', 'app.consentStatus.active']) {
        assert.notEqual(real(k, 'el'), real(k, 'en'), k + ' has no distinct Greek');
    }
});
