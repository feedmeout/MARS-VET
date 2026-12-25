/**
 * The hub's Start says that it is at work, and a message on the Session tab has its full time.
 *
 * Start waits for up to four answers from the network (the class's teams, the
 * right time, the class's older lessons, the publish). On a slow line that is
 * many seconds, in which the page showed nothing and ignored a second press.
 * The read of the older lessons had no limit at all.
 *
 * Each message also had a timer of its own, and an earlier one wiped the next
 * before its time. A failure such as "The session was NOT ended" went after
 * five seconds, too short to read it. It now stays for twenty, or until the
 * lesson's state on the page changes.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, fn } from './source.mjs';

const HUB = hubSource();

function sessionLine() {
    const line = { textContent: '', style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } };
    const live = { textContent: '' };
    const els = { 'mc-session-message': line, 'mc-session-state-live': live, 'mc-session-scenario-select': { value: 'tourism-04' }, 'mc-session-autolock': { value: '45' } };
    const timers = new Map();
    let n = 0;
    const scope = {
        document: { getElementById: id => els[id] || null },
        setTimeout: (f, ms) => { timers.set(++n, { f, ms }); return n; },
        clearTimeout: id => { timers.delete(id); }
    };
    return { line, scope, timers, tick: ms => { for (const [id, t] of [...timers]) if (t.ms <= ms) { timers.delete(id); t.f(); } } };
}

function lift(startClassSession) {
    const s = sessionLine();
    const src = 'let _mcStartInFlight = false; let _mcSessionMessageTimer = null; let _mcLastAnnouncedState = "active";\n'
        + fn(HUB, 'mcShowSessionMessage') + '\n' + fn(HUB, 'mcForgetAnnouncedState') + '\n' + fn(HUB, 'mcStartClassSession')
        + '\nreturn { start: mcStartClassSession, say: mcShowSessionMessage, over: mcForgetAnnouncedState };';
    const AppState = { getSelectedClassName: () => 'Tourism 2B' };
    // eslint-disable-next-line no-new-func
    const hub = new Function('window', 'AppState', 'document', 'setTimeout', 'clearTimeout', 'hubT', 'startClassSession', src)(
        { AppState }, AppState, s.scope.document, s.scope.setTimeout, s.scope.clearTimeout, (_k, fb) => fb,
        () => startClassSession(hub));
    return { ...s, hub };
}

const settle = () => new Promise(r => setTimeout(r, 0));

test('from the press on, the page says that the lesson is starting, until the result', async () => {
    let answer;
    const page = lift(hub => new Promise(r => { answer = () => { hub.say('Session started', 'success'); r(); }; }));
    page.hub.start();
    assert.equal(page.line.textContent, 'Starting session…');
    page.tick(60000);
    assert.equal(page.line.textContent, 'Starting session…', 'it stays for as long as the wait lasts');
    answer();
    await settle();
    assert.equal(page.line.textContent, 'Session started');
});

test('a Start that the teacher cancels leaves no word behind', async () => {
    const page = lift(async () => {});
    page.hub.start();
    await settle();
    assert.equal(page.line.textContent, '');
});

test('an earlier message does not wipe the next one', () => {
    const page = lift(async () => {});
    page.hub.say('one', 'info');
    page.hub.say('two', 'success');
    assert.equal(page.timers.size, 1, 'one timer for the line');
    page.tick(5000);
    assert.equal(page.line.textContent, '');
});

test('a failure stays long enough to be read, and goes when the lesson moves on', () => {
    const page = lift(async () => {});
    page.hub.say('The session was NOT ended', 'error');
    page.tick(5000);
    assert.equal(page.line.textContent, 'The session was NOT ended');
    page.hub.over();
    assert.equal(page.line.textContent, '', 'the server ended it after all');
    page.hub.say('Session ended.', 'info');
    page.hub.over();
    assert.equal(page.line.textContent, 'Session ended.', 'only a failure goes');
    assert.match(fn(HUB, 'mcUpdateSessionUI'), /_mcLastAnnouncedState = announced;[\s\S]{0,420}=== 'assertive'\) line\.textContent = '';/);
});

test('the read of the older lessons has a limit', () => {
    assert.match(fn(HUB, 'startClassSession'), /await hubWithTimeout\(db\.collection\('classSessions'\)\s*\.where\('teacherId', '==', _ownerUid\)\.get\(\), HUB_SAVE_TIMEOUT_MS\)/);
});
