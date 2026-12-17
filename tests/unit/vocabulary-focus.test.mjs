// Custom definitions keep the keyboard behaviour of the vocabulary card.

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { loadCards } from './page-cards.mjs';
import { readSource, fnBody } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
/** Source with comments stripped — an assertion must not pass on prose. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const POPUP = code(read('ar-app/js/vocab-popup.js'));
const VOCAB = code(read('ar-app/js/vocab.js'));
const VIEWER = read('ar-app/scene-viewer.html');

// ── why the modal matters: it is the majority path, not the fallback ────────

test('the dictionary now covers the catalogue — the modal is genuinely the fallback', () => {
    // Re-measured, not quoted. Growing the dictionary forces a rewrite of this
    // case on purpose. Every authored term routes to the MarsVocab popover, and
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

test('the custom term appears after its opener with no scrim', () => {
    const { VocabPopup, screen, opener } = loadCards('vocab-popup');
    VocabPopup.show('Unlisted', 'Meaning');
    assert.equal(screen.children[0], opener);
    const card = screen.children[1];
    assert.equal(card.id, 'vocab-popup-root');
    assert.equal(card.getAttribute('role'), 'dialog');
    assert.equal(card.getAttribute('aria-label'), 'Unlisted');
    assert.equal(card.getAttribute('aria-modal'), null);
});

test('focus moves into the definition and returns on Escape', () => {
    const { VocabPopup, document, opener } = loadCards('vocab-popup');
    VocabPopup.show('Unlisted', 'Meaning');
    assert.equal(document.activeElement.id, 'vocab-popup-root');
    document.fire('keydown', { key: 'Escape' });
    assert.equal(document.activeElement, opener);
});

test('replacing a definition keeps the original opener for the close action', () => {
    const { VocabPopup, screen, opener, document } = loadCards('vocab-popup');
    VocabPopup.show('First', 'Definition');
    VocabPopup.show('Second', 'Definition');
    assert.equal(screen.children.length, 2);
    assert.equal(screen.children[1].getAttribute('aria-label'), 'Second');
    VocabPopup.close();
    assert.equal(document.activeElement, opener);
});

test('Tab is trapped inside the card', () => {
    const fn = fnBody(POPUP, 'onKeyDown');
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
    const fn = fnBody(POPUP, 'onKeyDown');
    assert.match(fn, /e\.stopPropagation\(\);\s*close\(\);/, 'Escape must not also reach the page');
});

// ── and defers to the host page's dialog stack where there is one ───────────

test('the card registers with MarsArDialogs, and pops itself off', () => {
    // Racing the manager cannot work — it binds on document/capture at page
    // start, so it always answers first. Joining its stack is the fix.
    const show = fnBody(POPUP, 'show');
    assert.match(show, /dialogs\.pushTransient\(root, \(\) => close\(\)\)/,
        'the card must become the TOP of the host stack, or Escape closes the panel under it');
    assert.match(show, /managed = true;/);

    const fn = fnBody(POPUP, 'close');
    assert.match(fn, /if \(root && dialogs && dialogs\.popTransient\) dialogs\.popTransient\(root\);/,
        'the stack must not be left holding a detached node');
    assert.ok(fn.indexOf('popTransient') < fn.indexOf('root.remove()'),
        'pop before the node leaves the DOM');

    assert.match(fnBody(POPUP, 'onKeyDown'), /^\{\s*if \(managed\) return;/,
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
    const fn = fnBody(VOCAB, 'showForTerm');
    // MV.html.opener: what holds focus, or in Safari (which does not focus a tapped button) the chip just tapped.
    assert.match(fn, /const opener = window\.MV && MV\.html\.opener \? MV\.html\.opener\(\) : document\.activeElement;/);
    assert.match(fn, /state\.lastTrigger = \(opener && opener !== document\.body\) \? opener : null;/,
        'without this, Escape returns focus to a word tapped earlier, elsewhere on the page');
    // The inline paths still set it themselves — showForTerm must not have replaced them.
    assert.equal((VOCAB.match(/state\.lastTrigger = w;/g) || []).length, 2,
        'the two inline .vocab-word handlers must still record their own trigger');
});

// ── the chips that opened it from the AR view ───────────────────────────────
//
// The AR view has no Vocabulary panel: the station page's Words list and the
// writing page's word bank carry the same words. The station page's chips are <button>s (js/briefing-v3.js wordsHTML).

test('the AR view has no Vocab panel chips left, and the station page\'s chips are buttons', () => {
    assert.equal((VIEWER.match(/if \(window\.VocabPopup\) \{/g) || []).length, 0,
        'a chip wiring block is back in the AR view');
    assert.ok(!/id="vocab-terms-list"/.test(VIEWER), 'the panel\'s list is back');
    assert.match(read('ar-app/js/briefing-v3.js'), /'<button type="button" class="vocab-item bv3-chip"/);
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
            const src = readSource(full, 'utf8');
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
            if (/STORY_FLOW_AUTOINIT/.test(readSource(full, 'utf8'))) {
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
