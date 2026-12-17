import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadCards } from './page-cards.mjs';

function open() {
    const ctx = loadCards();
    const result = ctx.mvAlert('A long message. '.repeat(200));
    const css = ctx.document.getElementById('mv-dialog-styles').textContent;
    return { ...ctx, result, css };
}

test('the card is in the active screen with no scrim', () => {
    const { card, css } = open();
    assert.equal(card().className, 'mv-dialog');
    assert.doesNotMatch(css, /mv-dialog-overlay|\.mv-dialog[^{}]*\{[^}]*position:\s*(fixed|absolute)/);
});

test('the message precedes the content it blocks', () => {
    const { screen, opener } = open();
    assert.equal(screen.children[1], opener);
    assert.ok(opener.hasAttribute('inert'));
});

test('a short dialog is still centred horizontally', () => {
    assert.match(open().css, /\.mv-dialog\{[^}]*margin:[^;}]*auto/);
});

test('tall dialogs grow with the page and the actions can wrap', () => {
    const { css } = open();
    assert.doesNotMatch(css, /\.mv-dialog\{[^}]*(height:|overflow-y:)/);
    assert.match(css, /\.mv-dialog-actions\{[^}]*flex-wrap:wrap/);
});

test('Escape acknowledges the alert and restores the opener', async () => {
    const { document, result, opener } = open();
    document.fire('keydown', { key: 'Escape' });
    assert.equal(await result, true);
    assert.equal(document.activeElement, opener);
    assert.ok(!opener.hasAttribute('inert'));
});

test('the alert can also be dismissed by touch', async () => {
    const { card, result } = open();
    card().querySelector('[data-act="ok"]').fire('click');
    assert.equal(await result, true);
});

test('Escape cancels queued questions in order and never accepts a default value', async () => {
    const { mvConfirm, mvPrompt, document, card, screen, opener } = loadCards();
    const first = mvConfirm('Delete?', { danger: true });
    const second = mvPrompt('Name?', 'Example');
    assert.equal(screen.children.length, 2);
    assert.match(card().innerHTML, /Delete\?/);
    assert.equal(document.activeElement, card().querySelector('[data-act="cancel"]'));
    document.fire('keydown', { key: 'Escape' });
    assert.equal(await first, false);
    assert.equal(document.activeElement.value, 'Example');
    document.fire('keydown', { key: 'Escape' });
    assert.equal(await second, null);
    assert.equal(document.activeElement, opener);
});

test('the page scrolls to the top of a long message', () => {
    assert.equal(open().card().scrolled.block, 'start');
});

test('closing the card leaves previously inert content alone', async () => {
    const { screen, mvConfirm, document } = loadCards();
    const disabled = screen.appendChild(document.createElement('section'));
    disabled.setAttribute('inert', '');
    const answer = mvConfirm('Continue?');
    document.activeElement.fire('click');
    assert.equal(await answer, true);
    assert.ok(disabled.hasAttribute('inert'));
});

test('a later page change does not pull the reader back to the card', () => {
    const { document, card, mutate } = open();
    const dialog = card();
    dialog.scrolled = undefined;
    document.activeElement = document.body;
    mutate();
    assert.equal(dialog.scrolled, undefined);
    assert.equal(document.activeElement, document.body);
});
