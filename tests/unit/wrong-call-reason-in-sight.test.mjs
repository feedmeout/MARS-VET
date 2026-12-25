/**
 * After a wrong call the reason under the two answers is in sight.
 *
 * The findings panel under (or, on a phone held sideways, beside) the AR scene
 * scrolls to the step to act on. For the word step that is the hint under the
 * words; for the first step it was the two answers alone. On a phone of 360 x
 * 640, 390 x 664 or 844 x 390 a wrong answer turned red and the line that says
 * why ("Clear" would mean bare fins with no ice…) stayed under the panel's
 * bottom edge, so nothing told the student that there was more to read.
 *
 * The page's own keepActionInView runs here over a stand-in for the panel: each
 * element has a place in the panel's scroll, as measured at 844 x 390.
 *
 * Fails against the unmodified tree: 1 of 3.
 *
 * Run via:  cd tests && node --test unit/wrong-call-reason-in-sight.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadFn, repoSource } from './source.mjs';

const PAGE = repoSource('ar-app/js/pages/scene-viewer/controller.js');

/** The panel: `rows` are [name, top, bottom] in its scroll, `view` its height. */
function panel(view, rows, shownNames) {
    const band = {
        clientTop: 0, clientHeight: view, scrollTop: 0,
        scrollHeight: rows[rows.length - 1][2] + 16,
        getBoundingClientRect: () => ({ top: 50 }),
        querySelectorAll: () => rows.map(([name]) => els[name]),
    };
    const els = { band, build: { querySelector: () => null } };
    for (const name of ['opts', 'nudge', 'q', 'reading', 'go', 'report', 'retry', 'dock']) {
        const at = rows.find((r) => r[0] === name);
        const on = !!at && shownNames.includes(name);
        els[name] = {
            offsetParent: on ? band : null,
            classList: { contains: (c) => on && (c === 'show' || c === 'ready') },
            getBoundingClientRect: () => ({ top: 50 + at[1] - band.scrollTop, bottom: 50 + at[2] - band.scrollTop }),
        };
    }
    loadFn(PAGE, 'keepActionInView', {
        els, active: 'c1', spare: () => {}, getComputedStyle: () => ({ position: 'static' }),
    })();
    const seen = (name) => { const r = rows.find((x) => x[0] === name); return r[1] >= band.scrollTop && r[2] <= band.scrollTop + view; };
    return { seen, scrollTop: band.scrollTop };
}

const ROWS = [['dock', 0, 44], ['reading', 146, 192], ['q', 196, 216], ['opts', 222, 268], ['nudge', 279, 337]];

test('a wrong call: its reason is in the panel, with the question and both answers', () => {
    const p = panel(292, ROWS, ['dock', 'reading', 'q', 'opts', 'nudge']);
    assert.ok(p.seen('nudge'), 'the reason was under the panel\'s bottom edge');
    assert.ok(p.seen('opts') && p.seen('q'));
});

test('before a call the panel stays where it was: both answers are in sight as it is', () => {
    const p = panel(292, ROWS, ['dock', 'reading', 'q', 'opts']);
    assert.equal(p.scrollTop, 0);
    assert.ok(p.seen('opts') && p.seen('q'));
});

test('a reason longer than the room keeps the question at the top', () => {
    const p = panel(120, ROWS, ['dock', 'reading', 'q', 'opts', 'nudge']);
    assert.ok(p.seen('q') && p.seen('opts'));
});
