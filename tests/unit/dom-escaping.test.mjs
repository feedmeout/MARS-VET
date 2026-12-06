/**
 * DOM-escaping regression tests (no browser / emulator needed).
 *
 * Guards the stored-XSS fixes: team names and member names/emails come from
 * Firestore, which is anonymous-writable, yet render into the *teacher's*
 * dashboard and leaderboard. A team named `<img src=x onerror=...>` must never
 * reach innerHTML unescaped.
 *
 * Run via:  cd tests && npm run test:unit
 *
 * Two layers of protection:
 *   1. Behavioural — load the real UI modules and assert their escape helper
 *      neutralises an XSS payload.
 *   2. Source guard — assert the specific sinks that were vulnerable no longer
 *      interpolate the raw value (so a future edit can't silently reintroduce
 *      the hole at the same spot).
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const PAYLOAD = `<img src=x onerror=alert(1)>"'`;

// Load a `const X = { ... }` UI module in a sandbox (its methods reference
// window/document only at call time, so the literal evaluates cleanly) and
// hand back the object.
function loadModule(relPath, globalName) {
    const src = readFileSync(resolve(repo, relPath), 'utf8');
    const ctx = { window: {}, document: {}, console };
    vm.createContext(ctx);
    vm.runInContext(`${src}\nthis.__obj = ${globalName};`, ctx);
    return ctx.__obj;
}

for (const [relPath, name] of [
    ['ar-app/js/team-manager-ui.js', 'TeamManagerUI'],
    ['ar-app/js/leaderboard-ui.js', 'LeaderboardUI'],
]) {
    test(`${name}._esc neutralises an XSS payload`, () => {
        const mod = loadModule(relPath, name);
        assert.equal(typeof mod._esc, 'function', `${name}._esc must exist`);
        const out = mod._esc(PAYLOAD);
        assert.ok(!/[<>]/.test(out), 'angle brackets must be escaped');
        assert.ok(!out.includes('"'), 'double quotes must be escaped');
        assert.ok(!out.includes("'"), 'single quotes must be escaped');
        assert.equal(mod._esc(null), '');
        assert.equal(mod._esc(undefined), '');
    });
}

test('leaderboard-ui: team names are escaped at both render sinks', () => {
    const src = readFileSync(resolve(repo, 'ar-app/js/leaderboard-ui.js'), 'utf8');
    assert.ok(!src.includes('${team.displayName}'), 'student-view team name must be escaped');
    assert.ok(!src.includes('${team.teamName}'), 'teacher-view team name must be escaped');
    assert.match(src, /\$\{this\._esc\(team\.displayName\)\}/);
    assert.match(src, /\$\{this\._esc\(team\.teamName\)\}/);
});

test('team-manager-ui: team/member names escaped and delete handler uses dataset', () => {
    const src = readFileSync(resolve(repo, 'ar-app/js/team-manager-ui.js'), 'utf8');
    assert.ok(!src.includes('${team.name}</span>'), 'card team name must be escaped');
    assert.ok(!src.includes("confirmDeleteTeam('${team.id}', '${team.name}')"),
        'delete onclick must not embed the raw team name in a JS string');
    assert.match(src, /confirmDeleteTeam\(this\.dataset\.teamId, this\.dataset\.teamName\)/);
});

test('dashboard: student email / suggestion evidence are escaped, handlers use dataset', () => {
    const src = readFileSync(resolve(repo, 'ar-app/teacher-dashboard/dashboard.js'), 'utf8');
    assert.ok(!src.includes('${suggestion.evidence}'), 'suggestion evidence must be escaped');
    assert.ok(!src.includes("setStudentLevel('${profile.email}', this.value)"),
        'setStudentLevel onclick must not embed the raw email');
    assert.ok(!src.includes("acceptSuggestion('${suggestion.studentEmail}', '${suggestion.id}')"),
        'acceptSuggestion onclick must not embed the raw email');
    assert.match(src, /setStudentLevel\(this\.dataset\.email, this\.value\)/);
});

// Stored XSS in the teacher dashboard via a student-chosen
// team name. `groupId` is `sessionData.teamName` from the anonymous-writable
// `sessions` collection, and it reached the group card (text, data attribute
// AND an inline onclick JS string) plus the spatial map (onclick + title)
// completely unescaped. A team named `<img src=x onerror=...>` therefore ran
// script inside the TEACHER's authenticated dashboard.

test('dashboard._escapeHtml neutralises an XSS payload including single quotes', () => {
    const mod = loadModule('ar-app/teacher-dashboard/dashboard.js', 'Dashboard');
    assert.equal(typeof mod._escapeHtml, 'function', 'Dashboard._escapeHtml must exist');
    const out = mod._escapeHtml(PAYLOAD);
    assert.ok(!/[<>]/.test(out), 'angle brackets must be escaped');
    assert.ok(!out.includes('"'), 'double quotes must be escaped');
    // The single quote is the one that matters for the `selectGroup('...')`
    // JS-string context — _escapeHtml did not escape it before the fix.
    assert.ok(!out.includes("'"), 'single quotes must be escaped');
    assert.equal(mod._escapeHtml(null), '');
    assert.equal(mod._escapeHtml(undefined), '');
});

test('dashboard: student-controlled team name is escaped at the group-card and spatial-map sinks', () => {
    const src = readFileSync(resolve(repo, 'ar-app/teacher-dashboard/dashboard.js'), 'utf8');

    // Group card (createGroupCardHTML): no raw team name in the data
    // attribute, the visible name, or the click handler's JS string.
    const cardStart = src.indexOf('createGroupCardHTML(groupId) {');
    assert.ok(cardStart > -1, 'createGroupCardHTML must still exist');
    const cardBody = src.slice(cardStart, src.indexOf('\n    },', cardStart));
    assert.ok(!cardBody.includes('${groupId}'),
        'createGroupCardHTML must not interpolate the raw groupId anywhere');
    assert.ok(cardBody.includes('${groupIdEsc}'), 'group card must render the escaped team name');

    // Spatial map (updateSpatialVisualization): same three contexts.
    const mapStart = src.indexOf('updateSpatialVisualization() {');
    assert.ok(mapStart > -1, 'updateSpatialVisualization must still exist');
    const mapBody = src.slice(mapStart, src.indexOf('\n    },', mapStart));
    assert.ok(!mapBody.includes('${group.id}'),
        'updateSpatialVisualization must not interpolate the raw group.id anywhere');

    // Neither sink may rebuild the inline JS-string handler.
    assert.ok(!src.includes("selectGroup('${groupId}')"),
        'group card onclick must not embed the raw team name in a JS string');
    assert.ok(!src.includes("selectGroup('${group.id}')"),
        'spatial-map onclick must not embed the raw team name in a JS string');
    // Both handlers read the value back from the parsed data-* attribute.
    assert.match(src, /onclick="Dashboard\.selectGroup\(this\.dataset\.groupId\)"/);
});
