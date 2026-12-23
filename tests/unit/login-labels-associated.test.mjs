/**
 * Every field on both login pages has an accessible name.
 *
 *     <label data-i18n="emailLabel">Email Address</label>
 *     <input type="email" id="login-email" ... placeholder="your@email.com" required>
 *
 * A label must carry `for`, wrap the input, or the input must have an aria-label.
 * Otherwise a screen reader announces the field with no name (or falls back to
 * the PLACEHOLDER, the wrong text, which disappears when the user types) and
 * clicking the visible label does not focus the field. There are thirteen fields
 * across the Sign In, Create Account, Reset and Teacher PIN forms, every
 * credential field in the product.
 *
 * The scan below is over EVERY label on both pages rather than the thirteen
 * listed, because a new form is how the defect comes back.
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

const PAGES = ['ar-app/student-login.html', 'ar-app/teacher-login.html'];

test('both portals identify personal fields and distinguish the current password from a new one', () => {
    const purpose = {
        'login-email': 'username', 'login-password': 'current-password', 'reset-email': 'email',
        'register-name': 'name', 'register-email': 'email', 'register-password': 'new-password',
    };
    for (const page of PAGES) {
        const fields = read(page).match(/<input\b[^>]*>/g);
        for (const [id, token] of Object.entries(purpose)) {
            const field = fields.find(f => f.includes(`id="${id}"`));
            assert.ok(field.includes(`autocomplete="${token}"`), page + ' ' + id);
        }
    }
});

/** Every <label> on a page, with its `for` if it has one. */
function labels(src) {
    return [...src.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)].map(m => ({
        attrs: m[1],
        text: m[2].replace(/<[^>]*>/g, '').trim(),
        for: (m[1].match(/\bfor="([^"]+)"/) || [])[1] || null,
        wraps: /<input\b/.test(m[2]),
        index: m.index,
    }));
}

/** Every element id on a page. */
function ids(src) {
    return new Set([...src.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
}

test('every label on both login pages names a field', () => {
    // Scanned instead of enumerated.
    const orphans = [];
    for (const page of PAGES) {
        for (const l of labels(read(page))) {
            if (!l.for && !l.wraps) orphans.push(`${page}: "${l.text}"`);
        }
    }
    assert.deepEqual(orphans, [], 'these are announced as bare "edit text"');
});

test('and the field it names exists', () => {
    // A `for` pointing at nothing is worse than none — it looks fixed.
    const broken = [];
    for (const page of PAGES) {
        const src = read(page);
        const have = ids(src);
        for (const l of labels(src)) {
            if (l.for && !have.has(l.for)) broken.push(`${page}: for="${l.for}"`);
        }
    }
    assert.deepEqual(broken, [], 'dangling for= targets');
});

test('the thirteen reported fields are covered', () => {
    const expected = {
        'ar-app/student-login.html': ['login-email', 'login-password', 'reset-email',
                                      'register-name', 'register-email', 'register-password'],
        'ar-app/teacher-login.html': ['login-email', 'login-password', 'reset-email',
                                      'register-name', 'register-email', 'register-password',
                                      'teacher-pin'],
    };
    let total = 0;
    for (const [page, fields] of Object.entries(expected)) {
        const src = read(page);
        const targets = new Set(labels(src).map(l => l.for).filter(Boolean));
        for (const id of fields) {
            assert.ok(targets.has(id), `${page}: ${id} has no label`);
            total++;
        }
    }
    assert.equal(total, 13, 'the audit counted thirteen');
});

test('each label names the field DIRECTLY below it', () => {
    // A mechanical pass could have paired them off by one and named every
    // field with its neighbour's label — which reads as correct and is worse
    // than no label at all.
    for (const page of PAGES) {
        const src = read(page);
        for (const l of labels(src)) {
            if (!l.for) continue;
            const after = src.slice(l.index);
            const firstInput = after.match(/<input\b[^>]*\bid="([^"]+)"/);
            assert.ok(firstInput, `${page}: "${l.text}" has no field after it`);
            assert.equal(firstInput[1], l.for,
                `${page}: "${l.text}" names ${l.for} but sits above ${firstInput[1]}`);
        }
    }
});

test('ids stay unique, which is what makes for= work', () => {
    for (const page of PAGES) {
        const src = read(page);
        const all = [...src.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
        assert.equal(new Set(all).size, all.length, page + ': duplicate id');
    }
});

test('the placeholders are left as placeholders', () => {
    // They were doing the label's job by accident. Removing them would take
    // away a real hint; the point is that they are not the ONLY name,
    // since a placeholder vanishes the moment the user types.
    const student = read('ar-app/student-login.html');
    assert.match(student, /placeholder="your@email\.com"/);
    assert.match(student, /placeholder="Min\. 6 characters"/);
});

test('the i18n hooks survive', () => {
    // The label text is translated through data-i18n. Adding for= must not
    // disturb the attribute the translator keys on.
    for (const page of PAGES) {
        for (const l of labels(read(page))) {
            assert.match(l.attrs, /data-i18n="/, `${page}: "${l.text}" lost its i18n key`);
        }
    }
});
