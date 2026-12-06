/**
 * "Week-0 hotspots overlap the banner text."
 *
 * THE ROW NAMES THE WRONG FILE, TWICE, and checking that was the work.
 *
 * It says "edit `scenarios-data.js`, then rebuild". Week-0 does not render
 * from those coordinates: it has dedicated scene modules
 * (js/ar-scenes/week0-ministry-01_*.js) whose `anchor` values drive the
 * overlay, and whose sibling modules say in as many words that the data's
 * sceneX/sceneY is stale. Editing scenarios-data.js and rebuilding would have
 * produced a clean diff, a passing `--check`, and no change whatsoever on
 * screen.
 *
 * And the defect is not in any coordinate. ar-overlay.js runs two avoidance
 * passes over the scene chrome, and the guide banner was in NEITHER:
 *
 *   deconflictTags()   lifted mark chips off `S.dom.cta` only
 *   the ring escape    knew about `S.dom.collab` and `S.dom.cta` only
 *
 * The guide sits bottom-left at up to 60% width and carries the tutor's
 * speech. Week-0 is simply where it showed: `ministry_plant` is authored at
 * (150, 650) — bottom-left, directly underneath it. Moving that one anchor
 * would have hidden the symptom for one hotspot in one scene and left the
 * class open everywhere else.
 *
 * HOW OFTEN THE OBSTACLE IS REAL (measured later, guide-bubble-lifecycle):
 * the guide is on screen only from ~4.6 s to 6 s of the scan-in — the loop
 * settles at INTRO_END on a frame the report beat keeps hidden, and an unpin
 * repaints that frame. fit() runs at activation (t = 0) and on resize, so
 * visibleBox(S.dom.guide) is null on every fit() except a resize inside that
 * window. The passes below are correct for that window and inert outside it;
 * they are not a mission-long safeguard.
 *
 * VISIBILITY IS READ, NOT ASSUMED. The guide is hidden by animating `opacity`
 * to 0 — while a fault is pinned, and through the report beat — so it keeps a
 * full bounding box the whole time. Treating that box as an obstacle would
 * shove chips and rings away from empty space for most of the timeline, which
 * is its own bug.
 *
 * BEHAVIOURAL where it can be: the real visibleBox is lifted and run against
 * stubbed elements. The avoidance passes themselves need a laid-out DOM, so
 * those are asserted structurally, with the premise pinned.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const OV = read('ar-app/js/ar-overlay.js');
const W0A = read('ar-app/js/ar-scenes/week0-ministry-01_calibration_office.js');
const W0B = read('ar-app/js/ar-scenes/week0-ministry-01_licensing_counter.js');

/**
 * Comment stripper that SKIPS STRINGS — the naive two-regex version other
 * test files use is wrong here. (Its own source cannot be quoted in a
 * block comment: the line-comment pattern ends with a star-slash, which closes
 * the comment early. That mistake cost a syntax error here first.)
 *
 * ar-overlay.js embeds its CSS as JS string literals and carries URLs, so a
 * bare `//` scan starts "a comment" inside a string and eats real code to the
 * end of the line; a bare block-comment scan does the same across hundreds of
 * lines. It silently deleted the entire renderGuide function, and the
 * assertion that noticed was the only reason the rest of the test file was not
 * quietly matching against mangled source.
 */
function code(src) {
    let out = '', i = 0, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') { inLine = false; out += c; } continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            out += c;
            if (c === '\\') { out += (next === undefined ? '' : next); i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; out += c; continue; }
        out += c;
    }
    return out;
}

/** The real visibleBox, lifted. */
function visibleBox() {
    const src = code(OV);
    const at = src.indexOf('function visibleBox(elem) {');
    assert.notEqual(at, -1, 'visibleBox not found — renamed?');
    let depth = 0, i = src.indexOf('{', at);
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = src.slice(at, i + 1);
    return (styles) => new Function('getComputedStyle',
        body + '\nreturn visibleBox;')(styles)(...[]) ;
}

/** Build a lifted visibleBox with a controllable getComputedStyle. */
function lifted(cs) {
    const src = code(OV);
    const at = src.indexOf('function visibleBox(elem) {');
    let depth = 0, i = src.indexOf('{', at);
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    return new Function('getComputedStyle', src.slice(at, i + 1) + '\nreturn visibleBox;')(cs);
}

const elem = (box, style) => ({ getBoundingClientRect: () => box, __style: style });
const BOX = { left: 10, top: 700, right: 400, bottom: 760, width: 390, height: 60 };
const styleOf = (e) => e.__style || { display: 'block', visibility: 'visible', opacity: '1' };

// ---------------------------------------------------------------------------
// visibleBox — the guard that stops the fix becoming its own bug.
// ---------------------------------------------------------------------------

test('a visible banner IS an obstacle', () => {
    const vb = lifted(styleOf);
    assert.deepEqual(vb(elem(BOX)), BOX);
});

test('an OPACITY-hidden banner is not', () => {
    // How the guide is actually hidden — while a fault is pinned, and through
    // the report beat. It keeps its full box the whole time.
    const vb = lifted(styleOf);
    assert.equal(vb(elem(BOX, { display: 'block', visibility: 'visible', opacity: '0' })), null);
});

test('a nearly-transparent banner is not either', () => {
    // Mid-fade. A chip lifted for a banner at 2% opacity is lifted for nothing.
    const vb = lifted(styleOf);
    assert.equal(vb(elem(BOX, { display: 'block', visibility: 'visible', opacity: '0.04' })), null);
    assert.deepEqual(vb(elem(BOX, { display: 'block', visibility: 'visible', opacity: '0.9' })), BOX);
});

test('display:none and visibility:hidden are not obstacles', () => {
    const vb = lifted(styleOf);
    assert.equal(vb(elem(BOX, { display: 'none', visibility: 'visible', opacity: '1' })), null);
    assert.equal(vb(elem(BOX, { display: 'block', visibility: 'hidden', opacity: '1' })), null);
});

test('a zero-size element is not an obstacle', () => {
    const vb = lifted(styleOf);
    assert.equal(vb(elem({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 })), null);
});

test('a missing element is not an obstacle', () => {
    const vb = lifted(styleOf);
    assert.equal(vb(null), null);
    assert.equal(vb(undefined), null);
});

test('no getComputedStyle at all still yields the box', () => {
    // Fails toward AVOIDING the banner. A chip lifted unnecessarily is a
    // cosmetic nudge; a chip sitting on the tutor's instructions is the bug.
    const vb = lifted(undefined);
    assert.deepEqual(vb(elem(BOX)), BOX);
});

test('a throwing getComputedStyle still yields the box', () => {
    const vb = lifted(() => { throw new Error('detached'); });
    assert.deepEqual(vb(elem(BOX)), BOX);
});

// ---------------------------------------------------------------------------
// Both passes now know about the guide.
// ---------------------------------------------------------------------------

test('the CHIP pass treats the guide as chrome', () => {
    const c = code(OV);
    const at = c.indexOf('function deconflictTags()');
    const body = c.slice(at, c.indexOf('\n    }', at));
    assert.match(body, /visibleBox\(S\.dom\.guide\)/);
    assert.match(body, /chrome\.push\(guideBox\)/);
});

test('the RING pass does too', () => {
    const c = code(OV);
    assert.match(c, /var gvb = visibleBox\(S\.dom\.guide\);/);
    assert.match(c, /var gq = \{ l: gvb\.left - rr\.left/);
});

test('the chrome boxes stay SEPARATE, never merged', () => {
    // The CTA is bottom-centre and the guide bottom-left. Their union spans
    // nearly the whole bottom strip, so merging would lift chips far higher
    // than anything actually obstructs them.
    const c = code(OV);
    const at = c.indexOf('function deconflictTags()');
    const body = c.slice(at, c.indexOf('\n    }', at));
    assert.match(body, /var chrome = \[\];/);
    assert.ok(!/Math\.min\(cta\.left, guide/.test(body), 'a merged bounding rect is the wrong fix');
});

test('a chip is lifted off the FIRST obstacle it hits, one at a time', () => {
    // Preserves the existing single-obstacle geometry exactly: the CTA case
    // behaves as before, and the guide now gets the same treatment.
    const c = code(OV);
    assert.match(c, /for \(var ci = 0; ci < chrome\.length; ci\+\+\)/);
    assert.match(c, /\{ cta_ = ch; break; \}/);
});

test('the outer CTA box is not shadowed by the inner one', () => {
    // `var` is function-scoped, so an inner `var cta` would reassign the outer
    // one for every later chip. Renamed rather than left to work by accident.
    const c = code(OV);
    const at = c.indexOf('function deconflictTags()');
    const body = c.slice(at, c.indexOf('\n    }', at));
    assert.match(body, /var M = 4, ctaBox = null;/);
    assert.match(body, /if \(ctaBox\) chrome\.push\(ctaBox\);/);
});

test('the ring pass still avoids the collab nudge and the CTA', () => {
    // The row ADDS an obstacle; removing one would trade a fixed banner for
    // a buried button.
    const c = code(OV);
    assert.match(c, /if \(S\.dom\.collab\) \{/);
    assert.match(c, /var q = ctaB = \{ l: cb\.left - rr\.left/);
});

// ---------------------------------------------------------------------------
// The premise, pinned — including the part the row got wrong.
// ---------------------------------------------------------------------------

test('the guide really is bottom-left and wide', () => {
    // If it ever moves, the row's reasoning needs re-reading rather than its
    // fix keeping quiet.
    assert.match(OV, /\.arov-guide\{position:absolute;left:3%;bottom:3\.5%;top:auto;width:clamp\(190px,60%,330px\)/);
});

test('the guide is hidden by OPACITY, which is why visibleBox exists', () => {
    const c = code(OV);
    assert.match(c, /if \(S\.guideRemoved\) \{ g\.style\.opacity = 0; return; \}/);
    assert.match(c, /if \(S\.pinned\) \{ g\.style\.opacity = 0; return; \}/);
});

test('Week-0 renders from its SCENE MODULES, not from scenarios-data', () => {
    // The row says "edit scenarios-data.js, then rebuild". Both Week-0
    // locations have a scene module with its own anchors, so that edit would
    // have changed nothing on screen. Recorded so the correction is not lost.
    for (const [name, src] of [['calibration_office', W0A], ['licensing_counter', W0B]]) {
        assert.match(src, /scenarioId: 'week0-ministry-01'/, name);
        assert.match(src, /anchor: \{ x: \d+, y: \d+ \}/, name + ' must carry its own anchors');
    }
});

test('the bottom-left Week-0 anchor that made this visible is still there', () => {
    // ministry_plant at (150, 650) — the one authored under the guide. Left
    // exactly where it is: the fix is that chrome avoidance now covers the
    // banner, not that one hotspot was moved out of its way.
    assert.match(W0A, /anchor: \{ x: 150, y: 650 \}/);
});

test('no Week-0 anchor was moved by this row', () => {
    // A coordinate nudge would hide the symptom for one hotspot in one scene
    // and leave the class open everywhere else. Pinned so a later "tidy-up"
    // cannot quietly become that.
    const anchors = (src) => (src.match(/anchor: \{ x: (\d+), y: (\d+) \}/g) || []).join('|');
    assert.equal(anchors(W0A),
        'anchor: { x: 585, y: 452 }|anchor: { x: 965, y: 440 }|anchor: { x: 195, y: 266 }|anchor: { x: 150, y: 650 }');
    assert.equal(anchors(W0B),
        'anchor: { x: 600, y: 516 }|anchor: { x: 1008, y: 400 }|anchor: { x: 312, y: 428 }|anchor: { x: 150, y: 330 }');
});
