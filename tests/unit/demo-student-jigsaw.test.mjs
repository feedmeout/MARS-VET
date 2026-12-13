/**
 * The open demo's student view.
 *
 *   - In the OPEN demo and the camera demo (one demo: its stations run with the
 *     same simulated team), on a device with no real research arm, the class's
 *     Information setting answers ConditionSystem.isAsymmetric() / isSymmetric(), so
 *     a role-divided demo class gives the full jigsaw (own card, key detail, share
 *     button, team block) and a shared one the shared brief. Decided per call; a real
 *     arm always wins; getCondition() is untouched.
 *   - Week 0 follows that setting in the demo (app.js _visibilityCondition and
 *     scene-viewer.html), behind a flag only demo-mode.js sets. Real classes keep
 *     the rule that the training scenario is shared in every arm.
 *   - The visitor's three teammates share their pieces, through the same teamShares
 *     record a teammate's device writes.
 *   - The demo's pinned week (6) does not loop the scenario list.
 *
 * On the station page (js/briefing-v3.js):
 *   - "a role chosen earlier leaves nothing behind" (case 6): the share button and
 *     the team's pieces live in one host outside the four role blocks
 *     (#rashomon-timeline-panel), so a block left from an earlier role cannot hold a
 *     second share-info-btn-N; the blocks are still emptied, and the pieces (run
 *     here) mark the role held now.
 *   - "the shared brief is headed Team brief" (case 11): the brief draws its own h2,
 *     "Team brief", and marks the student's role "Your role"; no heading on it names a
 *     role as if the brief were that role's.
 *   - "the vocabulary folds" (case 13): the words are chips whose meaning opens on a
 *     tap, and the look-up is counted when a meaning opens and never when it closes
 *     (no content-interaction toggle).
 *
 * Mutations that must fail: the team block drawn into the role's block fails case 6;
 * the pieces marking currentRole only, on a seat of two, fails case 6; the brief
 * headed by the role name fails case 11; a closing tap counted as a look-up fails
 * case 13.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DEMO = read('ar-app/js/demo-mode.js');
const APP = read('ar-app/app.js');
const SV = read('ar-app/scene-viewer.html');
const CS = read('ar-app/js/condition-system.js');
const I18N = read('ar-app/js/login-i18n.js');
const INDEX = read('ar-app/index.html');
const BV3 = read('ar-app/js/briefing-v3.js');

/** brief-model.js and briefing-v3.js with the team block's host: what renderStrip drew. */
function stationPage(extra = {}) {
    const body = { innerHTML: '', querySelector: () => null };
    let built = false;
    const host = {
        hidden: true,
        set innerHTML(v) { built = /bv3-strip-body/.test(v); },
        querySelector: (sel) => (!built ? null : sel === '.bv3-strip-body' ? body : sel === '.bv3-strip-live' ? { textContent: '' } : null),
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} }, Date,
        document: { addEventListener() {}, getElementById: (id) => (id === 'rashomon-timeline-panel' ? host : null) },
        ...extra,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), ctx);
    return { ctx, drawn: () => (built ? body.innerHTML : '') };
}

function block(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, sig + ' moved');
    let depth = 0, i = src.indexOf('{', at + sig.length - 1), inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(at, i + 1);
}

/**
 * installOpenDemoStudent in a realm with the real ConditionSystem.
 * `app: false` is the AR page (scene-viewer.html): no window.app, the role
 * from the team record (`teamRole`) or the URL (`urlRole`). `shares`
 * seeds the station's share record in the demo store.
 */
function openDemo({ role = 'narrator', app = true, teamRole = null, urlRole = null, shares = null } = {}) {
    const cells = new Map();
    const localStorage = {
        getItem: (k) => (cells.has(k) ? cells.get(k) : null),
        setItem: (k, v) => cells.set(k, String(v)),
        removeItem: (k) => cells.delete(k),
    };
    if (teamRole) cells.set('marsvet-team', JSON.stringify({ teamId: 'T001', role: teamRole }));
    const listeners = {};
    const timers = [];
    const store = { teamShares: {} };
    if (shares) store.teamShares['T001__week0-ministry-01__loc0'] = { teamId: 'T001', shares: JSON.parse(JSON.stringify(shares)) };
    let writes = 0;
    const window = {
        location: { pathname: app ? '/index.html' : '/scene-viewer.html', search: urlRole ? '?role=' + urlRole : '' },
        MARSVET_DEMO_DB: { read: () => store, mutate: (fn) => { fn(store); writes++; } },
    };
    if (app) window.app = { currentRole: role, _getEffectiveRoles: () => [role] };
    const ctx = {
        window, localStorage, console: { log() {}, warn() {}, error() {} },
        document: { addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); }, getElementById: () => null },
        setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; },
        URLSearchParams,
        Object, Array, String, JSON, Date, Math, parseInt,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(block(DEMO, 'function installOpenDemoStudent() {') + '\ninstallOpenDemoStudent();', ctx);
    vm.runInContext(CS, ctx);                       // window.ConditionSystem, as the page loads it later
    (listeners.readystatechange || []).forEach((f) => f());
    const shared = (id = 'T001__week0-ministry-01__loc0') => (store.teamShares[id] || {}).shares || {};
    return { window, cs: window.ConditionSystem, cells, timers, store, shared, writes: () => writes, run: () => timers.splice(0).forEach((t) => t.f()) };
}

test('the open demo follows the class’s Information setting, per call, and a real arm always wins', () => {
    const d = openDemo();
    assert.equal(d.window.MARSVET_DEMO_FOLLOWS_CLASS_INFO, true);
    // Role-divided (the default): the jigsaw.
    assert.equal(d.cs.isAsymmetric(), true);
    assert.equal(d.cs.isSymmetric(), false);
    // The teacher switches the class to Shared: the next call follows.
    d.cells.set('marsvet-class-info-mode', 'shared');
    assert.equal(d.cs.isAsymmetric(), false);
    assert.equal(d.cs.isSymmetric(), true);
    // getCondition() is never touched: nothing records an arm.
    assert.equal(d.cs.getCondition(), null);
    // A real arm, live or stored, answers as it always did.
    d.cs.currentCondition = 'AR_SYMMETRIC';
    d.cells.delete('marsvet-class-info-mode');
    assert.equal(d.cs.isAsymmetric(), false, 'a live AR_SYMMETRIC arm is not overruled by role-divided');
    assert.equal(d.cs.isSymmetric(), true);
    // A stored arm the page has not loaded yet: the original answer (which
    // reads the live arm only) stands, not the class setting.
    d.cs.currentCondition = null;
    d.cells.set(d.cs.STORAGE_KEY, JSON.stringify({ condition: 'AR_ASYMMETRIC' }));
    d.cells.delete('marsvet-class-info-mode');
    assert.equal(d.cs.isAsymmetric(), false, 'role-divided does not answer for a stored arm');
    d.cells.set('marsvet-class-info-mode', 'shared');
    assert.equal(d.cs.isSymmetric(), false, 'Shared does not answer for a stored arm');
});

test('the open demo and the camera demo install it, one demo: not the walkthrough, never outside a demo tab', () => {
    const boot = DEMO.slice(DEMO.lastIndexOf('\n(function ()'));
    assert.match(boot, /var openDemo = isolated && !walkthrough\s*&& window\.MARSVET_DEMO_STORAGE && window\.MARSVET_DEMO_STORAGE\.prefix === 'demo-open:';\s*var cameraDemo = isolated && !walkthrough\s*&& window\.MARSVET_DEMO_STORAGE && window\.MARSVET_DEMO_STORAGE\.prefix === 'demo-cam:';\s*if \(openDemo \|\| cameraDemo\) installOpenDemoStudent\(\);/);
    // The sample class at work on the hub stays the open demo's.
    assert.ok(boot.includes("if (openDemo && /(^|\\/)hub\\.html$|\\/teacher-dashboard\\//.test(window.location.pathname)) installHvacClassSim();"));
    // The camera demo has its own prefix (demo-cam:), the walkthrough demo-walk:.
    assert.match(read('ar-app/js/demo-storage.js'), /var PREFIX = walkthrough \? 'demo-walk:' : \(cameraDemo === '1' \? 'demo-cam:' : 'demo-open:'\);/);
    // Nothing else in the app sets the Week-0 flag.
    for (const rel of ['ar-app/app.js', 'ar-app/scene-viewer.html', 'ar-app/hub.html', 'ar-app/index.html']) {
        assert.ok(!/MARSVET_DEMO_FOLLOWS_CLASS_INFO\s*=(?!=)/.test(read(rel)), rel + ' must not set the flag');
    }
});

test('the visitor’s three teammates share their pieces, once per station, for the demo team only', () => {
    const d = openDemo({ role: 'narrator' });
    d.window.MARSVET_DEMO_ON_SHARE_WATCH('T001__week0-ministry-01__loc0');
    d.window.MARSVET_DEMO_ON_SHARE_WATCH('T001__week0-ministry-01__loc0');   // a redraw re-subscribes
    d.window.MARSVET_DEMO_ON_SHARE_WATCH('T002__hvac-01__loc0');            // another team: never
    assert.deepEqual(d.timers.map((t) => t.ms), [15000, 30000, 45000]);
    d.run();
    const got = d.shared();
    assert.deepEqual(Object.keys(got).sort(), ['critic', 'navigator', 'recorder'], 'every role but the visitor’s');
    assert.deepEqual(Object.values(got).map((x) => x.by).sort(), ['demo-student-a', 'demo-student-b', 'demo-student-c']);
    assert.equal(d.store.teamShares['T001__week0-ministry-01__loc0'].locationIndex, 0);
    assert.deepEqual(Object.keys(d.store.teamShares), ['T001__week0-ministry-01__loc0'], 'another team: nothing');
});

test('on the AR page (no window.app) the visitor’s role comes from the team record, and a teammate never shares it', () => {
    // B5.1: the AR view watches the same record; with no window.app no role
    // counted as held, and a teammate shared the visitor's own piece.
    const d = openDemo({ app: false, teamRole: 'navigator' });
    d.window.MARSVET_DEMO_ON_SHARE_WATCH('T001__week0-ministry-01__loc0');
    d.run();
    assert.deepEqual(Object.keys(d.shared()).sort(), ['critic', 'narrator', 'recorder']);
    // The URL's role when there is no team record, as scene-viewer.html does.
    const u = openDemo({ app: false, urlRole: 'critic' });
    u.window.MARSVET_DEMO_ON_SHARE_WATCH('T001__week0-ministry-01__loc0');
    u.run();
    assert.equal(u.shared().critic, undefined);
    // No role known: nothing is simulated at all.
    const n = openDemo({ app: false });
    n.window.MARSVET_DEMO_ON_SHARE_WATCH('T001__week0-ministry-01__loc0');
    assert.equal(n.timers.length, 0);
    assert.equal(n.writes(), 0);
});

test('a teammate’s share of the visitor’s new role is taken back before the app reads the record; nothing is rewritten', () => {
    // B5.2: the second role tried at a station found its piece shared by a
    // simulated teammate. The hook runs inside onSnapshot, before the first
    // delivery, so the record is put right synchronously.
    const d = openDemo({ role: 'narrator', shares: {
        narrator: { method: 'described_it', at: 't0', by: 'demo-student-b' },   // a teammate, when the visitor was the Recorder
        recorder: { method: 'described_it', at: 't0', by: 'S001' },             // the visitor's own earlier share
    } });
    d.window.MARSVET_DEMO_ON_SHARE_WATCH('T001__week0-ministry-01__loc0');
    assert.equal(d.shared().narrator, undefined, 'taken back at once');
    assert.equal(d.shared().recorder.by, 'S001', 'a share the visitor made is kept');
    d.run();
    assert.equal(d.shared().recorder.by, 'S001', 'never rewritten by a teammate');
    assert.equal(d.shared().narrator, undefined, 'the visitor’s piece stays theirs to share');
    assert.deepEqual(Object.keys(d.shared()).sort(), ['critic', 'navigator', 'recorder']);
    // The visitor's own share of their role is never taken back.
    const own = openDemo({ role: 'narrator', shares: { narrator: { method: 'described_it', at: 't0', by: 'S001' } } });
    own.window.MARSVET_DEMO_ON_SHARE_WATCH('T001__week0-ministry-01__loc0');
    assert.equal(own.shared().narrator.by, 'S001');
});

test('a role chosen earlier on the page leaves nothing behind: its block is emptied, the timeline follows the role', () => {
    // B5.2 (display): the old role's hidden block kept a second share button
    // with the same id and the Story Timeline panel.
    const show = block(APP, '    showRoleActions() {');
    assert.match(show, /document\.querySelectorAll\('\.role-action-group'\)\.forEach\(el => \{\s*el\.classList\.add\('hidden'\);\s*if \(el\.id !== `\$\{this\.currentRole\}-actions`\) el\.innerHTML = '';\s*\}\);/);
    // The button and the pieces have one home, outside every role block.
    const roles = INDEX.slice(INDEX.indexOf('<div id="role-actions"'), INDEX.indexOf('</div>', INDEX.indexOf('<div id="critic-actions"')));
    assert.equal((INDEX.match(/id="rashomon-timeline-panel"/g) || []).length, 1, 'one team block on the page');
    assert.ok(!roles.includes('rashomon-timeline-panel'), 'and it is not in a role block');
    const tl = block(APP, '    renderTimelineAssembly() {');
    assert.match(tl, /strip\.renderStrip\(this, location, pieces\);/);
    assert.ok(!/roleElement|appendChild\(/.test(tl), 'nothing puts it into the role block');
    assert.equal((BV3.match(/'share-info-btn-'/g) || []).length, 1, 'one place draws the share button');
    // Run it: the pieces mark the roles held now, after a change of role.
    const pieces = (block(APP, '    renderTimelineAssembly() {')).replace(/^\s*renderTimelineAssembly\(\)/, 'function ()');
    const page = stationPage({
        ConditionSystem: { getCondition: () => null, shouldShowTimelineAssembly: () => true },
        RashomonNarrative: { isActive: () => true, assemblePerspectives: () => ({ timeline: [{ role: 'critic' }] }) },
    });
    const run = vm.runInContext('(' + pieces + ')', page.ctx);
    const app = {
        currentScenario: { id: 'week0-ministry-01', locations: [{ content: {} }] }, currentLocationIndex: 0,
        currentLanguage: 'en', currentRole: 'navigator', teamId: 'T001',
        _sharedInformation: () => false, _isGuestSolo: () => false, _rosterMembers: () => null, _getTeamSize: () => 4,
        _getEffectiveRoles() { return this.seat || [this.currentRole]; },
    };
    run.call(app);
    assert.match(page.drawn(), /is-waiting is-mine"[^>]*><span class="bv3-tile-name">[^]*?Navigator<\/span><span class="bv3-tag">You</);
    app.currentRole = 'recorder';
    app.seat = ['recorder', 'critic'];
    run.call(app);
    const html = page.drawn();
    assert.match(html, /is-waiting is-mine"[^>]*><span class="bv3-tile-name">[^]*?Recorder<\/span><span class="bv3-tag">You</, 'the new role is the student\'s');
    assert.match(html, /is-told is-mine"[^>]*><span class="bv3-tile-name">[^]*?Critic<\/span><span class="bv3-tag">You</, 'both roles of a seat of two');
    assert.doesNotMatch(html, /Navigator<\/span><span class="bv3-tag">You</, 'the earlier role is no longer marked');
});

// ---------------------------------------------------------------------------
// Week 0 in the demo; real classes unchanged.
// ---------------------------------------------------------------------------

function visibility({ flag, condition = null, teamArm = null, infoMode = null }) {
    const method = block(APP, '    _visibilityCondition(condition) {').replace(/^\s*_visibilityCondition\(condition\)/, 'function (condition)');
    const window = {
        MARSVET_DEMO_FOLLOWS_CLASS_INFO: flag,
        ConditionSystem: { isPracticeScenario: () => true },
        TeamManager: { getTeamById: () => ({ condition: teamArm }) },
    };
    const ctx = {
        window, localStorage: { getItem: (k) => (k === 'marsvet-class-info-mode' ? infoMode : null) },
    };
    vm.createContext(ctx);
    const fn = vm.runInContext('(' + method + ')', ctx);
    return fn.call({ currentScenario: { id: 'week0-ministry-01' }, teamId: 'T001' }, condition);
}

test('Week 0: the demo with no arm follows the class setting; any arm, or no flag, keeps the shared rule', () => {
    assert.equal(visibility({ flag: true }), 'AR_ASYM', 'demo, role-divided: the jigsaw');
    assert.equal(visibility({ flag: true, infoMode: 'shared' }), 'CLASS_SHARED', 'demo, shared');
    assert.equal(visibility({ flag: true, condition: 'AR_SYMMETRIC' }), 'PRACTICE_SHARED', 'an arm keeps the rule');
    assert.equal(visibility({ flag: true, teamArm: 'AR_ASYMMETRIC' }), 'PRACTICE_SHARED', 'a team arm keeps the rule');
    assert.equal(visibility({ flag: undefined }), 'PRACTICE_SHARED', 'a real class keeps the rule');
});

test('the scene viewer makes the same choice, with the pinned lines intact', () => {
    assert.match(SV, /if \(!\(window\.MARSVET_DEMO_FOLLOWS_CLASS_INFO === true && !_armAssigned\)\s*&& window\.ConditionSystem && typeof window\.ConditionSystem\.isPracticeScenario === 'function'\s*&& window\.ConditionSystem\.isPracticeScenario\(currentScenario\)\) \{\n\s*visibilityCondition = 'PRACTICE_SHARED';/);
});

test('the demo compares the class’s week with the week it stored, so the scenario list does not loop', () => {
    // typeof: the unit harnesses lift _applyClassWeek onto objects without
    // _isDemoMode (class-info-mode-seam case 15), and those are real classes.
    assert.match(APP, /const demoTab = typeof this\._isDemoMode === 'function' && this\._isDemoMode\(\);\s*const previous = demoTab\s*\? parseInt\(localStorage\.getItem\('marsvet-current-week'\) \|\| '0', 10\)\s*: this\.getCurrentWeek\(\);/);
    // The demo still opens every week.
    assert.match(APP, /if \(this\._isDemoMode\(\)\) return 6;/);
});

// ---------------------------------------------------------------------------
// Words and layout of the station page.
// ---------------------------------------------------------------------------

test('the four information labels name the roles, in both languages', () => {
    const want = { 'panel.navInfo': ['Navigator info', 'Πλοηγού'], 'panel.contextInfo': ['Narrator info', 'Αφηγητή'],
        'panel.docInfo': ['Recorder info', 'Καταγραφέα'], 'panel.qualityInfo': ['Critic info', 'Κριτικού'] };
    for (const [k, [en, el]] of Object.entries(want)) {
        const line = I18N.slice(I18N.indexOf(`'${k}':`), I18N.indexOf('},', I18N.indexOf(`'${k}':`)));
        assert.ok(line.includes(`en: '${en}'`), k);
        assert.ok(line.includes(el), k + ' Greek');
    }
});

test('the shared brief is headed "Team brief" with the student’s role as a chip, not by a role name', () => {
    const { ctx } = stationPage();
    const loc = { content: { roleExclusiveInfo: {
        navigator: { en: 'NAVIGATOR ONLY: a', el: 'ΜΟΝΟ ΠΛΟΗΓΟΣ: α' }, narrator: { en: 'NARRATOR ONLY: b', el: 'ΜΟΝΟ ΑΦΗΓΗΤΗΣ: β' },
        recorder: { en: 'RECORDER ONLY: c', el: 'ΜΟΝΟ ΚΑΤΑΓΡΑΦΕΑΣ: γ' }, critic: { en: 'CRITIC ONLY: d', el: 'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: δ' },
    }, roleInstructions: { recorder: { en: 'Write the report.', el: 'Γράψε την αναφορά.' }, critic: { en: 'Check it.', el: 'Έλεγξέ την.' } } } };
    for (const [lang, title, mine] of [['en', 'Team brief', 'Your role'], ['el', 'Ενημέρωση ομάδας', 'Ο ρόλος σου']]) {
        const html = ctx.MarsBriefingV3.teamBrief({
            currentLanguage: lang, currentRole: 'recorder', currentLocationIndex: 0, currentScenario: { id: 'week0-ministry-01' },
            _getEffectiveRoles: () => ['recorder'], _hasResearchArm: () => false,
        }, loc);
        const h2 = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1]);
        assert.deepEqual(h2, [title], lang + ': the brief is headed for the team, and only once');
        // The student's role is marked on its piece (and its job), not made the heading.
        assert.match(html, new RegExp('<article class="bv3-brief-piece is-mine"[^>]*>[\\s\\S]*?<span class="bv3-tag">' + mine + '</span>'));
        assert.equal((html.match(new RegExp('<span class="bv3-tag">' + mine + '</span>', 'g')) || []).length, 2, lang + ': on the piece and on the job');
        assert.equal((html.match(/class="bv3-brief-piece is-mine"/g) || []).length, 1, 'one piece is the student\'s');
    }
    // showRoleActions puts no role-name header over it: the wrapper is plain.
    const show = block(APP, '    showRoleActions() {');
    assert.ok(!/headTitle|roleName \+|\$\{roleName\}/.test(show), 'no role-name heading is added around the brief');
});

test('the shared training line agrees with "each role has its OWN report piece"', () => {
    assert.match(I18N, /'train\.s1\.sym':\s*\{ en: 'Everyone sees all four report pieces below; read yours aloud when it is your turn'/);
    assert.ok(!/everyone gets the same brief/.test(I18N), 'the contradicting line is gone');
});

test('the vocabulary no longer folds, in class or in the demo, and a look-up is counted when a meaning opens', () => {
    // Rewritten (it was "the vocabulary folds (a <details>, nothing logged),
    // open in class and folded in the demo"): nothing folds now, in the demo
    // or in class. The words are chips in a plain section, and a meaning
    // opens on a tap.
    assert.match(INDEX, /<section id="vocab-panel" class="bv3-words" aria-labelledby="bv3-words-title">\s*<div id="vocab-content"><\/div>\s*<\/section>/);
    assert.ok(!/<details id="vocab-panel"/.test(INDEX), 'no fold');
    assert.ok(!/vocabPanel\.open\s*=/.test(APP), 'no class-by-class fold either');
    assert.ok(!/togglePanel\('vocab-panel'\)/.test(INDEX), 'no toggle that logs a content interaction');
    // The look-up is counted when a meaning opens, never when it closes.
    const ctx = { window: null };
    ctx.window = ctx;
    const logged = [];
    ctx.LA = { trackVocabularyInteraction: (...a) => logged.push(a) };
    vm.createContext(ctx);
    const fn = (sig) => block(APP, sig).replace(/^\s*\w+\(([^)]*)\)/, 'function ($1)');
    const app = vm.runInContext('({ trackVocabTapAt: ' + fn('    trackVocabTapAt(el) {') + ', trackVocabTap: ' + fn('    trackVocabTap(term, index) {') + ' })', ctx);
    const chip = (expanded) => ({
        getAttribute: (k) => ({ 'aria-expanded': expanded, 'data-vocab-idx': '1' }[k]),
        querySelector: (s) => (s === '.vocab-term' ? { textContent: 'superheat' } : null),
    });
    app.trackVocabTapAt(chip('false'));
    assert.deepEqual(logged.map((a) => [...a]), [['superheat', 'tap']], 'opening: one look-up');
    app.trackVocabTapAt(chip('true'));
    assert.equal(logged.length, 1, 'closing: nothing');
});
