/**
 * The kiosk's offline banner promised an export that does not exist.
 *
 * #offline-warn on paper-survey.html is shown when Firebase failed to
 * initialise. Its copy said the answers "are kept on this device and can be
 * exported later" / "μπορούν να εξαχθούν αργότερα". Nothing in the tree
 * exports the local store: the only readers of `marsvet-paper-micro-surveys`
 * are the component's own flushUnsynced, app.js's erasure filter and
 * firebase-config.js's hand-over preserve list. What actually happens is
 * what the sibling questionnaire's banner already said — the component
 * sends the local copy itself once the page has a working connection, at
 * the next survey start or when the network returns.
 *
 * A teacher reading the old line was told there was a later export path
 * for the device's answers and might have retired the device on that
 * strength; there is none.
 *
 * Fixed by making both language strings describe the automatic send. No
 * export affordance was added: the flush already delivers the data, and a
 * teacher-facing download on a student surface is a product decision.
 *
 * Fails against the unmodified tree: 2 of 4
 * (cases 3 and 4 pin the mechanism the new copy describes and pass either way)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const KIOSK = read('ar-app/paper-survey.html');
const COMP = read('ar-app/components/paper-micro-survey.js');

/** The banner's two language strings. */
function banner() {
    const at = KIOSK.indexOf('id="offline-warn"');
    assert.notEqual(at, -1, 'the offline banner must still exist');
    const tag = KIOSK.slice(at, KIOSK.indexOf('>', at));
    const en = /data-en="([^"]*)"/.exec(tag);
    const el = /data-el="([^"]*)"/.exec(tag);
    assert.ok(en && el, 'the banner must carry both languages');
    return { en: en[1], el: el[1] };
}

test('case 1: the English banner no longer promises an export', () => {
    const { en } = banner();
    assert.doesNotMatch(en, /export/i, 'nothing exports the local store');
    assert.match(en, /sent automatically/, 'and it says what actually happens');
});

test('case 2: the Greek banner says the same thing', () => {
    const { el } = banner();
    assert.doesNotMatch(el, /εξαχθ/, 'nothing exports the local store');
    assert.match(el, /στέλνονται αυτόματα/);
});

test('case 3: the mechanism the copy describes exists', () => {
    // The flush runs at show() and on the window "online" event; that is
    // the whole of what "sent automatically" rests on.
    assert.match(COMP, /this\.flushUnsynced\(\)\.catch\(/);
    assert.match(COMP, /addEventListener\('online'/);
});

test('case 4: and there is still no export path to describe', () => {
    // If one is ever added, the test should be revisited along with the copy.
    const key = 'marsvet-paper-micro-surveys';
    const hits = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (statSync(p).isDirectory()) { if (name !== 'node_modules') walk(p); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            if (readFileSync(p, 'utf8').includes(key)) hits.push(p.slice(repo.length + 1).replace(/\\/g, '/'));
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(hits.sort(), [
        'ar-app/app.js',
        'ar-app/components/paper-micro-survey.js',
        'ar-app/firebase-config.js',
    ]);
});
