/**
 * A student's consent choice is kept with their account (js/consent-record.js).
 *
 * The paper consent of a parent or guardian is the consent of record; the
 * choice on the consent screen is the student's own. Before this module the
 * choice lived in one device's localStorage only, so a student who withdrew
 * on one phone went on being collected on another, and the `research_consent`
 * event that was meant to record the choice could never be written (it asked
 * for an LA session that does not exist on the consent screen).
 *
 * Pinned here:
 *   1. decide(): a refusal on the account reaches the device; consent does
 *      not (it is given on each device, where it also mints the device's
 *      pseudonymised id); a device change not yet confirmed is pushed.
 *   2. sync(): the real module against a recording Firestore: adopting a
 *      refusal switches collection off; pushing writes the fixed shape the
 *      rules accept; anonymous sessions are left alone.
 *   3. The app wiring: every consent change notes the account, the dead
 *      event is gone, the withdrawal sweep keeps a pending change.
 *   4. The notice: pseudonymised (not anonymised), device data listed, no
 *      audio consent, the information sheet for contacts and retention.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, fnBody, methodBody } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const MODULE = readSource(resolve(repo, 'ar-app/js/consent-record.js'), 'utf8');
const APP = readSource(resolve(repo, 'ar-app/app.js'), 'utf8');
const INDEX = readSource(resolve(repo, 'ar-app/index.html'), 'utf8');
const SW = readSource(resolve(repo, 'ar-app/sw.js'), 'utf8');
const I18N = readSource(resolve(repo, 'ar-app/js/login-i18n.js'), 'utf8');
const LA = readSource(resolve(repo, 'ar-app/analytics/la-module.js'), 'utf8');

function storage(init = {}) {
    const m = new Map(Object.entries(init));
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => { m.set(k, String(v)); },
        removeItem: (k) => { m.delete(k); },
        _map: m,
    };
}

const SERVER_TIME = { sentinel: 'serverTimestamp' };

/** The real module in a page with a signed-in user and a recording Firestore. */
function load({ ls = storage(), user = { uid: 'u1', email: 'a@school.test', isAnonymous: false }, remote = null, failRead = false } = {}) {
    const writes = [];
    const reads = [];
    const events = [];
    const docRef = (path) => ({
        get: () => {
            reads.push(path);
            if (failRead) return Promise.reject(new Error('offline'));
            return Promise.resolve({ exists: !!remote, data: () => remote });
        },
        set: (data) => { writes.push({ path, data }); return Promise.resolve(); },
    });
    const firestore = () => ({ collection: (c) => ({ doc: (id) => docRef(c + '/' + id) }) });
    firestore.FieldValue = { serverTimestamp: () => SERVER_TIME };
    const win = {
        localStorage: ls,
        LA: { isActive: true },
        FirebaseService: { guestMode: false },
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
        dispatchEvent: (e) => { events.push(e); return true; },
        firebase: {
            apps: [{}],
            auth: () => ({ currentUser: user, onAuthStateChanged() {} }),
            firestore,
        },
    };
    vm.runInNewContext(MODULE, { window: win, JSON, Promise, Date });
    return { win, CR: win.ConsentRecord, ls, writes, reads, events };
}

const CONSENTED = JSON.stringify({ dataCollection: true, anonymizedPublication: true, timestamp: 't', version: '1.0', noticeVersion: 2 });
const DECLINED = JSON.stringify({ dataCollection: false, anonymizedPublication: false, declined: true, timestamp: 't', version: '1.0' });
const WITHDRAWN = JSON.stringify({ dataCollection: false, declined: true, revoked: true, timestamp: 't', version: '1.0' });

// ─── 1. decide() ─────────────────────────────────────────────────────────────

test('decide: a refusal on the account reaches a device that has consented or not chosen', () => {
    const { CR } = load();
    const consented = { dataCollection: true };
    for (const status of ['declined', 'withdrawn']) {
        assert.equal(CR.decide(consented, { status }, false), 'adopt', status);
        assert.equal(CR.decide(null, { status }, false), 'adopt', status + ', nothing on the device');
    }
});

test('decide: consent on the account does NOT reach a device; it is given on each device', () => {
    const { CR } = load();
    assert.equal(CR.decide(null, { status: 'consented' }, false), 'none');
    assert.equal(CR.decide({ dataCollection: false, declined: true }, { status: 'consented' }, false), 'none',
        'a refusal on this device stays until the student consents here');
});

test('decide: a device change the account has not confirmed is pushed, never overwritten', () => {
    const { CR } = load();
    assert.equal(CR.decide({ dataCollection: true }, { status: 'withdrawn' }, true), 'push',
        'consent given here after a withdrawal elsewhere, still unconfirmed');
    assert.equal(CR.decide({ dataCollection: false, declined: true }, { status: 'consented' }, true), 'push');
    assert.equal(CR.decide({ dataCollection: true }, null, false), 'push', 'a choice the account has never seen');
    assert.equal(CR.decide(null, null, true), 'none', 'nothing on the device to push');
});

test('decide: two refusals, or the same choice, need nothing', () => {
    const { CR } = load();
    assert.equal(CR.decide({ dataCollection: false, declined: true }, { status: 'withdrawn' }, false), 'none');
    assert.equal(CR.decide({ revoked: true, declined: true }, { status: 'declined' }, false), 'none');
    assert.equal(CR.decide({ dataCollection: true }, { status: 'consented' }, false), 'none');
});

test('statusOf and recordFor: a withdrawal is its own status, and publication needs consent', () => {
    const { CR } = load();
    assert.equal(CR.statusOf(JSON.parse(WITHDRAWN)), 'withdrawn');
    assert.equal(CR.statusOf(JSON.parse(DECLINED)), 'declined');
    assert.equal(CR.statusOf(JSON.parse(CONSENTED)), 'consented');
    assert.equal(CR.statusOf({}), null);
    assert.deepEqual({ ...CR.recordFor({ dataCollection: false, anonymizedPublication: true, declined: true }) },
        { status: 'declined', dataCollection: false, publication: false, noticeVersion: null });
    assert.deepEqual({ ...CR.recordFor(JSON.parse(CONSENTED)) },
        { status: 'consented', dataCollection: true, publication: true, noticeVersion: 2 });
});

// ─── 2. sync() ───────────────────────────────────────────────────────────────

test('sync: a withdrawal made on another device switches collection off here', async () => {
    const t = load({ ls: storage({ marsvet_research_consent: CONSENTED }), remote: { status: 'withdrawn' } });
    assert.equal(await t.CR.sync(), 'adopt');
    assert.equal(t.ls.getItem('marsvet_guest_mode'), 'true');
    const c = JSON.parse(t.ls.getItem('marsvet_research_consent'));
    assert.equal(c.dataCollection, false);
    assert.equal(c.declined, true);
    assert.equal(c.revoked, true);
    assert.equal(t.win.LA.isActive, false);
    assert.equal(t.win.FirebaseService.guestMode, true);
    assert.equal(t.events.length, 1);
    assert.equal(t.events[0].type, 'marsvet:consent-adopted');
    assert.equal(t.writes.length, 0, 'adopting writes nothing back');
});

test('sync: a device choice the account lacks is written in the shape the rules accept, then confirmed', async () => {
    const t = load({ ls: storage({ marsvet_research_consent: CONSENTED, marsvet_consent_sync: JSON.stringify({ uid: 'u1' }) }) });
    assert.equal(await t.CR.sync(), 'push');
    assert.equal(t.writes.length, 1);
    assert.equal(t.writes[0].path, 'consentRecords/u1');
    assert.deepEqual(Object.keys(t.writes[0].data).sort(), ['dataCollection', 'noticeVersion', 'publication', 'status', 'updatedAt']);
    assert.equal(t.writes[0].data.status, 'consented');
    assert.equal(t.writes[0].data.updatedAt, SERVER_TIME, 'the server\'s clock, as the rule requires');
    assert.equal(t.ls.getItem('marsvet_consent_sync'), null, 'confirmed, so no longer pending');
});

test('sync: an offline withdrawal is pushed over the older consent on the account', async () => {
    const t = load({
        ls: storage({ marsvet_research_consent: WITHDRAWN, marsvet_guest_mode: 'true', marsvet_consent_sync: JSON.stringify({ uid: 'u1' }) }),
        remote: { status: 'consented' },
    });
    assert.equal(await t.CR.sync(), 'push');
    assert.equal(t.writes[0].data.status, 'withdrawn');
    assert.equal(t.writes[0].data.dataCollection, false);
});

test('sync: a pending change left by another account is not this student\'s', async () => {
    const t = load({
        ls: storage({ marsvet_research_consent: CONSENTED, marsvet_consent_sync: JSON.stringify({ uid: 'someone-else' }) }),
        remote: { status: 'declined' },
    });
    assert.equal(await t.CR.sync(), 'adopt', 'the account\'s refusal stands');
    assert.equal(t.ls.getItem('marsvet_consent_sync'), null);
});

test('sync: an anonymous session or an unreadable account changes nothing', async () => {
    const anon = load({ ls: storage({ marsvet_research_consent: CONSENTED }), user: { uid: 'a', isAnonymous: true } });
    assert.equal(await anon.CR.sync(), 'skipped');
    assert.equal(anon.reads.length + anon.writes.length, 0);
    const offline = load({ ls: storage({ marsvet_research_consent: CONSENTED }), failRead: true });
    assert.equal(await offline.CR.sync(), 'skipped');
    assert.equal(offline.ls.getItem('marsvet_guest_mode'), null);
});

test('noteLocalChange marks the change pending for the signed-in account before pushing', async () => {
    const t = load({ ls: storage({ marsvet_research_consent: DECLINED, marsvet_guest_mode: 'true' }), remote: { status: 'consented' } });
    const p = t.CR.noteLocalChange();
    assert.equal(JSON.parse(t.ls.getItem('marsvet_consent_sync')).uid, 'u1');
    assert.equal(await p, 'push');
    assert.equal(t.writes[0].data.status, 'declined');
});

// ─── 3. The app wiring ───────────────────────────────────────────────────────

test('storeConsent notes the account and no longer carries the event that could never be written', () => {
    const body = methodBody(APP, 'storeConsent');
    assert.doesNotMatch(body, /research_consent/);
    assert.match(body, /ConsentRecord\.noteLocalChange\(\)/);
    assert.match(body, /noticeVersion/);
});

test('a withdrawal notes the account, and the withdrawal sweep keeps the pending change', () => {
    const body = methodBody(APP, 'revokeConsent');
    assert.match(body, /ConsentRecord\.noteLocalChange\(\)/);
    assert.match(body, /'marsvet_consent_sync'/, 'the sweep must not delete a withdrawal the account has not got yet');
    assert.doesNotMatch(body, /Log revocation for compliance/, 'no comment for code that does not exist');
});

test('the page listens for a refusal arriving from the account', () => {
    assert.match(fnBody(APP, 'checkConsentOnLoad'), /ConsentRecord\.watch\(\)/);
    assert.match(APP, /addEventListener\('marsvet:consent-adopted'/);
});

test('index.html loads the module after the Firebase SDK and the offline cache holds it', () => {
    const at = INDEX.indexOf('<script src="js/consent-record.js">');
    assert.ok(at > -1);
    assert.ok(INDEX.indexOf('firebase-auth-compat.js') < at && INDEX.indexOf('firebase-firestore-compat.js') < at);
    assert.ok(at < INDEX.indexOf('<script src="app.js'), 'before app.js, which calls it');
    assert.match(SW, /'\/js\/consent-record\.js'/);
});

// ─── 4. The notice ───────────────────────────────────────────────────────────

test('the notice offers no audio consent, since nothing records audio', () => {
    assert.doesNotMatch(INDEX, /consent-audio-recording/);
    assert.doesNotMatch(I18N, /consent\.checkbox\.audio/);
    assert.doesNotMatch(fnBody(APP, 'acceptConsent'), /audio/i);
});

test('the notice says pseudonymised, lists device details, and points to the information sheet', () => {
    assert.doesNotMatch(INDEX, /anonymi[sz]ed before analysis/i);
    assert.doesNotMatch(I18N, /'consent\.use\.anonymized'/);
    for (const key of ['consent.use.pseudonymised', 'consent.data.device', 'consent.about.parent', 'consent.contact']) {
        const at = I18N.indexOf(`'${key}'`);
        assert.ok(at > -1, key);
        const entry = I18N.slice(at, I18N.indexOf('},', at));
        assert.match(entry, /en: '/, key + ' in English');
        assert.match(entry, /el: '/, key + ' in Greek');
        assert.ok(INDEX.includes(`"${key}"`), key + ' on the page');
    }
    const contact = I18N.slice(I18N.indexOf("'consent.contact'"), I18N.indexOf('},', I18N.indexOf("'consent.contact'")));
    assert.match(contact, /information sheet/);
    assert.match(contact, /how long the data is kept/);
});

test('each session keeps the device details the notice lists, without the full browser string', () => {
    const body = methodBody(LA, 'getDeviceInfo');
    assert.doesNotMatch(body, /userAgent/);
    for (const k of ['platform', 'language', 'screenWidth', 'screenHeight', 'touchSupport']) assert.match(body, new RegExp(k));
});
