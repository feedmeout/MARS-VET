/**
 * A teacher's page says when it has lost the platform, and judges no team it
 * cannot hear from (js/connection-watch.js).
 *
 * The live lesson page wrote "Connected" when it opened and never again. With
 * the school's network gone it kept a green "Connected" over frozen teams,
 * and after five minutes the "Needs attention" panel named every team as
 * stuck: nothing had come from any of them.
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
    return { c: win.MARSVET_Connection, net, on, told, clock, timers, wait, every: () => every };
}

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
