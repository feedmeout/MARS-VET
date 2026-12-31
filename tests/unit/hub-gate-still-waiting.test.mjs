/**
 * The hub's gate says so when the connection holds its answer.
 *
 * js/pages/hub/boot.js hides hub.html until the sign-in state and
 * teachers/{uid} have both answered. A school network that holds a connection
 * instead of refusing it (a captive portal, a proxy) keeps either waiting: a
 * sign-in request for 30 to 60 seconds, and on phones and Safari the script
 * the sign-in SDK loads first for as long as the network holds it. The teacher
 * had a blank page, with no word and no button. After 9 seconds the gate now
 * lays a notice over the page, which stays hidden, and goes on waiting: a late
 * answer opens the page, or leads to the login page, as a prompt one does.
 *
 * Runs the whole of boot.js in a small page with a clock the test moves.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const BOOT = readFileSync(new URL('../../ar-app/js/pages/hub/boot.js', import.meta.url), 'utf8');
const HUB = readFileSync(new URL('../../ar-app/js/pages/hub/controller.js', import.meta.url), 'utf8');
const settle = () => new Promise((r) => setImmediate(r));

/** hub.html as the gate sees it: a root, a body, a held network. */
function openHub({ lang = 'en' } = {}) {
    let now = 0;
    const timers = [];
    const observers = new Set();
    const style = {};
    let visibility = '';
    Object.defineProperty(style, 'visibility', {
        get: () => visibility,
        set: (v) => { visibility = v; [...observers].forEach((o) => o.cb([], o)); },
    });
    const node = (tag) => ({
        tag, children: [], style: {}, attrs: {}, textContent: '', parent: null,
        setAttribute(k, v) { this.attrs[k] = v; },
        appendChild(c) { c.parent = this; this.children.push(c); return c; },
        remove() { this.parent.children = this.parent.children.filter((c) => c !== this); },
        focus() {},
    });
    const body = node('body');
    const page = { replaced: [], reloads: 0, body, root: { style } };
    const read = {};
    read.promise = new Promise((resolve, reject) => { read.resolve = resolve; read.reject = reject; });
    const never = new Promise(() => {});
    const db = {
        collection: (name) => ({
            doc: () => ({
                get: () => (name === 'teachers' ? read.promise : never),
                set: () => never, update: () => never, onSnapshot: () => () => {},
            }),
            where() { return this; }, limit() { return this; }, get: () => never,
        }),
    };
    const auth = { onAuthStateChanged(cb) { page.signInAnswers = cb; } };
    const firebase = { apps: [{}], auth: () => auth, firestore: () => db };
    firebase.firestore.FieldValue = { serverTimestamp: () => 'now', delete: () => 'gone' };
    const ctx = {
        firebase,
        MV: { fb: { ensure: () => ({ auth, db }) }, json: { parseStored: (_k, d) => d } },
        IS_FIREBASE_CONFIGURED: true,
        MarsI18n: { lang: () => lang },
        document: {
            documentElement: page.root, body, readyState: 'complete', createElement: node,
            addEventListener() {}, getElementById: () => null, querySelectorAll: () => [],
        },
        location: { replace: (to) => page.replaced.push(to), reload: () => { page.reloads++; } },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        addEventListener() {},
        MutationObserver: class {
            constructor(cb) { this.cb = cb; }
            observe() { observers.add(this); }
            disconnect() { observers.delete(this); }
        },
        setTimeout: (f, ms = 0) => { const t = { f, at: now + ms }; timers.push(t); return t; },
        clearTimeout: (t) => { const i = timers.indexOf(t); if (i !== -1) timers.splice(i, 1); },
        console: { log() {}, warn() {}, error() {} },
    };
    ctx.window = ctx;
    vm.runInContext(BOOT, vm.createContext(ctx));
    page.window = ctx;
    page.read = read;
    page.wait = async (ms) => {
        await settle();
        now += ms;
        timers.filter((t) => t.at <= now).forEach((t) => { timers.splice(timers.indexOf(t), 1); t.f(); });
        await settle();
    };
    page.notice = () => body.children.find((c) => c.attrs.role === 'alert') || null;
    page.hidden = () => visibility === 'hidden';
    return page;
}

const all = (n) => [n, ...n.children.flatMap(all)];
const words = (n) => all(n).map((c) => c.textContent).filter(Boolean).join(' | ');
const buttons = (n) => all(n).filter((c) => c.tag === 'button');
const approved = { exists: true, data: () => ({ activated: true, name: 'T' }) };
const waiting = { exists: true, data: () => ({ activationRequested: true }) };

test('case 1: the sign-in state is held: words and one button, over a page that stays hidden', async () => {
    const page = openHub();
    await page.wait(8999);
    assert.equal(page.notice(), null, 'a slow start is left alone');
    await page.wait(1);
    const notice = page.notice();
    assert.ok(notice, 'after 9 seconds the teacher is told');
    assert.match(words(notice), /The connection is not responding/);
    assert.match(notice.style.cssText, /visibility:visible/, 'seen although the root is hidden');
    assert.ok(page.hidden(), 'the hub itself stays hidden');
    assert.equal(buttons(notice).length, 1);
    buttons(notice)[0].onclick();
    assert.equal(page.reloads, 1, 'the button tries again');
});

test('case 2: the teachers doc is held: the same notice, in Greek for a Greek teacher', async () => {
    const page = openHub({ lang: 'el' });
    page.signInAnswers({ uid: 'u1' });
    await page.wait(9000);
    assert.match(words(page.notice()), /Η σύνδεση δεν αποκρίνεται/);
    assert.equal(buttons(page.notice())[0].textContent, 'Δοκιμάστε ξανά');
    assert.ok(page.hidden());
    assert.equal(page.window.currentTeacher, undefined, 'nobody is let in by the wait');
    await page.wait(600000);
    assert.ok(page.hidden(), 'nor by a longer one');
});

test('case 3: an approved teacher\'s late answer opens the page and takes the notice away', async () => {
    const page = openHub();
    await page.wait(9000);
    assert.ok(page.notice());
    page.signInAnswers({ uid: 'u1' });
    page.read.resolve(approved);
    await page.wait(0);
    assert.equal(page.hidden(), false);
    assert.equal(page.notice(), null);
    assert.equal(page.window.currentTeacher.uid, 'u1');
});

test('case 4: a late answer that does not confirm the teacher leads to the login page', async () => {
    for (const doc of [waiting, { exists: false, data: () => undefined }]) {
        const page = openHub();
        page.signInAnswers({ uid: 'u1' });
        await page.wait(9000);
        assert.ok(page.notice());
        page.read.resolve(doc);
        await page.wait(0);
        assert.deepEqual(page.replaced, ['teacher-login.html']);
        assert.ok(page.hidden(), 'the hub is never shown');
    }
});

test('case 5: a read that fails late is a failed read as before, and no notice is left on the page', async () => {
    const page = openHub();
    page.signInAnswers({ uid: 'u1' });
    await page.wait(9000);
    assert.ok(page.notice());
    page.read.reject(new Error('client is offline'));
    await page.wait(0);
    assert.equal(page.hidden(), false);
    assert.equal(page.notice(), null);
    assert.equal(page.window.currentTeacher.isAdmin, false, 'the least-privilege reveal');
});

test('case 6: an answer in time shows no notice, whoever the teacher is', async () => {
    const open = openHub();
    open.signInAnswers({ uid: 'u1' });
    open.read.resolve(approved);
    await open.wait(1000);
    assert.equal(open.hidden(), false);
    await open.wait(60000);
    assert.equal(open.notice(), null);

    const refused = openHub();
    refused.signInAnswers({ uid: 'u1' });
    refused.read.resolve(waiting);
    await refused.wait(60000);
    assert.deepEqual(refused.replaced, ['teacher-login.html']);
    assert.equal(refused.notice(), null);

    const signedOut = openHub();
    signedOut.signInAnswers(null);
    await signedOut.wait(60000);
    assert.deepEqual(signedOut.replaced, ['teacher-login.html']);
    assert.equal(signedOut.notice(), null);
});

/**
 * The gate runs in the head, the hub's own script at the foot, after some
 * megabytes of stories. It set window.hubLeaving back to false, so a teacher who had
 * signed out and whose login page was slow to come was told that the account
 * had not been checked yet. Fails against the unmodified tree: 1 of 1.
 */
test('case 7: signed out before the hub\'s own script has run: no notice while the login page comes', async () => {
    const line = HUB.match(/^ {8}window\.hubLeaving = .*$/m)[0];
    const page = openHub();
    page.signInAnswers(null);
    await settle();
    vm.runInContext(line, page.window);
    await page.wait(9000);
    assert.deepEqual(page.replaced, ['teacher-login.html']);
    assert.equal(page.notice(), null);

    // A page that stays starts as one that nobody is leaving.
    const stays = openHub();
    vm.runInContext(line, stays.window);
    assert.equal(stays.window.hubLeaving, false);
    await stays.wait(9000);
    assert.ok(stays.notice());
});
