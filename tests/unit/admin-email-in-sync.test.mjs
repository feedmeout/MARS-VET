/**
 * The designated admin's e-mail address is not published.
 *
 * It used to be a literal in three served pages (hub.html, teacher-login.html
 * and analytics/teacher-dashboard.html), each a hand-synced copy of the address
 * isDesignatedAdmin() in firestore.rules compares the token against. Anyone who
 * opened a teacher page could read it. The pages now ask the rules instead
 * (MARSVET_isDesignatedAdmin in firebase-config.js), so the rules file, which
 * is deployed to Firebase and never served, holds the only copy.
 *
 * Pinned here:
 *   - no file Hosting serves (firebase.json's public directory) contains the
 *     address the rules name;
 *   - the helper asks the rules: a server read of researchArchive, which only
 *     isDesignatedAdmin() may read, after refusing an unverified token itself;
 *   - the hub and the login page use the helper, and the dashboard needs no
 *     address at all (it reads the teachers-doc flag).
 *
 * Fails against the unmodified tree: every case (3 of 3).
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

function rulesAddress() {
    const rules = read('firestore.rules');
    const fn = rules.slice(rules.indexOf('function isDesignatedAdmin()'),
                           rules.indexOf('function isValidPendingSubmission()'));
    const m = fn.match(/request\.auth\.token\.email == '([^']+)'/);
    assert.ok(m, 'isDesignatedAdmin() must compare the token email to a literal');
    return m[1];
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

test('no served file contains the designated admin\'s address', () => {
    const address = rulesAddress().toLowerCase();
    const files = servedTextFiles();
    assert.ok(files.length > 50, `expected the hosting tree, found ${files.length} files`);
    const hits = files.filter((f) => readFileSync(f, 'utf8').toLowerCase().includes(address))
        .map((f) => relative(repo, f));
    assert.deepEqual(hits, [], 'the address is published in: ' + hits.join(', '));
});

test('the helper asks the rules, and never for an unverified token', () => {
    const src = read('ar-app/firebase-config.js');
    const at = src.indexOf('window.MARSVET_isDesignatedAdmin = ');
    assert.notEqual(at, -1, 'firebase-config.js must define MARSVET_isDesignatedAdmin');
    const fn = src.slice(at, src.indexOf('\n};', at));
    assert.match(fn, /user\.emailVerified !== true\) return false/,
        'an unverified token must read as not-designated without asking');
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
