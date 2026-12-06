// Screenshots of every demo screen, teacher and student, at desktop and phone width.
//
//   node review/capture.mjs <out-dir> [base-url]
//
// <out-dir> is review/before or review/after. base-url defaults to the local
// server (http://127.0.0.1:5070, the worktree's ar-app with the Firebase
// apiKeys neutered). Uses the installed Chrome (PW_CHROMIUM_PATH overrides).
// Writes <out-dir>/<desktop|phone>/NN-name.jpg, the scenario dropdown's
// options as text, the station page's height, and every request that left
// the page's own origin (the demo must save nothing to a real backend).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const require = createRequire(new URL('../tests/package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const OUT = resolve(process.argv[2] || 'review/after');
const BASE = (process.argv[3] || 'http://127.0.0.1:5070').replace(/\/$/, '');
const CHROME = process.env.PW_CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VIEWPORTS = {
    desktop: { viewport: { width: 1280, height: 800 } },
    phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const pause = (page, ms = 900) => page.waitForTimeout(ms);

const browser = await chromium.launch({ executablePath: CHROME });
const notes = [];

for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
    const dir = join(OUT, vpName);
    mkdirSync(dir, { recursive: true });
    let n = 0;
    const external = new Set();
    const errors = [];

    async function newPage() {
        const ctx = await browser.newContext({ ...vp, deviceScaleFactor: 1 });
        ctx.on('request', (r) => { if (!r.url().startsWith(BASE)) external.add(`${r.method()} ${r.url().split('?')[0]}`); });
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(`[pageerror] ${page.url()} ${e.message}`));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${page.url()} ${m.text()}`); });
        return { ctx, page };
    }
    async function shot(page, name) {
        n += 1;
        const file = join(dir, `${String(n).padStart(2, '0')}-${name}.jpg`);
        await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 72 });
        return file;
    }
    // The student app's first-time tour covers the page with a scrim; the
    // first time it shows, it is captured, then skipped.
    let tourShot = false;
    async function dismissTour(page) {
        const skip = page.locator('.ms-tour-skip-all');
        if (await skip.isVisible().catch(() => false)) {
            if (!tourShot) { tourShot = true; await shot(page, 'student-tour'); }
            await skip.click().catch(() => {});
            await pause(page, 600);
        }
    }
    async function clickText(page, scope, text) {
        const el = page.locator(scope).getByText(text, { exact: true }).first();
        // A control hidden in the ordinary view (research mode only, such as
        // Analytics > Data Collection) is not there for the visitor: skipped.
        if (!(await el.count()) || !(await el.isVisible().catch(() => false))) return false;
        await el.click();
        await pause(page);
        return true;
    }

    // ---------------- Teacher ----------------
    if (!only || only.includes('teacher')) {
        const { ctx, page } = await newPage();
        await page.goto(`${BASE}/demo.html`);
        await pause(page);
        await shot(page, 'demo-start');
        await page.click('a.teacher');
        await page.waitForURL(/hub\.html/, { timeout: 20000 });
        await pause(page, 2500);
        await shot(page, 'hub-my-classes');

        const classCount = await page.locator('.mc-class-btn').count();
        for (let c = 0; c < classCount; c++) {
            await page.locator('.mc-class-btn').nth(c).click();
            await pause(page, 1500);
            for (const tab of ['Settings', 'Teams', 'Session', 'Grading']) {
                const t = page.locator('#mc-class-tabs').getByText(tab, { exact: true }).first();
                if (!(await t.count())) continue;
                await t.click();
                await pause(page, 1500);
                await shot(page, `class${c + 1}-${tab.toLowerCase()}`);
                if (tab === 'Session') {
                    const sel = page.locator('#mc-session-scenario-select');
                    if (await sel.count()) {
                        const opts = await sel.evaluate((s) => {
                            const out = [];
                            for (const node of s.children) {
                                if (node.tagName === 'OPTGROUP') {
                                    out.push(`[group] ${node.label}`);
                                    for (const o of node.children) out.push(`    ${o.selected ? '* ' : ''}${o.textContent}`);
                                } else out.push(`${node.selected ? '* ' : ''}${node.textContent}`);
                            }
                            return out.join('\n');
                        });
                        writeFileSync(join(dir, `class${c + 1}-scenario-options.txt`), opts + '\n');
                    }
                }
            }
        }

        // + New class dialog
        if (await page.locator('#mc-v2-new-class-btn').count()) {
            await page.click('#mc-v2-new-class-btn');
            await pause(page, 1000);
            await shot(page, 'new-class-dialog');
            await page.keyboard.press('Escape');
            await pause(page, 500);
            const cancel = page.getByRole('button', { name: /cancel/i }).first();
            if (await cancel.isVisible().catch(() => false)) { await cancel.click(); await pause(page, 500); }
        }

        // Top-level tabs and their sub-tabs
        const topTabs = [
            ['students', []],
            ['content-library', ['Subjects', 'Scenarios', 'Scene Builder', 'Print Materials']],
            ['analytics-hub', ['LA Dashboard', 'Leaderboard', 'Data Collection']],
            ['help', []],
        ];
        for (const [id, subs] of topTabs) {
            await page.locator(`.tab-btn[onclick*="'${id}'"]`).first().click();
            await pause(page, 2000);
            if (!subs.length) { await shot(page, `hub-${id}`); continue; }
            for (const s of subs) {
                const ok = await clickText(page, `#${id}`, s);
                await pause(page, 1500);
                if (ok) await shot(page, `hub-${id}-${s.toLowerCase().replace(/\s+/g, '-')}`);
            }
        }

        // Live dashboard of the class with a running session (in the hub's own
        // tab since 2 Dec 2026; a new tab before that)
        await page.locator(`.tab-btn[onclick*="'my-classes'"]`).first().click();
        await pause(page, 1000);
        for (let c = 0; c < classCount; c++) {
            await page.locator('.mc-class-btn').nth(c).click();
            await pause(page, 1200);
            await page.locator('#mc-class-tabs').getByText('Session', { exact: true }).first().click();
            await pause(page, 1500);
            const live = page.locator('#mc-open-live-dashboard-btn');
            if (await live.isVisible().catch(() => false)) {
                const opened = ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null);
                await live.click();
                const popup = await opened;
                const dash = popup || page;
                if (!popup) await dash.waitForURL(/teacher-dashboard\/index\.html/, { timeout: 20000 });
                await dash.waitForLoadState('load');
                await pause(dash, 4000);
                await shot(dash, 'live-dashboard');
                if (popup) await popup.close();
                break;
            }
        }
        await ctx.close();
    }

    // ---------------- Student ----------------
    if (!only || only.includes('student')) {
        const { ctx, page } = await newPage();
        await page.goto(`${BASE}/demo.html`);
        await page.click('a.student');
        await page.waitForURL(/index\.html/, { timeout: 20000 });
        await pause(page, 2000);
        if (await page.locator('#consent-screen.active').count()) {
            await shot(page, 'student-consent');
            await page.check('#consent-data-collection');
            await page.check('#consent-anonymized-publication');
            await page.click('#consent-accept-btn');
            await pause(page, 1500);
        }
        await dismissTour(page);
        await shot(page, 'student-team-setup');
        const subj = page.locator('#specialization-select');
        if (await subj.isVisible().catch(() => false)) await subj.selectOption('hvac-refrigeration').catch(() => {});
        const role = page.locator('#role-select');
        if (await role.isVisible().catch(() => false)) await role.selectOption('narrator').catch(() => {});
        await pause(page, 2500);
        await dismissTour(page);
        const size4 = page.locator('input[name="team-size"][value="4"]');
        if (await size4.isVisible().catch(() => false)) {
            await shot(page, 'student-team-size');
            await size4.check();
            await page.click('#confirm-team-size-btn');
            await pause(page, 2500);
        }
        await dismissTour(page);
        if (await role.isVisible().catch(() => false)) await role.selectOption('narrator').catch(() => {});
        await pause(page, 800);
        await shot(page, 'student-ready');
        const start = page.locator('#start-btn');
        if (await start.isEnabled().catch(() => false)) { await start.click(); await pause(page, 3000); }
        await dismissTour(page);
        await shot(page, 'student-after-start');
        const training = page.locator('#waiting-room-training');
        if (await training.isVisible().catch(() => false)) { await training.click(); await pause(page, 3000); }

        async function openStation(index, name) {
            const cards = page.locator('#scenario-list .scenario-card');
            if (!(await cards.count())) return;
            await dismissTour(page);
            await cards.nth(index).click();
            await pause(page, 3000);
            await dismissTour(page);
            const h = await page.evaluate(() => document.documentElement.scrollHeight);
            notes.push(`${vpName} ${name}: page height ${h}px`);
            await shot(page, name);
        }
        await openStation(0, 'station-week0-narrator');
        // AR view and writing task of the same station
        for (const [label, name] of [['AR View', 'ar-view'], ['Writing Task', 'writing-task']]) {
            const b = page.getByRole('button', { name: new RegExp(label, 'i') }).first();
            if (await b.isVisible().catch(() => false)) {
                await b.click();
                await pause(page, 3000);
                await dismissTour(page);
                await shot(page, `station-week0-${name}`);
                await page.goBack().catch(() => {});
                await pause(page, 2000);
            }
        }
        // Back to the scenario list, then Week 1 of the class's sector. A
        // reload of index.html reopens the station in progress; its header's
        // "Scenarios" button leads to the list.
        await page.goto(`${BASE}/index.html`);
        await pause(page, 3000);
        await dismissTour(page);
        const back = page.locator('.screen.active').getByRole('button', { name: /Scenarios/ }).first();
        if (await back.isVisible().catch(() => false)) { await back.click(); await pause(page, 2500); }
        await dismissTour(page);
        await shot(page, 'student-scenario-list');
        await openStation(1, 'station-week1-narrator');
        await page.goto(`${BASE}/student-progress.html`);
        await pause(page, 3000);
        await dismissTour(page);
        await shot(page, 'student-progress');
        await ctx.close();
    }

    // ---------------- Camera AR demo (decision 31) ----------------
    // The page as a first visitor meets it, then with both folds open, a
    // station's own view (where a card's QR code leads), the full-screen card,
    // the station the page leads with opened here (no camera here, so the
    // screen view) and the page its "← Back" returns to (notes.txt says which).
    if (!only || only.includes('camera')) {
        const { ctx, page } = await newPage();
        await page.goto(`${BASE}/demo.html`);
        const entry = page.locator('a[href="camera-demo.html"]').first();
        if (await entry.count()) await entry.click();
        else await page.goto(`${BASE}/camera-demo.html`);
        await page.waitForURL(/camera-demo\.html/);
        await pause(page, 2000);
        await shot(page, 'camera-demo');
        await page.evaluate(() => document.querySelectorAll('details.fold').forEach((d) => { d.open = true; }));
        await pause(page, 600);
        await shot(page, 'camera-demo-folds-open');
        await page.evaluate(() => document.querySelectorAll('details.fold').forEach((d) => { d.open = false; }));
        const key = 'hvac-refrigeration-01_walk_in_cooler';
        await page.goto(`${BASE}/camera-demo.html?station=${key}`);
        await pause(page, 1500);
        await shot(page, 'camera-demo-station');
        await page.goto(`${BASE}/camera-demo.html?card=${key}`);
        await pause(page, 1500);
        await shot(page, 'camera-demo-card');
        await page.goto(`${BASE}/camera-demo.html`);
        const open = page.locator('#cd-open-here');
        if (await open.count()) {
            await open.click();
            await page.waitForURL(/scene-viewer\.html/);
            await pause(page, 4000);
            await shot(page, 'camera-demo-scene');
            await page.locator('#back-btn').click();
            await page.waitForURL((u) => !/scene-viewer\.html/.test(u.pathname));
            await pause(page, 1500);
            const u = new URL(page.url());
            notes.push(`${vpName}: camera demo, "Back" from a station opened there: ${u.pathname}${u.hash}`);
            await shot(page, 'camera-demo-after-back');
        }
        await ctx.close();
    }

    writeFileSync(join(dir, 'network-and-errors.txt'),
        'Requests that left the page origin:\n' + [...external].sort().join('\n')
        + '\n\nPage errors and console errors:\n' + errors.join('\n') + '\n');
}
writeFileSync(join(OUT, 'notes.txt'), notes.join('\n') + '\n');
await browser.close();
console.log('done:', OUT);
