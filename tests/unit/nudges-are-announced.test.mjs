/**
 * Teacher hints and coaching nudges reached the screen but not the student.
 *
 * `CollabUI.showNudge` is the renderer for every teacher-sent hint (the hub's
 * "Send Hint" on the attention rail routes here through app.js
 * `_showTeacherHint`) and every Living Story coaching message. It built a
 * fixed-position div with no role and no aria-live, appended it to the body,
 * and — for the `encouragement` and `suggestion` types — removed it again
 * after eight seconds.
 *
 * So on a blind student's phone the hint slid in silently and vanished. The
 * optional chime is best-effort and vetoed by autoplay policy on a device with
 * no prior gesture, so there was nothing left to notice.
 *
 * The intent was never in doubt: `_showTeacherHint` PREFERS `showNudge` and
 * only falls back to its own toast when `window.CollabUI` is absent — and that
 * fallback sets `role='status'`. On index.html CollabUI is always loaded, so
 * the announced path was the one that never ran.
 *
 * It also mattered to the data. The research log sets `delivered = true` right
 * after `showNudge` returns, so an unannounced nudge still counted as a
 * delivered intervention.
 *
 * `concern` and `intervention` interrupt (`alert` / assertive); `encouragement`
 * and `suggestion` wait their turn (`status` / polite) so a stream of praise
 * cannot talk over a student who is composing.
 *
 * Fails against the unmodified tree: 3 of 5
 * (case 4 pins the fallback that proved the intent, and case 5 the visual
 *  design; both pass either way)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const SRC = read('ar-app/js/collaboration-ui.js');
const APP = read('ar-app/app.js');

/** Run the real showNudge against a fake DOM and return the element it built. */
function renderNudge(type) {
    let built = null;
    const mkEl = () => {
        const attrs = new Map();
        const el = {
            style: { cssText: '' },
            children: [],
            set innerHTML(v) { el._html = v; },
            get innerHTML() { return el._html || ''; },
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
            appendChild: () => {},
            remove: () => {},
            addEventListener: () => {},
            querySelector: () => null,
            querySelectorAll: () => [],
            _attrs: attrs,
        };
        return el;
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0,
        clearTimeout: () => {},
        document: {
            createElement: () => { built = mkEl(); return built; },
            getElementById: () => null,
            body: { appendChild: () => {} },
            head: { appendChild: () => {} },
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener: () => {},
        },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx, { filename: 'collaboration-ui.js' });
    const CollabUI = ctx.window.CollabUI;
    assert.ok(CollabUI && typeof CollabUI.showNudge === 'function',
        'CollabUI.showNudge must still be the renderer');
    CollabUI.showNudge('A hint from your teacher', type);
    assert.ok(built, 'showNudge must build an element');
    return built;
}

test('case 1: a suggestion is announced politely', () => {
    const el = renderNudge('suggestion');
    assert.equal(el.getAttribute('role'), 'status');
    assert.equal(el.getAttribute('aria-live'), 'polite');
    assert.equal(el.getAttribute('aria-atomic'), 'true');
});

test('case 2: a concern interrupts', () => {
    const el = renderNudge('concern');
    assert.equal(el.getAttribute('role'), 'alert',
        'a concern should not wait behind whatever the student is composing');
    assert.equal(el.getAttribute('aria-live'), 'assertive');
});

test('case 3: an intervention interrupts too', () => {
    const el = renderNudge('intervention');
    assert.equal(el.getAttribute('role'), 'alert');
    assert.equal(el.getAttribute('aria-live'), 'assertive');
});

test('case 4: the fallback that settled the intent still announces', () => {
    // _showTeacherHint prefers showNudge and only builds its own toast when
    // CollabUI is missing. If the toast ever loses its role, the precedent the
    // fix was matched to is gone and the pin above should be re-read.
    assert.match(APP, /_showTeacherHint\(text, kind\)/, 'the hint entry point must still exist');
    assert.match(APP, /el\.setAttribute\('role', 'status'\);/,
        'the fallback toast still demonstrates the intended pattern');
});

test('case 5: the notice stands in the page under the header, never over it', () => {
    // The fix above added semantics only. Since the owner's phone test of
    // 8 Dec 2026 ("not overlapping layers of sub-windows") the notice is no
    // longer fixed over the top of the screen (position: fixed, z-index 9998,
    // over the station's header): it stands under the active screen's header
    // and pushes the page down.
    const el = renderNudge('encouragement');
    assert.doesNotMatch(el.style.cssText, /position: fixed/);
    assert.doesNotMatch(el.style.cssText, /z-index/);
    assert.match(SRC, /banner\.insertAdjacentElement\('afterend', nudge\)/);
});
