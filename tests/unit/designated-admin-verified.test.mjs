/**
 * The designated-admin check trusts no e-mail claim, verified or not: it is
 * the `admin` custom claim.
 *
 * firestore.rules' isDesignatedAdmin() checks the `admin` custom claim, which
 * only the Admin SDK sets (scripts/set-admin-claim.mjs), and no e-mail address.
 * Email/Password sign-up is open, so a check on the token's address alone would
 * let anyone who registered the admin's address create a teachers doc with
 * isAdmin:true, and the admin rights would persist from that doc.
 *
 * The rules half is covered in firestore-rules/teachers.test.mjs and
 * admin-claim.test.mjs. The tests below cover the three CLIENT sites that act
 * on the answer, which the rules cannot protect:
 *
 *   hub.html                       admin UI, and stamps isAdmin onto the doc
 *   teacher-login.html             skips the teacher PIN gate
 *   analytics/teacher-dashboard    reveals Clear Data, persists marsvet-admin
 *
 * They ask the rules (MARSVET_isDesignatedAdmin in firebase-config.js), or, on
 * the dashboard, read the teachers-doc flag; admin-email-in-sync.test.mjs pins
 * that no served file carries the address.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

test('the rule is the admin claim, and no e-mail', () => {
    const rules = read('firestore.rules');
    const at = rules.indexOf('function isDesignatedAdmin()');
    const fn = rules.slice(at, rules.indexOf('\n    }\n', at));
    assert.match(fn, /request\.auth\.token\.get\('admin', false\) == true/,
        'isDesignatedAdmin() must check the admin custom claim');
    assert.doesNotMatch(fn, /token\.email/, 'no address, verified or not, decides');
});

test('the hub does not hand the admin UI to a token without the claim', () => {
    // hub.html also RE-STAMPS isAdmin:true onto the teachers doc a few lines
    // below the check, which is what made the impersonation permanent. The
    // designated arm now comes from the rules (MARSVET_isDesignatedAdmin, which
    // answers a token without the claim before it asks).
    const src = read('ar-app/hub.html');
    assert.match(src, /window\.MARSVET_isDesignatedAdmin\(db, user\)/,
        'the hub must ask the rules who the designated admin is');
    // The promoted-admin arm must survive, or a legitimately promoted teacher
    // loses the admin UI.
    assert.match(src, /\|\|\s*doc\.data\(\)\.isAdmin === true/,
        'an already-promoted admin must still read as admin');
    const helper = read('ar-app/firebase-config.js');
    assert.match(helper, /token\.claims\.admin !== true\) return false/,
        'the helper must refuse a token without the claim');
});

test('the PIN bypass is decided by the rules, and only for a verified token', () => {
    // teacher-login.html is the sharpest client site: the designated admin skips the teacher
    // PIN entirely. Registering the admin address was enough to walk past it.
    const src = read('ar-app/teacher-login.html');
    const at = src.indexOf('let isDesignatedAdmin = false;');
    assert.notEqual(at, -1, 'the designated-admin predicate must still exist');
    const decl = src.slice(at, src.indexOf('} catch (probeErr)', at));
    assert.match(decl, /await window\.MARSVET_isDesignatedAdmin\(db, currentUser\)/,
        'the PIN bypass must come from the rules\' answer');
    // And the bypass must still be reachable for the real admin: the admin
    // branch activates with no PIN proof, every other account sends one (the
    // teachers/{uid} rule checks it; the rule's own isDesignatedAdmin() is the
    // server side of this bypass).
    assert.match(src, /if \(isDesignatedAdmin\) \{[\s\S]{0,400}?activateTeacher\(currentUser\.uid, profile\)/,
        'the PIN gate must still be skipped for the verified designated admin');
    assert.match(src, /const proof = await activationProofFor\(pin, currentUser\.uid\);\s*const requested = await requestActivation\(currentUser\.uid, profile, proof\);/,
        'everyone else sends the PIN proof with the request');
});

test('the dashboard Clear Data button needs the admin flag, not an address', () => {
    const src = read('ar-app/analytics/teacher-dashboard.html');
    assert.match(src, /doc\.exists && doc\.data\(\)\.isAdmin === true/,
        'an admin (promoted, or the stamped designated admin) must still see the button');
});

test('no page compares the signed-in e-mail to an admin address', () => {
    // The three sites drifted apart once already (the rules comment claimed
    // "verified email" while nothing verified it). With no address on any
    // page there is nothing to drift: the scan catches one coming back.
    for (const rel of ['ar-app/hub.html', 'ar-app/teacher-login.html',
                       'ar-app/analytics/teacher-dashboard.html']) {
        const src = read(rel);
        assert.doesNotMatch(src, /\.email(?:\s*\|\|\s*'')?\)?(?:\.toLowerCase\(\))?\s*===\s*(?:LA_)?ADMIN_EMAIL/,
            `${rel} compares the signed-in e-mail to an admin address`);
    }
});

test('students and teachers are sent a verification link now; the admin gate keys on no e-mail', () => {
    // student-login.html sends e-mail/password students a verification link,
    // because team-roster access needs a proved address (firestore.rules
    // verifiedPerson), and teacher-login.html sends one to a new teacher
    // (isVerifiedAccount). A verified address proves only the inbox, so the
    // admin gate does not look at it: only the claim decides.
    assert.match(read('ar-app/student-login.html'), /\.sendEmailVerification\(/);
    assert.match(read('ar-app/teacher-login.html'), /\.sendEmailVerification\(/);
    const rules = read('firestore.rules');
    const at = rules.indexOf('function isDesignatedAdmin()');
    const fn = rules.slice(at, rules.indexOf('\n    }\n', at));
    assert.doesNotMatch(fn, /email/);
});
