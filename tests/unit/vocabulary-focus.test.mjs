/**
 * The vocabulary modal claimed to be modal and behaved like a tooltip,
 * and the dead orchestrator that its header credited as a caller.
 *
 * `VocabPopup.show()` built an overlay with `role="dialog"` and
 * `aria-modal="true"` — a promise to assistive technology that everything
 * outside is inert — and then did nothing to keep that promise. No focus was
 * moved into it, no Tab was trapped, no focus was handed back on close.
 * Measured in Chromium against the real index.html, the tab walk out of an
 * open card was:
 *
 *     r38-outside → vocab-popup-close → BODY → sr-only → consent-data-collection
 *
 * The FIRST Tab left the dialog and the fifth reached the consent form behind
 * the overlay.
 *
 * THE FOCUS LEAK IS NOT AN EDGE CASE, which is what made it worth fixing. The module
 * describes itself as the fallback for terms outside the MarsVocab dictionary.
 * That dictionary is a curated 16-word core list; the scenarios author 161
 * vocabulary terms. 160 of them land in the popup modal — so it is the vocabulary
 * surface a student actually meets, in every scenario, in both tracks, and the
 * students it matters most to are the ones looking words up. The measurement
 * is re-run below rather than quoted, so the claim cannot quietly go stale.
 *
 * Two more focus defects fell out of fixing it, both browser-confirmed:
 *
 *   - `MarsVocab.showForTerm` never recorded an opener. Only the two inline
 *     `.vocab-word` handlers ever set `state.lastTrigger`, so opening the
 *     popover from a Vocab-panel chip left the word a student had tapped
 *     EARLIER on record, and Escape threw focus across the page to it.
 *
 *   - the Vocab panel's chips were bare `<div onclick>`: no role, no tabindex,
 *     no key handler. The popup they open was mouse-only.
 *
 * And the interaction that made the first fix wrong twice before it was right:
 * scene-viewer.html runs its own dialog-stack manager (MarsArDialogs) bound on
 * document/CAPTURE at page start. Its Escape closed the Vocab PANEL underneath
 * the card — one press dismissed both, and focus fell to <body> because the
 * chip to return to had just been hidden with it. A capture-phase listener in
 * vocab-popup.js cannot win that race, because the manager is bound first;
 * `stopPropagation` never reaches a listener that already ran. The fix is to
 * REGISTER with the manager (pushTransient/popTransient, the same idiom
 * decision-system.js's confirm card has used since the fix) so the card becomes
 * the top of its stack, and to keep the local handler only for index.html,
 * which has no manager at all.
 *
 * Separately: `story-flow.js`, 487 lines that no code path could reach.
 * `window.STORY_FLOW_AUTOINIT` — the flag its own DOMContentLoaded handler
 * required — was set by nothing, and `window.storyFlow` had zero references
 * outside the file. An earlier fix had already caught it hijacking scenes
 * and neutered it behind that flag; what was left was a hard-coded duplicate
 * of one week's HVAC content, shipped to every student device and precached
 * offline by the service worker. The fix deferred two comparable surfaces because
 * they were live-study behaviour questions; story-flow.js is not one — there is no
 * behaviour to choose, so it is deleted rather than documented. Its inertness
 * guards now assert the stronger property: it is gone, and no HVAC content
 * bleeds into a tourism scene.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
/** Source with comments stripped — an assertion must not pass on prose. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const POPUP = code(read('ar-app/js/vocab-popup.js'));
const VOCAB = code(read('ar-app/js/vocab.js'));
const VIEWER = read('ar-app/scene-viewer.html');

/** The body of a brace-balanced function, found by its opening line. */
function body(src, opener) {
    const at = src.indexOf(opener);
    assert.notEqual(at, -1, `no longer present: ${opener}`);
    let i = src.indexOf('{', at), depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
    }
    assert.fail(`unbalanced braces after ${opener}`);
}

// ── why the modal matters: it is the majority path, not the fallback ────────

test('the dictionary now covers the catalogue — the modal is genuinely the fallback', () => {
    // Re-measured, not quoted. The fix pinned the opposite (16 dict words, 160
    // terms falling through to the modal) precisely so that growing the
    // dictionary would force a rewrite of the case. Full coverage was decided
    // 2026-08-23: every authored term routes to the MarsVocab popover, and
    // the modal serves only custom-scene terms and future gaps. The focus
    // contract below stays — a focus promise does not lapse with traffic.
    const spec = JSON.parse(read('ar-app/js/vocab-spec.json'));
    const dict = new Set(Object.values(spec.dict || {})
        .map((e) => (e && e.en ? String(e.en).trim().toLowerCase() : '')).filter(Boolean));

    const ctx = { console: { log() {}, warn() {}, error() {} },
                  Object, Array, String, Number, JSON, Math, Date, module: undefined };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js',
                     'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const terms = new Set();
    const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o.vocabulary)) {
            for (const v of o.vocabulary) {
                const t = ((v && (v.term || v.en)) || '').trim();
                if (t) terms.add(t);
            }
        }
        for (const k of Object.keys(o)) walk(o[k]);
    };
    for (const e of Object.values(ctx.window.SCENARIOS_DATA)) (e.scenarios || []).forEach(walk);

    assert.ok(terms.size > 100, `only ${terms.size} authored terms — the walk broke`);
    const fallThrough = [...terms].filter((t) => !dict.has(t.toLowerCase()));
    assert.deepEqual(fallThrough, [],
        fallThrough.length + ' authored term(s) still fall through to the legacy modal — '
        + 'coverage regressed; see vocab-coverage.test.mjs for the per-entry contract');
});

// ── the focus contract the modal now actually keeps ─────────────────────────

test('the modal still declares itself modal', () => {
    // The premise. Drop the claim and the obligations below become optional —
    // so if the claim ever goes, the whole suite should be revisited on purpose.
    assert.match(POPUP, /setAttribute\('role', 'dialog'\)/);
    assert.match(POPUP, /setAttribute\('aria-modal', 'true'\)/);
});

test('focus is moved into the dialog when it opens', () => {
    const fn = body(POPUP, 'function show(term, definition)');
    assert.match(fn, /setAttribute\('tabindex', '-1'\)/,
        'the overlay must be focusable, or focus() on it is a no-op');
    assert.match(fn, /getElementById\(ROOT_ID\);\s*if \(live\) \{ try \{ live\.focus\(\)/,
        'the dialog itself must take focus, so the term and definition are announced');
});

test('the opener is captured, and focus is handed back to it on close', () => {
    const show = body(POPUP, 'function show(term, definition)');
    assert.match(show, /const opener = document\.activeElement;/);
    assert.match(show, /returnTo = \(opener && opener !== document\.body\) \? opener : null;/,
        '<body> is not an opener — restoring to it is the same as restoring to nothing');
    // Order matters: the teardown of a previous card must not consume the
    // activeElement reading meant for the new card.
    assert.ok(show.indexOf('const opener = document.activeElement;') < show.indexOf('close(false)'),
        'the opener must be read BEFORE the replacement close runs');

    const fn = body(POPUP, 'function close(restoreFocus)');
    assert.match(fn, /if \(back && back\.isConnected && typeof back\.focus === 'function'\) back\.focus\(\);/,
        'close must hand focus back to whatever opened the dialog');
    assert.match(fn, /if \(restoreFocus === false\) return;/,
        'the replacement close inside show() must NOT restore, or it fights the focus being set');
});

test('Tab is trapped inside the card', () => {
    const fn = body(POPUP, 'function onKeyDown(e)');
    assert.match(fn, /if \(e\.key !== 'Tab'\) return;/);
    assert.match(fn, /if \(!root\.contains\(at\)\) \{ first\.focus\(\); e\.preventDefault\(\); \}/,
        'focus already outside the card must be pulled back in');
    assert.match(fn, /e\.shiftKey && at === first.*last\.focus\(\)/s, 'shift-Tab must wrap backwards');
    assert.match(fn, /!e\.shiftKey && at === last.*first\.focus\(\)/s, 'Tab must wrap forwards');
});

test('the local handler captures, and swallows the keys it answers', () => {
    // Bubble-phase would let the host page act on the same press.
    assert.match(POPUP, /document\.addEventListener\('keydown', onKeyDown, true\)/);
    assert.match(POPUP, /document\.removeEventListener\('keydown', onKeyDown, true\)/,
        'a capture listener removed without the capture flag is never removed at all');
    const fn = body(POPUP, 'function onKeyDown(e)');
    assert.match(fn, /e\.stopPropagation\(\);\s*close\(\);/, 'Escape must not also reach the page');
});

// ── and defers to the host page's dialog stack where there is one ───────────

test('the card registers with MarsArDialogs, and pops itself off', () => {
    // Racing the manager cannot work — it binds on document/capture at page
    // start, so it always answers first. Joining its stack is the fix.
    const show = body(POPUP, 'function show(term, definition)');
    assert.match(show, /dialogs\.pushTransient\(root, \(\) => close\(\)\)/,
        'the card must become the TOP of the host stack, or Escape closes the panel under it');
    assert.match(show, /managed = true;/);

    const fn = body(POPUP, 'function close(restoreFocus)');
    assert.match(fn, /if \(root && dialogs && dialogs\.popTransient\) dialogs\.popTransient\(root\);/,
        'the stack must not be left holding a detached node');
    assert.ok(fn.indexOf('popTransient') < fn.indexOf('root.remove()'),
        'pop before the node leaves the DOM');

    assert.match(body(POPUP, 'function onKeyDown(e)'), /^\{\s*if \(managed\) return;/,
        'while the manager drives, the local handler must stay out of the way entirely');
});

test('both host pages are accounted for', () => {
    // index.html has no MarsArDialogs, which is the only reason the local
    // handler still exists. If it ever gains one, the guard should be revisited.
    assert.match(read('ar-app/index.html'), /<script src="js\/vocab-popup\.js"><\/script>/);
    assert.ok(!/MarsArDialogs/.test(read('ar-app/index.html')),
        'index.html gained a dialog manager — the local-handler fallback needs rechecking');
    assert.match(VIEWER, /window\.MarsArDialogs = \(function \(\)/);
    assert.match(VIEWER, /pushTransient: pushTransient, popTransient: popTransient/,
        'the manager must keep exposing the API vocab-popup.js now depends on');
});

// ── the popover: Escape returns focus to ITS OWN opener, not an older one ───

test('showForTerm records the opener it was actually called from', () => {
    const fn = body(VOCAB, 'function showForTerm(slug)');
    assert.match(fn, /const opener = document\.activeElement;/);
    assert.match(fn, /state\.lastTrigger = \(opener && opener !== document\.body\) \? opener : null;/,
        'without this, Escape returns focus to a word tapped earlier, elsewhere on the page');
    // The inline paths still set it themselves — showForTerm must not have replaced them.
    assert.equal((VOCAB.match(/state\.lastTrigger = w;/g) || []).length, 2,
        'the two inline .vocab-word handlers must still record their own trigger');
});

// ── the chips that open it are reachable without a mouse ────────────────────

test('the Vocab panel chips are keyboard-operable', () => {
    // Brace-matched, not a byte window: a fixed slice truncates the moment a
    // comment grows inside the block, and fails while the property holds.
    assert.equal((VIEWER.match(/if \(window\.VocabPopup\) \{/g) || []).length, 1,
        'more than one chip wiring block — this test would only check the first');
    const block = body(VIEWER, 'if (window.VocabPopup) {');
    assert.match(block, /chip\.setAttribute\('role', 'button'\)/, 'announced as a control');
    assert.match(block, /chip\.setAttribute\('tabindex', '0'\)/, 'reachable by Tab');
    assert.match(block, /ev\.key !== 'Enter' && ev\.key !== ' '/, 'Enter and Space open it');
    assert.match(block, /chip\.onclick = open;/, 'and the mouse path is the same call');
});

// ── the dead orchestrator ───────────────────────────────────────────────────

test('story-flow.js is gone', () => {
    assert.equal(existsSync(resolve(repo, 'ar-app/js/story-flow.js')), false);
});

test('and nothing loads, precaches, or references it', () => {
    assert.ok(!/story-flow\.js/.test(read('ar-app/scene-viewer.html')),
        'the scene viewer must not request a file that no longer exists');
    assert.ok(!/story-flow\.js/.test(read('ar-app/sw.js')),
        'a precache list entry that 404s fails the whole install step');

    // No live reference anywhere in the app. Comments recording the deletion
    // are fine — code reaching for the global is not.
    const offenders = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === 'assets' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            const src = readFileSync(full, 'utf8');
            const stripped = /\.html$/.test(name)
                ? code(src.replace(/<!--[\s\S]*?-->/g, '')) : code(src);
            if (/storyFlow|StoryFlowManager/.test(stripped)) offenders.push(full.replace(repo + '/', ''));
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(offenders, [], `these still reach for the deleted orchestrator: ${offenders.join(', ')}`);
});

test('the flag it waited for was never set by anything', () => {
    // The premise that made deletion correct rather than destructive, checked
    // rather than trusted: its init() ran only under the flag.
    const offenders = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === 'assets' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            if (/STORY_FLOW_AUTOINIT/.test(readFileSync(full, 'utf8'))) {
                offenders.push(full.replace(repo + '/', ''));
            }
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(offenders, [], 'the opt-in flag is back — the deletion premise no longer holds');
});

test('the inertness guards became gone-ness guards', () => {
    // Deleting the module orphans any assertion phrased against its internals.
    // Both guards now check the behaviour instead, which is the stronger claim.
    const e2e = read('tests/e2e/functional-flows.spec.mjs');
    assert.match(e2e, /typeof window\.storyFlow\)\)\.toBe\('undefined'\)/,
        'the e2e guard must assert the global is gone');
    assert.match(e2e, /'evaporator', 'walk-in cooler', 'maria papadopoulos'/,
        'and that no HVAC content bleeds into a tourism scene');
    const audit = read('tests/audit-live-surfaces.mjs');
    assert.match(audit, /the deleted orchestrator is back/,
        'the live-surface audit must still watch for the global reappearing');
});
