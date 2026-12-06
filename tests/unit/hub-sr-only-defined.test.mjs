/**
 * PX glitch 1: the Session tab showed "<class> — ACTIVE" twice.
 *
 * Seen in every T3 screenshot of the PX usability run: the status box reads
 * "Tourism 2B ACTIVE", and above it a second, unstyled line "Tourism 2B —
 * ACTIVE". The second line is the Session tab's live region
 * (#mc-session-state-live, class sr-only), written by mcUpdateSessionUI for
 * screen readers only. `.sr-only` is defined in app-styles.css — the student
 * app's stylesheet — and hub.html does not load it, so in the hub the class
 * did nothing and the announcement painted as ordinary text.
 *
 * The hub now defines `.sr-only` in its own stylesheet. Before adding it every
 * sr-only use the hub renders was checked: the only one in hub.html and in the
 * local scripts it loads is that live region, so the rule hides nothing a
 * teacher sees today. The second case keeps that true — a new sr-only use in
 * the hub must be a live region or the test names it for review.
 *
 * Fails against the unmodified tree: 1 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const app = resolve(repo, 'ar-app');
const HUB = readFileSync(resolve(app, 'hub.html'), 'utf8');

/** The hub's own <style> blocks plus every local stylesheet it links. */
function hubCss() {
    const own = [...HUB.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]);
    const linked = [...HUB.matchAll(/<link rel="stylesheet" href="([^"$:]+\.css)">/g)]
        .map(m => resolve(app, m[1]))
        .filter(existsSync)
        .map(p => readFileSync(p, 'utf8'));
    return own.concat(linked).join('\n');
}

/** Local scripts the hub loads (CDN scripts excluded). */
function hubScripts() {
    return [...HUB.matchAll(/<script src="([^"]+\.js)"><\/script>/g)]
        .map(m => m[1])
        .filter(src => !/^https?:/.test(src))
        .map(src => ({ src, text: readFileSync(resolve(app, src), 'utf8') }));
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
