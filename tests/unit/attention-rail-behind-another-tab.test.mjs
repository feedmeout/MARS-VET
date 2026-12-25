/**
 * A teacher's page behind another tab does not go on reading the class's teams.
 *
 * While a lesson runs, "Needs attention" reads the class's team records from
 * the server once a minute, since students write themselves into their team
 * from their own phones. A hub left open behind another tab did the same for
 * the whole lesson, with nobody looking at the panel: eight teams, some 45
 * times. It now waits, and asks at once when the tab comes to the front.
 *
 * The whole module runs here, on a clock of its own and with timers and
 * listeners that are counted.
 *
 * Fails against the unmodified tree: 2 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, withMV } from './source.mjs';

const read = (rel) => readSource(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', rel), 'utf8');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const SPEC = JSON.parse(read('ar-app/teacher-dashboard/attention-spec.json'));
const MIN = 60 * 1000;
const START = Date.parse('2026-05-01T08:00:00.000Z');
const settle = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); };

function railPage() {
    const page = { at: START + MIN, asked: 0, timers: new Map(), heard: [], hidden: false };
    class PageDate extends Date {
        constructor(...a) { super(...(a.length ? a : [page.at])); }
        static now() { return page.at; }
    }
    const lesson = JSON.stringify({ sessionId: 's1', className: 'Class', classCode: 'MARS-TEST',
        startTime: new Date(START).toISOString(), autoLockAfterMinutes: 45, state: 'active' });
    const localStorage = { getItem: (k) => (k === 'marsvet-active-session' ? lesson : null), setItem() {}, removeItem() {} };
    const team = { id: 'T001', code: 'MARS-1234', name: 'Team', isConfigured: true, maxSize: 4, members: [] };
    const document = {
        get hidden() { return page.hidden; },
        addEventListener: (type, cb) => { page.heard.push([type, cb]); },
        removeEventListener: (type, cb) => { page.heard = page.heard.filter(([t, c]) => t !== type || c !== cb); },
        querySelector: () => null, getElementById: () => null, currentScript: null, activeElement: null,
    };
    const ctx = {
        document, localStorage, navigator: {}, Date: PageDate, console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, clearInterval: (id) => page.timers.delete(id),
        setInterval: (cb, every) => { const id = {}; page.timers.set(id, { cb, every }); return id; },
        fetch: async () => ({ ok: true, json: async () => SPEC }),
        window: { localStorage, location: { pathname: '/hub.html' },
            AppState: { getClassSpecId: () => 'C01' },
            TeamManager: { getAllTeams: () => [team], refreshClassTeamsFromCloud: async () => { page.asked++; } } },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(AQ, withMV(ctx));
    page.rail = ctx.window.AttentionQueue;
    page.pass = async (minutes) => {
        for (const end = page.at + minutes * MIN; page.at < end;) {
            page.at += 20 * 1000;
            for (const { cb } of page.timers.values()) cb();
            await settle();
        }
    };
    page.turn = async (hidden) => {
        page.hidden = hidden;
        for (const [type, cb] of page.heard) if (type === 'visibilitychange') cb();
        await settle();
    };
    return page;
}
const panel = () => ({ innerHTML: '', addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: () => null });

test('no reads behind another tab, one at once when it comes to the front, then one a minute', async () => {
    const page = railPage();
    page.rail.mount(panel());
    await settle();
    await page.pass(3);
    assert.equal(page.asked, 4, 'on the screen: at once and every minute');
    await page.turn(true);
    await page.pass(30);
    assert.equal(page.asked, 4, 'nobody reads the panel');
    await page.turn(false);
    assert.equal(page.asked, 5);
    await page.pass(3);
    assert.equal(page.asked, 8);
});

test('a panel taken off the page leaves no timer and no listener, however often it comes back', async () => {
    const page = railPage();
    for (let i = 0; i < 3; i++) {
        page.rail.mount(panel());
        await settle();
        assert.equal(page.timers.size, 1);
        assert.deepEqual(page.heard.map(([type]) => type).sort(), ['marsvet-connection', 'marsvet-language-changed', 'visibilitychange']);
        page.rail.unmount();
        assert.equal(page.timers.size + page.heard.length, 0);
    }
});
