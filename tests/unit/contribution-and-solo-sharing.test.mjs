/**
 * Three surfaces about sharing, and what each one recorded.
 *
 * All three turned out to be about the RESEARCH DATA rather than about pixels,
 * which is why they are one row.
 *
 * ── The contribution panel was built and thrown away, every time ──────
 *
 *     const roleContributions = document.querySelector('.role-contributions');
 *     if (roleContributions) { roleContributions.appendChild(contributionBtns); }
 *
 * No element ever carries `.role-contributions`. app-styles.css DOES still
 * define rules for the class — orphaned along with whatever feature once used
 * it, and precisely what made the class look like a live mount point. But nothing in
 * any page, script or template applies it, so the query returned null on every
 * writing task ever rendered, the guard swallowed it, and the panel was
 * discarded.
 *
 * (A first version of the premise test asserted the class appeared NOWHERE and
 * failed on that CSS. The lesson is the row's own: a styled selector is not a
 * mounted one, and querySelector only cares about the latter.)
 *
 * That also makes the comment three lines above it false. It says the CASES
 * turn-taking analytics "keep flowing through the contribution buttons", and no
 * student has ever been able to press one. For the three non-Recorder roles,
 * whose contribution is otherwise invisible to the study, those buttons ARE the
 * measurement.
 *
 * ── The guest share button was not a no-op, which is worse ────────────
 *
 * markInfoShared() fires CASES.trackInfoSharing and
 * RashomonNarrative.markPerspectiveShared. A guest is an untracked SOLO user
 * with no teammates — so pressing "Mark shared with my team" wrote an act
 * of sharing BETWEEN TEAMMATES into the dataset for a student who has none.
 * The button is removed for solo students; the briefing content stays, because
 * the content is theirs. Only the team framing goes.
 *
 * ── The dead code is not the finding ─────────────────────────────────
 *
 * Six unreachable members removed. But they were the only things that could
 * ever set `selectedMethod`, so they were the only way an info-sharing event
 * could carry a method other than the default — and both surviving call sites
 * pass the literal 'described_it'.
 *
 * So `method` is 'described_it' for EVERY info-sharing event the study has
 * recorded. A constant in the dataset, not a variable.
 *
 * Rewritten 3 Dec 2026 for the v3 station page: briefing-v2.js is gone. The
 * share button now sits in the team block after the scene doorway (read,
 * see, then tell), drawn by js/briefing-v3.js shareButton/renderStrip, and
 * the card's team framing is its lock line and the heading over the clue.
 * The solo cases (7 to 13) pin the same rules there, by running the module:
 * solo is the app's answer and fails safe; a guest gets no button at all,
 * not even the done one a recorded share would give a team; a team student
 * gets the button with its id and handler; the two team-framing strings have
 * solo variants, EN and EL, that the solo card uses; and the solo card keeps
 * the clue and the key detail. app.js renderTimelineAssembly still clears
 * the whole block for a guest. The other cases are unchanged.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): isSolo without its
 * try/catch fails case 7; shareButton without its solo check fails cases 8
 * and 9; its solo check moved after the done state fails case 9; a solo
 * lock line naming the team fails case 11; the card drawing the team heading
 * for a guest fails case 12; the solo card dropping the clue fails cases
 * 12 and 13.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const APP = read('ar-app/app.js');
const COLLAB = read('ar-app/js/collaboration-ui.js');
const BV3 = read('ar-app/js/briefing-v3.js');

/** Every source file a page could load, for exists-anywhere checks. */
function allSources() {
    const out = [];
    (function walk(dir) {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === '.git' || name.startsWith('.')) continue;
            const p = join(dir, name);
            const st = statSync(p);
            if (st.isDirectory()) walk(p);
            else if (/\.(js|html|css|mjs)$/.test(name)) out.push(p);
        }
    })(resolve(repo, 'ar-app'));
    return out;
}

// ---------------------------------------------------------------------------
// The panel is GONE, removed by design.
// ---------------------------------------------------------------------------
//
// The header below records that "Track Your Contribution" was built
// and thrown away on every writing task, because it mounted into a
// `.role-contributions` element that no page carries. The fix corrected the mount —
// which is what finally put the four self-report buttons in front of students.
//
// Seen in the product, the judgement was: it costs students
// time and attention mid-writing-task and returns them nothing. Removed
// whole — builder, click handler, sessionStorage state, styling helper, and
// the orphaned CSS that made the dead mount point look live.
//
// It costs the study nothing. `recordContribution` was the only caller of
// CASES.trackCollaborativeContribution from the buttons, but
// trackTypingActivity calls it too (collaboration-ui.js), so
// `collaborative_contribution` and turn-taking events still flow — from
// typing, which is where the real signal always was.

// Comments are stripped before the assertions below: the files deliberately
// EXPLAIN the removal, and the explanation naming the thing removed must not
// read as the thing still being there. LINE comments first — several files
// carry `/*` inside prose and a block-first strip eats the file.
const codeOnly = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

test('no trace of the contribution panel remains in the shipped code', () => {
    for (const [name, src] of [['app.js', codeOnly(APP)], ['collaboration-ui.js', codeOnly(COLLAB)]]) {
        assert.doesNotMatch(src, /createContributionButtons/, `${name} still builds it`);
        assert.doesNotMatch(src, /track-your-contribution-panel/, `${name} still references it`);
        assert.doesNotMatch(src, /Track Your Contribution/, `${name} still labels it`);
        assert.doesNotMatch(src, /_readContributionState|_writeContributionState/,
            `${name} still carries its state helpers`);
        assert.doesNotMatch(src, /_applyContributionButtonStyle|_contributionStorageKey/,
            `${name} still carries its styling/storage helpers`);
        assert.doesNotMatch(src, /recordContribution\s*\(/, `${name} still records button taps`);
    }
});

test('the orphaned CSS went with it', () => {
    // An earlier fix's own lesson: styled-but-unused CSS is what made a dead mount point
    // look live. Leaving it behind would set the next reader the same trap.
    const css = readFileSync(resolve(repo, 'ar-app/app-styles.css'), 'utf8');
    assert.doesNotMatch(css, /\.role-contributions/, 'the dead rules must go too');
});

test('nothing in any page or script builds the panel any more', () => {
    const hits = allSources().filter((p) => {
        const s = codeOnly(readFileSync(p, 'utf8'));
        return /track-your-contribution|createContributionButtons|Track Your Contribution/.test(s);
    });
    assert.deepEqual(hits, [], 'these files still reference the removed panel');
});

test('the study keeps its contribution signal, from typing', () => {
    // The removal must not quietly cost the research a measure. The typing
    // path is the surviving source and must stay wired.
    assert.match(COLLAB, /window\.CASES\.trackCollaborativeContribution\(role, 'typing'/,
        'typing must still emit collaborative_contribution');
    assert.match(COLLAB, /recordTurn\(role, 'typing'\)/, 'and still record a turn');
    assert.match(APP, /window\.CollabUI\.trackTypingActivity\(this\.currentRole, textarea\.value\)/,
        'app.js must still feed it');
});

// ---------------------------------------------------------------------------
// A solo student is not asked to share with a team.
// ---------------------------------------------------------------------------

/** The real solo predicate, lifted from briefing-v3.js. */
function isSoloFn() {
    const at = BV3.indexOf('function isSolo(app) {');
    assert.notEqual(at, -1, 'isSolo not found');
    const end = BV3.indexOf('\n    }', at);
    return new Function('return (' + BV3.slice(at, end + 6) + ')')();
}

/**
 * The real module, with the team block's host: what renderStrip draws, or
 * '' when it clears the block. `shared` answers isPerspectiveShared.
 */
function stationPage({ shared = false } = {}) {
    const body = { innerHTML: '', querySelector: () => null };
    let built = false;
    const host = {
        hidden: true,
        set innerHTML(v) { built = /bv3-strip-body/.test(v); },
        querySelector: (sel) => (!built ? null : sel === '.bv3-strip-body' ? body : sel === '.bv3-strip-live' ? { textContent: '' } : null),
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Date,
        document: { addEventListener() {}, getElementById: (id) => (id === 'rashomon-timeline-panel' ? host : null) },
        RashomonNarrative: { isActive: () => true, isPerspectiveShared: () => shared },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    return { V: ctx.MarsBriefingV3, M: ctx.MARSVET_BriefModel, drawn: () => (built ? body.innerHTML : '') };
}
const SOLO_LOC = { content: {
    roleExclusiveInfo: { critic: { en: 'CRITIC ONLY: The contract lapsed in May.\nNobody renewed it.' } },
    narrativePerspectives: { critic: { keyDetail: { en: 'The invoice is unpaid.' } } },
} };
const seat = (solo) => ({
    currentLanguage: 'en', currentRole: 'critic', currentLocationIndex: 2, currentScenario: { id: 'solo-01' },
    _getEffectiveRoles: () => ['critic'], _isGuestSolo: () => solo,
});

test('solo is decided by the app, and fails safe', () => {
    const isSolo = isSoloFn();
    assert.equal(isSolo({ _isGuestSolo: () => true }), true);
    assert.equal(isSolo({ _isGuestSolo: () => false }), false);
    // A briefing card must never crash on a partly-built app. Failing to
    // "not solo" keeps the existing team behaviour, which is the safe default.
    assert.equal(isSolo({}), false);
    assert.equal(isSolo(null), false);
    assert.equal(isSolo({ _isGuestSolo: () => { throw new Error('boom'); } }), false);
});

test('a solo student gets NO share button', () => {
    // The finding. The button is not cosmetic — see the analytics test below.
    const p = stationPage();
    p.V.renderStrip(seat(true), SOLO_LOC, null);
    assert.equal(p.drawn(), '', 'a guest: the block is cleared, no button');
    assert.doesNotMatch(p.drawn(), /share-info-btn|markInfoShared/);
    // And app.js clears the whole block for a guest before it gets that far.
    const tl = APP.slice(APP.indexOf('\n    renderTimelineAssembly() {'));
    assert.match(tl.slice(0, 900), /\|\| \(typeof this\._isGuestSolo === 'function' && this\._isGuestSolo\(\)\)\) \{\s*strip\.clearStrip\(\);\s*return;/);
});

test('the solo branch is checked BEFORE the already-shared branch', () => {
    // Otherwise a solo student who somehow has a share recorded would get the
    // disabled "✓ Shared!" button — still a team affordance.
    const p = stationPage({ shared: true });
    p.V.renderStrip(seat(true), SOLO_LOC, null);
    assert.doesNotMatch(p.drawn(), /Shared!|share-info-btn/, 'no done button either');
    const team = stationPage({ shared: true });
    team.V.renderStrip(seat(false), SOLO_LOC, null);
    assert.match(team.drawn(), /id="share-info-btn-2"[^>]* disabled>✓ Shared!<\/button>/, 'a team revisit: the done button');
});

test('a team student still gets the button', () => {
    // The row must not remove the affordance the study depends on.
    const p = stationPage();
    p.V.renderStrip(seat(false), SOLO_LOC, null);
    assert.match(p.drawn(), /<button type="button" class="bv3-share" id="share-info-btn-2"[^>]*onclick="window\.app\.markInfoShared\(\)">Mark shared with my team<\/button>/);
});

test('both team-framing strings have a solo variant, EN and EL', () => {
    const { V } = stationPage();
    for (const [team, solo] of [['lock', 'lockSolo'], ['tell', 'tellSolo']]) {
        assert.ok(V.T[team] && V.T[team].en && V.T[team].el, team + ' is defined');
        const entry = V.T[solo];
        assert.ok(entry, solo + ' is not defined');
        assert.ok(entry.en, solo + ' needs English');
        assert.ok(entry.el, solo + ' needs Greek');
        assert.ok(!/team|ομάδα/i.test(entry.en + ' ' + entry.el), solo + ' still mentions a team: ' + JSON.stringify(entry));
    }
});

test('and both are actually used where a guest reads them', () => {
    const { V } = stationPage();
    for (const lang of ['en', 'el']) {
        const html = V.roleCard({ ...seat(true), currentLanguage: lang }, SOLO_LOC);
        assert.ok(html.includes(V.T.lockSolo[lang]), lang + ': the solo lock line');
        assert.ok(html.includes(V.T.tellSolo[lang]), lang + ': the solo heading over the clue');
        assert.ok(!html.includes(V.T.lock[lang]) && !html.includes(V.T.tell[lang]), lang + ': not the team wording');
    }
});

test('the solo student keeps the CONTENT', () => {
    // Their role-exclusive info is their briefing, not a team artefact. Only
    // the framing changes: the clue and the key detail are on the guest's
    // card exactly as on a team student's.
    const { V } = stationPage();
    const solo = V.roleCard(seat(true), SOLO_LOC);
    const team = V.roleCard(seat(false), SOLO_LOC);
    const content = (html) => (html.match(/<div class="bv3-clue-box">[\s\S]*?<\/div><div class="bv3-key">[\s\S]*?<\/div>/) || [''])[0];
    assert.ok(content(solo).includes('The contract lapsed in May.'), 'the clue');
    assert.ok(content(solo).includes('The invoice is unpaid.'), 'the key detail');
    assert.equal(content(solo), content(team), 'the same content as a team student\'s card');
});

test('markInfoShared really does write research data', () => {
    // The reason removing the button matters. If the button ever became a genuine
    // no-op, the row would be cosmetic — it is not.
    const at = APP.indexOf('markInfoShared() {');
    const body = APP.slice(at, at + 1600);
    assert.match(body, /window\.CASES\.trackInfoSharing\(/);
    assert.match(body, /RashomonNarrative\.markPerspectiveShared\(/);
});

// ---------------------------------------------------------------------------
// The dead selector is gone, and the constant is on the record.
// ---------------------------------------------------------------------------

test('every unreachable member is removed', () => {
    for (const name of ['createShareConfirmation', 'selectSharingMethod', 'confirmInfoShared',
                        'getMethodLabel', 'showShareFeedback', 'createPerspectiveShareUI']) {
        assert.ok(!new RegExp('^    ' + name + '\\(', 'm').test(COLLAB),
            name + ' is still defined');
    }
});

test('nothing anywhere still calls them', () => {
    // A leftover onclick in some HTML would now be a ReferenceError in front
    // of a student — the exact shape of lesson (i).
    const names = ['createShareConfirmation', 'selectSharingMethod', 'confirmInfoShared',
                   'getMethodLabel', 'showShareFeedback', 'createPerspectiveShareUI'];
    for (const p of allSources()) {
        const s = readFileSync(p, 'utf8');
        for (const n of names) {
            assert.ok(!new RegExp('\\b(CollabUI|this)\\.' + n + '\\s*\\(').test(s),
                p + ' still calls ' + n);
        }
    }
});

test('the orphaned styles went with them', () => {
    assert.ok(!/\.sharing-method-btn\s*[{:]/.test(COLLAB));
    assert.ok(!/\.rashomon-share-method-btn\s*[{:]/.test(COLLAB));
    assert.ok(!/\.sharing-method-selector\s*\{/.test(COLLAB));
});

test('what survives still works', () => {
    // The deletion sat between two members that were kept; a bad cut would
    // have taken one of them. Both are referenced elsewhere in the test file, but
    // neither is reachable today: no surface mounts #collab-status-panel or
    // #rashomon-timeline-assembly, and their only callers are guarded on
    // those elements already existing (collab-status-panel-unmounted
    // pins the first). The check is a cut detector, not a claim that they render.
    assert.match(COLLAB, /^    createCollabStatusPanel\(locationIndex\) \{/m);
    assert.match(COLLAB, /^    createTimelineAssemblyPanel\(assembledTimeline\) \{/m);
    assert.match(COLLAB, /panel\.className = 'rashomon-timeline-assembly-panel';/);
});

test('method is a CONSTANT — every live call site passes described_it', () => {
    // The finding itself. If a future change introduces a real selector, the test
    // fails and the note below has to be rewritten — which is the point.
    const live = [];
    for (const p of allSources()) {
        const s = readFileSync(p, 'utf8');
        for (const m of s.matchAll(/trackInfoSharing\(\s*([^)]*)\)/gs)) live.push([p, m[1]]);
        for (const m of s.matchAll(/markPerspectiveShared\(\s*([^)]*)\)/gs)) live.push([p, m[1]]);
    }
    const withMethod = live.filter(([, args]) => /,/.test(args));
    assert.ok(withMethod.length >= 2, 'expected at least the two app.js call sites');
    for (const [p, args] of withMethod) {
        // Either the literal, or a `method`/`sharingMethod` parameter forwarded
        // from a caller that itself received the literal.
        assert.ok(/'described_it'/.test(args) || /\b(method|sharingMethod)\b/.test(args),
            p + ' passes an unexpected sharing method: ' + args.replace(/\s+/g, ' ').slice(0, 90));
    }
});

test('the constant is written down where the code used to be', () => {
    // A deletion that removes the evidence is how a finding gets lost. The
    // note is the deliverable; the diff is just cleanup.
    // Anchored on the method note itself, not the CSS note further up — a
    // byte window from there never reached the method note.
    const at = COLLAB.indexOf('The share-method selector and its toast');
    assert.notEqual(at, -1, 'the removal is not explained anywhere');
    const note = COLLAB.slice(at, COLLAB.indexOf('*/', at));
    assert.match(note, /described_it/);
    assert.match(note, /CONSTANT in the dataset, not a variable/);
});
