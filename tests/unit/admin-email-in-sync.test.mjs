/**
 * The designated admin's e-mail address is not published, nor kept.
 *
 * It used to be a literal in three served pages (hub.html, teacher-login.html
 * and analytics/teacher-dashboard.html), each a hand-synced copy of the address
 * isDesignatedAdmin() in firestore.rules compared the token against. Anyone who
 * opened a teacher page could read it. The pages then asked the rules instead
 * (MARSVET_isDesignatedAdmin in firebase-config.js), and the rules now check
 * the `admin` custom claim, which only the Admin SDK sets, so the repository
 * holds no copy at all.
 *
 * Pinned here:
 *   - the rules name no address: isDesignatedAdmin() is the claim, and no
 *     served file compares the token's e-mail with a literal;
 *   - the helper asks the rules: a server read of researchArchive, which only
 *     isDesignatedAdmin() may read, after answering a token without the claim
 *     itself;
 *   - the hub and the login page use the helper, and the dashboard needs no
 *     address at all (it reads the teachers-doc flag).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

function designatedAdminRule() {
    const rules = read('firestore.rules');
    const at = rules.indexOf('function isDesignatedAdmin()');
    assert.notEqual(at, -1, 'firestore.rules must define isDesignatedAdmin()');
    return rules.slice(at, rules.indexOf('\n    }\n', at));
}

const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.md', '.txt', '.svg', '.webmanifest', '.xml', '.csv']);

function servedTextFiles() {
    const hosting = [].concat(JSON.parse(read('firebase.json')).hosting);
    const out = [];
    for (const h of hosting) {
        const root = resolve(repo, h.public);
        const walk = (dir) => {
            for (const name of readdirSync(dir)) {
                if (name.startsWith('.') || name === 'node_modules') continue;
                const p = join(dir, name);
                if (statSync(p).isDirectory()) walk(p);
                else if (TEXT.has(extname(name).toLowerCase())) out.push(p);
            }
        };
        walk(root);
    }
    return out;
}

test('the rules name no address, and no served file compares the token e-mail with one', () => {
    const fn = designatedAdminRule();
    assert.match(fn, /request\.auth\.token\.get\('admin', false\) == true/,
        'isDesignatedAdmin() must check the admin custom claim');
    assert.doesNotMatch(fn, /token\.email/, 'isDesignatedAdmin() must not look at an address');
    assert.doesNotMatch(read('firestore.rules'), /token\.email\s*==\s*'[^']*@/,
        'the rules must compare no token e-mail with a literal address');
    const files = servedTextFiles();
    assert.ok(files.length > 50, `expected the hosting tree, found ${files.length} files`);
    const hits = files.filter((f) => /\.email\s*===?\s*['"][^'"\s]+@[^'"\s]+['"]/.test(readFileSync(f, 'utf8')))
        .map((f) => relative(repo, f));
    assert.deepEqual(hits, [], 'an e-mail is compared with a literal address in: ' + hits.join(', '));
});

test('the helper asks the rules, and never for a token without the claim', () => {
    const src = read('ar-app/firebase-config.js');
    const at = src.indexOf('window.MARSVET_isDesignatedAdmin = ');
    assert.notEqual(at, -1, 'firebase-config.js must define MARSVET_isDesignatedAdmin');
    const fn = src.slice(at, src.indexOf('\n};', at));
    assert.match(fn, /user\.isAnonymous\) return false/, 'an anonymous session is never asked about');
    assert.match(fn, /const token = await user\.getIdTokenResult\(\);\s*if \(!token \|\| !token\.claims \|\| token\.claims\.admin !== true\) return false;/,
        'a token without the claim must read as not-designated without asking');
    assert.doesNotMatch(fn, /emailVerified/, 'the claim decides, not the e-mail');
    assert.match(fn, /collection\('researchArchive'\)\.doc\([^)]*\)\.get\(\{ source: 'server' \}\)/,
        'the probe must be a SERVER read of researchArchive (a cached read proves nothing)');
    assert.match(fn, /e\.code === 'permission-denied'\) return false/,
        'a denied read means not-designated');
    // The probe is only meaningful while researchArchive stays designated-only.
    const rules = read('firestore.rules');
    assert.match(rules, /match \/researchArchive\/\{document=\*\*\} \{\s*allow read: if isDesignatedAdmin\(\);/,
        'researchArchive must stay readable by isDesignatedAdmin() alone');
});

test('the hub and the login page ask the helper; the dashboard needs no address', () => {
    const hub = read('ar-app/hub.html');
    assert.match(hub, /window\.MARSVET_isDesignatedAdmin\(db, user\)/);
    assert.match(hub, /const isAdmin = isDesignated \|\| doc\.data\(\)\.isAdmin === true;/,
        'a promoted admin (doc flag) must still read as admin');
    assert.match(hub, /window\.currentTeacher\.isDesignatedAdmin = isDesignated;/);
    const login = read('ar-app/teacher-login.html');
    assert.match(login, /await window\.MARSVET_isDesignatedAdmin\(db, currentUser\)/);
    const dash = read('ar-app/analytics/teacher-dashboard.html');
    assert.match(dash, /doc\.exists && doc\.data\(\)\.isAdmin === true/);
    for (const [name, src] of [['hub.html', hub], ['teacher-login.html', login], ['teacher-dashboard.html', dash]]) {
        assert.doesNotMatch(src, /ADMIN_EMAIL/, `${name} must not declare an admin address again`);
    }
});
