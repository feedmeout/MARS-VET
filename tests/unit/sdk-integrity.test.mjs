/**
 * Subresource Integrity on the Firebase SDK.
 *
 * Every page loads the Firebase compat SDK from www.gstatic.com, and that code
 * runs with the app's full privileges: the signed-in teacher's or admin's
 * session, every read the rules allow them. Without an integrity hash, an
 * altered CDN response would run as the app. Pinned here:
 *   - every gstatic SDK <script> tag carries the SHA-384 of the published
 *     9.22.0 build and crossorigin="anonymous" (gstatic answers with
 *     Access-Control-Allow-Origin: *, which SRI on a cross-origin script needs);
 *   - the two SDKs loaded on demand (App Check, Storage) set the same;
 *   - the hashes are the published build's: checked byte-for-byte against both
 *     gstatic and the firebase@9.22.0 npm package when they were pinned.
 *
 * Changing the SDK version means new hashes:
 *   curl -s https://www.gstatic.com/firebasejs/<v>/<file> | openssl dgst -sha384 -binary | openssl base64 -A
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AR = resolve(repo, 'ar-app');

const SRI = {
    'firebase-app-compat.js': 'sha384-ViccRjS0k/lvYsrtaKXk+ES61/4PAZlFI/mPHmLC1YWzK0AIbXbI5ZXDzcm3F8gH',
    'firebase-app-check-compat.js': 'sha384-iF93NE9DFYjJ/GJcb4h18LKfvMn3Ppl4GSSFZ8RFvwc7OtGGQSHQXbHEdO8Rknhj',
    'firebase-auth-compat.js': 'sha384-+/4lqMnmLqwbdHXshvGDmBTeWlNoPRdjXi4ZsiBj10EhQXaTBe3RF5JZktdSjug6',
    'firebase-firestore-compat.js': 'sha384-7TetnPNdXXu6qURzIEXWCwpXedGGBJSXIR5Cv0gOWTB34UD5TxPHx33PhjA6wFQ3',
    'firebase-storage-compat.js': 'sha384-oFrOL1TiREYNET0lsYF3LjQuyi2gL7vhjH1X8vFr+umcmzAdPELopeSgbcrv4uRm',
};

function served(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (name === 'vendor' || name.startsWith('.')) continue;
        if (statSync(p).isDirectory()) out.push(...served(p));
        else if (/\.html$/.test(name)) out.push(p);
    }
    return out;
}

test('every Firebase SDK <script> tag carries the published build\'s hash', () => {
    let tags = 0;
    for (const file of served(AR)) {
        const src = readFileSync(file, 'utf8');
        for (const m of src.matchAll(/<script[^>]*src="https:\/\/www\.gstatic\.com\/firebasejs\/([^/"]+)\/([^"]+)"[^>]*>/g)) {
            const rel = relative(repo, file);
            tags++;
            assert.equal(m[1], '9.22.0', `${rel}: a new SDK version needs new hashes`);
            assert.ok(SRI[m[2]], `${rel}: ${m[2]} has no pinned hash`);
            assert.ok(m[0].includes(`integrity="${SRI[m[2]]}"`), `${rel}: ${m[2]} without its integrity hash`);
            assert.ok(m[0].includes('crossorigin="anonymous"'), `${rel}: ${m[2]} without crossorigin="anonymous"`);
        }
    }
    assert.ok(tags >= 38, `only ${tags} SDK tags found`);
});

test('the SDKs loaded on demand set the same integrity', () => {
    const cfg = readFileSync(resolve(AR, 'firebase-config.js'), 'utf8');
    assert.match(cfg, new RegExp(`window\\.APP_CHECK_SDK_INTEGRITY = '${SRI['firebase-app-check-compat.js'].replace(/[+/]/g, '\\$&')}';`));
    assert.match(cfg, new RegExp(`window\\.STORAGE_SDK_INTEGRITY = '${SRI['firebase-storage-compat.js'].replace(/[+/]/g, '\\$&')}';`));
    assert.match(cfg, /s\.src = window\.APP_CHECK_SDK_URL;\s*s\.integrity = window\.APP_CHECK_SDK_INTEGRITY;\s*s\.crossOrigin = 'anonymous';/);
    assert.match(cfg, /s\.src = window\.STORAGE_SDK_URL;\s*s\.integrity = window\.STORAGE_SDK_INTEGRITY;\s*s\.crossOrigin = 'anonymous';/);
});
