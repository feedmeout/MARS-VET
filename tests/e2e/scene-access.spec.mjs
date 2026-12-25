/** Follow the numbered clues in the screen view with the keyboard. */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null }, viewport: { width: 320, height: 640 }, contextOptions: { reducedMotion: 'reduce' } });

async function cooler(page, lang = 'el') {
    await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator&lang=' + lang);
    await expect(page.locator('.arov-hotspot')).toHaveCount(3);
    await expect(page.locator('.arov-hotspot').first()).toBeVisible({ timeout: 15000 });
}

for (const remote of [false, true]) {
    test((remote ? 'the team decision' : 'my decision') + ' translates without enabling a second answer', async ({ page }) => {
        await cooler(page);
        await page.locator('#decide-btn').press('Enter');
        const choice = page.locator('.decision-option').first();
        await expect(choice).toContainText('υψηλή θερμοκρασία');
        if (remote) {
            await page.evaluate(() => {
                const ds = window.decisionSystem;
                ds._applyRemoteAnswer({
                    decisionId: ds.currentDecision.id, optionId: ds.currentDecision.options[0].id, submittedByRole: 'recorder',
                });
            });
        } else {
            await choice.press('Enter');
            await page.locator('.decision-confirm-ok').press('Enter');
        }
        await expect(page.locator('#feedback-points')).toHaveText('Χωρίς πόντους');
        const history = () => page.evaluate(() => window.decisionSystem.decisionHistory);
        const original = await history();
        await page.locator('.mv-lang-opt[data-lang="en"]').press('Enter');
        await expect(page.locator('#decision-question')).toContainText('Based on your observations');
        await expect(choice).toContainText('high cooler temperature');
        await expect(page.locator('#feedback-text')).toContainText('Maria shakes');
        await expect(page.locator('#feedback-points')).toHaveText('No points earned');
        if (remote) await expect(page.locator('#decision-gate-status')).toContainText('Answered by your Recorder');
        await expect(page.locator('.decision-option:enabled')).toHaveCount(0);
        await page.locator('.mv-lang-opt[data-lang="el"]').press('Enter');
        await expect(page.locator('#feedback-points')).toHaveText('Χωρίς πόντους');
        expect(await history()).toEqual(original);
    });

    test((remote ? 'the team answer' : 'my answer') + ' has a current option and a pointer even with zero points', async ({ page }) => {
        await cooler(page);
        await page.locator('#decide-btn').press('Enter');
        const choice = page.locator('.decision-option').first();
        if (remote) {
            await page.evaluate(() => {
                const ds = window.decisionSystem;
                ds._applyRemoteAnswer({ decisionId: ds.currentDecision.id, optionId: ds.currentDecision.options[0].id });
            });
        } else {
            await choice.press('Enter');
            await page.locator('.decision-confirm-ok').press('Enter');
        }
        await expect(page.locator('#feedback-points')).toHaveText('Χωρίς πόντους');
        await expect(choice).toHaveAttribute('aria-current', 'true');
        await expect(page.locator('.decision-option[aria-current="true"]')).toHaveCount(1);
        const pointer = choice.locator('.option-letter');
        expect(await pointer.evaluate(el => parseFloat(getComputedStyle(el, '::before').borderLeftWidth))).toBeGreaterThan(0);
    });
}

test('a student outside the study can read who needs their answer after the notice goes', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('marsvet-team', JSON.stringify({
            teamName: 'Team', teamId: 'team-' + Date.now(), teamMembers: ['a', 'b', 'c', 'd'], role: 'navigator'
        }));
        localStorage.setItem('marsvet_research_consent', JSON.stringify({
            dataCollection: false, withdrawn: true, timestamp: new Date().toISOString(), version: '1.0'
        }));
    });
    await cooler(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    const decide = page.locator('#decide-btn');
    await decide.press('Enter');
    await page.locator('.decision-option').first().press('Enter');
    const chip = page.locator('#sv-share-chip');
    await expect(chip).toContainText('η συσκευή σου δεν στέλνει τίποτα');
    const words = chip.locator('span').last();
    await expect(words).toHaveText('Το A δεν στάλθηκε');
    await expect(words).toBeInViewport({ ratio: 0.99 });
    expect(await words.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await expect(chip).not.toHaveClass(/show/, { timeout: 8000 });
    await expect(chip).toBeEmpty();
    await decide.press('Enter');
    const choice = page.locator('.decision-option').first();
    await expect(choice).toHaveAccessibleDescription(/στον Καταγραφέα.*δεν στέλνει/);
    await page.locator('.mv-lang-opt[data-lang=en]').press('Enter');
    await expect(choice).toHaveAccessibleDescription(/Recorder.*does not send/);
    await expect(choice.locator('.decision-badge')).toHaveText('You');
});

test('teammates’ suggestions stay with their answer at 200% text', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('marsvet-team', JSON.stringify({
        teamName: 'Team', teamId: 'team-' + Date.now(), teamMembers: ['a', 'b', 'c', 'd'], role: 'navigator'
    })));
    await cooler(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('#decide-btn').press('Enter');
    const choice = page.locator('.decision-option').first();
    await expect(choice).toHaveClass(/decision-option-readonly/);
    await choice.evaluate(el => {
        const d = window.decisionSystem;
        const id = el.dataset.optionId;
        d._remoteSuggestions = { critic: id, narrator: id };
        d._renderSuggestionSummary();
    });
    for (const lang of ['el', 'en']) {
        if (lang === 'en') await page.locator('.mv-lang-opt[data-lang=en]').press('Enter');
        const votes = choice.locator('.decision-badge');
        await expect(votes).toHaveText(lang === 'el' ? ['Κριτικός', 'Αφηγητής'] : ['Critic', 'Narrator']);
        await choice.focus();
        await expect(votes.last()).toBeInViewport({ ratio: 0.99 });
        expect(await choice.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
});

test('scene motion can stop mid-lesson without leaving the clue', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await cooler(page);
    const moving = () => page.evaluate(() => document.getAnimations().some(a =>
        a.effect.target.closest('#scene-container') && a.effect.getTiming().iterations === Infinity));
    await expect.poll(moving).toBe(true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(moving).toBe(false);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(moving).toBe(true);

    await page.locator('.arov-hotspot').first().press('Enter');
    await page.locator('#more-btn').press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const pause = page.getByRole('checkbox', { name: 'Περιορισμός κίνησης' });
    await expect(pause).toBeFocused();
    await page.keyboard.press('Space');
    await expect(pause).toBeChecked();
    await page.keyboard.press('Escape');
    await expect.poll(moving).toBe(false);
    const state = () => page.evaluate(() => {
        const s = window.AROverlay._state;
        return [s.pinned, s.raf];
    });
    const [clue, frame] = await state();
    expect(clue).toBeTruthy();
    expect(frame).toBeNull();
    await page.locator('.mv-lang-opt[data-lang=en]').press('Enter');
    await page.locator('#more-btn').press('Enter');
    const toggle = page.getByRole('checkbox', { name: 'Reduce motion' });
    await expect(toggle).toBeChecked();
    await toggle.press('Space');
    await expect.poll(moving).toBe(true);
    expect((await state())[0]).toBe(clue);
});

test.describe('one finger on a phone', () => {
    test.use({ hasTouch: true, isMobile: true });

    test('More lets the student magnify and move the picture without a gesture', async ({ page }) => {
        await cooler(page);
        const picture = page.locator('#scene-image-wrapper');
        const position = () => picture.evaluate(el => {
            const m = new DOMMatrix(getComputedStyle(el).transform);
            return [m.a, m.e, m.f];
        });
        await page.locator('#more-btn').tap();
        const zoom = page.getByRole('button', { name: 'Μεγέθυνση', exact: true });
        await expect(zoom).toBeVisible();
        await zoom.tap();
        expect(await position()).toEqual([1.5, 0, 0]);
        await page.getByRole('button', { name: 'Μετακίνηση δεξιά' }).tap();
        expect((await position())[1]).toBeLessThan(0);
        await page.getByRole('button', { name: 'Μετακίνηση κάτω' }).press('Enter');
        expect((await position())[2]).toBeLessThan(0);
        for (let i = 0; i < 5; i++) await zoom.press('Enter');
        expect((await position())[0]).toBe(4);
        await expect(page.locator('#zoom-reset')).toBeFocused();
        await page.locator('#zoom-reset').press('Enter');
        expect(await position()).toEqual([1, 0, 0]);
        await page.keyboard.press('Escape');
        await expect(page.locator('#more-btn')).toBeFocused();
        await expect(zoom).toBeHidden();
        await page.locator('.mv-lang-opt[data-lang="en"]').tap();
        await page.locator('#more-btn').tap();
        await expect(page.getByRole('button', { name: 'Pan left' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Pan up' })).toBeVisible();
    });
});

async function finishCooler(page) {
    await page.locator('.arov-hotspot').first().press('Enter');
    for (const [call, word] of [['Εκτός ορίων', 'exceeds'], ['Παγωμένος', 'accumulated'], ['Με βλάβη', 'deviates']]) {
        await page.getByRole('button', { name: call }).press('Enter');
        await page.getByRole('button', { name: word }).press('Enter');
        if (word !== 'deviates') await page.keyboard.press('Enter');
    }
}

test('English words and restored report sentences keep their language on a Greek station', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true })));
    await cooler(page);
    await page.locator('.arov-hotspot').first().press('Enter');
    await page.getByRole('button', { name: 'Εκτός ορίων' }).press('Enter');
    await page.getByRole('button', { name: 'holds' }).press('Enter');
    await expect(page.locator('.fd-bhint [lang="en"]')).toHaveText('holds');
    await expect(page.locator('.fd-bhint')).toContainText(/[α-ω]/);
    await page.getByRole('button', { name: 'exceeds' }).press('Enter');
    await expect(page.locator('.fd-gloss [lang="en"]')).toHaveText('exceeds');
    await page.locator('.fd-change').press('Enter');
    await finishCooler(page);
    await page.reload();
    const sentences = page.locator('.fd-report-notes.show .fd-rtext');
    await expect(sentences).toHaveCount(3);
    await expect(sentences.first()).toContainText('At 6 °C, the cooler exceeds');
    for (const row of await sentences.all()) await expect(row).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'el');
});

async function openLine(page, index = 0) {
    await page.locator('#more-btn').press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.locator('#agents-list [role="button"]').nth(index).press('Enter');
}

test('switching languages keeps the speaker and translates the open line without another visit', async ({ page }) => {
    await cooler(page);
    await page.evaluate(() => {
        window.visits = [];
        window.LA = { logEvent: name => window.visits.push(name) };
    });
    await openLine(page, 1);
    // The one speaker, by the name of the page's language.
    const speaker = page.getByRole('region', { name: /^(?:Nikos Stavros|Νίκος Σταύρου)$/ });
    await expect(speaker).toHaveAccessibleName('Νίκος Σταύρου');
    await expect(speaker).toContainText('Η θερμοκρασία ανεβαίνει');
    await page.locator('.mv-lang-opt[data-lang=en]').press('Enter');
    await expect(speaker).toHaveAccessibleName('Nikos Stavros');
    await expect(speaker).toContainText('Restaurant Manager');
    await expect(speaker).toContainText('Lunch service cannot stop.');
    await expect(speaker.getByRole('button', { name: /Continue/ })).toBeVisible();
    await page.locator('.mv-lang-opt[data-lang=el]').press('Enter');
    await expect(speaker).toContainText('Η θερμοκρασία ανεβαίνει');
    await expect(speaker.getByRole('button', { name: /Συνέχεια/ })).toBeVisible();
    expect(await page.evaluate(() => window.visits.filter(name => name === 'character_line_opened'))).toHaveLength(1);
});

for (const reduce of [false, true]) {
    test('a character line is available in full ' + (reduce ? 'with reduced motion' : 'by keyboard'), async ({ page }) => {
        await cooler(page);
        await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
        await page.evaluate(() => { window.dialogueSystem.typewriterSpeed = 200; });
        await openLine(page);
        const line = page.locator('#dialogue-text');
        if (!reduce) {
            await page.keyboard.press('Tab');
            await page.keyboard.press('Tab');
            await expect(page.getByRole('button', { name: 'Δείξε όλο το μήνυμα' })).toBeFocused();
            await expect(line).toHaveAttribute('aria-busy', 'true');
            await page.keyboard.press('Enter');
            await expect(line).toBeFocused();
        }
        await expect(line).toHaveText(await page.evaluate(() => window.dialogueSystem._fullText));
        await expect(line).toHaveAttribute('aria-busy', 'false');
        await expect(page.locator('.dialogue-continue')).toBeVisible();
        await expect(page.locator('#dialogue-skip')).toBeHidden();
    });
}

test('station information, character and speaker leave space for the close button at 200%', async ({ page }) => {
    await cooler(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    const headerFits = async selector => {
        const panel = page.locator(selector);
        const close = panel.locator('.dialogue-close');
        await expect(close).toBeInViewport({ ratio: 0.99 });
        const title = panel.locator('.info-panel-title,.npc-name');
        expect(await title.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    };
    const more = page.locator('#more-btn');
    await more.press('Enter');
    await page.keyboard.press('Enter');
    await headerFits('#ar-info-panel');
    await page.keyboard.press('Escape');
    await more.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await headerFits('#agents-panel');
    const person = page.locator('#agents-list [role="button"]').first();
    await person.focus();
    expect(await person.evaluate(el => el.scrollWidth <= el.clientWidth && el.offsetHeight < innerHeight)).toBe(true);
    await page.keyboard.press('Enter');
    await headerFits('#dialogue-container');
});

test('the full report action stays on its coloured background at double text size', async ({ page }) => {
    await cooler(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await finishCooler(page);
    await page.keyboard.press('Tab');
    const report = page.locator('#fd-report-btn');
    await expect(report).toBeFocused();
    const label = await page.locator('#fd-report-label').boundingBox();
    const action = await report.boundingBox();
    expect(label.y).toBeGreaterThanOrEqual(action.y);
    expect(label.y + label.height).toBeLessThanOrEqual(action.y + action.height);
    await expect(report).toBeInViewport({ ratio: 0.99 });
});

test('the technician can read the entire clearance at double text size', async ({ page }) => {
    await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-03&location=0&role=navigator&lang=en');
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    const ring = page.locator('.arov-hotspot').nth(1);
    await expect(ring).toBeVisible();
    await ring.press('Enter');
    await expect(page.locator('#fd-now')).toContainText('CLEARANCE 20 cm');
    expect(await page.locator('#fd-reading').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('the longer judgement choices fit the card at double text size', async ({ page }) => {
    await cooler(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('.arov-hotspot').nth(1).press('Enter');
    const choices = page.locator('.fd-opts');
    await expect(choices).toContainText('Παγωμένος');
    expect(await choices.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.locator('.fd-opt').first().focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.fd-opt').last()).toBeInViewport({ ratio: 0.99 });
});

test('a Greek report entry leaves Change inside the card at double text size', async ({ page }) => {
    await cooler(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('.arov-hotspot').first().press('Enter');
    await page.getByRole('button', { name: 'Εκτός ορίων' }).press('Enter');
    await page.getByRole('button', { name: 'exceeds' }).press('Enter');
    await page.keyboard.press('Shift+Tab');
    const change = page.locator('.fd-change');
    await expect(change).toBeFocused();
    const row = page.locator('.fd-built-done');
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(change).toBeInViewport({ ratio: 0.99 });
});

test('a control reached with the keyboard stays in sight when the panel is laid out again', async ({ page }) => {
    // A guide line in its slot, the web font or a resize lays the panel out
    // again and brings the next step into sight. When it came just after the
    // student had gone back to Change, Change left the screen (found 25 Dec
    // 2026, on a loaded machine). Fails without the change.
    await cooler(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('.arov-hotspot').first().press('Enter');
    await page.getByRole('button', { name: 'Εκτός ορίων' }).press('Enter');
    await page.getByRole('button', { name: 'exceeds' }).press('Enter');
    await page.keyboard.press('Shift+Tab');
    const change = page.locator('.fd-change');
    await expect(change).toBeFocused();
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await expect(change).toBeInViewport({ ratio: 0.99 });
});

test('the station, findings count, language switch and actions fit at double text size', async ({ page }) => {
    await cooler(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    for (const [width, height] of [[320, 640], [568, 320]]) {
        await page.setViewportSize({ width, height });
        const layout = await page.evaluate(() => {
            const box = s => document.querySelector(s).getBoundingClientRect();
            const count = box('#obs-count-text'), lang = box('#lang-toggle');
            const clipped = ['#location-title', '#lbl-more', '#lbl-decide'].filter(s => {
                const el = document.querySelector(s);
                // Tall Greek letters reach past their line; a hidden line is far more.
                const line = parseFloat(getComputedStyle(el).fontSize) / 2;
                return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + line;
            });
            return {
                separate: count.right <= lang.left || count.top >= lang.bottom || count.bottom <= lang.top,
                clipped, width: document.documentElement.scrollWidth,
            };
        });
        expect(layout).toEqual({ separate: true, clipped: [], width });
        await page.locator('#decide-btn').press('Enter');
        await expect(page.locator('#decision-container')).toBeInViewport();
        await page.keyboard.press('Escape');
    }
});

test('zoom follows keyboard focus across clues on opposite edges', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'a touch screen magnifies under More');
    await cooler(page);
    await page.locator('#zoom-in').focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
    const rings = page.locator('.arov-hotspot');
    for (const index of [2, 1, 0]) {
        await page.keyboard.press('Shift+Tab');
        const ring = rings.nth(index);
        await expect(ring).toBeFocused();
        await expect(ring).toBeInViewport({ ratio: 0.99 });
        const bounds = await ring.boundingBox();
        expect(bounds.width).toBeGreaterThan(95);
        expect(await ring.evaluate(node => {
            const r = node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        })).toBe(true);
    }
});

test('confirming a decision gives Continue the explanation and the score', async ({ page }) => {
    await cooler(page);
    const open = page.locator('#decide-btn');
    await open.press('Enter');
    const choice = page.locator('.decision-option').first();
    await choice.press('Enter');
    await expect(page.locator('.decision-confirm-ok')).toBeFocused();
    await page.keyboard.press('Enter');
    const next = page.locator('#decision-continue-btn');
    await expect(next).toBeVisible();
    await expect(next).toBeFocused();
    await expect(next).toHaveAccessibleDescription(/6°C.*Χωρίς πόντους/);
    await page.keyboard.press('Enter');
    await expect(open).toBeFocused();
});

test('a completed clue announces its tick without naming the fault', async ({ page }) => {
    await cooler(page);
    const ring = page.locator('.arov-hotspot').first();
    await expect(ring).toHaveAccessibleName('Στοιχείο 1');
    await expect(ring).toHaveAccessibleDescription('');
    await ring.press('Enter');
    await page.getByRole('button', { name: 'Εκτός ορίων' }).press('Enter');
    await page.getByRole('button', { name: 'exceeds' }).press('Enter');
    await expect(ring.locator('.check')).toBeVisible();
    await expect(ring).toHaveAccessibleDescription('Καταγράφηκε');
    await page.locator('.mv-lang-opt[data-lang="en"]').press('Enter');
    await expect(ring).toHaveAccessibleName('Clue 1');
    await expect(ring).toHaveAccessibleDescription('Logged');
    await page.locator('.fd-change').press('Enter');
    await expect(ring).toHaveAccessibleDescription('');
});

for (const action of ['Next clue', 'Change']) {
    test(action + ' keeps the next answer in the keyboard path', async ({ page }) => {
        await cooler(page);
        await page.locator('.arov-hotspot').first().focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.fd-opt')).toHaveCount(2);
        await page.getByRole('button', { name: 'Εκτός ορίων' }).press('Enter');
        await page.getByRole('button', { name: 'exceeds' }).press('Enter');
        await expect(page.locator('#fd-go')).toBeFocused();
        if (action === 'Change') {
            await page.keyboard.press('Shift+Tab');
            await expect(page.locator('.fd-change')).toBeFocused();
        }
        await page.keyboard.press('Enter');
        await expect(page.locator('#fd-q')).toContainText(action === 'Change' ? 'Θερμοκρασία' : 'εξατμιστή');
        await expect(page.locator('.fd-opt').first()).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('.fd-opt').last()).toBeFocused();
    });
}
