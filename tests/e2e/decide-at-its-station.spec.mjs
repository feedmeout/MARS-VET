/**
 * A decision opens only at its own station.
 *
 * The owner's test of 18 December 2026: at station 1, Decide, an answer,
 * Continue, then Decide again opened station 2's decision, which the team
 * could then answer, and teamDecisions and decision_made recorded it at
 * locationIndex 0, before the team had seen station 2's evidence. The cue of
 * 17 December only named the station. Codex's check of the first fix found
 * the reverse: a team that skipped station 1's decision got it at station 2,
 * logged at locationIndex 1.
 *
 * Played in the browser, against the real page, on the in-page fake backend:
 *   1. HVAC week 1 (one decision at each station): station 1's opens; after
 *      it, Decide opens nothing, again and again, by tap and by keyboard,
 *      says which station has the next decision, and nothing is logged for
 *      it. Next takes the student to station 2, where it opens and is logged
 *      there. After a refresh both stay answered.
 *   2. HVAC week 3 (none at station 1, three at station 2): the very first
 *      Decide at station 1 opens nothing and names station 2.
 *   3. Tourism week 3 (one, then two): after station 1's, the button names
 *      station 2; at station 2 its two open in turn.
 *   4. ← Back from station 1's decision: Decide reopens that one, not
 *      station 2's.
 *   5. A teammate ahead answers station 2's decision: the device still at
 *      station 1 records the team's answer and reads Done, without opening it.
 *   6. The reverse: station 1's decision skipped, at station 2 Decide opens
 *      station 2's own; then the button reads "Go to Station 1", takes the
 *      student there, and station 1's decision opens and is logged at 0.
 *   7. A reload at station 2 after station 1's answer: station 2's opens,
 *      and afterwards Decide reads Done, not "Go to Station 1".
 *
 * Global decision ids and the logged fields are unchanged; only when a
 * decision can be opened changed (seam DECIDE-AT-ITS-STATION).
 *
 * Run via:  cd tests && npx playwright test e2e/decide-at-its-station.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

const viewer = (scenario, location, role = 'recorder') =>
    `/scene-viewer.html?scenario=${scenario}&location=${location}&lang=en&role=${role}`;

const ready = (page) => page.waitForFunction(
    () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
        && Object.keys(window.decisionSystem.decisionPoints).length
        && window.AROverlay && window.AROverlay._state && window.AROverlay._state.active),
    null, { timeout: 15000 });

/**
 * Record each decision this page logs an answer to, with the station index it
 * is logged at: decision_vote (every answer) and decision_made (the team's
 * submission, where a team and an LA session exist), one entry per decision
 * and station.
 */
const spyDecisions = (page) => page.evaluate(() => {
    window.__made = [];
    const la = window.LA;
    if (la && typeof la.logEvent === 'function') {
        const orig = la.logEvent.bind(la);
        la.logEvent = (type, data) => {
            if ((type === 'decision_made' || type === 'decision_vote') && data
                && !window.__made.some((m) => m.id === data.decisionId && m.at === data.locationIndex)) {
                window.__made.push({ id: data.decisionId, at: data.locationIndex });
            }
            return orig(type, data);
        };
    }
});

/** Open the decision Decide offers, pick the first option, confirm, Continue. */
async function answerOne(page) {
    await page.click('#decide-btn');
    await expect(page.locator('#decision-container')).toHaveClass(/active/);
    const id = await page.evaluate(() => window.decisionSystem.currentDecision.id);
    await page.locator('#decision-options .decision-option').first().click();
    await page.locator('.decision-confirm-ok').click();
    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);
    await page.click('#decision-continue-btn');
    await expect(page.locator('#decision-container')).not.toHaveClass(/active/);
    return id;
}

/** Decide is shut at this station: it says where, and no tap or key opens anything. */
async function expectShutHere(page, stationName) {
    const btn = page.locator('#decide-btn');
    await expect(btn).toHaveAttribute('aria-disabled', 'true');
    await expect(btn).toHaveClass(/is-later/);
    await expect(page.locator('#decide-cue')).toContainText('Station 2');
    await expect(page.locator('#decide-cue')).toContainText('The next decision opens at that station.');
    if (stationName) await expect(page.locator('#decide-cue')).toContainText(stationName);
    // A tap, repeated, and the keyboard: pointer-events alone would not stop the key.
    for (let i = 0; i < 3; i++) await btn.dispatchEvent('click');
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press(' ');
    await expect(page.locator('#decision-container')).not.toHaveClass(/active/);
    expect(await page.evaluate(() => window.decisionSystem.currentDecision)).toBeFalsy();
}

test('1. HVAC week 1: station 2\'s decision opens nothing at station 1, opens at station 2, and a refresh keeps both answered', async ({ page }) => {
    await page.goto(viewer('hvac-refrigeration-01', 0));
    await ready(page);
    await spyDecisions(page);
    const first = await answerOne(page);
    expect(await page.evaluate(() => window.__made)).toEqual([{ id: first, at: 0 }]);
    await expectShutHere(page);
    expect(await page.evaluate(() => window.__made.length), 'nothing logged for station 2 at station 1').toBe(1);

    // Next: the same page, at station 2.
    await page.evaluate(() => window.nextLocation());
    await expect(page.locator('#decide-cue')).toHaveText('');
    await expect(page.locator('#decide-btn')).not.toHaveAttribute('aria-disabled', 'true');
    const second = await answerOne(page);
    expect(second).not.toBe(first);
    expect(await page.evaluate(() => window.__made)).toEqual([{ id: first, at: 0 }, { id: second, at: 1 }]);
    await expect(page.locator('#lbl-decide')).toHaveText('Done');

    // A refresh keeps both answered on this device.
    await page.goto(viewer('hvac-refrigeration-01', 0));
    await ready(page);
    await expect(page.locator('#lbl-decide')).toHaveText('Done');
    await expect(page.locator('#decide-cue')).toHaveText('');
});

test('2. HVAC week 3: with no decision at station 1, the first Decide there opens nothing and names station 2', async ({ page }) => {
    await page.goto(viewer('hvac-refrigeration-03', 0));
    await ready(page);
    await expectShutHere(page);
    await page.evaluate(() => window.nextLocation());
    const ids = [await answerOne(page), await answerOne(page), await answerOne(page)];
    expect(new Set(ids).size).toBe(3);
    await expect(page.locator('#lbl-decide')).toHaveText('Done');
});

test('3. Tourism week 3: one decision at station 1, then the button names station 2, where two open in turn', async ({ page }) => {
    await page.goto(viewer('tourism-03', 0));
    await ready(page);
    await answerOne(page);
    await expectShutHere(page);
    await page.evaluate(() => window.nextLocation());
    await answerOne(page);
    await expect(page.locator('#decide-cue')).toHaveText('');
    await answerOne(page);
    await expect(page.locator('#lbl-decide')).toHaveText('Done');
});

test('4. ← Back from station 1\'s decision: Decide reopens that one, not station 2\'s', async ({ page }) => {
    await page.goto(viewer('hvac-refrigeration-01', 0));
    await ready(page);
    await page.click('#decide-btn');
    const id = await page.evaluate(() => window.decisionSystem.currentDecision.id);
    await page.click('#back-btn');
    await expect(page.locator('#decide-btn')).toHaveClass(/is-pending/);
    await expect(page.locator('#decide-cue')).toHaveText('');
    await page.click('#decide-btn');
    await expect(page.locator('#decision-container')).toHaveClass(/active/);
    expect(await page.evaluate(() => window.decisionSystem.currentDecision.id)).toBe(id);
});

test('5. a teammate ahead answers station 2\'s decision: at station 1 the team\'s answer counts and Decide reads Done', async ({ page }) => {
    await page.goto(viewer('hvac-refrigeration-01', 0));
    await ready(page);
    await answerOne(page);
    await expectShutHere(page);
    await page.evaluate(() => {
        const ds = window.decisionSystem;
        const next = ds.getNextUnansweredDecision();
        ds.decisionHistory.push({ decisionId: next.id, selectedOption: next.options[0].id });
        window.dispatchEvent(new CustomEvent('decision-complete'));
    });
    await expect(page.locator('#lbl-decide')).toHaveText('Done');
    await expect(page.locator('#decide-cue')).toHaveText('');
    await expect(page.locator('#decision-container')).not.toHaveClass(/active/);
});

/** The station each of the scenario's decisions belongs to, by id. */
const stationsOf = (page) => page.evaluate(() => {
    const ds = window.decisionSystem;
    const map = {};
    Object.values(ds.decisionPoints).forEach((dp) => { map[dp.id] = dp.locationId || dp.location; });
    return map;
});
const stationIds = (page) => page.evaluate(() => {
    const p = new URLSearchParams(location.search);
    return { location: p.get('location') };
});

test('6. the reverse: station 1\'s decision skipped, station 2 opens its own, then Decide goes back to station 1, where it opens', async ({ page }) => {
    await page.goto(viewer('hvac-refrigeration-01', 0));
    await ready(page);
    const where = await stationsOf(page);
    // Nothing at station 1: straight on to station 2.
    await page.evaluate(() => window.nextLocation());
    await spyDecisions(page);
    await expect(page.locator('#decide-cue')).toHaveText('');
    const atTwo = await answerOne(page);
    const two = Object.values(where).filter((loc, i, a) => a.indexOf(loc) === i)[1];
    expect(where[atTwo], 'station 2 opened its own decision').toBe(two);
    expect(await page.evaluate(() => window.__made)).toEqual([{ id: atTwo, at: 1 }]);

    // The missed one: the button is the way back.
    await expect(page.locator('#lbl-decide')).toHaveText('Go to Station 1');
    await expect(page.locator('#decide-cue')).toContainText('Station 1');
    await expect(page.locator('#decide-cue')).toContainText('Your team still has a decision to make there.');
    await page.click('#decide-btn');
    await expect.poll(async () => (await stationIds(page)).location).toBe('0');
    await expect(page.locator('#decision-container')).not.toHaveClass(/active/);
    await expect(page.locator('#decide-cue')).toHaveText('');
    const atOne = await answerOne(page);
    expect(atOne).not.toBe(atTwo);
    expect(await page.evaluate(() => window.__made)).toEqual([{ id: atTwo, at: 1 }, { id: atOne, at: 0 }]);
    await expect(page.locator('#lbl-decide')).toHaveText('Done');
});

test('7. a reload at station 2 after station 1\'s answer: station 2\'s opens, then Done, never "Go to Station 1"', async ({ page }) => {
    await page.goto(viewer('hvac-refrigeration-01', 0));
    await ready(page);
    const first = await answerOne(page);
    await page.goto(viewer('hvac-refrigeration-01', 1));
    await ready(page);
    await expect(page.locator('#decide-cue')).toHaveText('');
    const second = await answerOne(page);
    expect(second).not.toBe(first);
    await expect(page.locator('#lbl-decide')).toHaveText('Done');
    await expect(page.locator('#decide-cue')).toHaveText('');
});
