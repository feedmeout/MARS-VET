/**
 * The scene viewer's findings panel on a phone and on a desktop.
 *
 * On a 390 px phone in Greek the bottom bar wrapped to two rows and the
 * third word of a finding sat under the findings panel's bottom edge. Now the
 * bar stays on one row and the panel scrolls the step to act on into view.
 *
 * On a 1280 x 800 desktop the scene was a 425 x 285 picture with half
 * the screen an empty findings panel under it. Now the two sit side by side,
 * about 60/40, the picture as large as its column allows.
 *
 * The: in Safari on an iPhone the open card's
 * question sat out of sight under the guide's slot while its two calls
 * showed. Now the question stays in view with its calls, and a panel too
 * short for its card tightens (.fd-tight).
 *
 * The AR view tidied the same day: the strip under the
 * header went (its count sits over the station's name, its Next is on the
 * station page), the findings panel lost its header row, the bar is More,
 * the camera and Decide, the guide's lines arrive folded, and the scene's
 * caption is off. On the iPhone the card now fits the panel as it is. A
 * phone held sideways shows the scene and the panel side by side: stacked,
 * the scene was a strip 24 px tall.
 *
 * Reading load: a character's box must not sit over
 * a clue's card over the scene. Station Info, Characters and a character's
 * line open one at a time, each a page under the header as Decide is (the
 * owner's phone test of 11 December 2026: in the findings panel's place they
 * were a box a third of the screen tall), and closing one, with the header's
 * ← Back or its ×, brings the scene and the findings back as they were.
 * (Vocabulary is not in the AR view: the station page's Words list
 * and the writing page's word bank carry the same words.)
 *
 * The guide's line over the fill-the-gap card: on an iPhone in the demo the
 * findings scrolled on their own, so the card's top went up under the guide's
 * slot, and under the open line Sofia Alexiou's tip stood over the card. The
 * panel scrolls as one now, in whole pieces: the fill-the-gap step fits under
 * the folded chip, an opened line pushes the card down with nothing under it,
 * and no piece is ever cut at the panel's top edge.
 */
import { test, expect } from '../fixtures.mjs';

const TRAINING = (lang) => `/scene-viewer.html?scenario=week0-ministry-01&location=0&lang=${lang}&role=navigator`;

// What is in sight of the findings panel: inside its border. The panel
// scrolls as one (the guide's slot with the findings), so a piece is in sight
// when it lies in this box.
test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        window.__panelBox = () => {
            const band = document.getElementById('inspection-findings');
            const top = band.getBoundingClientRect().top + band.clientTop;
            return { top, bottom: top + band.clientHeight };
        };
    });
});

const waitActive = (page) =>
    page.waitForFunction(
        () => !!(window.AROverlay && window.AROverlay._state && window.AROverlay._state.active),
        null, { timeout: 15000 });

/** Click the right call on the open card, found from the scene's own data. */
async function makeRightCall(page) {
    const label = await page.evaluate(() => {
        const q = (document.getElementById('fd-q') || {}).textContent || '';
        const scenes = window.AR_SCENES || {};
        for (const sid in scenes) for (const lk in scenes[sid]) {
            const vis = (scenes[sid][lk] && scenes[sid][lk].visuals) || {};
            for (const id in vis) {
                const j = vis[id].judge;
                if (!j || !j.q) continue;
                if (q === j.q.en || q === j.q.el) {
                    const ok = j.opts.find((o) => o.ok);
                    return [ok.label.en, ok.label.el];
                }
            }
        }
        return null;
    });
    expect(label).not.toBeNull();
    const opt = page.locator('#fd-opts .fd-opt').filter({ hasText: new RegExp('^(' + label.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')$') });
    await opt.first().click();
}

test.describe('findings panel on a phone', () => {
    // The backend is the in-page fake, with nobody signed in, as on a student's device.
    test.use({ fakeFirebase: { user: null } });
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the viewport is set here');
    });

    for (const [prefix, lang] of [['mvet:tapped:', 'en'], ['marsvet:findings:', 'el']]) {
        test(`a full phone can retry a finding without answering again (${lang})`, async ({ page }) => {
            await page.setViewportSize({ width: 360, height: 740 });
            // Guest practice deliberately starts clean on reload.
            await page.addInitScript(() => localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true })));
            await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator&lang=' + lang);
            await waitActive(page);
            await page.evaluate(prefix => {
                const set = Storage.prototype.setItem;
                Storage.prototype.setItem = function (key, value) {
                    if (key.startsWith(prefix)) throw new DOMException('Full', 'QuotaExceededError');
                    return set.call(this, key, value);
                };
                window.freeSpace = () => { Storage.prototype.setItem = set; };
            }, prefix);
            await page.locator('.arov-hotspot').first().click();
            await makeRightCall(page);
            await page.locator('#fd-build .fd-word').filter({ hasText: 'exceeds' }).click();
            const retry = page.getByRole('button', { name: lang === 'el' ? /δεν αποθηκεύτηκαν/ : /not saved/ });
            await expect(retry).toBeInViewport({ ratio: 0.95, timeout: 2000 });
            await page.evaluate(() => window.freeSpace());
            await retry.click();
            await expect(retry).toHaveCount(0);
            expect(await page.evaluate(() => {
                const read = prefix => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith(prefix))));
                return [read('mvet:tapped:').length, Object.keys(read('marsvet:findings:').findings).length];
            })).toEqual([1, 1]);
            await page.reload();
            await waitActive(page);
            expect(await page.evaluate(() => window.ARHotspots.getObservationState().markedTotal)).toBe(1);
        });
    }

    test('Greek, 390 px: the bottom bar is one row and all three words of a finding are in view (R10)', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(TRAINING('el'));
        await waitActive(page);
        const bar = await page.locator('.bottom-controls .control-btn:visible')
            .evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { top: Math.round(r.top), h: r.height }; }));
        // More, Decide, and the camera where the station can use it.
        expect(bar.length).toBeGreaterThanOrEqual(2);
        expect(bar.length).toBeLessThanOrEqual(3);
        expect(new Set(bar.map((b) => b.top)).size, 'one row').toBe(1);
        for (const b of bar) expect(b.h, '44 px to a finger').toBeGreaterThanOrEqual(44);

        await page.locator('.arov-hotspot').first().click();
        await expect(page.locator('#fd-opts .fd-opt').first()).toBeVisible();
        await makeRightCall(page);
        const words = page.locator('#fd-build .fd-word');
        await expect(words).toHaveCount(3);
        const outside = await page.evaluate(() => {
            const m = window.__panelBox();
            return [...document.querySelectorAll('#fd-build .fd-word')]
                .filter((b) => { const r = b.getBoundingClientRect(); return r.top < m.top - 1 || r.bottom > m.bottom + 1; })
                .map((b) => b.textContent);
        });
        expect(outside, 'every word inside the panel').toEqual([]);
    });
});

// The: in Safari on an iPhone (393 x 696 of page
// with the browser's bars, the demo's bar on top) the panel scrolled the two
// calls into view and the question went up under the guide's slot. A touch
// screen, as there: its 44 px targets take more of the panel.
test.describe('findings panel on an iPhone in Safari', () => {
    // A demo tab: firebase-config.js puts the demo's own backend (js/demo-mode.js) in place, not the fake.
    test.use({ viewport: { width: 393, height: 696 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the device is set here');
    });

    for (const lang of ['en', 'el']) {
        test(`393 x 696, the demo, ${lang}: the open card's question and both calls are in the panel`, async ({ page }) => {
            await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
            await page.goto(`/scene-viewer.html?scenario=tourism-x1&location=0&role=narrator&lang=${lang}`);
            await waitActive(page);
            // As on the phone: the guide's line has arrived in its slot first.
            await page.waitForFunction(() => !!document.querySelector('#cam-guide-dock .gd-bubble'), null, { timeout: 15000 });
            await page.locator('.arov-hotspot').filter({ has: page.locator('.dot', { hasText: /^2$/ }) }).first().click();
            await expect(page.locator('#fd-opts .fd-opt')).toHaveCount(2);
            const seen = await page.evaluate(() => {
                const m = window.__panelBox();
                const inside = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= m.top - 1 && r.bottom <= m.bottom + 1; };
                return {
                    question: (document.getElementById('fd-q').textContent || '').trim().length > 0 && inside(document.getElementById('fd-q')),
                    calls: [...document.querySelectorAll('#fd-opts .fd-opt')].map(inside),
                };
            });
            expect(seen.question, 'the question').toBe(true);
            expect(seen.calls, 'both calls').toEqual([true, true]);
        });
    }

    test('393 x 696, the demo: a quiet entry (the guide folded, no strip, no caption, no notice) and the card fits the panel as it is', async ({ page }) => {
        await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
        await page.goto('/scene-viewer.html?scenario=tourism-x1&location=0&role=narrator&lang=en');
        await waitActive(page);
        await page.waitForFunction(() => !!document.querySelector('#cam-guide-dock .gd-bubble'), null, { timeout: 15000 });
        await expect(page.locator('#cam-guide-dock .gd-bubble'), 'the line arrives folded').not.toHaveClass(/gd-open/);
        await expect(page.locator('#observation-tracker')).toHaveCount(0);
        await expect(page.locator('.fd-band-h')).toHaveCount(0);
        await expect(page.locator('.arov-guide'), 'no caption over the scene').toBeHidden();
        await expect(page.locator('#sv-share-chip.show')).toHaveCount(0);
        await expect(page.locator('#obs-count')).toHaveText('Findings 0/3');
        await expect(page.locator('#location-badge')).toHaveText('Station 1/2');

        await page.locator('.arov-hotspot').filter({ has: page.locator('.dot', { hasText: /^2$/ }) }).first().click();
        await expect(page.locator('#fd-opts .fd-opt')).toHaveCount(2);
        const fit = await page.evaluate(() => {
            const band = document.getElementById('inspection-findings');
            const dock = document.getElementById('cam-guide-dock').getBoundingClientRect();
            return { h: window.__panelBox().bottom - dock.bottom, scrolled: band.scrollTop,
                tight: band.classList.contains('fd-tight') };
        });
        // 120 px under the strip and the panel's header row, before.
        expect(fit.h, 'the room for the card').toBeGreaterThan(180);
        expect(fit.tight, 'the card fits as it is').toBe(false);
        expect(fit.scrolled, 'and needs no scroll').toBe(0);
    });

    test('393 x 696: More opens Station Info and Characters over the bar; a row opens its panel; Escape or a tap elsewhere closes it', async ({ page }) => {
        await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
        await page.goto('/scene-viewer.html?scenario=tourism-x1&location=0&role=narrator&lang=en');
        await waitActive(page);
        const more = page.locator('#more-btn');
        const menu = page.locator('#more-menu');
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        await more.click();
        await expect(more).toHaveAttribute('aria-expanded', 'true');
        const rows = menu.locator(':scope > button');
        await expect(rows).toHaveText(['Station Info', 'Characters']);
        await expect(rows.first()).toBeFocused();
        const at = await page.evaluate(() => {
            const m = document.getElementById('more-menu').getBoundingClientRect();
            const b = document.querySelector('.bottom-controls').getBoundingClientRect();
            return { bottom: m.bottom, barTop: b.top, left: m.left, right: m.right,
                rows: [...document.querySelectorAll('#more-menu button')].map((r) => r.getBoundingClientRect().height) };
        });
        expect(at.bottom, 'over the bar').toBeLessThanOrEqual(at.barTop);
        expect(at.left).toBeGreaterThanOrEqual(0);
        expect(at.right).toBeLessThanOrEqual(393);
        for (const h of at.rows) expect(h, '44 px to a finger').toBeGreaterThanOrEqual(44);

        await rows.nth(1).click();
        await expect(menu).toBeHidden();
        await expect(page.locator('#agents-panel')).toHaveClass(/active/);
        await page.keyboard.press('Escape');
        await expect(page.locator('#agents-panel')).not.toHaveClass(/active/);
        await expect(more, 'focus back on More').toBeFocused();

        await more.click();
        await rows.first().click();
        await expect(page.locator('#ar-info-panel')).toHaveClass(/active/);
        await page.locator('#ar-info-panel .dialogue-close').click();
        await expect(page.locator('#ar-info-panel')).not.toHaveClass(/active/);

        await more.click();
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        await more.click();
        await page.locator('#location-title').click();
        await expect(menu, 'a tap elsewhere').toBeHidden();
    });
    test('393 x 696: one page at a time under the header, as Decide is: Station Info, Characters and a character\'s line cover the scene, the findings and the bar, and ← Back or × brings them back as they were', async ({ page }) => {
        await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
        await page.goto('/scene-viewer.html?scenario=tourism-01&location=0&role=narrator&lang=en');
        await waitActive(page);
        const box = (sel) => page.evaluate((s) => {
            const el = document.querySelector(s);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, h: r.height };
        }, sel);
        const findings = page.locator('#inspection-findings');
        const vh = page.viewportSize().height;
        const onPage = async (sel) => {
            const head = await box('.ar-header');
            const b = await box(sel);
            expect(Math.abs(b.top - head.bottom), sel + ' starts at the header\'s edge').toBeLessThanOrEqual(1);
            expect(b.bottom, sel + ' reaches the foot of the screen').toBeGreaterThanOrEqual(vh - 1);
            // What it covers is under it, and takes no taps or focus.
            const under = await page.evaluate((s) => {
                const at = (q) => {
                    const r = document.querySelector(q).getBoundingClientRect();
                    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    return !!(el && el.closest(s));
                };
                return { scene: at('#scene-image-wrapper'), bar: at('.bottom-controls'),
                    inert: ['#scene-container', '#inspection-findings', '.bottom-controls']
                        .every((q) => document.querySelector(q).hasAttribute('inert')),
                    header: document.querySelector('.ar-header').hasAttribute('inert') };
            }, sel);
            expect(under, sel + ' covers the scene and the bar').toEqual({ scene: true, bar: true, inert: true, header: false });
        };
        const backAsItWas = async () => {
            await expect(findings).not.toHaveClass(/has-layer/);
            await expect(page.locator('.fd-main')).toBeVisible();
            expect(await page.evaluate(() => document.querySelectorAll('[inert]').length), 'nothing left covered').toBe(0);
        };
        const more = page.locator('#more-btn');
        const rows = page.locator('#more-menu button');

        await more.click();
        await rows.nth(0).click();
        await expect(page.locator('#ar-info-panel')).toHaveClass(/active/);
        await expect(findings, 'the nudge waits').toHaveClass(/has-layer/);
        await onPage('#ar-info-panel');
        // ← Back is one step: back to the scene, not out of the station.
        await page.locator('#back-btn').click();
        await expect(page.locator('#ar-info-panel')).not.toHaveClass(/active/);
        await expect(page).toHaveURL(/\/scene-viewer\.html/);
        await backAsItWas();

        // Characters: the station's own characters, each a name and a job
        // with no bio.
        await more.click();
        await rows.nth(1).click();
        await expect(page.locator('#agents-panel')).toHaveClass(/active/);
        await onPage('#agents-panel');
        const cards = page.locator('#agents-list > *');
        const expected = await page.evaluate(() => {
            const all = [];
            for (const k in window.SCENARIOS_DATA) for (const s of (window.SCENARIOS_DATA[k].scenarios || [])) if (s.id === 'tourism-01') all.push(s);
            const s = all[0];
            const here = s.locations[0].id;
            return s.characters.filter((c) => !(Array.isArray(c.stations) && c.stations.length && c.stations.indexOf(here) === -1)).length;
        });
        await expect(cards).toHaveCount(expected);
        expect(await page.locator('#agents-list p').count(), 'no bio on a card').toBe(0);

        // A character says one line, on a page in the same place.
        await cards.first().click();
        await expect(page.locator('#dialogue-container')).toHaveClass(/active/);
        await expect(page.locator('#agents-panel')).not.toHaveClass(/active/);
        await onPage('#dialogue-container');
        await expect(page.locator('#dialogue-container'), 'focus goes to the line').toBeFocused();
        await expect.poll(async () => (await page.locator('#dialogue-text').innerText()).trim().split(/\s+/).length,
            { message: 'the whole line, typed out', timeout: 8000 }).toBeGreaterThan(5);
        // Once the typing is over: the line in full.
        await page.waitForFunction(() => window.dialogueSystem && !window.dialogueSystem.isTyping, null, { timeout: 15000 });
        const said = (await page.locator('#dialogue-text').innerText()).trim();
        expect(said.split(/\s+/).length, said).toBeLessThanOrEqual(15);

        // Closing it brings the scene and the findings back.
        await page.locator('#dialogue-container .dialogue-close').click();
        await expect(page.locator('#dialogue-container')).not.toHaveClass(/active/);
        await backAsItWas();
    });
});

// The owner's iPhone in the demo (393 x 696 of page): at the Guest Arrival
// station the fill-the-gap card's top sat under the guide's slot, and with
// Sofia Alexiou's tip opened the tip stood over the card. Every clue of the
// station, in both languages: the question, a wrong call, the fill-the-gap
// step, the guide's line opened and folded over it, a wrong word and the
// right one, and at the end the report button.
test.describe('the guide\'s line and the fill-the-gap card on an iPhone in Safari', () => {
    // A demo tab: firebase-config.js puts the demo's own backend (js/demo-mode.js) in place, not the fake.
    test.use({ viewport: { width: 393, height: 696 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the device is set here');
    });

    /** Pieces of the panel cut at its top edge, and the card under the guide's slot. */
    const faults = (page) => page.evaluate(() => {
        const band = document.getElementById('inspection-findings');
        const box = window.__panelBox();
        const shown = (el) => !!(el && el.offsetParent);
        const out = [];
        for (const p of band.querySelectorAll(':scope > :not(.fd-main):not(.fd-report):not(.fd-spare), .fd-body > *, .fd-report-notes, .fd-report')) {
            if (!shown(p) || getComputedStyle(p).position === 'absolute') continue;
            const r = p.getBoundingClientRect();
            if (r.height > 1 && r.top < box.top - 0.5 && r.bottom > box.top + 0.5) out.push('cut at the top: ' + (p.id || p.className.split(' ')[0]));
        }
        const dock = document.getElementById('cam-guide-dock');
        const card = document.getElementById('fd-card');
        if (shown(dock) && shown(card) && card.getBoundingClientRect().top < dock.getBoundingClientRect().bottom - 0.5) out.push('the card under the guide\'s slot');
        return out;
    });
    /** Whether an element lies whole in sight of the panel. */
    const inSight = (page, sel) => page.evaluate((s) => {
        const box = window.__panelBox();
        return [...document.querySelectorAll(s)].filter((e) => e.offsetParent).every((e) => {
            const r = e.getBoundingClientRect();
            return r.height > 0 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
        });
    }, sel);
    /** The clue's right call and its words, from the scene's own data. */
    const clueData = (page) => page.evaluate(() => {
        const q = (document.getElementById('fd-q') || {}).textContent || '';
        for (const sid in window.AR_SCENES) for (const lk in window.AR_SCENES[sid]) {
            const vis = window.AR_SCENES[sid][lk].visuals || {};
            for (const id in vis) {
                const j = vis[id].judge;
                if (!j || !j.q || (q !== j.q.en && q !== j.q.el)) continue;
                const word = (w) => (typeof w === 'string' ? w : w.en);
                const opts = (vis[id].note && vis[id].note.options) || [];
                return {
                    ok: j.opts.filter((o) => o.ok).map((o) => [o.label.en, o.label.el]).flat(),
                    wrong: j.opts.filter((o) => !o.ok).map((o) => [o.label.en, o.label.el]).flat(),
                    right: opts.filter((o) => o.ok).map((o) => word(o.word)),
                    miss: opts.filter((o) => !o.ok).map((o) => word(o.word)),
                };
            }
        }
        return null;
    });
    const press = async (page, sel, labels) => {
        const all = page.locator(sel);
        const n = await all.count();
        for (let i = 0; i < n; i++) {
            if (labels.includes((await all.nth(i).textContent()).trim())) { await all.nth(i).click(); return true; }
        }
        return false;
    };

    for (const lang of ['en', 'el']) {
        test(`393 x 696, the demo, ${lang}: every step in sight, nothing cut at the top, nothing under the guide's slot`, async ({ page }) => {
            test.setTimeout(90_000);
            await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
            await page.goto(`/scene-viewer.html?scenario=tourism-01&location=0&role=narrator&lang=${lang}&condition=AR_SYMMETRIC`);
            await waitActive(page);
            await page.waitForFunction(() => !!document.querySelector('#cam-guide-dock .gd-bubble'), null, { timeout: 15000 });
            const chip = page.locator('#cam-guide-dock .gd-bubble');
            const rings = [...new Set(await page.locator('.arov-hotspot .dot').allTextContents())].sort();
            expect(rings.length).toBeGreaterThanOrEqual(3);
            for (const ring of rings) {
                const at = `ring ${ring}`;
                await page.locator('.arov-hotspot').filter({ has: page.locator('.dot', { hasText: new RegExp('^' + ring + '$') }) }).first().click();
                await expect(page.locator('#fd-opts .fd-opt')).toHaveCount(2);
                expect(await faults(page), at + ', the question').toEqual([]);
                expect(await inSight(page, '#fd-q, #fd-opts'), at + ', the question and its calls').toBe(true);
                const d = await clueData(page);
                expect(d, at).not.toBeNull();
                expect(await press(page, '#fd-opts .fd-opt', d.wrong)).toBe(true);
                expect(await faults(page), at + ', a wrong call').toEqual([]);
                expect(await press(page, '#fd-opts .fd-opt', d.ok)).toBe(true);
                await expect(page.locator('#fd-build .fd-word')).toHaveCount(3);
                // The fill-the-gap step fits under the folded chip, whole.
                expect(await faults(page), at + ', fill the gap').toEqual([]);
                expect(await inSight(page, '#cam-guide-dock, #fd-card'), at + ', the chip and the whole card').toBe(true);
                // The guide's line opened: in sight whole, the card under it, nothing under the line.
                await chip.click();
                await expect(chip).toHaveClass(/gd-open/);
                expect(await inSight(page, '#cam-guide-dock'), at + ', the open line').toBe(true);
                expect(await faults(page), at + ', the line open').toEqual([]);
                // Folded again, the step is back as it was.
                await chip.click();
                await expect(chip).not.toHaveClass(/gd-open/);
                expect(await faults(page), at + ', the line folded').toEqual([]);
                expect(await inSight(page, '#fd-build .fd-word'), at + ', the three words').toBe(true);
                // A wrong word: its hint and the words in sight.
                expect(await press(page, '#fd-build .fd-word', d.miss)).toBe(true);
                await expect(page.locator('#fd-bhint')).toBeVisible();
                expect(await faults(page), at + ', a wrong word').toEqual([]);
                expect(await inSight(page, '#fd-build .fd-sentence, #fd-build .fd-word, #fd-bhint'), at + ', the sentence, the words and the hint').toBe(true);
                // The right word: the finding is logged.
                expect(await press(page, '#fd-build .fd-word', d.right)).toBe(true);
                await expect(page.locator('#fd-build .fd-built-done')).toBeVisible();
                expect(await faults(page), at + ', logged').toEqual([]);
            }
            // Every clue logged: the report button in sight, nothing cut over it.
            await expect(page.locator('#fd-report')).toHaveClass(/ready/);
            expect(await faults(page), 'the report button').toEqual([]);
            expect(await inSight(page, '#fd-report-btn'), 'the report button').toBe(true);
        });
    }
});

test.describe('the scene on a phone held sideways', () => {
    // The backend is the in-page fake, with nobody signed in, as on a student's device.
    test.use({ fakeFirebase: { user: null } });
    test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the device is set here');
    });

    test('844 x 390: the scene and the findings panel side by side, the scene as tall as its row', async ({ page }) => {
        await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&lang=en&role=navigator');
        await waitActive(page);
        const box = (sel) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
        const scene = await box('#scene-container');
        const pic = await box('#scene-image-wrapper');
        const panel = await box('#inspection-findings');
        expect(panel.x, 'the panel beside the scene').toBeGreaterThanOrEqual(scene.x + scene.w - 1);
        expect(Math.abs(panel.y - scene.y), 'on the same row').toBeLessThan(2);
        // Stacked under the strip, the scene was 24 px tall.
        expect(pic.h, 'the scene as tall as its row').toBeGreaterThan(scene.h - 2);
        expect(Math.abs(pic.w / pic.h - 1.5), 'still 3:2').toBeLessThan(0.02);
        expect(pic.x + pic.w).toBeLessThanOrEqual(scene.x + scene.w + 1);
    });
});

test.describe('the scene on a desktop', () => {
    // The backend is the in-page fake, with nobody signed in, as on a student's device.
    test.use({ fakeFirebase: { user: null } });
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the viewport is set here');
    });

    test('1280 x 800: the scene and the findings panel side by side, the scene filling its column (R15)', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&lang=en&role=navigator');
        await waitActive(page);
        const box = (sel) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
        const scene = await box('#scene-container');
        const pic = await box('#scene-image-wrapper');
        const panel = await box('#inspection-findings');
        // Stacked, the picture was about 425 x 285 with an empty panel under it.
        expect(panel.x, 'the panel beside the scene').toBeGreaterThanOrEqual(scene.x + scene.w - 1);
        expect(Math.abs(panel.y - scene.y), 'on the same row').toBeLessThan(2);
        expect(scene.w / 1280, 'about 60 % of the width').toBeGreaterThan(0.55);
        expect(pic.w, 'the picture as wide as its column').toBeGreaterThan(scene.w - 2);
        expect(Math.abs(pic.w / pic.h - 1.5), 'still 3:2').toBeLessThan(0.02);
        expect(pic.y + pic.h).toBeLessThanOrEqual(scene.y + scene.h + 1);
    });
});
