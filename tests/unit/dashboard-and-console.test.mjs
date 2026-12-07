/**
 * Three smaller things, two of which a teacher or a student can see.
 *
 * 1. THE STUDENT'S WRITING WENT TO THE BROWSER CONSOLE. la-module's logEvent
 *    ended with `console.log('LA Event:', eventType, data)`, and `data` for a
 *    writing_submission is the full responseText, stored verbatim "for
 *    qualitative analysis". On a shared classroom tablet that means the next
 *    team to pick up the device can read the previous team's report out of
 *    the console, and any screen recording of a lesson captures it. The
 *    consent students gave covers the research record, not a console
 *    transcript of it.
 *
 * 2. A GROUP WHOSE SESSION ENDED NEVER LEFT THE DASHBOARD. Groups are keyed
 *    `teamName || id` everywhere they are created and looked up — including
 *    the stale-session branch fifteen lines earlier, which gets it
 *    right. The removal branch passed the raw doc id, so removeGroup deleted
 *    this.groups[<docId>], which never exists. The card stayed on screen and
 *    its progress and collaboration score stayed in the "Avg Progress" and
 *    "Avg Collab" KPIs for the rest of the lesson.
 *
 *    Fixing only the key would have been a second bug: four students share
 *    one card, and the first to finish would have taken the other three off
 *    the dashboard. A session is not a group.
 *
 * 3. A PER-RENDER CONSOLE LINE IN THE STUDENT APP. briefing-v2 announced
 *    "NEW render running" on every station render on every device. It dated
 *    from the rollout of that renderer, when whether it ran at all was the
 *    open question.
 *
 * Rewritten 3 Dec 2026 for the v3 station page: briefing-v2.js, and the
 * note in it recording the removed line, are gone. Case 9 now pins the same
 * property on the page that replaced it: js/brief-model.js and
 * js/briefing-v3.js hold no console call at all, and drawing a station (the
 * card, the shared brief, the team block, the words, the doorway) writes
 * nothing to the console. Cases 1 to 8 are unchanged.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): a console.log in
 * roleCard fails case 9.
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
const LA = read('ar-app/analytics/la-module.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const BV3 = read('ar-app/js/briefing-v3.js');
const MODEL = read('ar-app/js/brief-model.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

// ── 1. the console and the student's words ───────────────────────────────

test('the event log prints the type, not the payload', () => {
    const b = code(LA);
    assert.match(b, /console\.log\('LA Event:', eventType\);/);
    assert.ok(!/console\.log\('LA Event:', eventType, data\)/.test(b),
        "a writing_submission's data IS the student's report");
});

test('and nothing else in the module prints a payload either', () => {
    // The point is the student's words, not one line. Any console call in
    // the module that passes `data` or a response as an ARGUMENT would do the
    // same thing — string literals are stripped first, or "LA data synced to
    // server" reads as a leak and the check becomes noise nobody trusts.
    const b = code(LA)
        .replace(/'(?:[^'\\]|\\.)*'/g, "''")
        .replace(/"(?:[^"\\]|\\.)*"/g, '""')
        .replace(/`(?:[^`\\]|\\.)*`/g, '``');
    const leaks = (b.match(/console\.(log|info|debug)\([^)]*\b(data|responseText|response)\b[^)]*\)/g) || []);
    assert.deepEqual(leaks, []);
});

test('the record itself is untouched — this is about the console', () => {
    // responseText must still be stored. Removing it would destroy the
    // qualitative half of the study to fix a logging problem.
    assert.match(code(LA), /responseText: response,/);
});

// ── 2. the dashboard card that would not leave ───────────────────────────

test('a removed session is removed by the key groups are stored under', () => {
    const b = code(DASH);
    assert.ok(!/this\.removeGroup\(data\.id\);/.test(b),
        'the raw doc id is never a group key');
    assert.match(b, /this\.removeSession\(data\);/);
    const at = b.indexOf('removeSession(sessionData) {');
    assert.notEqual(at, -1);
    const fn = b.slice(at, b.indexOf('\n    },', at));
    assert.match(fn, /const groupId = sessionData\.teamName \|\| sessionData\.id;/,
        'the same expression updateGroup and the stale branch both use');
});

test('one member finishing does not clear the whole team', () => {
    const b = code(DASH);
    const at = b.indexOf('removeSession(sessionData) {');
    const fn = b.slice(at, b.indexOf('\n    },', at));
    assert.match(fn, /\.filter\(\(s\) => \(s\.id \|\| s\.sessionId\) !== key\)/,
        'drop that session');
    assert.match(fn, /if \(!group\.sessions \|\| group\.sessions\.length === 0\) \{\s*this\.removeGroup\(groupId\);/,
        'and only remove the group when the last one goes');
});

test('the session key matches the one updateGroup dedupes on', () => {
    // If the two ever diverge, a doc that arrived as `added` under one key
    // and leaves as `removed` under another would never be dropped.
    const b = code(DASH);
    assert.match(b, /const _sessionKey = sessionData\.id \|\| sessionData\.sessionId \|\| null;/);
    const at = b.indexOf('removeSession(sessionData) {');
    const fn = b.slice(at, b.indexOf('\n    },', at));
    assert.match(fn, /const key = sessionData\.id \|\| sessionData\.sessionId \|\| null;/);
});

test('the KPIs are refreshed, since they average over the same map', () => {
    const b = code(DASH);
    const at = b.indexOf('removeSession(sessionData) {');
    const fn = b.slice(at, b.indexOf('\n    },', at));
    assert.match(fn, /this\.renderGroups\(\);/);
    assert.match(fn, /this\.updateKPIs\(\);/);
});

test('removeGroup kept its docblock', () => {
    // dashboard.js is an object literal, not a class. Inserting a method
    // between a docblock and the method it documents is a silent way to
    // mislabel both.
    const at = DASH.indexOf('removeGroup(groupId) {');
    assert.notEqual(at, -1);
    const before = DASH.slice(Math.max(0, at - 420), at);
    assert.match(before, /Remove a group\. Also resolves any open alerts/);
});

// ── 3. the per-render line ───────────────────────────────────────────────

test('the briefing no longer announces itself on every render', () => {
    for (const [name, src] of [['briefing-v3.js', BV3], ['brief-model.js', MODEL]]) {
        assert.ok(!/console\.\w+\(/.test(code(src)), name + ' writes to the console');
    }
    // Draw a station with a console that records every call.
    const said = [];
    const spy = new Proxy({}, { get: (t, k) => (...a) => said.push(k + ': ' + a.join(' ')) });
    const body = { innerHTML: '', querySelector: () => null };
    let built = false;
    const strip = {
        hidden: true,
        set innerHTML(v) { built = /bv3-strip-body/.test(v); },
        querySelector: (sel) => (!built ? null : sel === '.bv3-strip-body' ? body : sel === '.bv3-strip-live' ? { textContent: '' } : null),
    };
    const door = { innerHTML: '' };
    const ctx = {
        console: spy, Date,
        document: { addEventListener() {}, getElementById: (id) => ({ 'rashomon-timeline-panel': strip, 'scene-doorway': door }[id] || null) },
        CASES: { trackExclusiveInfoViewed() {} },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), ctx);
    const loc = { sceneImage: 'images/x.svg', content: {
        roleExclusiveInfo: { navigator: { en: 'NAVIGATOR ONLY: The van left at 7:12 PM.' } },
        narrativePerspectives: { navigator: { timeframe: { en: '19:00' }, keyDetail: { en: 'TES-12.' } } },
        vocabulary: [{ term: 'superheat', definition: { en: 'Heat above boiling.' } }],
    } };
    const app = {
        currentLanguage: 'en', currentRole: 'navigator', currentLocationIndex: 0, currentScenario: { id: 'c-01' },
        casesEnabled: true, _getEffectiveRoles: () => ['navigator'], _isGuestSolo: () => false, _hasResearchArm: () => true,
    };
    const V = ctx.MarsBriefingV3;
    assert.ok(V.roleCard(app, loc) && V.teamBrief(app, loc) && V.words(app, loc.content.vocabulary), 'the station draws');
    V.renderStrip(app, loc, { order: ['navigator', 'narrator', 'recorder', 'critic'], shared: [], covered: [], mine: ['navigator'], demo: false });
    V.doorway(app, app.currentScenario, loc);
    assert.match(body.innerHTML, /0 of 4 told/, 'the team block draws');
    assert.match(door.innerHTML, /Open AR View/, 'the doorway draws');
    assert.deepEqual(said, [], 'a station render writes nothing to the console');
});
