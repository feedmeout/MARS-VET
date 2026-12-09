/**
 * The attention rail keeps the teacher's focus across refreshes.
 *
 * `refresh()` runs on a 20-second poll plus every Firestore snapshot, one of
 * which is `teamDrafts`, which the module's own comment describes as
 * "rewritten on every debounced Recorder keystroke". If `render()` reassigned
 * `state.mountEl.innerHTML` unconditionally, a keyboard teacher who tabbed to a
 * card's "Send hint" would have the whole rail rebuilt under them by a student
 * typing somewhere: the focused button would cease to exist and focus would
 * fall to `body`, back to the top of a 16,000-line page. The hub mounts the rail
 * inside an `aria-live` panel, so a screen reader would also re-read the whole
 * rail on each rebuild.
 *
 * Two halves, and the first does most of the work: when the generated markup
 * is identical, nothing is reassigned at all, which preserves focus AND stops
 * pointless re-announcements. When a rebuild is genuinely warranted, the
 * focused control's identity is captured from the `data-attn-*` attributes the
 * rail already stamps, and restored afterwards.
 *
 * `attention-filters-aria` and `attention-queue-arm` pin the filter semantics
 * and the arming, not focus preservation.
 *
 * Open decisions, not done here: narrowing the hub's `aria-live` from the whole
 * panel to a small status line, and adding one to the teacher-dashboard mount
 * which has none. Both change what a screen reader says during a lesson and
 * touch markup the module does not own. Skipping identical rebuilds already
 * removes the bulk of the noise.
 *
 * The helper is tested by execution; the swap guard is asserted on the
 * ORDER of operations inside render(), whose dependency surface is the whole
 * module (spec, signals, Firestore state, i18n) and cannot be run in isolation.
 * Case 6 pins the data attributes the restore keys off.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'teacher-dashboard', 'attention-queue.js'), 'utf8');

function extractFunction(name) {
    const at = SRC.indexOf(`function ${name}(`);
    assert.notEqual(at, -1, `function ${name} must exist`);
    const open = SRC.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < SRC.length; i++) {
        if (SRC[i] === '{') depth++;
        else if (SRC[i] === '}') {
            depth--;
            if (depth === 0) return SRC.slice(at, i + 1);
        }
    }
    throw new Error(`unbalanced braces in ${name}`);
}

/** Run the real attnFocusKey against a stub element. */
function keyFor(attrs) {
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(extractFunction('attnFocusKey') + '\nglobalThis.__k = attnFocusKey;', ctx);
    const el = {
        nodeType: 1,
        getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
        hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
    };
    return ctx.__k(el);
}

test('case 1: a card action is identified by action + team', () => {
    assert.equal(keyFor({ 'data-attn-action': 'send-hint', 'data-attn-id': 'Team 3' }),
        '[data-attn-action="send-hint"][data-attn-id="Team 3"]');
});

test('case 2: filters, dismiss and clear-all are identified too', () => {
    assert.equal(keyFor({ 'data-attn-filter': 'high' }), '[data-attn-filter="high"]');
    assert.equal(keyFor({ 'data-attn-dismiss': 'sig-7' }), '[data-attn-dismiss="sig-7"]');
    assert.equal(keyFor({ 'data-attn-clear-all': '' }), '[data-attn-clear-all]');
});

test('case 3: a quoted team name cannot break out of the selector', () => {
    // Team names are teacher-supplied and land straight in an attribute selector.
    const key = keyFor({ 'data-attn-action': 'msg', 'data-attn-id': 'A "B" \\ C' });
    assert.equal(key, '[data-attn-action="msg"][data-attn-id="A \\"B\\" \\\\ C"]');
});

test('case 4: an element with no rail identity is not restored', () => {
    assert.equal(keyFor({ class: 'attn-card' }), null,
        'restoring an arbitrary node would move focus somewhere the teacher never was');
});

test('case 5: render skips the rebuild when nothing changed, and restores focus when it does not', () => {
    const render = extractFunction('render');
    const guard = render.indexOf('state.lastRenderHtml === html');
    const swap = render.indexOf('state.mountEl.innerHTML = html;');
    const capture = render.indexOf('attnFocusKey(active)');
    const restore = render.lastIndexOf('.focus();');

    assert.notEqual(guard, -1, 'an unchanged rail must not be rebuilt at all');
    assert.notEqual(swap, -1, 'the rail is still rendered');
    assert.ok(guard < swap, 'the no-change guard must short-circuit BEFORE the swap');
    assert.ok(capture !== -1 && capture < swap, 'focus identity must be captured before the DOM is replaced');
    assert.ok(restore !== -1 && restore > swap, 'and restored after');
});

test('case 6: the rail still stamps the attributes the restore keys off', () => {
    for (const attr of ['data-attn-action', 'data-attn-id', 'data-attn-filter',
                        'data-attn-dismiss', 'data-attn-clear-all']) {
        assert.ok(SRC.includes(attr), `${attr} must still be emitted, or focus cannot be restored`);
    }
});
