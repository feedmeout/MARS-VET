/**
 * A student who withdraws after joining a team keeps working with it, and
 * their device writes nothing more that records them.
 *
 * Codex's signed-in check of 18 Dec 2026: a Narrator withdrew ("Keep my
 * data") before Start; the page said "Guest mode — no data is being
 * collected", yet Start entered the class, and the Narrator's share and
 * suggestion were saved under their pseudonym and role (teamShares
 * shares.narrator.by, teamDecisions suggestions.narrator). The Recorder's
 * device folds teammates' suggestions into the team's research record
 * (votingPattern, consensus).
 *
 * The protocol lets a participant withdraw at any point without consequence,
 * so the student is not taken out of the team. Pinned here:
 *   1. A withdrawn device publishes no suggestion and records no vote, and
 *      says so; a consenting device does as before.
 *   2. A withdrawn device's share reaches the team without naming them.
 *   3. The status line says what is true: a withdrawal in a team is not
 *      guest mode; a decline before joining (the guest's solo path) still
 *      reads as guest mode.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { appSource, loadMethod, loadFn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readSource(resolve(here, '..', '..', rel), 'utf8');
const DS = read('ar-app/js/decision-system.js');
const SV = read('ar-app/scene-viewer.html');
const I18N = read('ar-app/js/login-i18n.js');
const APP = appSource();

/** The real engine, a team's decision open, and a recording Firestore. */
function engine({ withdrawn }) {
    const writes = [];
    const events = [];
    const ctx = {
        console: { log() {}, warn() {}, error() {}, debug() {} },
        Math, JSON, Date, Object, Array, String, Number, Boolean, RegExp, Map, Set, isFinite, parseInt,
        setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
        addEventListener() {},
        dispatchEvent: (e) => { events.push(e); return true; },
        document: { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), addEventListener() {} },
        MARSVET_isGuestMode: () => withdrawn,
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(DS, ctx);
    const ds = ctx.decisionSystem;
    ds.decisionPoints = { dp1: { id: 'dp1', question: { en: 'q' }, options: [{ id: 'a', text: { en: 'a' } }, { id: 'b', text: { en: 'b' } }] } };
    ds.setRole('narrator');
    ds.teamId = 'T1';
    ds.scenarioId = 'S1';
    ds.currentDecision = ds.decisionPoints.dp1;
    ds._getDb = () => ({ collection: (c) => ({ doc: (id) => ({ set: (data) => { writes.push({ c, id, data }); return Promise.resolve(); } }) }) });
    const votes = [];
    ds.recordVote = (role, opt) => votes.push([role, opt]);
    return { ds, writes, votes, events };
}

test('a withdrawn device publishes no suggestion and records no vote, and the page is told', () => {
    const t = engine({ withdrawn: true });
    t.ds.suggestOption(t.ds.decisionPoints.dp1.options[1], null);
    assert.equal(t.writes.length, 0, 'nothing on teamDecisions');
    assert.equal(t.votes.length, 0, 'no vote');
    const said = t.events.find((e) => e.type === 'decision-suggested');
    assert.equal(said.detail.sent, false);
    assert.equal(t.ds._suggestionSelection, 'b', 'the student still sees their pick');
});

test('a consenting device suggests as before', () => {
    const t = engine({ withdrawn: false });
    t.ds.suggestOption(t.ds.decisionPoints.dp1.options[0], null);
    assert.equal(t.writes.length, 1);
    assert.equal(t.writes[0].c, 'teamDecisions');
    assert.deepEqual({ ...t.writes[0].data.suggestions }, { narrator: 'a' });
    assert.deepEqual(t.votes, [['narrator', 'a']]);
    assert.equal(t.events.find((e) => e.type === 'decision-suggested').detail.sent, true);
});

test('the AR page tells a withdrawn student to say the answer, in English and Greek', () => {
    assert.match(SV, /t\(d\.sent === false \? 'suggestUnsent' : 'suggestChip'\)/);
    const en = SV.match(/suggestUnsent: '([^']+)'/g);
    assert.equal(en.length, 2, 'both languages');
    assert.match(en[0], /Tell the \{role\} your answer, \{opt\}\. You are not taking part in the research, so your device sends nothing\./);
    assert.match(en[1], /Πες στον \{role\}/);
});

/** _publishTeamShares over a stub app and a recording doc. */
async function share({ withdrawn }) {
    const sets = [];
    const self = {
        teamId: 'T1', studentId: 'S014', currentScenario: { id: 'tourism-02' }, currentLocationIndex: 0,
        _teamShareDocRef: () => ({ set: (d) => { sets.push(d); return Promise.resolve(); } }),
        _ensureAuth: async () => {},
        _collectionWithdrawn: () => withdrawn,
    };
    const fn = loadMethod(APP, '_publishTeamShares', { console });
    await fn.call(self, ['narrator']);
    return sets[0];
}

test('a withdrawn student\'s share reaches the team without naming them; a consenting one is named as before', async () => {
    const w = await share({ withdrawn: true });
    assert.equal(w.shares.narrator.method, 'described_it', 'the team still sees the share');
    assert.equal(w.shares.narrator.by, null);
    const c = await share({ withdrawn: false });
    assert.equal(c.shares.narrator.by, 'S014');
});

/** updateConsentManagementUI with the page's three elements. */
function status({ guest, inTeam, account = false }) {
    const el = () => ({ textContent: '', style: {} });
    const els = { 'consent-status-text': el(), 'revoke-consent-btn': el(), 'grant-consent-btn': el() };
    const fn = loadFn(APP, 'updateConsentManagementUI', {
        document: { getElementById: (id) => els[id] || null },
        sessionStorage: { getItem: () => null },
        ConsentManager: { erasureSaveFailed: false, isGuestMode: () => guest, hasConsent: () => !guest },
        hasStudentAccount: () => account,
        window: { i18nT: (k, fallback) => fallback, app: inTeam ? { teamVerified: true, teamId: 'T1' } : { teamVerified: false, teamId: null } },
    });
    fn();
    return els['consent-status-text'].textContent;
}

test('the status line: a signed-in student who declined or withdrew is not in guest mode; a guest without an account is', () => {
    assert.match(status({ guest: true, inTeam: true }), /You are not taking part in the research\. You can keep working with your team/);
    assert.equal(status({ guest: true, inTeam: false }), 'Guest mode — no data is being collected.');
    assert.equal(status({ guest: false, inTeam: true }), 'Data collection is active.');
    // Declined on the consent screen, signed in, before the roster places them.
    assert.match(status({ guest: true, inTeam: false, account: true }), /You are not taking part in the research/);
});

test('a signed-in student who declined is no solo guest: the roster places them on their team', () => {
    const solo = (account) => loadMethod(APP, '_isGuestSolo', {
        ConsentManager: { isGuestMode: () => true },
        hasStudentAccount: () => account,
        window: { ConsentManager: {} },
    }).call({ teamId: null, teamVerified: false });
    assert.equal(solo(false), true, 'a guest without an account practises solo');
    assert.equal(solo(true), false);
});

test('the withdrawal messages say the student keeps working with the team, in both languages', () => {
    for (const key of ['app.consentStatus.notInStudy', 'app.consentWithdrawn', 'consent.guest.confirm']) {
        const at = I18N.indexOf(`'${key}'`);
        assert.ok(at > -1, key);
        const entry = I18N.slice(at, I18N.indexOf('},', at));
        assert.match(entry, /team/);
        assert.match(entry, /ομάδα (σου|της τάξης σου)/);
        assert.doesNotMatch(entry, /outside your class team/);
        assert.doesNotMatch(entry, /work normally/);
    }
});
