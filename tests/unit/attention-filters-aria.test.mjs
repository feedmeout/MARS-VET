/**
 * The teacher hub's urgency filters claimed to be a tab strip.
 *
 * MEASURED, not reasoned about: axe-core reported one CRITICAL violation on
 * hub.html, aria-required-children on .attn-filters — "Element has children
 * which are not allowed: button[tabindex]". It was the only blocking
 * accessibility violation left on any audited page.
 *
 * The container was role="tablist" around four plain <button aria-pressed>
 * elements. That is not a technicality:
 *
 *   • role="tablist" promises the tabs pattern — children with role="tab", a
 *     role="tabpanel" named by aria-controls, and arrow-key navigation with a
 *     single tab stop for the whole strip. None of it existed. Every button was
 *     separately tabbable and the arrow keys did nothing, so a screen-reader
 *     user was told to expect tabs and then found something else.
 *
 *   • The buttons carried aria-pressed, which a tab must NOT have — tabs report
 *     selection with aria-selected. The old markup contradicted itself:
 *     pressed-state semantics inside a container claiming selection semantics.
 *
 *   • And they are not tabs in behaviour either. Each one sets state.filter and
 *     the SAME list re-renders with fewer rows. Tabs swap panels; the
 *     buttons filter one panel.
 *
 * So the fix describes what is there: a named group of toggle buttons. The
 * buttons were already correct and are deliberately left alone.
 *
 * WHAT THE TESTS ARE FOR. The axe run catches the violation, but only when
 * the panel happens to be rendered in the audited state, and only in a
 * browser. The assertions hold whether or not the panel is on screen, and
 * they pin the part axe cannot check: that the pressed/selected semantics
 * stay consistent, and that nobody "upgrades" the container back to a
 * tablist without also writing the keyboard handling that would make it true.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AQ = readFileSync(resolve(repo, 'ar-app', 'teacher-dashboard', 'attention-queue.js'), 'utf8');
const HUB_I18N = readFileSync(resolve(repo, 'ar-app', 'js', 'hub-i18n.js'), 'utf8');

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const CODE = strip(AQ);

test('the filter container is no longer a tablist', () => {
    assert.ok(!/role="tablist"/.test(CODE),
        'role="tablist" is back — with role="tab" children and arrow-key ' +
        'navigation, or not at all');
});

test('it is a group, and a NAMED one', () => {
    // An unnamed group conveys almost nothing; the name is what makes the
    // grouping useful ("Filter by urgency, group, All, toggle button").
    const at = CODE.indexOf("'<div class=\"attn-filters\"");
    assert.notEqual(at, -1, 'the filter container markup is gone — moved?');
    const markup = CODE.slice(at, at + 260);
    assert.match(markup, /role="group"/, 'no role on the filter container');
    assert.match(markup, /aria-label="/, 'the group has no accessible name');
});

test('the name is translated, not an English literal', () => {
    // The hub is bilingual; an English-only aria-label is invisible to sighted
    // users and so tends to survive unnoticed.
    const at = CODE.indexOf("'<div class=\"attn-filters\"");
    const markup = CODE.slice(at, at + 260);
    assert.match(markup, /aria-label="' \+\s*escapeHtml\(/,
        'the group name is not built from a translated value');
    assert.match(CODE, /hubText\('hub\.attn\.filtersLabel'/,
        'the label does not go through the hub translation table');
});

test('and the label exists in the table, in both languages', () => {
    const at = HUB_I18N.indexOf("'hub.attn.filtersLabel'");
    assert.notEqual(at, -1, 'hub.attn.filtersLabel is missing from hub-i18n.js');
    const row = HUB_I18N.slice(at, HUB_I18N.indexOf('\n', at));
    const en = /en:\s*'([^']+)'/.exec(row);
    const el = /el:\s*'([^']+)'/.exec(row);
    assert.ok(en && en[1].trim(), 'no English text');
    assert.ok(el && el[1].trim(), 'no Greek text');
    assert.notEqual(el[1], en[1], 'the Greek is a copy of the English');
    // The inline fallback in attention-queue.js must agree, since it is what
    // renders if the table has not loaded yet.
    assert.ok(CODE.includes(en[1]), 'the inline English fallback has drifted from the table');
    assert.ok(CODE.includes(el[1]), 'the inline Greek fallback has drifted from the table');
});

test('the aria-label is escaped', () => {
    // It comes from a translation table, so escaping is defence in depth rather
    // than a live injection — but an unescaped quote would break the attribute
    // and silently drop the name, which is the failure that would go unnoticed.
    const at = CODE.indexOf("'<div class=\"attn-filters\"");
    assert.match(CODE.slice(at, at + 260), /escapeHtml\(filtersLabelText\)/);
});

test('the buttons still report state with aria-pressed', () => {
    // The other half of the contract. If someone switches the buttons to
    // aria-selected without also making the container a real tablist, the
    // markup is contradictory again in the opposite direction.
    const at = CODE.indexOf('function btn(key)');
    assert.notEqual(at, -1, 'the filter button builder is gone — renamed?');
    const body = CODE.slice(at, CODE.indexOf('\n        }', at));
    assert.match(body, /aria-pressed="/, 'the filter buttons no longer report pressed state');
    assert.ok(!/role="tab"/.test(body), 'a tab must not carry aria-pressed');
    assert.ok(!/aria-selected/.test(body),
        'aria-selected belongs to tabs; these are toggle buttons in a group');
});

test('aria-pressed reflects the active filter, both ways', () => {
    // Behavioural: the string the builder emits for the selected and
    // unselected cases. A hard-coded "false" would leave a screen reader
    // unable to tell which filter is on.
    const at = CODE.indexOf('function btn(key)');
    const body = CODE.slice(at, CODE.indexOf('\n        }', at));
    assert.match(body, /var pressed = state\.filter === key/,
        'pressed state is not derived from the active filter');
    assert.match(body, /aria-pressed="' \+ pressed \+ '"/,
        'the derived value is not what gets rendered');
});

test('the filters really do filter one list rather than swap panels', () => {
    // Filtering one list is what makes "group of toggles" the correct description
    // and "tabs" the wrong one. If the widget ever grows real panels, the tablist
    // question should be reopened — and the tabpanel check is what would fail.
    assert.match(CODE, /state\.filter = target\.getAttribute\('data-attn-filter'\)/,
        'the click handler no longer sets a filter');
    assert.ok(!/role="tabpanel"/.test(CODE), 'a tabpanel appeared — revisit the roles');
});

test('no arrow-key tab navigation is implied anywhere in the widget', () => {
    // The last piece of the tabs promise. Its absence is why the container must
    // not claim to be a tablist.
    assert.ok(!/ArrowRight|ArrowLeft/.test(CODE),
        'arrow-key handling appeared — if these are now tabs, the roles must ' +
        'change together with it');
});
