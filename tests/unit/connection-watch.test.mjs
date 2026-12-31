/**
 * A teacher's page says when it has lost the platform, and judges no team it
 * cannot hear from (js/connection-watch.js).
 *
 * The live lesson page wrote "Connected" when it opened and never again. With
 * the school's network gone it kept a green "Connected" over frozen teams,
 * and after five minutes the "Needs attention" panel named every team as
 * stuck: nothing had come from any of them.
 *
 * Nor can it hear them when the database refuses it (its rules, or the day's
 * free reads used up): a refused listener is over for good, and the page stood
 * still, "Connected", until it was loaded again. Cases 8 to 10 fail without
 * listen().
 *
 * Behavioural: the script runs in a realm with a clock and a network of the
 * test's own.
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
const read = (rel) => readSource(resolve(here, '..', '..', rel), 'utf8');
const SRC = read('ar-app/js/connection-watch.js');

const ANSWERS = {
    version: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ v: '1' }) }),
    missing: () => Promise.resolve({ ok: false, json: () => Promise.reject(new Error('not JSON')) }),
    loginPage: () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('Unexpected token <')) }),
    nothing: () => Promise.reject(new TypeError('Failed to fetch')),
};
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function load({ answer = 'version', onLine = true } = {}) {
    const net = { answer, asked: [] };
    const on = { window: {}, document: {} };
    const timers = [];
    const told = [];
    const clock = { now: 1_000_000 };
    const win = { addEventListener: (type, fn) => { on.window[type] = fn; } };
    const doc = {
        hidden: false,
        addEventListener: (type, fn) => { on.document[type] = fn; },
        dispatchEvent: (e) => { told.push([e.type, win.MARSVET_Connection.offlineSince]); return true; },
    };
    let every = null;
    vm.runInNewContext(SRC, {
        window: win, document: doc, navigator: { onLine },
        fetch: (url, opts) => { net.asked.push({ url, cache: opts.cache, signal: opts.signal }); return ANSWERS[net.answer](); },
        setTimeout: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; },
        clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
        setInterval: (fn, ms) => { every = { fn, ms }; return 1; },
        Date: { now: () => clock.now }, AbortController, Promise,
        CustomEvent: class { constructor(type) { this.type = type; } },
    });
    /** The pause before the second question. */
    const wait = async () => { const t = timers.pop(); assert.ok(t, 'the page waits before it asks again'); clock.now += t.ms; t.fn(); await settle(); };
    return { c: win.MARSVET_Connection, net, on, told, clock, timers, wait, win, doc, every: () => every };
}

/** A question to the database; each time it is asked, the test answers or refuses it. */
function question() {
    const asked = [];
    return { asked, last: () => asked.at(-1), onSnapshot(...args) {
        const options = typeof args[0] === 'function' ? null : args.shift();
        const one = { options, open: true, next: args[0], refuse: (code) => args[1]({ code }) };
        asked.push(one);
        return () => { one.open = false; };
    } };
}
const server = { metadata: { fromCache: false } }, memory = { metadata: { fromCache: true } };

test('case 1: a question without an answer is asked once more before the page says so', async () => {
    const r = load();
    r.clock.now += 60_000;
    r.net.answer = 'nothing';
    r.every().fn();
    await settle();
    assert.equal(r.net.asked.length, 1);
    assert.equal(r.c.offlineSince, null, 'one lost question is no lost connection');
    await r.wait();
    assert.equal(r.net.asked.length, 2);
    assert.equal(r.c.offlineSince, 1_000_000, 'the time of the last answer, not of the discovery');
    assert.deepEqual(r.told, [['marsvet-connection', 1_000_000]]);
});

test('case 2: a second question that is answered says nothing', async () => {
    const r = load();
    r.net.answer = 'nothing';
    r.every().fn();
    await settle();
    r.net.answer = 'version';
    await r.wait();
    assert.equal(r.c.offlineSince, null);
    assert.deepEqual(r.told, []);
});

test('case 3: the platform answers with a version, or with "no such file"; a sign-in page of the network does not count', async () => {
    for (const [answer, reached] of [['version', true], ['missing', true], ['loginPage', false]]) {
        const r = load();
        r.net.answer = answer;
        r.on.window.focus();
        await settle();
        if (!reached) await r.wait();
        assert.equal(r.c.offlineSince === null, reached, answer);
    }
});

test('case 4: it keeps the first time while the connection is away, and says once that it is back', async () => {
    const r = load();
    r.net.answer = 'nothing';
    r.on.window.offline();
    await settle(); await r.wait();
    r.clock.now += 300_000;
    r.every().fn();
    await settle(); await r.wait();
    assert.equal(r.c.offlineSince, 1_000_000);
    assert.equal(r.told.length, 1, 'nothing new to say');
    r.net.answer = 'version';
    r.on.window.online();
    await settle();
    assert.equal(r.c.offlineSince, null);
    assert.equal(r.c.backAt, r.clock.now);
    assert.deepEqual(r.told[1], ['marsvet-connection', null]);
});

test('case 5: the newest question counts, not the slowest', async () => {
    const r = load();
    r.net.answer = 'nothing';
    r.on.window.offline();
    await settle();                        // waits before it asks again
    r.net.answer = 'version';
    r.on.window.online();
    await settle();
    r.net.answer = 'nothing';
    await r.wait();                        // the first question's second try comes back empty
    assert.equal(r.c.offlineSince, null);
    assert.deepEqual(r.told, []);
});

test('case 5b: the site answers and the live updates do not: twenty seconds from memory alone, and the page says so', async () => {
    const r = load();
    r.clock.now += 5_000;
    r.c.feed(false);
    r.c.feed(false);                       // the database says it more than once
    assert.equal(r.timers.length, 1);
    assert.equal(r.c.offlineSince, null, 'a first answer from memory is no lost connection');
    r.clock.now += 3_000;
    r.c.feed(true);
    assert.equal(r.timers.length, 0, 'the server has answered');

    r.c.feed(false);
    const from = r.clock.now;
    assert.equal(r.timers[0].ms, 20_000);
    await r.wait();
    assert.equal(r.c.offlineSince, from, 'since the first moment, not since the discovery');
    assert.deepEqual(r.told, [['marsvet-connection', from]]);
    r.every().fn();                        // the site still answers
    await settle();
    assert.equal(r.c.offlineSince, from);
    assert.equal(r.told.length, 1, 'nothing new to say');

    r.net.answer = 'nothing';              // now the site too
    r.on.window.offline();
    await settle(); await r.wait();
    assert.equal(r.c.offlineSince, from, 'the first of the two');
    r.c.feed(true);
    assert.notEqual(r.c.offlineSince, null, 'the site is still away');
    r.net.answer = 'version';
    r.on.window.online();
    await settle();
    assert.equal(r.c.offlineSince, null);
    assert.equal(r.told.length, 2, 'gone once, back once');
});

test('case 6: it asks past every cache, with a limit, twice a minute and when the page comes to the front', async () => {
    const r = load();
    assert.equal(r.every().ms, 30_000);
    assert.equal(r.net.asked.length, 0, 'a page that has just loaded has its answer');
    r.on.document.visibilitychange();
    await settle();
    const [q] = r.net.asked;
    assert.match(q.url, /^\/version\.json\?connectivity-probe=\d+$/, 'the one path the service worker leaves alone');
    assert.equal(q.cache, 'no-store');
    assert.ok(q.signal, 'a network that swallows the question ends it');
    assert.equal(r.timers.length, 0, 'an answer clears the limit');
    assert.match(read('ar-app/sw.js'), /version\.json/, 'precondition: the worker names the path');

    const opened = load({ answer: 'nothing', onLine: false });
    await settle();
    assert.equal(opened.net.asked.length, 1, 'a page opened without a connection asks at once');
});

test('case 7: both teacher pages load it, the hub before the panel that reads it', () => {
    const hub = read('ar-app/hub.html');
    assert.ok(hub.indexOf('src="js/connection-watch.js"') > 0);
    assert.ok(hub.indexOf('src="js/connection-watch.js"') < hub.indexOf('src="teacher-dashboard/attention-queue.js"'));
    assert.match(read('ar-app/teacher-dashboard/index.html'), /src="\.\.\/js\/connection-watch\.js"/);
});

test('case 8: a refused listener is asked for again, with a growing pause, and the page knows since when', async () => {
    const r = load(), q = question(), got = [], errors = [];
    r.c.listen(q, (snap, again) => got.push([snap, again]), { news: 'events', refused: (e) => errors.push(e.code) });
    assert.equal(q.last().options, null);
    q.last().next(server);
    assert.equal(r.timers.length, 0, 'nothing to ask while it is heard');

    const from = r.clock.now += 5_000;
    const pauses = [];
    for (let i = 0; i < 6; i++) {
        q.last().refuse('resource-exhausted');
        assert.equal(q.asked.length, i + 1, 'never at once: each try counts as a read');
        pauses.push(r.timers[0].ms / 60_000);
        await r.wait();
        q.last().next(memory);             // the device's own copy comes first, and is no news
        assert.equal(r.c.refusedSince, from, 'since the first refusal');
        assert.equal(r.c.refused(['events']), from);
        assert.equal(r.c.refused(['help-requests']), null);
        assert.equal(r.c.limitReached, true);
    }
    assert.deepEqual(pauses, [1, 2, 4, 8, 15, 15]);
    assert.equal(errors.length, 6);
    assert.equal(r.told.length, 1, 'told once');
    assert.ok(q.last().options.includeMetadataChanges, 'an answer that changes nothing is told too');

    got.length = 0;
    q.last().next(server);
    q.last().next(server);
    assert.equal(r.c.refusedSince, null);
    assert.equal(r.c.limitReached, false);
    assert.equal(r.c.backAt, r.clock.now, 'what was held up arrives first');
    assert.deepEqual(got.map(([, again]) => again), [true, false], 'the first answer after it says so');
    assert.equal(r.told.length, 2);
    assert.equal(r.c.offlineSince, null, 'the connection was there all the time');

    q.last().refuse('permission-denied');
    assert.equal(r.timers[0].ms, 60_000, 'the next one starts from the short pause');
    assert.equal(r.c.limitReached, false);
});

test('case 9: a listener that was ended is not asked for again, nor told of', async () => {
    const r = load(), one = question(), two = question();
    const end = r.c.listen(one, () => {}, { news: 'events' });
    r.c.listen(two, () => {}, { news: 'sessions' });
    one.last().refuse('permission-denied');
    const later = r.clock.now += 1000;
    two.last().refuse('permission-denied');
    assert.equal(r.c.refusedSince, 1_000_000, 'the first of the two');
    end();
    assert.equal(r.timers.length, 1);
    assert.equal(r.c.refusedSince, later);
    await r.wait();
    assert.deepEqual([one.asked.length, two.asked.length], [1, 2]);
});

test('case 10: no word after a sign-out or about what the page does without, and no try behind another tab', async () => {
    const r = load(), q = question(), quiet = question();
    r.c.listen(quiet, () => {}, { news: null });
    quiet.last().refuse('permission-denied');
    assert.equal(r.c.refusedSince, null);
    r.win.firebase = { auth: () => ({ currentUser: null }) };
    r.c.listen(q, () => {}, { news: 'events' });
    q.last().refuse('permission-denied');
    assert.equal(r.c.refusedSince, null);
    assert.deepEqual(r.told, []);
    r.doc.hidden = true;
    await r.wait();
    assert.equal(q.asked.length, 1, 'nobody reads the page');
    r.doc.hidden = false;
    r.on.document.visibilitychange();
    assert.equal(q.asked.length, 2, 'asked as it comes to the front');
});
