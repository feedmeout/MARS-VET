/**
 * KEY DETAIL is its own box now, not a block hidden inside a tab.
 *
 * Screenshots from live use (2026-08) put it plainly: "the key detail to be a
 * separate box, just like we have the — for example — vocabulary box." Until
 * now the briefing renderer put the key detail INSIDE the Read tab of the
 * role card, which means the one fact the briefing most needs a student to
 * hold was invisible until the second tab was opened — and the card lands on
 * "Your job" by design.
 *
 * The box renders as a SIBLING of .bv2-card, wearing the location screen's
 * own .content-panel / .panel-header classes, so it looks exactly like the
 * Vocabulary panel beside it and the two cannot drift apart visually. The
 * heading keeps an earlier fix's .bv2-ktab identity (a real heading), at h3 — a section
 * of the page now, not a subsection of the Read column.
 *
 * Fails against the unmodified tree: cases 1 through 6 (6 of 7).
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const BV2 = read('ar-app/js/briefing-v2.js');

/**
 * Run briefing-v2.js for real and render one asymmetric briefing through the
 * override it installs. The app stub is the minimum isRealApp() accepts.
 */
function render({ roles = ['narrator'], perspectives } = {}) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout,
        Array, Object, String, Boolean, Number, Math, JSON, Date, RegExp, Error,
        document: {
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener() {},
            documentElement: {},
        },
    };
    ctx.window = ctx;
    ctx.MutationObserver = function () { return { observe() {} }; };
    function AppStub() {}
    AppStub.prototype.showRoleActions = function () {};
    AppStub.prototype.renderAsymmetricConditionContent = function () { return ''; };
    const app = new AppStub();
    app.currentRole = roles[0];
    app.currentLanguage = 'en';
    app.currentScenario = { id: 'week-1' };
    app._getEffectiveRoles = () => roles;
    app.getText = (v) => (v && typeof v === 'object' ? v.en : (v || ''));
    ctx.window.app = app;
    ctx.window.ConditionSystem = { isAsymmetric: () => true };
    ctx.window.RashomonNarrative = {
        isActive: () => true,
        getRawPerspective: (role) => (perspectives || {})[role] || null,
    };
    vm.createContext(ctx);
    vm.runInContext(BV2, ctx);
    return app.renderAsymmetricConditionContent.call(app, { name: { en: 'Loc' } }, 'Narrator');
}

const P = (over = {}) => ({
    timeframe: { en: '12:15 PM — THE CUSTOMER COMPLAINT' },
    witness: { en: 'Nikos Stavros, the restaurant manager, calling…' },
    scene: { en: 'The kitchen is in full swing.' },
    keyDetail: { en: 'You have been propping the cooler door open with a crate.' },
    ...over,
});

test('case 1: the key detail renders as a separate box AFTER the card', () => {
    const html = render({ perspectives: { narrator: P() } });
    const cardEnd = html.lastIndexOf('</div>', html.indexOf('<section'));
    assert.ok(html.includes('class="content-panel bv2-keybox"'),
        'the box wears the Vocabulary panel\'s own .content-panel dress');
    assert.ok(html.indexOf('bv2-keybox') > html.indexOf('bv2-card'),
        'and stands after the card, not inside it');
    assert.ok(cardEnd !== -1, 'the card closes before the box opens');
});

test('case 2: the box has the panel header the Vocabulary box has', () => {
    const html = render({ perspectives: { narrator: P() } });
    assert.match(html, /<div class="panel-header bv2-keybox-head"><span class="panel-icon" aria-hidden="true">🔑<\/span><h3 class="bv2-ktab">KEY DETAIL<\/h3><\/div>/);
});

test('case 3: the Read tab no longer carries the key detail', () => {
    const html = render({ perspectives: { narrator: P() } });
    const readPanel = html.slice(html.indexOf('bv2-panel-read'), html.indexOf('</div>', html.indexOf('bv2-panel-read')));
    const insideCard = html.slice(0, html.indexOf('<section'));
    assert.ok(!insideCard.includes('bv2-key"'),
        'no .bv2-key block inside the card at all');
    assert.ok(!readPanel.includes('propping the cooler door'),
        'the detail text left the tab');
});

test('case 4: the detail text is in the box', () => {
    const html = render({ perspectives: { narrator: P() } });
    const box = html.slice(html.indexOf('<section'));
    assert.ok(box.includes('propping the cooler door open'), 'the fact itself');
    assert.match(box, /<div class="bv2-key"><p>/, 'in the .bv2-key body block');
});

test('case 5: merged roles keep their attribution chips', () => {
    const html = render({
        roles: ['recorder', 'critic'],
        perspectives: {
            recorder: P({ keyDetail: { en: 'The recorder fact.' } }),
            critic: P({ keyDetail: { en: 'The critic fact.' } }),
        },
    });
    const box = html.slice(html.indexOf('<section'));
    assert.ok(box.includes('The recorder fact.'));
    assert.ok(box.includes('The critic fact.'));
    assert.equal((box.match(/bv2-rolechip/g) || []).length, 2,
        'one chip per role, inside the box');
});

test('case 6: a keyDetail-only perspective still gets its box, and no empty Read block', () => {
    // A perspective whose only content is the key detail used to render an
    // empty .bv2-persp shell in the Read tab. Now the box carries the fact
    // and the tab carries nothing.
    const html = render({
        perspectives: {
            narrator: { timeframe: null, witness: null, scene: null, keyDetail: { en: 'Only this.' } },
        },
    });
    assert.ok(html.includes('Only this.'), 'the fact renders');
    assert.ok(html.includes('bv2-keybox'), 'in its box');
    assert.ok(!html.includes('bv2-persp'), 'and no empty Read shell is left behind');
});

test('case 7: app.js still recognises the output as a bv2 card (no legacy frame)', () => {
    // showRoleActions wraps innerContent in a legacy frame unless it detects
    // the new card by indexOf('class="bv2-card"'). The box is APPENDED, so
    // detection must survive.
    const html = render({ perspectives: { narrator: P() } });
    assert.ok(html.indexOf('class="bv2-card"') !== -1);
    const APP = read('ar-app/app.js');
    assert.match(APP, /indexOf\('class="bv2-card"'\) !== -1/,
        'the detection this case exists to protect');
});
