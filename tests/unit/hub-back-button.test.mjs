/**
 * The browser's Back button in the hub, over an open question or form.
 *
 * Back changed the tab behind them: "Delete class?" then stood over another
 * class, and the New class form lost its page. Back closes them first, as
 * Cancel does, and the tab stays; a typed name is lost only after a question.
 * The steps themselves are tested in a browser (e2e/hub-back-button.spec.mjs).
 *
 * "Delete Team?", the scene library and a story's preview are cards of their
 * own, and Back left the tab behind them. Fails without the change: there is
 * no hubCloseCard.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn } from './source.mjs';

const HUB = hubSource();
const CODE = ['hubKeepPlace', 'hubCloseCard', 'hubOnBack', 'mcV2NewClassTyped', 'mcV2CloseCreateClassModal'].map((name) => fn(HUB, name)).join('\n');
const A = { tab: 'my-classes', cls: 'A', sub: 'teams' }, B = { tab: 'my-classes', cls: 'B', sub: 'teams' };

const CARDS = ['.tm-confirm-dialog', '[data-scene-library]', '#story-preview-modal'];

function hub({ question = false, form = false, typed = '', goOn = true, card = null, onScreen = true } = {}) {
    const log = { went: [], moved: [], asked: [] };
    const state = { question, card };
    const closes = (which) => () => { assert.equal(state.card, which); state.card = null; };
    const modal = { style: { display: form ? 'flex' : 'none' }, getClientRects: () => (modal.style.display === 'none' ? [] : [{}]) };
    const history = { state: null, pushState(s) { history.state = s; }, replaceState(s) { history.state = s; }, go: (n) => log.moved.push(n) };
    const ctx = {
        history, JSON, hubT: (key, fallback) => fallback,
        document: {
            getElementById: (id) => ({ 'mc-v2-create-class-modal': modal, 'mc-v2-new-name': { value: typed } }[id] || null),
            querySelector: (which) => (which === state.card ? { getClientRects: () => (onScreen ? [{}] : []) } : null),
        },
        TeamManagerUI: { _closeConfirm: closes(CARDS[0]) }, SceneLibrary: { close: closes(CARDS[1]) }, hubCloseStoryPreview: closes(CARDS[2]),
        mvCancelCard: () => { const was = state.question; state.question = false; return was; },
        hubLoseChanges: async (places) => { log.asked.push(...places); return goOn; },
        hubGoToPlace: (place) => log.went.push(place.cls),
    };
    vm.createContext(ctx);
    vm.runInContext('let hubStep = 0;\n' + CODE, ctx);
    ctx.hubKeepPlace(A);
    const first = history.state;
    ctx.hubKeepPlace(B, true);
    const second = history.state;
    return { log, state, open: () => modal.style.display !== 'none', back: () => ctx.hubOnBack({ state: first }), again: () => ctx.hubOnBack({ state: second }) };
}

test('Back opens the place before, and nothing else', async () => {
    const h = hub();
    await h.back();
    assert.deepEqual(h.log, { went: ['A'], moved: [], asked: [] });
});

test('Back over an open question cancels it and stays; the next Back moves', async () => {
    const h = hub({ question: true, form: true, typed: 'Beta' });
    await h.back();
    assert.deepEqual(h.log, { went: [], moved: [1], asked: [] });
    assert.equal(h.state.question, false);
    assert.ok(h.open(), 'one at a time');
    await h.again();   // the browser is back where the page is
    assert.deepEqual(h.log, { went: [], moved: [1], asked: [] });
    const next = hub({ question: true });
    await next.back();
    await next.again();
    await next.back();
    assert.deepEqual(next.log.went, ['A']);
});

test('Back closes "Delete Team?", the scene library and a story preview, and the next Back moves', async () => {
    for (const card of CARDS) {
        const h = hub({ card });
        await h.back();
        assert.deepEqual([h.state.card, h.log], [null, { went: [], moved: [1], asked: [] }], card);
        await h.again();
        await h.back();
        assert.deepEqual(h.log.went, ['A'], card);
        // Left open in a tab that is not on the screen, it holds nothing up.
        const away = hub({ card, onScreen: false });
        await away.back();
        assert.deepEqual([away.state.card, away.log.went], [card, ['A']], card);
    }
});

test('Back over the New class form closes it, and asks first when a name is typed', async () => {
    const empty = hub({ form: true });
    await empty.back();
    assert.deepEqual([empty.open(), empty.log], [false, { went: [], moved: [1], asked: [] }]);
    const stay = hub({ form: true, typed: 'Beta', goOn: false });
    await stay.back();
    assert.deepEqual([stay.open(), stay.log], [true, { went: [], moved: [1], asked: ['New class'] }]);
    const leave = hub({ form: true, typed: 'Beta' });
    await leave.back();
    assert.equal(leave.open(), false);
});
