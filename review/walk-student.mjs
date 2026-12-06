// Walk the open demo as one student role, from demo.html to "Scenario Complete"
// (or a dead end), taking on each screen the action a visitor would. Logs every
// step; keeps three screenshots (Team Setup, the first writing task as it
// opens, the end).
//
//   node review/walk-student.mjs <out-dir> [base-url]
//   ROLE=navigator|narrator|recorder|critic  VP=desktop|phone  (env)
//
// base-url defaults to the local server (http://127.0.0.1:5070, the
// worktree's ar-app). Uses the installed Chrome (PW_CHROMIUM_PATH overrides).
// Writes <out-dir>/<role>-<vp>/log.txt and three .jpg files.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const require = createRequire(new URL('../tests/package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const ROLE = process.env.ROLE || 'navigator';
const VP = process.env.VP || 'desktop';
const OUT = join(resolve(process.argv[2] || 'review/after/student-path'), `${ROLE}-${VP}`);
const BASE = (process.argv[3] || 'http://127.0.0.1:5070').replace(/\/$/, '');
const CHROME = process.env.PW_CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const MAX = Number(process.env.MAX || 60);
mkdirSync(OUT, { recursive: true });

const viewport = VP === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 };
const browser = await chromium.launch({ executablePath: CHROME });
const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const log = [];
const say = (s) => { log.push(s); console.log(s); };
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
const t0 = Date.now();
const secs = () => Math.round((Date.now() - t0) / 1000);
const snap = (name) => page.screenshot({ path: join(OUT, name + '.jpg'), type: 'jpeg', quality: 70 });

const state = () => page.evaluate(() => {
    const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const scr = document.querySelector('.screen.active');
    const dlg = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], .mv-modal, .modal')].filter(vis).pop();
    const q = (sel) => document.querySelector(sel);
    // The team block's count (js/briefing-v3.js): "2 of 4 told".
    const tl = (scr && scr.innerText.match(/(\d) of 4 told/)) || null;
    const top = (sel) => { const e = q(sel); return e && vis(e) ? Math.round(e.getBoundingClientRect().top + window.scrollY) : null; };
    const share = [...document.querySelectorAll('.bv3-share, [id^="share-info-btn-"]')].find(vis);
    return {
        screen: scr ? scr.id : null,
        dialog: dlg ? dlg.innerText.replace(/\s+/g, ' ').slice(0, 400) : null,
        dialogButtons: dlg ? [...dlg.querySelectorAll('button')].filter(vis).map((b) => b.innerText.trim()) : [],
        tour: vis(q('.ms-tour-skip-all')),
        station: scr && scr.id === 'ar-screen' ? (scr.innerText.match(/STATION \d+\/\d+/i) || [''])[0] : '',
        shared: tl ? Number(tl[1]) : null,
        shareBtn: share ? share.innerText.trim() : null,
        nextBtn: (() => { const b = q('#next-location-btn'); return b && vis(b) ? { text: b.innerText.trim(), disabled: b.disabled || b.getAttribute('aria-disabled') === 'true' } : null; })(),
        writingBtn: vis(q('#writing-task-btn')),
        gateNote: (() => { const m = scr && scr.innerText.match(/Finish the current location[^\n]*/); return m ? m[0] : null; })(),
        demoWrite: vis(q('#writing-demo-goto-btn')),
        unlock: vis(q('#writing-unlock-btn')),
        demoWriteTop: top('#writing-demo-goto-btn'),
        teamShared: (() => { const e = q('#writing-demo-shared'); return e && vis(e) ? e.innerText.replace(/\s+/g, ' ').slice(0, 160) : null; })(),
        unlockTop: top('#writing-unlock-btn'),
        viewportH: window.innerHeight,
        submit: (() => { const b = q('#submit-btn'); return b && vis(b) ? { text: b.innerText.trim(), disabled: b.disabled } : null; })(),
        report: (() => { const e = q('#writing-progress-label'); return e && vis(e) ? e.innerText.trim() : null; })(),
        emptyFields: scr ? [...scr.querySelectorAll('input[type="text"], input:not([type]), textarea')].filter((i) => vis(i) && !i.readOnly && !i.disabled && !i.value).length : 0,
        teamLine: (() => { const e = q('#team-members-info'); return e ? e.textContent.trim() : null; })(),
        head: scr ? scr.innerText.replace(/\s+/g, ' ').slice(0, 300) : '',
    };
});

await page.goto(BASE + '/demo.html');
await page.click('a.student');
await page.waitForURL(/index\.html/);
await page.waitForTimeout(3000);
let s = await state();
if (s.tour) { await page.click('.ms-tour-skip-all'); say(`[${secs()}s] tour skipped on ${s.screen}`); }
s = await state();
say(`[${secs()}s] ${s.screen}: team line "${s.teamLine}"`);
await snap('1-team-setup');
await page.selectOption('#role-select', ROLE);
await page.waitForTimeout(500);
await page.click('#start-btn');
await page.waitForTimeout(2500);
s = await state();
if (s.tour) { await page.click('.ms-tour-skip-all'); say(`[${secs()}s] tour skipped on ${s.screen}`); }
await page.locator('#scenario-list .scenario-card').first().click();
await page.waitForTimeout(3000);

let lastKey = '', same = 0, firstWriting = true;
const writingDone = new Set();
const undoSeen = new Set();
const formReached = new Set();
for (let step = 1; step <= MAX; step++) {
    s = await state();
    const key = JSON.stringify([s.screen, s.dialog, s.station, s.shared, s.report, s.submit, s.emptyFields]);
    same = key === lastKey ? same + 1 : 0;
    lastKey = key;
    say(`[${secs()}s] step ${step} ${s.screen} ${s.station} shared=${s.shared} report=${s.report} submit=${JSON.stringify(s.submit)} demoWrite=${s.demoWrite} unlock=${s.unlock} empty=${s.emptyFields}`);
    if (s.gateNote) say(`   gate: ${s.gateNote}`);
    const undoWindow = s.screen === 'writing-screen' && s.submit && /Submitted/.test(s.submit.text);
    if (same >= (undoWindow ? 9 : 4)) { say('   STUCK: nothing changes'); await snap('3-stuck'); break; }
    if (s.tour) { await page.click('.ms-tour-skip-all'); say('   tour skipped'); continue; }
    if (s.dialog) {
        say(`   DIALOG: ${s.dialog}`);
        const pick = s.dialogButtons.find((b) => /^(OK|Continue|Yes|Submit|Confirm|Got it|Send)/i.test(b)) || s.dialogButtons[s.dialogButtons.length - 1];
        if (!pick) { say('   dialog without buttons'); break; }
        say(`   -> ${pick}`);
        await page.locator('[role="dialog"], [role="alertdialog"], .mv-modal, .modal').filter({ visible: true }).last()
            .getByRole('button', { name: pick, exact: true }).click().catch((e) => say('   click failed ' + e.message.slice(0, 80)));
        await page.waitForTimeout(1200);
        continue;
    }
    if (s.screen === 'completion-screen') {
        say(`   COMPLETE: ${s.head}`);
        const end = await page.evaluate(() => {
            const t = (sel) => { const e = document.querySelector(sel); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; };
            return { team: t('#completion-screen .ms-completion-roles'), line: t('#completion-message'), teamwork: (t('#responses-summary') || '').slice(0, 220) };
        });
        say(`   team card: ${end.team}`);
        say(`   closing line: ${end.line}`);
        say(`   teamwork: ${end.teamwork}`);
        await snap('3-complete');
        break;
    }
    if (s.screen === 'ar-screen') {
        if (s.shareBtn && /Mark shared/i.test(s.shareBtn)) { await page.locator('.bv3-share, [id^="share-info-btn-"]').filter({ visible: true }).first().click(); say('   shared my piece'); await page.waitForTimeout(800); continue; }
        if (!writingDone.has(s.station) && s.writingBtn) {
            if (s.shared !== null && s.shared < 4 && same < 3) { say('   waiting for teammates'); await page.waitForTimeout(16000); continue; }
            await page.click('#writing-task-btn'); say('   -> Writing Task'); await page.waitForTimeout(2500); continue;
        }
        if (s.nextBtn && !s.nextBtn.disabled) { await page.click('#next-location-btn'); say('   -> Next'); await page.waitForTimeout(3000); continue; }
        say('   no obvious action on the station'); await page.waitForTimeout(5000); continue;
    }
    if (s.screen === 'writing-screen') {
        if (firstWriting) {
            firstWriting = false;
            await snap('2-writing');
            say(`   on opening: demo button at y=${s.demoWriteTop}, takeover link at y=${s.unlockTop}, screen height ${s.viewportH}`);
        }
        if (s.teamShared && !formReached.has(lastStation())) say(`   what your team shared: ${s.teamShared}`);
        if (undoWindow && !undoSeen.has(lastStation())) {
            undoSeen.add(lastStation());
            // Where "Continue →" lands, as the page left it, against the
            // "Response sent · undo" strip fixed at the bottom for 30 s.
            const pos = await page.evaluate(() => {
                const b = [...document.querySelectorAll('#writing-screen button')].find((x) => /^\s*Continue/.test(x.innerText) && x.getBoundingClientRect().height > 0);
                const strip = document.getElementById('ms-review-undo-strip');
                const r = (el) => (el ? { top: Math.round(el.getBoundingClientRect().top), bottom: Math.round(el.getBoundingClientRect().bottom) } : null);
                return { cont: r(b), strip: r(strip), vh: innerHeight };
            });
            const clear = !!pos.cont && pos.cont.top >= 0 && pos.cont.bottom <= pos.vh && (!pos.strip || pos.cont.bottom <= pos.strip.top);
            say(`   after sending: Continue ${JSON.stringify(pos.cont)}, undo strip ${JSON.stringify(pos.strip)}, screen ${pos.vh}: ${clear ? 'Continue in view, above the strip' : 'Continue NOT clear of the strip'}`);
            if (process.env.STOP_AFTER_SUBMIT) { await snap('2b-after-sending'); break; }
        }
        if (undoWindow) {
            const cont = page.locator('#writing-screen button', { hasText: /^\s*(Continue|Next|Back to Station)/ }).filter({ visible: true }).first();
            if (await cont.isVisible().catch(() => false)) { const t = await cont.innerText(); await cont.click(); say(`   -> ${t.trim()}`); writingDone.add(lastStation()); await page.waitForTimeout(2500); continue; }
            say('   waiting out the undo window'); await page.waitForTimeout(8000); continue;
        }
        // The demo note's button: once per report, then the form is filled
        // as usual. It writes nothing, so it would otherwise repeat.
        if (s.demoWrite && !formReached.has(lastStation())) {
            formReached.add(lastStation());
            await page.click('#writing-demo-goto-btn');
            await page.waitForTimeout(1200);
            const at = await page.evaluate(() => {
                const a = document.activeElement;
                const r = a ? a.getBoundingClientRect() : null;
                return a && /^(INPUT|TEXTAREA)$/.test(a.tagName)
                    ? { field: a.getAttribute('aria-label') || a.placeholder || a.tagName, empty: !a.value, top: Math.round(r.top), inView: r.top >= 0 && r.bottom <= innerHeight }
                    : null;
            });
            say(`   -> Go to the form (demo note): cursor in ${JSON.stringify(at)}`);
            continue;
        }
        if (s.unlock) { await page.click('#writing-unlock-btn'); say('   -> No Recorder? Write the response yourself (link)'); await page.waitForTimeout(1200); continue; }
        if (s.emptyFields > 0) {
            const n = await page.evaluate(() => {
                let k = 0;
                document.querySelectorAll('#writing-screen input[type="text"], #writing-screen input:not([type]), #writing-screen textarea').forEach((i) => {
                    const r = i.getBoundingClientRect();
                    if (!(r.width > 0 && r.height > 0) || i.readOnly || i.disabled || i.value) return;
                    i.value = i.tagName === 'TEXTAREA' ? 'Our team checked every point and agreed on the order of the events.' : 'Demo answer';
                    i.dispatchEvent(new Event('input', { bubbles: true }));
                    i.dispatchEvent(new Event('change', { bubbles: true }));
                    k++;
                });
                return k;
            });
            say(`   filled ${n} fields`); await page.waitForTimeout(800); continue;
        }
        if (s.submit && !s.submit.disabled) { await page.click('#submit-btn'); say(`   -> ${s.submit.text}`); await page.waitForTimeout(3000); continue; }
        say('   writing: no obvious action'); await page.waitForTimeout(5000); continue;
    }
    say(`   unknown screen: ${s.head}`); await snap('3-unknown'); break;
}
function lastStation() { const m = log.slice().reverse().find((l) => /STATION \d+\/\d+/.test(l)); return m ? m.match(/STATION \d+\/\d+/)[0] : '?'; }
say(`errors: ${JSON.stringify(errors.slice(0, 8))}`);
writeFileSync(join(OUT, 'log.txt'), log.join('\n') + '\n');
await browser.close();
