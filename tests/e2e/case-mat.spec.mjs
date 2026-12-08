/**
 * Station Case Mat — built-in scenario generation (print kit v2).
 *
 * Guards the case-mat parity rules:
 *  - shared (all-roles) evidence prints on the desk with a LOGGED box;
 *  - role-gated evidence shows only number + gate on the desk — its label
 *    and meaning print on the check pages of the roles that see it (SHEET
 *    A/C separation);
 *  - the role-exclusive text, key details, and the word bank survive the
 *    re-layout (information load unchanged);
 *  - the A3 variant renders one combined mat sheet per station.
 *
 * Rewritten on purpose with the loupe slips (owner decision of 3 December
 * 2026, seam PAPER-KIT-LOUPE): the desk no longer prints the shared point's
 * expected finding (it pinned "Winter crew must learn the system"); each
 * role is asked about every clue it sees the way the AR card asks, with the
 * answers on an upside-down strip.
 *
 * Rewritten again on 3 December 2026 for layout (b) and the slips on
 * js/brief-model.js: the judgement is on a check page of its own per role (a
 * sheet each on A4, in the slips' print run), and the evidence slips are back
 * to four on one sheet, each carrying what the role's AR card carries (the
 * clock, who and scene, the clue as a list, the key detail, the tasks). A
 * symmetric card, the whole team brief, takes a page.
 * tests/e2e/kit-loupe.spec.mjs checks every scenario;
 * tests/unit/paper-slip-brief-parity.test.mjs every slip's strings.
 *
 * Uses the fake-Firebase fixture so hub.html's auth gate passes; the
 * scenario under test is built-in (tourism-04), so no seeding is needed.
 */

import { test, expect } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');

// Own desktop browser (same pattern as scene-builder/subjects-registry): the
// hub generator is a desktop teacher surface, so the spec shouldn't double-run
// under the mobile-chrome project where the print sub-tab layout differs.
test('case mat: desk/quads/report sheets, role-gated meaning only on slips, word bank intact', async ({ baseURL }) => {
    // Four kits now (A4 asymmetric, A4 symmetric, A4 again, A3): ~25 s alone,
    // more beside a heavy spec.
    test.setTimeout(90_000);
    const ownBrowser = await chromium.launch();
    try {
        const context = await ownBrowser.newContext({ viewport: { width: 1380, height: 1000 } });
        await context.route('**/firebase-config.js', (route) => route.fulfill({
            contentType: 'application/javascript', body: FAKE_FIREBASE,
        }));
        await context.route('https://www.gstatic.com/firebasejs/**', (route) => route.fulfill({
            contentType: 'application/javascript', body: '/* stubbed by case-mat.spec */',
        }));
        const page = await context.newPage();
        await page.goto((baseURL || '') + '/hub.html', { waitUntil: 'load' });

        await page.evaluate(() => {
            window.gotoTab('content-library');
            window.clSwitchSubtab('instructional-materials');
            window.switchMaterialsTab('cards-section', null);
            const select = document.getElementById('cards-scenario-select');
            select.value = [...select.options].find((o) => o.textContent.includes('Season Handover')).value;
        });

        await page.evaluate(() => window.generateCaseMats('a4'));
        const out = page.locator('#physical-cards-output');

        // Station 1 desk: the all-roles point prints with its label; the gated
        // points exist as numbered LOGGED rows but their labels stay off the
        // shared sheet.
        const desk = out.locator('.cm-sheet[data-cm="desk"][data-station="1"]');
        await expect(desk).toContainText('Reservation system active status');
        await expect(desk).not.toContainText('Wedding party');
        await expect(desk).not.toContainText('VIP guest records');
        await expect(desk.locator('.cm-log-box')).toHaveCount(4);
        await expect(desk.locator('.cm-step')).toHaveCount(4);
        // Layout: the evidence boxes live in a growing flex list and each
        // carries a ruled note zone — surplus page height becomes writing
        // room instead of a dead gap above the protocol strip.
        await expect(desk.locator('.cm-ev-list')).toHaveCount(1);
        await expect(desk.locator('.cm-ev-list .cm-ev')).toHaveCount(4);
        await expect(desk.locator('.cm-ev .cm-ev-notes')).toHaveCount(4);
        // Medium parity: a built-in station prints its illustrated scene (the
        // same art the AR arm sees) on the mat — paper teams are no longer
        // left with a text-only sheet and no picture.
        await expect(desk.locator('.cm-scene img')).toHaveCount(1);
        await expect(desk.locator('.cm-scene img')).toHaveAttribute('src', /images\/scenes\/.+\.svg/);
        // The shared point carries its observation prompt, and no finding: the
        // AR card never shows the expectedDiagnosis, so the kit does not print it.
        await expect(desk).toContainText('Mark this system status');
        await expect(desk).not.toContainText('Winter crew must learn the system');
        await expect(out).not.toContainText('Winter crew must learn the system');

        // Compact A4: no standalone role-tasks (quads) sheet — each role's
        // task-steps now ride on that role's own evidence slip, so a student
        // holds one private card (tasks + their exclusive evidence).
        await expect(out.locator('.cm-sheet[data-cm="quads"]')).toHaveCount(0);

        // Report sheet: the writing task prints as the form and all four roles sign.
        const report = out.locator('.cm-sheet[data-cm="report"][data-station="1"]');
        await expect(report.locator('.cm-sig')).toHaveCount(4);

        // Deck sheet: four role cards plus the word bank (no slips) — slips
        // moved to their own sheets so a long deck can't orphan a slips
        // heading across a page break.
        const deck = out.locator('.cm-sheet[data-cm="deck"]');
        await expect(deck.locator('.cm-rcard')).toHaveCount(4);
        await expect(deck.locator('.cm-slip')).toHaveCount(0);

        // The evidence slips: four on one sheet, under one heading. Each carries
        // what the role's AR card carries (js/brief-model.js): the clock, who
        // and scene, the clue as a list, the key detail and, on A4, the tasks.
        const slips1 = out.locator('.cm-sheet[data-cm="slips"][data-station="1"]:not([data-part])');
        await expect(slips1).toHaveCount(1);
        await expect(slips1.locator('.cm-h2')).toHaveCount(1);
        await expect(slips1.locator('.cm-slips-grid')).toHaveCount(1);
        await expect(slips1.locator('.cm-slips-grid.cm-slips-full')).toHaveCount(0);
        await expect(slips1.locator('.cm-slip')).toHaveCount(4);
        const navSlip = slips1.locator('.cm-slip[data-role="navigator"]');
        await expect(navSlip.locator('.cm-sl-clock')).toContainText('9:00 AM');
        // The witness line is printed once, in the clue, where the clue opens
        // with it, as on the AR card (seam SAID-ONCE): no who line on this
        // slip, and its words are in the clue.
        await expect(navSlip.locator('.cm-sl-who')).toHaveCount(0);
        await expect(navSlip).toContainText('You hold the shift log entry');
        await expect(navSlip).toContainText('wedding party of 45');
        await expect(navSlip.locator('.cm-kd-text')).not.toBeEmpty();
        await expect(navSlip).not.toContainText('NAVIGATOR ONLY');
        const critSlip = slips1.locator('.cm-slip[data-role="critic"]');
        await expect(critSlip).toContainText('8,400');
        // No judgement on a slip: that is the check page's.
        await expect(slips1.locator('.cm-clue')).toHaveCount(0);
        // A4 slips carry the role's task-steps (the dropped quads sheet's
        // content), so every role that has instructions gets a task block.
        // Season Handover's stations have none since 8 Dec 2026: their four
        // roles had the same three general lines, which repeated the card,
        // and went (seam GENERIC-JOBS-GONE). So no slip here has a task block;
        // where a station has jobs, the kit golden (prescene-kit-golden) holds
        // them on the slips.
        await expect(slips1.locator('.cm-slip-tasks')).toHaveCount(0);
        await expect(navSlip).toBeVisible();

        // The check pages: one per role, a sheet each on A4, in the slips' run.
        // The gated labels land here, on the pages of the roles that see them.
        const checks1 = out.locator('.cm-sheet[data-cm="slips"][data-station="1"][data-part="checks"]');
        await expect(checks1).toHaveCount(4);
        await expect(checks1.locator('.cm-h2')).toHaveCount(4);
        await expect(checks1.locator('.cm-checkpage')).toHaveCount(4);
        await expect(checks1.first().locator('.cm-kitbadge')).toContainText('Check page');
        const navCheck = checks1.locator('.cm-checkpage[data-role="navigator"]');
        await expect(navCheck).toContainText('Wedding party');
        // The judgement: the navigator sees the shared point, the wedding (with
        // the narrator) and the VIP records; the critic the shared point and
        // the corporate retreat. Each clue asks its question and its gap, and
        // its answers sit on the upside-down strip below the fold.
        await expect(navCheck.locator('.cm-clue')).toHaveCount(3);
        await expect(navCheck.locator('.cm-clue[data-clue="tour04_wedding_oct"]')).toHaveCount(1);
        await expect(checks1.locator('.cm-checkpage[data-role="narrator"] .cm-clue[data-clue="tour04_wedding_oct"]')).toHaveCount(1);
        const critCheck = checks1.locator('.cm-checkpage[data-role="critic"]');
        await expect(critCheck.locator('.cm-clue')).toHaveCount(2);
        await expect(critCheck.locator('.cm-clue[data-clue="tour04_booking_system"]')).toHaveCount(1);
        await expect(navCheck.locator('.cm-clue').first().locator('.cm-tick')).toHaveCount(2);
        await expect(navCheck.locator('.cm-clue').first().locator('.cm-gap')).toHaveCount(1);
        await expect(navCheck.locator('.cm-clue').first().locator('.cm-word')).toHaveCount(3);
        await expect(navCheck.locator('.cm-fold')).toContainText('FOLD BACK HERE — DO NOT CUT');
        await expect(navCheck.locator('.cm-check h5')).toHaveText('Tick first. Then fold back and check.');
        await expect(navCheck.locator('.cm-check .cm-check-clue')).toHaveCount(3);
        // Upside down: a half turn (cos 180° = -1 on both axes).
        expect(await navCheck.locator('.cm-check').evaluate((el) => getComputedStyle(el).transform))
            .toMatch(/^matrix\(-1, [-\de.]+, [-\de.]+, -1, 0, 0\)$/);
        // Handed out whole on A4: a plain edge, not a dashed cut line.
        expect(await navCheck.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
        // The strip at the page's foot: the fold line in the page's lower part.
        const box = await navCheck.boundingBox();
        const fold = await navCheck.locator('.cm-fold').boundingBox();
        expect(fold.y - box.y, 'the fold sits in the lower half of the page').toBeGreaterThan(box.height / 2);

        // The symmetric kit: every role's card is the whole team brief, a page
        // each, its own role marked; the check pages ask every clue.
        await page.evaluate(() => window.generateCaseMats('a4', 'SYMMETRIC'));
        const symSlips = out.locator('.cm-sheet[data-cm="slips"][data-station="1"]:not([data-part])');
        await expect(symSlips).toHaveCount(4);
        await expect(symSlips.locator('.cm-slips-grid.cm-slips-full .cm-slip')).toHaveCount(4);
        const symNav = symSlips.locator('.cm-slip[data-role="navigator"]');
        await expect(symNav.locator('.cm-sl-piece')).toHaveCount(4);
        await expect(symNav.locator('.cm-sl-piece.is-mine')).toHaveAttribute('data-role', 'navigator');
        // No job list: this scenario's roles have no jobs since 8 Dec 2026
        // (seam GENERIC-JOBS-GONE); where a station has jobs, the kit golden
        // (prescene-kit-golden) holds the symmetric card's list.
        await expect(symNav.locator('.cm-sl-jobs')).toHaveCount(0);
        await expect(symNav).not.toContainText(/(NAVIGATOR|NARRATOR|RECORDER|CRITIC) ONLY/);
        await expect(out.locator('.cm-sheet[data-cm="slips"][data-station="1"][data-part="checks"] .cm-checkpage[data-role="critic"] .cm-clue')).toHaveCount(4);
        await page.evaluate(() => window.generateCaseMats('a4'));

        // Word bank: its OWN sheet, split four ways, nothing dropped.
        // (Vocabulary was right-sized to ~8 terms/location — "Season
        // Handover" = ~16 across its two locations — so the bank holds ~16,
        // not the pre-trim 30-64.)
        //
        // The test used to assert the opposite: the bank printed on the
        // deck sheet, to avoid a standalone near-blank page. But the deck is
        // the sheet the kit's guide tells teachers to laminate and reuse every
        // week, and the bank is the SELECTED SCENARIO's vocabulary — week 1's
        // terms cover at most one of any other week's. Following the
        // instruction handed paper teams one week's words for the whole study.
        // A run can only include or exclude whole sheets, so the bank had to
        // leave the deck to become weekly. The quarters are still cut out and
        // tucked into the laminated cards; only the printing cadence changed.
        const bank = out.locator('.cm-sheet[data-cm="wordbank"]');
        await expect(bank).toHaveCount(1);
        await expect(deck.locator('.cm-wb')).toHaveCount(0);
        await expect(bank.locator('.cm-wb')).toHaveCount(4);
        const termCount = await bank.locator('.cm-wbterm').count();
        expect(termCount).toBeGreaterThanOrEqual(12);

        // Observer coding: one sheet per station, built from
        // js/observer-codes.js (every code, a box per role where the code is
        // per role), and left out of the students' SHEET n / N count.
        const observers = out.locator('.cm-sheet[data-cm="observer"]');
        await expect(observers).toHaveCount(2);
        const obs1 = out.locator('.cm-sheet[data-cm="observer"][data-station="1"]');
        const codeCount = await page.evaluate(() => window.MARSVET_ObserverCodes.CODES.length);
        await expect(obs1.locator('.cm-obs-code')).toHaveCount(codeCount);
        await expect(obs1.locator('.cm-obs-code[data-code="turns"] .cm-obs-role')).toHaveCount(4);
        await expect(obs1.locator('.cm-kitbadge')).not.toContainText(/SHEET \d+ \/ \d+/);

        // A3 variant: one combined mat sheet per station instead of desk+quads.
        await page.evaluate(() => window.generateCaseMats('a3'));
        await expect(out.locator('.cm-sheet[data-cm="mat"]').first()).toBeVisible();
        await expect(out.locator('.cm-sheet[data-cm="desk"]')).toHaveCount(0);
        await expect(out.locator('.cm-sheet[data-cm="mat"][data-station="1"] .cm-quad')).toHaveCount(4);
        // The mat's middle column is the flexing desk column, so the same
        // evidence-list height distribution applies on A3.
        await expect(out.locator('.cm-sheet[data-cm="mat"][data-station="1"] .cm-desk-col .cm-ev-list')).toHaveCount(1);
    } finally {
        await ownBrowser.close();
    }
});
