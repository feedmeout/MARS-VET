/**
 * A keyboard teacher can select a team, so every intervention works.
 *
 * Every path into `Dashboard.selectGroup` (the Teams Overview group cards, the card
 * re-attached after a partial re-render, the spatial-map position dots and the alert
 * bar items) carries a role, a tabindex and a key handler. setScaffolding,
 * sendHint, sendEncouragement and getAttention each begin by checking that a team is
 * selected and otherwise answer "Please select a team first", so an unreachable
 * selection is a locked door in front of the whole intervention surface.
 *
 * The key handler dispatches a click so the existing onclick remains the single
 * definition of what activation means. That matters beyond tidiness: the team name
 * is student-controlled and anonymous-writable, and the surrounding code
 * deliberately routes it through `data-*` instead of an inline JS string
 * (dom-escaping pins that escaping), so a second activation path would be a second
 * place for that name to be interpolated. The cards carry aria-pressed, so which
 * team is selected is conveyed and not carried by a CSS class alone.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readFileSync(resolve(repo, 'ar-app', 'teacher-dashboard', 'dashboard.js'), 'utf8');

function extractMethod(name) {
    const m = new RegExp(`\\n    ${name}\\(([^)]*)\\)\\s*\\{`).exec(SRC);
    assert.ok(m, `${name} must exist`);
    const open = SRC.indexOf('{', m.index);
    let depth = 0;
    for (let i = open; i < SRC.length; i++) {
        if (SRC[i] === '{') depth++;
        else if (SRC[i] === '}') { depth--; if (depth === 0) return SRC.slice(m.index, i + 1); }
    }
    throw new Error(`unbalanced braces in ${name}`);
}

/** The three interactive templates, by the class they render. */
function markupFor(cls) {
    const at = SRC.indexOf(`class="${cls}`);
    assert.notEqual(at, -1, `${cls} must still be rendered`);
    return SRC.slice(at, SRC.indexOf('>', SRC.indexOf('data-on-click=', at)) + 1);
}

test('case 1: the group card is a focusable button that reports selection', () => {
    const m = markupFor('group-card');
    assert.match(m, /role="button"/);
    assert.match(m, /tabindex="0"/);
    assert.match(m, /data-on-keydown="Dashboard\._activateOnKey\(event, this\)"/);
    assert.match(m, /aria-pressed=/,
        'which team is selected must not be carried by a CSS class alone');
});

test('case 2: the spatial-map dot is operable too', () => {
    const m = markupFor('group-position');
    assert.match(m, /role="button"/);
    assert.match(m, /tabindex="0"/);
    assert.match(m, /data-on-keydown="Dashboard\._activateOnKey\(event, this\)"/);
});

test('case 3: the alert bar item is operable too', () => {
    const m = markupFor('alert-item');
    assert.match(m, /role="button"/);
    assert.match(m, /tabindex="0"/);
    assert.match(m, /data-on-keydown="Dashboard\._activateOnKey\(event, this\)"/);
});

test('case 4: Enter and Space activate, other keys do not', () => {
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext('globalThis.D = { ' + extractMethod('_activateOnKey') + ' };', ctx);
    const mk = () => { let n = 0; return { click() { n++; }, get count() { return n; } }; };

    for (const key of ['Enter', ' ']) {
        const el = mk();
        let prevented = false;
        ctx.D._activateOnKey({ key, preventDefault() { prevented = true; } }, el);
        assert.equal(el.count, 1, `${key} must activate`);
        assert.ok(prevented, `${key} must not also scroll or submit`);
    }
    const el = mk();
    ctx.D._activateOnKey({ key: 'a', preventDefault() {} }, el);
    assert.equal(el.count, 0, 'an ordinary keystroke must not select a team');
});

test('case 5: activation still routes through the escaped data-* attribute', () => {
    // The team name is student-controlled and anonymous-writable. The fix must
    // not have introduced a second place where it is interpolated.
    const m = markupFor('group-card');
    assert.match(m, /data-group-id="\$\{groupIdEsc\}"/, 'the escaped id must still carry the name');
    assert.match(m, /data-on-click="Dashboard\.selectGroup\(this\.dataset\.groupId\)"/,
        'the click handler must still read it from data-*, not from an inline string');
    assert.ok(!/data-on-keydown="[^"]*groupId[^"]*"/.test(m),
        'the key handler must not interpolate the team name at all');
});
