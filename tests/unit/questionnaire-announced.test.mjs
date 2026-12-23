/**
 * The research questionnaire announces its feedback and its missing items.
 *
 * The page has exactly one feedback surface, `<div class="status" id="status">`, and it carries
 * role="status" aria-live="polite" aria-atomic="true". Everything written to it is audible: the
 * count of answers to check and
 * the save-failure warning whose wording questionnaire-save-status.test.mjs pins precisely because
 * a participant must not leave believing a failed save was recorded.
 *
 * The questions and scales stay unchanged. After a submit attempt, each error has a
 * description and the first affected control receives focus.
 *
 * The login pages have the same treatment (login-alert-announced.test.mjs), but the questionnaire
 * is covered neither by that test nor by the axe page list in tests/a11y/a11y.spec.mjs. It is a
 * T1/T2 psychometric instrument: a participant who cannot complete it is a lost wave, not a lost
 * click.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const PAGE = read('ar-app/research-questionnaire.html');

/** The one status div, with its attributes. */
function statusTag() {
    const m = /<div class="status" id="status"[^>]*>/.exec(PAGE);
    assert.ok(m, 'the questionnaire must still have its single status surface');
    return m[0];
}

/** Pull `function markMissing(...) { ... }` out by brace matching. */
function markMissingSource() {
    const at = PAGE.indexOf('function markMissing(');
    assert.notEqual(at, -1, 'markMissing must still exist');
    const open = PAGE.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < PAGE.length; i++) {
        if (PAGE[i] === '{') depth++;
        else if (PAGE[i] === '}') {
            depth--;
            if (depth === 0) return PAGE.slice(at, i + 1);
        }
    }
    throw new Error('unbalanced braces in markMissing');
}

test('case 1: the status surface is a live region', () => {
    const tag = statusTag();
    assert.match(tag, /role="status"/);
    assert.match(tag, /aria-live="polite"/);
    assert.match(tag, /aria-atomic="true"/,
        'a partially re-read message is worse than none on a save warning');
});

test('case 2: missing items are marked programmatically, not only by colour', () => {
    const { items } = runMarkMissing(['Q3']);
    const q3 = items.get('Q3');
    assert.equal(q3.getAttribute('aria-invalid'), 'true',
        'a background tint is invisible to a screen reader');
});

test('case 3: clearing a previous pass removes the marker', () => {
    // Re-submitting must not leave stale aria-invalid on rows now answered.
    const { stale } = runMarkMissing(['Q3']);
    assert.equal(stale.getAttribute('aria-invalid'), null,
        'a row that is no longer missing must not still announce as invalid');
});

test('case 4: focus lands on the first missing item', () => {
    const { focused, items } = runMarkMissing(['Q3']);
    assert.equal(focused, items.get('Q3').field);
    assert.equal(focused.getAttribute('aria-describedby'), 'error-Q3');
});

test('case 5: the login pages still show the pattern being matched', () => {
    const login = read('ar-app/student-login.html') + read('ar-app/teacher-login.html');
    assert.match(login, /aria-live=/,
        'the announced-error precedent this fix follows must still exist');
});

/** Execute the real markMissing against a fake DOM. */
function runMarkMissing(missingCodes) {
    const items = new Map();
    let focused = null;
    const mkItem = (code) => {
        const attrs = new Map();
        const fieldAttrs = new Map();
        const field = {
            setAttribute: (k, v) => fieldAttrs.set(k, v),
            getAttribute: k => fieldAttrs.get(k),
            removeAttribute: k => fieldAttrs.delete(k),
            focus() { focused = field; }
        };
        const classes = new Set();
        const el = {
            code,
            dataset: { code }, field,
            querySelector: sel => sel === 'input, select' ? field : null,
            querySelectorAll: () => [field],
            appendChild(child) { this.error = child; },
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
                contains: (c) => classes.has(c),
            },
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
            removeAttribute: (k) => attrs.delete(k),
            hasAttribute: (k) => attrs.has(k),
            scrollIntoView() {},
            focus() { focused = el; },
        };
        return el;
    };
    // A row left over from a previous pass, already flagged.
    const stale = mkItem('Q1');
    stale.classList.add('missing');
    stale.setAttribute('aria-invalid', 'true');
    items.set('Q1', stale);
    for (const c of missingCodes) items.set(c, mkItem(c));

    const ctx = {
        lang: 'en',
        document: {
            getElementById: () => ({}),
            createElement: () => ({}),
            querySelectorAll: (sel) => (sel === '.item.missing'
                ? [...items.values()].filter((el) => el.classList.contains('missing'))
                : []),
            querySelector: (sel) => {
                if (sel === '.item.missing') {
                    return [...items.values()].find((el) => el.classList.contains('missing')) || null;
                }
                const m = /\.item\[data-code="([^"]+)"\]/.exec(sel);
                return m ? (items.get(m[1]) || null) : null;
            },
        },
    };
    vm.createContext(ctx);
    vm.runInContext(markMissingSource(), ctx);
    vm.runInContext(`markMissing(${JSON.stringify(missingCodes)})`, ctx);
    return { items, stale, focused };
}
