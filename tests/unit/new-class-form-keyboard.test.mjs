/**
 * The New class form works from the keyboard to its end.
 *
 * Escape left the form open, and closing it by its buttons or making the class
 * hid the field that held the focus: the next Tab started at the top of the
 * hub, thirteen stops away from the class just made.
 *
 *  1. Escape in the form closes it.
 *  2. The focus goes back to "+ New class" when the form closes, and only when
 *     the reader was in the form.
 *  3. Create class takes the focus on to the new class, as picking a class from
 *     the list does.
 *
 * Fails against the unmodified tree: 3 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, repoSource, loadFn } from './source.mjs';

const HUB = hubSource();
const noop = () => {};

/** A page with the form open and the focus where `at` says. */
function page(at) {
    const document = { activeElement: null };
    const el = (id, more = {}) => ({ id, style: {}, value: '', focus() { document.activeElement = this; }, ...more });
    const inside = el('mc-v2-new-name', { value: 'Lab A' });
    const nodes = {
        'mc-v2-new-name': inside,
        'mc-v2-new-week': el('mc-v2-new-week', { value: '1' }),
        'mc-v2-new-class-btn': el('mc-v2-new-class-btn'),
        'mc-detail-title': el('mc-detail-title'),
        'elsewhere': el('elsewhere'),
        'mc-v2-create-class-modal': el('mc-v2-create-class-modal', { style: { display: 'flex' }, contains: (n) => n === inside }),
    };
    document.getElementById = (id) => nodes[id] || null;
    document.querySelectorAll = () => [];
    document.activeElement = nodes[at];
    return { document, nodes, focus: () => document.activeElement.id };
}

test('1. Escape in the form closes it', () => {
    const tag = HUB.match(/<[^>]*id="mc-v2-create-class-modal"[^>]*>/)[0];
    const key = tag.match(/data-on-keydown="([^"]*)"/)?.[1];
    assert.ok(key, 'the form listens for keys');
    let closed = 0;
    const handlers = {};
    vm.runInNewContext(repoSource('ar-app/js/actions/hub.js'), {
        MVActions: { define: (map) => Object.assign(handlers, map) }, mcV2CloseCreateClassModal: () => { closed++; },
    });
    handlers[key]({ key: 'a' });
    assert.equal(closed, 0);
    handlers[key]({ key: 'Escape' });
    assert.equal(closed, 1);
});

test('2. the focus goes back to the button, when it was in the form', () => {
    const p = page('mc-v2-new-name');
    loadFn(HUB, 'mcV2CloseCreateClassModal', { document: p.document })();
    assert.equal(p.nodes['mc-v2-create-class-modal'].style.display, 'none');
    assert.equal(p.focus(), 'mc-v2-new-class-btn');

    const away = page('elsewhere');
    loadFn(HUB, 'mcV2CloseCreateClassModal', { document: away.document })();
    assert.equal(away.nodes['mc-v2-create-class-modal'].style.display, 'none');
    assert.equal(away.focus(), 'elsewhere', 'a reader who has moved on stays there');
});

test('3. Create class takes the focus on to the new class', async () => {
    const make = async (at) => {
        const p = page(at);
        await loadFn(HUB, 'mcV2SubmitCreateClass', {
            document: p.document,
            mcV2CloseCreateClassModal: loadFn(HUB, 'mcV2CloseCreateClassModal', { document: p.document }),
            mcV2GetSelectedRadio: (name) => (name === 'mc-v2-track' ? 'hvac' : ''),
            mcV2SetCreateClassError: noop, hubT: (_key, text) => text, getClasses: () => [], saveClasses: async () => true,
            mcResearchModeOn: () => false, mcValidDeliberationSeconds: () => true, CONDITION_LABELS: {},
            mcRenderClassList: noop, mcRenderDetailHeader: noop, mcActiveSubtab: null, mcTabChosen: true,
            mcV2ApplyMode: noop, mcV2RenderClassScreen: noop, setTimeout: noop, window: {},
        })();
        return p.focus();
    };
    assert.equal(await make('mc-v2-new-name'), 'mc-detail-title');
    assert.equal(await make('elsewhere'), 'elsewhere', 'the focus is not taken from a reader who has moved on');
});
