/**
 * A stray Enter must not confirm a destructive dialog.
 *
 * ui-dialogs.js backs every mvConfirm in the app, including "Delete All Teams?",
 * "Delete class?" and the sandbox reset. Two rules keep Enter safe:
 *
 *   1. The Enter handler acts on the focused element, not on the document. A
 *      document keydown listener runs before the browser activates the focused
 *      button, so Enter while CANCEL is focused must resolve false.
 *   2. A danger:true dialog opens with focus on cancel, so a stray Enter or
 *      Space never lands on the destroying button.
 *
 * Unchanged paths: a plain confirm opens on OK and Enter returns true, Escape
 * cancels, and Enter in an mvPrompt input submits its value.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadCards } from './page-cards.mjs';

test('Enter leaves the focused action button in charge', async () => {
    const { card, mvConfirm, document } = loadCards();
    const result = mvConfirm('Delete?', { danger: true });
    const cancel = document.activeElement;
    card().fire('keydown', { key: 'Enter', target: cancel });
    cancel.fire('click');
    assert.equal(await result, false);
});

test('a destructive dialog opens with Cancel focused', () => {
    const { card, mvConfirm, document } = loadCards();
    mvConfirm('Delete?', { danger: true });
    assert.equal(document.activeElement, card().querySelector('[data-act="cancel"]'));
});

test('loading a replacement needs an explicit choice, never Escape or the initial focus', async () => {
    const { card, mvConfirm, document } = loadCards();
    const choose = () => mvConfirm('Changed', { danger: true, okText: 'Keep mine', otherText: 'Load <new>' });
    const first = choose();
    assert.equal(document.activeElement, card().querySelector('[data-act="cancel"]'));
    assert.match(card().innerHTML, /Load &lt;new&gt;/);
    document.fire('keydown', { key: 'Escape' });
    assert.equal(await first, false);
    const second = choose();
    card().querySelector('[data-act="other"]').fire('click');
    assert.equal(await second, null);
});

test('prompts focus their input and ordinary dialogs focus OK', async () => {
    const { card, mvConfirm, mvPrompt, document } = loadCards();
    const confirm = mvConfirm('Continue?');
    assert.equal(document.activeElement, card().querySelector('[data-act="ok"]'));
    document.activeElement.fire('click');
    assert.equal(await confirm, true);
    const prompt = mvPrompt('Grade', 'A', { note: { label: 'Feedback', value: 'Good' } });
    assert.equal(document.activeElement, card().querySelector('.mv-dialog-input'));
    card().fire('keydown', { key: 'Enter', target: card().querySelector('.mv-dialog-note') });
    assert.equal(card().className, 'mv-dialog');
    card().fire('keydown', { key: 'Enter', target: document.activeElement });
    assert.deepEqual({ ...await prompt }, { value: 'A', note: 'Good' });
});

test('Escape still cancels a confirm and a prompt', async () => {
    const { mvConfirm, mvPrompt, document } = loadCards();
    const confirm = mvConfirm('Delete?');
    document.fire('keydown', { key: 'Escape' });
    assert.equal(await confirm, false);
    const prompt = mvPrompt('Name', 'Example');
    document.fire('keydown', { key: 'Escape' });
    assert.equal(await prompt, null);
});

// The hub's Back button (hub-back-button.test.mjs). Fails without the change.
test('a card cancelled from outside answers whoever waits for it, one card at a time', async () => {
    const { mvConfirm, mvPrompt, mvAlert, mvCancelCard, card } = loadCards();
    assert.equal(mvCancelCard(), false, 'nothing is open');
    const answers = [mvConfirm('Delete?', { danger: true }), mvPrompt('Name', 'Example'), mvAlert('Message')];
    for (const [i, answer] of [false, null, true].entries()) {
        assert.equal(mvCancelCard(), true);
        assert.equal(await answers[i], answer);
    }
    assert.notEqual(card()?.className, 'mv-dialog');
    assert.equal(mvCancelCard(), false);
});

test('an alert acknowledges only on dismissal', async () => {
    const { mvAlert, card, document } = loadCards();
    const result = mvAlert('Message');
    card().fire('click');
    assert.equal(card().className, 'mv-dialog');
    document.fire('keydown', { key: 'Escape' });
    assert.equal(await result, true);
});

test('a prompt cancels to null and a confirm to false', async () => {
    const { mvConfirm, mvPrompt, card } = loadCards();
    const confirm = mvConfirm('Continue?');
    card().querySelector('[data-act="cancel"]').fire('click');
    assert.equal(await confirm, false);
    const prompt = mvPrompt('Name');
    card().querySelector('[data-act="cancel"]').fire('click');
    assert.equal(await prompt, null);
});

test('dialog text is escaped before newline conversion', () => {
    const { mvAlert, card } = loadCards();
    mvAlert('<b>Team</b>\nReport');
    assert.match(card().innerHTML, /&lt;b&gt;Team&lt;\/b&gt;<br>Report/);
});

test('the document listener is removed on close', async () => {
    const { mvAlert, document } = loadCards();
    const result = mvAlert('Message');
    document.fire('keydown', { key: 'Escape' });
    await result;
    document.fire('keydown', { key: 'Escape', preventDefault() { assert.fail('listener still attached'); } });
});
