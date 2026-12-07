/**
 * Station Case Mat — built-in scenario generation (print kit v2).
 *
 * Guards the case-mat parity rules:
 *  - shared (all-roles) evidence prints on the desk with a LOGGED box;
 *  - role-gated evidence shows only number + gate on the desk — its label
 *    and meaning print on the owning role's slip (SHEET A/C separation);
 *  - the role-exclusive text, key details, and the word bank survive the
 *    re-layout (information load unchanged);
 *  - the A3 variant renders one combined mat sheet per station.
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
        // Built-in parity: the shared point carries the observation prompt AND
        // the finding (expectedDiagnosis = AR callout p2), not just the label.
        await expect(desk).toContainText('Mark this system status');
        await expect(desk.locator('.cm-finding')).toContainText('Winter crew must learn the system');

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

        // Each station's evidence slips are a self-contained sheet: the
        // heading and its slip grid sit together, never split across pages.
        // The gated labels + role-exclusive evidence + key-detail land here.
        const slips1 = out.locator('.cm-sheet[data-cm="slips"][data-station="1"]');
        await expect(slips1.locator('.cm-h2')).toHaveCount(1);
        await expect(slips1.locator('.cm-slips-grid')).toHaveCount(1);
        const navSlip = slips1.locator('.cm-slip', { hasText: 'NAVIGATOR' }).first();
        await expect(navSlip).toContainText('Wedding party');
        await expect(navSlip).toContainText('wedding party of 45');
        const critSlip = slips1.locator('.cm-slip', { hasText: 'CRITIC' }).first();
        await expect(critSlip).toContainText('8,400');
        // A4 slips carry the role's task-steps (the dropped quads sheet's
        // content), so every role that has instructions gets a task block.
        // Season Handover's stations have none since 8 Dec 2026: their four
        // roles had the same three general lines, which repeated the card,
        // and went (seam GENERIC-JOBS-GONE). So no slip here has a task block;
        // where a station has jobs, the kit golden (prescene-kit-golden) holds
        // them on the slips.
        await expect(slips1.locator('.cm-slip-tasks')).toHaveCount(0);
        await expect(navSlip).toBeVisible();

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
