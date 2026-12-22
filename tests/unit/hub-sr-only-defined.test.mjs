/**
 * The hub defines `.sr-only`, so the Session tab does not show "<class> — ACTIVE"
 * twice.
 *
 * The status box reads "Tourism 2B ACTIVE". The Session tab's live region
 * (#mc-session-state-live, class sr-only), written by mcUpdateSessionUI for screen
 * readers only, reads "Tourism 2B — ACTIVE". `.sr-only` is defined in
 * app-styles.css, the student app's stylesheet, and hub.html does not load it, so
 * the hub defines `.sr-only` in its own stylesheet; otherwise the announcement
 * paints as ordinary text. The only sr-only use in hub.html and in the local scripts
 * it loads is that live region, so the rule hides nothing a teacher sees. The second
 * case keeps that true: a new sr-only use in the hub must be a live region or the
 * test names it for review.
 *
 * After End the region is empty: it kept the last lesson's state ("— TIME IS UP")
 * for a reader moving through the page, beside "No active session".
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource, fnBody, loadFn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const app = resolve(repo, 'ar-app');
const HUB = hubSource();

/** The hub's own <style> blocks plus every local stylesheet it links. */
function hubCss() {
    const own = [...HUB.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]);
    const linked = [...HUB.matchAll(/<link rel="stylesheet" href="([^"$:]+\.css)">/g)]
        .map(m => resolve(app, m[1]))
        .filter(existsSync)
        .map(p => readSource(p, 'utf8'));
    return own.concat(linked).join('\n');
}

/** Local scripts the hub loads (CDN scripts excluded). */
function hubScripts() {
    return [...HUB.matchAll(/<script src="([^"]+\.js)"><\/script>/g)]
        .map(m => m[1])
        .filter(src => !/^https?:/.test(src))
        .map(src => ({ src, text: readSource(resolve(app, src), 'utf8') }));
}

test('the hub defines .sr-only as visually hidden', () => {
    const css = hubCss();
    const m = css.match(/\.sr-only\s*\{([^}]*)\}/);
    assert.ok(m, '.sr-only must be defined in a stylesheet the hub loads');
    assert.match(m[1], /position:\s*absolute/, '.sr-only takes the element out of flow');
    assert.match(m[1], /clip:\s*rect\(0,\s*0,\s*0,\s*0\)/, '.sr-only clips the element to nothing');
    assert.match(m[1], /width:\s*1px/);
    assert.match(m[1], /height:\s*1px/);
});

test('every sr-only element the hub renders is a screen-reader live region', () => {
    const uses = [];
    for (const { src, text } of [{ src: 'hub.html', text: HUB }, ...hubScripts()]) {
        for (const m of text.matchAll(/<[a-z]+\b[^>]*\bclass="[^"]*\bsr-only\b[^"]*"[^>]*>/g)) {
            uses.push({ src, tag: m[0] });
        }
        // A class name set from script (el.className = 'sr-only', classList.add)
        // is not markup — name the file so a reviewer looks at it.
        if (/className\s*=\s*['"][^'"]*\bsr-only\b|classList\.add\([^)]*['"]sr-only['"]/.test(text)) {
            uses.push({ src, tag: '(set from script)' });
        }
    }
    assert.ok(uses.length > 0, 'the Session tab live region uses sr-only');
    const notLive = uses.filter(u => !/aria-live="(polite|assertive)"/.test(u.tag));
    assert.deepEqual(notLive, [],
        'an sr-only element that is not a live region was visible before .sr-only was defined for the hub; check it is meant to be hidden');
    assert.ok(uses.some(u => u.tag.includes('id="mc-session-state-live"')));
});

test('with no lesson of the open class the region states none', () => {
    const live = { textContent: 'Tourism 2B — TIME IS UP' };
    loadFn(HUB, 'mcForgetAnnouncedState', {
        document: { getElementById: (id) => (id === 'mc-session-state-live' ? live : null) },
        _mcLastAnnouncedState: 'locked',
    })();
    assert.equal(live.textContent, '');
    // Both ways out of the panel without a lesson: none, and one left locked long ago.
    assert.equal(fnBody(HUB, 'mcUpdateSessionUI').split('mcForgetAnnouncedState();').length - 1, 2);
});
