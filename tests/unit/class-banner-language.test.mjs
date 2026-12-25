/**
 * The class line at the top of the app ("In class: 2A") follows the EN/EL toggle.
 *
 * js/session-resume.js writes the banner from JavaScript, in the language of
 * that moment, and nothing wrote it again on a switch: over a page in Greek
 * the student read "In class:", or "Your teacher has paused the class.",
 * until the app was opened anew.
 *
 * Fails against the unmodified tree: 1 of 1.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

test('the banner turns with the language, and stays away once it is closed', () => {
    const heard = {};
    const byId = {};
    const element = () => ({
        classList: { toggle() {} }, setAttribute() {}, innerHTML: '', style: {},
        button: {},
        querySelector() { return /data-srb-action/.test(this.innerHTML) ? this.button : null; },
        remove() { delete byId[this.id]; },
    });
    const add = (el) => { byId[el.id] = el; };
    const document = {
        readyState: 'complete',
        head: { appendChild: add },
        body: { firstChild: null, insertBefore: add },
        createElement: element,
        getElementById: (id) => byId[id] || null,
        addEventListener: (type, f) => { heard[type] = f; },
    };
    // A lesson of last week, so the banner has its button.
    const store = new Map([['marsvet-active-class-session', JSON.stringify({ sessionId: 's1', className: '2A' })]]);
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k),
    };
    let lang = 'en';
    const words = { sessionResumeActive: { en: 'In class:', el: 'Στην τάξη:' } };
    const MV = {
        html: { escape: (s) => String(s) },
        i18n: { loginT: (key, fallback) => (words[key] ? words[key][lang] : fallback) },
    };
    const window = { MV };
    vm.runInNewContext(repoSource('ar-app/js/session-resume.js'),
        { window, document, localStorage, MV, console, Date, JSON, setTimeout });

    const banner = () => Object.values(byId).find((el) => /srb-text/.test(el.innerHTML));
    assert.match(banner().innerHTML, /In class:/);
    lang = 'el';
    heard['marsvet-language-changed']();
    assert.match(banner().innerHTML, /Στην τάξη:/);
    assert.match(banner().innerHTML, /2A/);

    banner().button.onclick();
    assert.equal(banner(), undefined);
    heard['marsvet-language-changed']();
    assert.equal(banner(), undefined, 'a switch does not bring back a banner the student closed');
});
