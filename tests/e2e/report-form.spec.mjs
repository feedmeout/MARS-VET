/**
 * The report form and its result, played in the browser (the open demo's
 * training mission; the form, the review and the result are the same in
 * every class).
 *
 * Faults it guards against (findings A4, A5 and B12 of the user test):
 * on a phone the form must not sit in a ~430 px scroll box below the help material,
 * with 25 px blanks that look complete with six blanks unseen; empty
 * blanks must not be sent without a word; the review must name no role (it
 * said "Recorder" to a Navigator who wrote the report); the result must not say "More Collaboration Needed" over a
 * count of matching answers; a Greek student must not meet an English form
 * with nothing saying so. The
 * unit test tests/unit/report-form-every-class.test.mjs pins the parts; the
 * specs below read what a student's screen does.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/**
 * demo.html → student → the role → the training mission → its first writing
 * task (in `lang` from the station on). The Recorder writes the team's
 * report, in the demo as in class; a teammate in another role watches it fill.
 */
async function openWriting(page, role = 'recorder', lang = 'en') {
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html/);
    await expect(page.locator('#role-select')).toBeVisible();
    await page.selectOption('#role-select', role);
    await page.click('#start-btn');
    // The demo list leads with the hotel complaint; the training mission is named.
    await page.locator('#scenario-list .scenario-card[data-scenario-id="week0-ministry-01"]').click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    if (lang !== 'en') await page.locator(`#language-toggle-btn .mv-lang-opt[data-lang="${lang}"]`).click();
    await page.click('#writing-task-btn');
    await expect(page.locator('#writing-screen')).toHaveClass(/active/);
    await expect(page.locator('#structured-response input.template-field').first()).toBeEditable();
}

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('the form flows in the page, 44 px blanks a row each, and the Submit bar follows it with its count', async ({ page }) => {
        await openWriting(page);
        const layout = await page.evaluate(() => {
            const tpl = document.querySelector('#structured-response .structured-template');
            const cs = getComputedStyle(tpl);
            const fields = [...tpl.querySelectorAll('input.template-field')].map((i) => i.getBoundingClientRect());
            const checks = [...tpl.querySelectorAll('label.tpl-check')].map((l) => l.getBoundingClientRect().height);
            return {
                overflowY: cs.overflowY, scrolls: tpl.scrollHeight > tpl.clientHeight + 1, inner: tpl.clientWidth,
                heights: fields.map((r) => Math.round(r.height)), widths: fields.map((r) => Math.round(r.width)), checks,
                helpAfter: !!(document.getElementById('writing-actions').compareDocumentPosition(document.getElementById('scaffolding-section'))
                    & Node.DOCUMENT_POSITION_FOLLOWING),
                helpOpen: document.getElementById('scaffolding-section').open,
            };
        });
        expect(layout.overflowY).toBe('visible');
        expect(layout.scrolls, 'no scroll box of its own').toBe(false);
        expect(layout.heights.length).toBe(10);
        for (const h of layout.heights) expect(h).toBeGreaterThanOrEqual(44);
        for (const w of layout.widths) expect(w).toBeGreaterThan(layout.inner - 48);   // a row each
        expect(layout.checks.length).toBe(3);
        for (const h of layout.checks) expect(h).toBeGreaterThanOrEqual(44);
        expect(layout.helpAfter, '"Help me write" comes after the form and the Submit bar').toBe(true);
        expect(layout.helpOpen, 'the demo has no research arm: folded').toBe(false);

        // The bar: in the page right after the form, its count beside the
        // button (the, one layer at a time;
        // it stood fixed at the foot of the screen with the form under it).
        const bar = page.locator('#writing-actions');
        await expect(page.locator('#writing-fill-count')).toHaveText('0 of 10 blanks filled');
        // No report clock in it.
        await expect(bar).not.toContainText('Report time');
        await expect(page.locator('#writing-screen .writing-task-timer')).toHaveCount(0);
        const fields = page.locator('#structured-response input.template-field');
        await fields.nth(6).scrollIntoViewIfNeeded();
        await fields.nth(6).fill('Pixel loaded the report');
        await expect(page.locator('#writing-fill-count')).toHaveText('1 of 10 blanks filled');
        const placed = await page.evaluate(() => {
            const b = document.getElementById('writing-actions');
            const area = document.querySelector('#writing-screen .writing-area');
            return { position: getComputedStyle(b).position, after: area.nextElementSibling === b,
                gap: Math.round(b.getBoundingClientRect().top - area.getBoundingClientRect().bottom) };
        });
        expect(placed.position, 'in the page').toBe('static');
        expect(placed.after, 'right after the form').toBe(true);
        expect(placed.gap).toBeLessThanOrEqual(24);
        // The middle of the form: nothing at the screen's foot but the page.
        await fields.nth(2).scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, -200));
        const foot = await page.evaluate(() => {
            const el = document.elementFromPoint(195, innerHeight - 10);
            return !!(el && el.closest('#writing-actions'));
        });
        expect(foot, 'the bar is not over the form').toBe(false);
        await bar.scrollIntoViewIfNeeded();
        await expect(page.locator('#submit-btn')).toBeInViewport();
    });

    // The Greek run of the same page: "Χρόνος αναφοράς 4:5" ran under the
    // wider "Στείλε την αναφορά", and after sending the demo ribbon, still
    // raised over a bar that was back in the page, covered the strip's Undo.
    // Nothing floats there on a phone:
    // the DEMO bar is at the top of the page, in its flow, and "Need help?"
    // sits in the page at the end of the form's column
    // (tests/unit/help-button-in-page.test.mjs). The bar and
    // the "Response sent · undo" strip are in the page too.
    test('in Greek the count stays whole beside or above the button; the DEMO bar and "Need help?" stay off the bar and the Undo strip', async ({ page }) => {
        // Greek from the station on, as a Greek class plays it. The bar
        // holds the count and the button: no report clock.
        await openWriting(page, 'recorder', 'el');
        await expect(page.locator('#writing-status .writing-timer-label')).toHaveCount(0);
        await expect(page.locator('#writing-fill-count')).toContainText('10');
        await expect(page.locator('#submit-btn')).toContainText('Στείλε την αναφορά');
        const rect = (sel) => page.locator(sel).evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, position: getComputedStyle(el).position };
        });
        const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        const count = await rect('#writing-fill-count');
        const btn = await rect('#submit-btn');
        expect(count.right <= btn.left || count.bottom <= btn.top, 'the button does not cover the count').toBe(true);
        expect(count.right).toBeLessThanOrEqual(390);
        const ribbon = await rect('#marsvet-demo-ribbon');
        expect(ribbon.position, 'the DEMO bar is in the page').not.toBe('fixed');
        expect(ribbon.bottom).toBeLessThanOrEqual((await rect('#writing-actions')).top);
        // "Need help?" in the page at the end of the form's column, 44 px tall,
        // clear of the Submit bar once scrolled to.
        const help = page.locator('#student-help-btn');
        await expect(help).toBeVisible();
        expect(await help.evaluate((b) => b.parentElement.classList.contains('writing-content') && b.parentElement.lastElementChild === b)).toBe(true);
        await help.scrollIntoViewIfNeeded();
        const h = await rect('#student-help-btn');
        expect(h.position).toBe('static');
        expect(h.bottom - h.top).toBeGreaterThanOrEqual(44);
        expect(apart(h, await rect('#writing-actions')), '"Need help?" is off the Submit bar').toBe(true);

        // Sent: the strip stands in the page right after the bar, ahead of
        // the feedback; neither the DEMO bar nor "Need help?" is over its Undo.
        await page.locator('#structured-response input.template-field').nth(2).fill('4');
        await page.click('#submit-btn');
        await page.locator('[data-ms-submit]').click();
        const undo = page.locator('.ms-review-undo [data-ms-undo]');
        await expect(undo).toBeVisible();
        const strip = await page.evaluate(() => {
            const st = document.querySelector('.ms-review-undo');
            return { position: getComputedStyle(st).position, afterBar: document.getElementById('writing-actions').nextElementSibling === st,
                beforeFeedback: st.nextElementSibling === document.getElementById('feedback-section') };
        });
        expect(strip.position, 'in the page').toBe('relative');
        expect(strip.afterBar, 'right after the Submit bar').toBe(true);
        expect(strip.beforeFeedback, 'ahead of the feedback').toBe(true);
        const u = await rect('.ms-review-undo [data-ms-undo]');
        expect(apart(await rect('#marsvet-demo-ribbon'), u), 'the DEMO bar is off the Undo button').toBe(true);
        expect(apart(await rect('#student-help-btn'), u), '"Need help?" is off the Undo button').toBe(true);
    });

    test('the report the page sends is the serializer’s text, character for character', async ({ page }) => {
        await openWriting(page, 'recorder');
        const same = await page.evaluate(() => {
            const app = window.app;
            const tpl = app.currentScenario.locations[app.currentLocationIndex].writingTask.scaffolding.high.template;
            const fields = [...document.querySelectorAll('#structured-response input.template-field')];
            const boxes = [...document.querySelectorAll('#structured-response input[type="checkbox"]')];
            fields.forEach((f, i) => { if (i % 3) f.value = 'value ' + i + ' <b>&amp;</b>'; });
            boxes.forEach((b, i) => { b.checked = i !== 1; });
            // The port tests/unit/grading-answer-key.test.mjs keeps of the serializer.
            let vi = 0, ci = 0;
            const expected = tpl.split('\n').map((line) => line.replace(/═+/g, '\u0000HR\u0000')
                .replace(/(___+|\[ \]|\[X\])/g, (tok) => (tok.charAt(0) === '_' ? (fields[vi++].value || '___') : (boxes[ci++].checked ? '[X]' : '[ ]'))))
                .join('\n').replace(/\u0000HR\u0000/g, '\n---\n').replace(/\n{3,}/g, '\n\n').trim();
            return { got: app.collectWritingResponse(), expected };
        });
        expect(same.got).toBe(same.expected);
    });
});

test('station words and their translations have separate languages', async ({ page }) => {
    await openWriting(page);
    await page.locator('#writing-screen .back-btn').click();
    const word = page.locator('#ar-screen .vocab-word').first();
    await word.press('Enter');
    await expect(page.locator('.vocab-popover .translation')).toHaveAttribute('lang', 'el');
    await page.keyboard.press('Escape');
    await page.locator('#language-toggle-btn [data-lang="el"]').click();
    const chip = page.locator('#ar-screen .bv3-chip').first();
    await chip.press('Enter');
    await expect(chip).toHaveAttribute('lang', 'en');
    await expect(page.locator('.bv3-def-term')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.bv3-def-text')).toHaveAttribute('lang', 'el');
});

test('Greek instructions and verdicts surround English report text', async ({ page }) => {
    await openWriting(page, 'recorder', 'el');
    const language = locator => locator.evaluate(el => el.closest('[lang]').lang);
    const group = page.getByRole('group', { name: /Συμπλήρωσε το πρότυπο/ });
    expect(await language(group)).toBe('el');
    const field = group.locator('input.template-field').nth(2);
    expect(await language(field)).toBe('en');
    await field.fill('four');
    await page.click('#submit-btn');
    await page.click('[data-ms-submit]');
    await expect(page.locator('.blank-label').first()).toBeVisible();
    expect(await language(page.locator('.blank-label span').first())).toBe('en');
    expect(await language(page.locator('.blank-status').first())).toBe('el');
    const answer = page.locator('.blank-expected [lang="en"]').first();
    await expect(answer).toHaveText('teamwork-required');
    // The Greek around it breaks at syllables; an English word stays whole.
    await expect(page.locator('.blank-text').first()).toHaveCSS('hyphens', 'auto');
    await expect(answer).toHaveCSS('hyphens', 'manual');
});

test('a language switch on the page keeps the ticks and turns the button, the banner and the sent mark', async ({ page }) => {
    await openWriting(page);
    // A press while the page still glides to a new part lands beside the button.
    const to = async (lang) => {
        await page.waitForFunction(() => new Promise((done) => {
            const from = scrollY;
            setTimeout(() => done(scrollY === from), 150);
        }));
        await page.locator(`#language-toggle-btn .mv-lang-opt[data-lang="${lang}"]`).click();
    };
    const submit = page.locator('#submit-btn');
    // The answer page without a form, with its checklist.
    await page.evaluate(() => window.app.switchScaffoldLevel('low'));
    const ticks = page.locator('#checklist-items input[type="checkbox"]');
    await ticks.nth(1).check();
    await page.locator('#team-response').fill('The gauge reads six bar.');
    await expect(submit).toHaveText('Submit Response');
    await to('el');
    await expect(submit).toHaveText('Στείλε την αναφορά');
    await expect(ticks.nth(1)).toBeChecked();
    await expect(ticks.nth(0)).not.toBeChecked();
    await expect(page.locator('#team-response')).toHaveValue('The gauge reads six bar.');
    // An open review closes with the switch; Submit opens it in the new language.
    const review = page.locator('.ms-submit-review');
    await submit.click();
    await expect(review.locator('h3')).toBeFocused();
    await expect(review.locator('h3')).toBeInViewport();
    await to('en');
    await expect(review).toHaveCount(0);
    await expect(submit).toHaveText('Submit Response');
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(review.locator('.eyebrow')).toHaveText('Review before sending');
    // Sent: the page stays locked, whatever the language.
    await review.locator('[data-ms-submit]').click();
    await expect(submit).toHaveText('✓ Submitted');
    await to('el');
    await expect(submit).toHaveText('✓ Στάλθηκε');
    await expect(submit).toBeDisabled();
    await expect(page.locator('#team-response')).toHaveJSProperty('readOnly', true);
});

// The check of a sent report, its Undo strip and the save note were written once,
// in the language of that moment: a student who sent in English and switched to
// Greek to understand the check went on reading English.
test('a language switch after sending turns the check, its Continue, the Undo strip and the save note', async ({ page }) => {
    await openWriting(page);
    const fields = page.locator('#structured-response input.template-field');
    await fields.nth(0).fill('Pixel loaded the report');
    const note = page.locator('#writing-autosave-indicator');
    await expect(note).toHaveText('✓ Saved', { timeout: 10_000 });
    const el = page.locator('#writing-screen .mv-lang-opt[data-lang="el"]');
    await el.click();
    await fields.nth(1).fill('Alexandros');
    await expect(note).toHaveText('✓ Αποθηκεύτηκε', { timeout: 10_000 });
    await expect(note).toHaveText('✓ Αποθηκεύεται μόνο του όσο γράφεις');
    await page.locator('#writing-screen .mv-lang-opt[data-lang="en"]').click();
    await page.locator('#submit-btn').click();
    await page.locator('.ms-submit-review').getByRole('button', { name: 'Send anyway' }).click();
    const check = page.locator('#feedback-section');
    await expect(check.locator('.integration-headline')).toContainText(/Report check: \d of \d checked answers match/);
    await expect(page.locator('.ms-review-undo')).toContainText('Response sent');
    await el.click();
    await expect(check.locator('.integration-headline')).toContainText(/Έλεγχος αναφοράς: \d από \d ελεγμένες απαντήσεις ταιριάζουν/);
    await expect(check).not.toContainText('does not match the scene');
    await expect(check.getByRole('button')).toHaveText('Συνέχεια →');
    await expect(page.locator('.ms-review-undo')).toHaveCount(1);
    await expect(page.locator('.ms-review-undo')).toContainText('Αναίρεση');
    // And the button still goes on.
    await check.getByRole('button').click();
    await expect(page.locator('#writing-screen')).not.toHaveClass(/active/);
});

test('a teammate scrolls through a long answer and is told in their language who writes', async ({ page }) => {
    await openWriting(page);
    await page.evaluate(() => {
        const app = window.app;
        app.switchScaffoldLevel('low');
        app._isDesignatedWriter = () => false;
        app._applyWritingRoleGate();
        app._unsubscribeTeamDraft();   // the demo's Recorder would write over the lines
        const box = document.getElementById('team-response');
        box.value = Array.from({ length: 60 }, (_, i) => 'Line ' + (i + 1) + '.').join('\n');
        box.scrollTop = 0;
    });
    const box = page.locator('#team-response');
    await expect(page.locator('#writing-role-gate')).toContainText('is writing');
    await box.scrollIntoViewIfNeeded();
    await box.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
    await expect(box).toHaveJSProperty('readOnly', true);
    await page.locator('#language-toggle-btn .mv-lang-opt[data-lang="el"]').click();
    await expect(page.locator('#writing-role-gate')).toContainText('γράφει');
    await expect(page.locator('#submit-btn')).toHaveText('Συνέχεια');
});

test('at double text size a Greek review exposes the checklist and both actions', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openWriting(page, 'recorder', 'el');
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('#structured-response input.template-field').nth(2).fill('4');
    for (const viewport of [{ width: 320, height: 640 }, { width: 720, height: 320 }]) {
        await page.setViewportSize(viewport);
        await page.click('#submit-btn');
        const review = page.locator('.ms-submit-review');
        await expect(review).toBeVisible();
        const layout = await review.evaluate(el => ({
            hidden: el.scrollHeight - el.clientHeight,
            checklist: el.querySelector('ul').clientHeight
        }));
        expect(layout.hidden).toBeLessThanOrEqual(1);
        expect(layout.checklist).toBeGreaterThan(70);
        for (const action of ['cancel', 'submit']) {
            const button = review.locator('[data-ms-' + action + ']');
            await button.scrollIntoViewIfNeeded();
            await expect(button).toBeInViewport({ ratio: 0.99 });
            await button.click({ trial: true });
        }
        await page.keyboard.press('Escape');
    }
});

test('the review starts at the question and returns to Submit after either way back', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openWriting(page, 'recorder', 'el');
    await page.locator('#structured-response input.template-field').nth(2).fill('4');
    const submit = page.locator('#submit-btn');
    const review = page.locator('.ms-submit-review');
    for (const key of ['Escape', 'Enter']) {
        await submit.press('Enter');
        await expect(review.locator('h3')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(review).toBeVisible();
        await page.keyboard.press('Tab');
        if (await review.locator('.ms-review-checklist').evaluate(el => el === document.activeElement)) {
            await page.keyboard.press('Tab');
        }
        await expect(review.locator('[data-ms-cancel]')).toBeFocused();
        await page.keyboard.press(key);
        await expect(review).toHaveCount(0);
        await expect(submit).toBeFocused();
    }
});

test('Undo returns to the draft without a stale result or Continue', async ({ page }) => {
    await openWriting(page);
    const field = page.locator('#structured-response input.template-field').nth(2);
    const submit = page.locator('#submit-btn');
    await field.fill('4');
    await submit.press('Enter');
    await page.locator('[data-ms-submit]').press('Enter');
    await expect(page.locator('#feedback-section')).toBeVisible();
    await page.locator('[data-ms-undo]').press('Enter');
    await expect(field).toBeEditable();
    await expect(field).toHaveValue('4');
    await expect(page.locator('#feedback-section')).toBeHidden();
    await expect(submit).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#scaffolding-section summary')).toBeFocused();
});

test('the result announces its headline without reading every answer or skipping Undo', async ({ page }) => {
    await openWriting(page, 'recorder', 'el');
    const status = page.locator('#writing-screen [role="status"]').filter({ hasText: 'Έλεγχος αναφοράς' });
    await page.locator('#structured-response input.template-field').nth(2).fill('4');
    await page.locator('#submit-btn').press('Enter');
    await page.locator('[data-ms-submit]').press('Enter');
    const headline = page.locator('.integration-headline');
    await expect(headline).toBeVisible();
    await expect(status).toHaveText(await headline.innerText());
    await expect(page.locator('[data-ms-undo]')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-ms-undo]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(status).toHaveCount(0);
});

test('empty blanks are asked about, the review names no role, and the result says what it measured', async ({ page }) => {
    await openWriting(page);
    const fields = page.locator('#structured-response input.template-field');
    await fields.nth(2).fill('4');       // the checklist's signature boxes: matches
    // The error code: does not match. ("4.4" did; the
    // display reads "ERROR 4.4", and the key now takes the scene's words, R11.)
    await fields.nth(3).fill('READY');
    await page.click('#submit-btn');
    const review = page.locator('.ms-submit-review');
    await expect(review.locator('h3')).toHaveText('8 blanks are still empty. Send anyway?');
    await expect(review.locator('.eyebrow')).toHaveText('Review before sending');
    await expect(review).not.toContainText('Recorder');
    await expect(review).toContainText('Blanks filled: 2 of 10');
    await expect(review).not.toContainText('/ 80 words');
    await review.getByRole('button', { name: 'Keep editing' }).click();
    await expect(review).toHaveCount(0);

    await page.click('#submit-btn');
    await page.getByRole('button', { name: 'Send anyway', exact: true }).click();
    const result = page.locator('#integration-feedback');
    await expect(result).toContainText('Report check: 1 of 3 checked answers match');
    await expect(result).toContainText('7 more answers go to your teacher.');
    await expect(result).not.toContainText('Collaboration Needed');
    await expect(result.locator('.score-circle')).toHaveClass(/neutral/);
    await expect(result.locator('.integration-blanks li')).toHaveCount(3);
    await expect(result.locator('.blank-right')).toContainText('The Calibration Checklist has');
    await expect(result.locator('.blank-wrong')).toContainText('“READY”');
    await expect(result.locator('.blank-empty')).toContainText('left empty');
    // A matching answer beside the wrong and the empty blank, in English,
    // none beside the right one; and one line on how the percentage is made.
    await expect(result.locator('.blank-wrong .blank-expected')).toHaveText('A matching answer: “teamwork-required”');
    await expect(result.locator('.blank-empty .blank-expected')).toHaveCount(1);
    await expect(result.locator('.blank-right .blank-expected')).toHaveCount(0);
    await expect(result.locator('.integration-score-how')).toContainText('mixes the checked answers (most of it)');
});

test('«Γράψε στα αγγλικά» over the English form in Greek, the lesson clock labelled and the one clock in sight', async ({ page }) => {
    await openWriting(page);
    const note = page.locator('#writing-lang-note');
    await expect(note).toBeHidden();
    await expect(page.locator('#writing-screen .session-timer-label')).toHaveText('Lesson');
    // One clock in sight, the lesson's: the report has no clock of its
    // own since .
    await expect(page.locator('#writing-screen .writing-task-timer')).toHaveCount(0);
    await expect(page.locator('#writing-screen #session-timer-container')).toBeVisible();
    await page.locator('#language-toggle-btn .mv-lang-opt[data-lang="el"]').click();
    await expect(note).toBeVisible();
    await expect(note).toHaveText('Γράψε στα αγγλικά');
    await expect(page.locator('#writing-screen .session-timer-label')).toHaveText('Μάθημα');
    // The switch ignores a second tap within 200 ms of the first (app.js toggleLanguage).
    await page.waitForTimeout(300);
    await page.locator('#language-toggle-btn .mv-lang-opt[data-lang="en"]').click();
    await expect(note).toBeHidden();
});

test('shared questions take turns above the report and scroll with the page', async ({ page }) => {
    await openWriting(page);
    await page.setViewportSize({ width: 640, height: 320 });
    const opener = page.locator('#structured-response input.template-field').first();
    await opener.focus();
    await page.evaluate(() => {
        window.questions = [
            mvConfirm('Keep the report? '.repeat(350), { danger: true, cancelText: 'Keep', okText: 'Delete' }),
            mvPrompt('Grade', 'A', { note: { label: 'Feedback', value: 'Good' } }),
            mvAlert('Done')
        ];
    });
    const card = page.locator('#writing-screen .mv-dialog');
    await expect(card).toHaveCount(1);
    await expect(page.locator('.mv-dialog-overlay')).toHaveCount(0);
    await expect(card).toHaveCSS('position', 'static');
    await expect(card).toHaveCSS('overflow-y', 'visible');
    await expect(card).toHaveAccessibleName('Please confirm');
    await expect(card.getByText('Keep', { exact: true })).toBeFocused();
    expect(await opener.evaluate(el => !!el.closest('[inert]'))).toBe(true);
    await expect.poll(() => card.evaluate(el => Math.round(el.getBoundingClientRect().top))).toBeLessThan(80);
    await page.keyboard.press('Shift+Tab');
    await expect(card.getByText('Delete')).toBeFocused();
    await expect(card.getByText('Delete')).toBeInViewport();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(card.getByRole('textbox').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toContainText('Done');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => Promise.all(window.questions))).toEqual([false, null, true]);
    await expect(opener).toBeFocused();
    await expect(opener).toBeEditable();
});

test('the clock warning floats without taking focus; the role card enters the active screen', async ({ page }) => {
    await openWriting(page);
    const opener = page.locator('#structured-response input.template-field').first();
    await opener.focus();
    await page.evaluate(() => SessionTimer.showWarning('One minute', 'Finish now.'));
    const warning = page.locator('.session-warning-card .session-warning-content');
    await expect(warning).toBeVisible();
    await expect(opener).toBeFocused();
    expect(await opener.evaluate(el => !!el.closest('[inert]'))).toBe(false);
    await warning.getByRole('button').click();
    await expect(warning).toHaveCount(0);
    await opener.focus();
    await page.evaluate(() => app.showRoleRequiredPrompt());
    const role = page.locator('#writing-screen .role-required-content');
    await expect(role.getByRole('button')).toBeFocused();
    await expect(role).toHaveCSS('position', 'static');
    expect(await opener.evaluate(el => !!el.closest('[inert]'))).toBe(true);
    await role.getByRole('button').click();
    await expect(page.locator('#landing-screen')).toBeVisible();
});

test('the session screen replaces the app and restores the same writing form on return', async ({ page }) => {
    await openWriting(page);
    const opener = page.locator('#structured-response input.template-field').first();
    await opener.fill('draft');
    for (const id of ['session-locked-modal', 'session-expired-modal']) {
        await opener.focus();
        await page.evaluate(key => key === 'session-locked-modal'
            ? SessionLock.showLockedMessage() : SessionTimer.showExpirationModal(), id);
        const state = page.locator('#' + id);
        await expect(state).toBeFocused();
        await expect(state).toHaveCSS('position', 'static');
        await expect(page.locator('#app')).toBeHidden();
        await page.keyboard.press('Escape');
        await expect(state).toBeVisible();
        if (id === 'session-locked-modal') await state.getByRole('button').click();
        else await page.evaluate(() => SessionTimer.clearExpirationModal());
        await expect(opener).toBeFocused();
        await expect(opener).toHaveValue('draft');
    }
});

test('time up stays above the form until failure is acknowledged', async ({ page }) => {
    await openWriting(page);
    const opener = page.locator('#structured-response input.template-field').first();
    await opener.focus();
    await page.evaluate(() => WritingTaskTimer.showExpirationNotification());
    const notice = page.locator('#writing-screen .writing-timer-expired-notification');
    await expect(notice).toHaveCSS('position', 'static');
    await expect(page.locator('#writing-timer-card')).toBeFocused();
    await expect(page.locator('.writing-timer-expired-notification + .writing-area')).toHaveCount(1);
    await page.evaluate(() => WritingTaskTimer.settleExpiry(false, 'failed'));
    await page.keyboard.press('Tab');
    await expect(notice.getByRole('button')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(notice).toBeVisible();
    await notice.getByRole('button').click();
    await expect(opener).toBeFocused();
});

test('custom terms, the glossary and help stay in the writing page at wide widths', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openWriting(page);
    const opener = page.locator('#structured-response input.template-field').first();
    await opener.focus();
    await page.evaluate(() => VocabPopup.show('Custom term', 'Custom definition'));
    const term = page.locator('#writing-screen #vocab-popup-root');
    await expect(term).toHaveCSS('position', 'static');
    await expect(term).toBeFocused();
    await expect(term).toHaveAccessibleName('Custom term');
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await page.evaluate(() => MarsStates.showVocabRibbon('Custom term'));
    await expect(page.locator('#scaffolding-section + .ms-vocab-ribbon')).toHaveCSS('position', 'static');
    const help = page.locator('.writing-content #student-help-btn');
    await expect(help).toHaveCSS('position', 'static');
    await help.click();
    await expect(page.locator('#writing-screen .mv-dialog-input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(help).toBeFocused();
});
