import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { loadCards } from './page-cards.mjs';

const SIBLING = readFileSync(new URL('../../ar-app/js/writing-task-timer.js', import.meta.url), 'utf8');

function warning() {
    const ctx = loadCards('session-timer');
    ctx.SessionTimer.showWarning('One minute', 'Finish now.', 'critical');
    ctx.note = ctx.document.body.children.find(c => c.className === 'session-warning-card');
    return ctx;
}

test('the time warning is announced', () => {
    const { note } = warning();
    assert.equal(note.getAttribute('role'), 'alert');
    assert.equal(note.getAttribute('aria-live'), 'assertive');
    assert.equal(note.getAttribute('aria-atomic'), 'true');
    assert.ok(note.getAttribute('aria-labelledby'));
});

test('the warning is a notice: typing keeps its focus and nothing turns inert', () => {
    const { document, timers, opener, screen, note } = warning();
    assert.equal(document.activeElement, opener);
    assert.ok(!screen.children.includes(note));
    assert.ok(!opener.hasAttribute('inert'));
    timers.find(t => t.ms === 10000).fn();
    assert.equal(note.isConnected, false);
});

test('the expiry lock is a named screen in place of the app', () => {
    const { SessionTimer, document } = loadCards('session-timer');
    SessionTimer.showExpirationModal();
    const lock = document.getElementById('session-expired-modal');
    assert.equal(lock.tagName, 'MAIN');
    assert.ok(lock.getAttribute('aria-labelledby'));
    assert.equal(lock.getAttribute('aria-modal'), null);
    assert.equal(lock.getAttribute('tabindex'), '-1');
});

test('the expiry lock takes focus, including on cold return', () => {
    const { SessionTimer, document } = loadCards('session-timer');
    SessionTimer.showExpirationModal({ recoverable: true });
    assert.equal(document.activeElement, document.getElementById('session-expired-modal'));
    assert.match(document.activeElement.innerHTML, /Start a new session/);
});

test('case 5: the sibling timer still shows the pattern being matched', () => {
    assert.match(SIBLING, /role="alertdialog" tabindex="-1"/,
        'writing-task-timer.js is the precedent this fix follows');
    assert.match(SIBLING, /role="status" aria-live="polite"/,
        'and its live region for the ticking clock');
});
