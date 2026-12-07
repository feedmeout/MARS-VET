/**
 * Live-surface audit (browser-measured) — GATES the "scenario-blind" class.
 *
 * A whole class of severe student-facing bugs has the same shape: a subsystem
 * is loaded and handed the scenario's data, but reads the wrong path or ignores
 * its argument, so it silently falls back to HARDCODED HVAC-01 content for every
 * other scenario. Two shipped instances:
 *   - the "Decide" button showed the same 6 hardcoded HVAC decisions everywhere;
 *   - the "Talk" button opened an empty/stale popup on 11 of 12 scenarios.
 *
 * The audit boots scene-viewer for every scenario × location and exercises each
 * interactive control, asserting the rendered content is (1) non-empty,
 * (2) traceable to the scenario's OWN authored data, and (3) single-domain
 * (an HVAC scene never shows tourism-only terms, and vice versa). Any failure
 * exits non-zero so the class cannot silently regress.
 *
 * Run: BASE_URL=http://localhost:8787 node audit-live-surfaces.mjs
 */
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = process.env.BASE_URL || 'http://localhost:8787';
const __dirname = dirname(fileURLToPath(import.meta.url));
const APP = join(__dirname, '..', 'ar-app');

// ── Load canonical scenario data (the const is not exported to window) ───────
const SCENARIOS_DATA = new Function(
  'var window = {};\n' + readFileSync(join(APP, 'scenarios-data.js'), 'utf8') + '; return SCENARIOS_DATA;'
)();

// Domain-exclusive signature terms. If a scene's live control text contains a
// term from the OTHER domain, content from the wrong scenario has leaked in.
const DOMAIN_TERMS = {
  hvac: ['evaporator', 'condenser', 'refrigerant', 'compressor', 'defrost', 'coolant'],
  tourism: ['reservation', 'concierge', 'check-in', 'checkout', 'passport', 'itinerary'],
};

const localized = (v) => (v && typeof v === 'object') ? (v.en || Object.values(v)[0] || '') : (v || '');

// Build the per-scenario expectations: domain, authored decision ids, character names.
const SCENES = [];
for (const cat of Object.keys(SCENARIOS_DATA)) {
  const domain = cat.startsWith('hvac') ? 'hvac' : 'tourism';
  for (const sc of SCENARIOS_DATA[cat].scenarios) {
    const decisionIds = (sc.decisionPoints || []).map((d) => d.id).filter(Boolean);
    const charNames = (sc.characters || []).map((c) => localized(c.name)).filter(Boolean);
    (sc.locations || []).forEach((loc, i) => {
      // Per-role secrets authored for the location. They belong ONLY on the
      // role briefing card in the student app; Phase 2 asserts the viewer's
      // Info panel never leaks them (issue role-info-duplication).
      const rei = (loc.content && loc.content.roleExclusiveInfo) || loc.roleExclusiveInfo || {};
      const roleSecrets = {
        navigator: localized(rei.navigator),
        recorder: localized(rei.recorder),
      };
      SCENES.push({ id: sc.id, location: i, domain, decisionIds, charNames, roleSecrets });
    });
  }
}

const foreignTerms = (domain) => DOMAIN_TERMS[domain === 'hvac' ? 'tourism' : 'hvac'];
const findForeign = (text, domain) => {
  const t = (text || '').toLowerCase();
  return foreignTerms(domain).filter((term) => t.includes(term));
};

const findings = [];
const add = (sc, control, issue) =>
  findings.push({ where: `${sc.id} loc${sc.location} · ${control}`, issue });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, ignoreHTTPSErrors: true });
let checked = 0;

for (const sc of SCENES) {
  const page = await ctx.newPage();
  const url = `${BASE}/scene-viewer.html?scenario=${sc.id}&location=${sc.location}&role=navigator`;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    // subsystems initialise after the scenario loads
    await page.waitForFunction(
      () => window.decisionSystem && window.dialogueSystem
        && document.getElementById('dialogue-container'),
      null, { timeout: 15000 });

    // ── DECIDE ───────────────────────────────────────────────────────────
    try {
      const dec = await page.evaluate(() => {
        if (typeof window.triggerDecisionPoint !== 'function') return { missing: true };
        window.triggerDecisionPoint();
        const ds = window.decisionSystem;
        return {
          id: ds.currentDecision && ds.currentDecision.id,
          q: (document.getElementById('decision-question') || {}).textContent || '',
          total: Object.keys(ds.decisionPoints || {}).length,
        };
      });
      if (dec.missing) {
        add(sc, 'Decide', 'triggerDecisionPoint() is not defined');
      } else if (sc.decisionIds.length === 0) {
        // scenario authored no decisions — Decide should not surface foreign ones
        if (dec.id) add(sc, 'Decide', `showed decision "${dec.id}" but scenario authored none`);
      } else {
        if (!dec.q || dec.q.trim().length < 5)
          add(sc, 'Decide', 'decision question is empty');
        if (dec.id && !sc.decisionIds.includes(dec.id))
          add(sc, 'Decide', `decision id "${dec.id}" is not one of this scenario's authored ids [${sc.decisionIds.join(', ')}] — fell back to hardcoded set`);
        const foreign = findForeign(dec.q, sc.domain);
        if (foreign.length)
          add(sc, 'Decide', `question contains ${sc.domain === 'hvac' ? 'tourism' : 'HVAC'}-domain term(s) [${foreign.join(', ')}]: "${dec.q.slice(0, 80)}"`);
      }
    } catch (e) { add(sc, 'Decide', 'threw: ' + e.message); }

    // ── TALK (NPC greeting) ──────────────────────────────────────────────
    try {
      await page.evaluate(() => window.showDialogue && window.showDialogue());
      // typewriter fills the text node — wait for a real greeting to land
      await page.waitForFunction(
        () => (document.getElementById('dialogue-text').textContent || '').length > 20,
        null, { timeout: 4000 }).catch(() => {});
      const talk = await page.evaluate(() => ({
        active: (document.getElementById('dialogue-container') || {}).classList?.contains('active'),
        name: (document.getElementById('npc-name') || {}).textContent || '',
        text: (document.getElementById('dialogue-text') || {}).textContent || '',
      }));
      if (!talk.active) add(sc, 'Talk', 'dialogue container did not open');
      if (!talk.text || talk.text.trim().length < 20)
        add(sc, 'Talk', `greeting is empty/stub ("${talk.text.slice(0, 40)}")`);
      if (sc.charNames.length && talk.name && !sc.charNames.some((n) => talk.name.includes(n) || n.includes(talk.name)))
        add(sc, 'Talk', `speaker "${talk.name}" is not one of this scenario's characters [${sc.charNames.join(', ')}] — stale/foreign NPC`);
      const foreign = findForeign(talk.text, sc.domain);
      if (foreign.length)
        add(sc, 'Talk', `greeting contains ${sc.domain === 'hvac' ? 'tourism' : 'HVAC'}-domain term(s) [${foreign.join(', ')}]`);
    } catch (e) { add(sc, 'Talk', 'threw: ' + e.message); }

    // ── No word list in the AR view ──────────────────────────────────────
    // The Vocabulary panel and its More row went on 8 Dec 2026 (owner's
    // request): the station page's Words list and the writing page's word
    // bank carry the same words, so a third copy here is a regression.
    try {
      const left = await page.evaluate(() =>
        document.querySelectorAll('#vocab-panel, #vocab-terms-list, #lbl-vocab').length
        + (typeof window.toggleVocabPanel === 'function' ? 1 : 0));
      if (left) add(sc, 'Vocab', 'the AR view still has a Vocabulary panel or More row');
    } catch (e) { add(sc, 'Vocab', 'threw: ' + e.message); }

  } catch (e) {
    add(sc, 'load', 'page failed to initialise: ' + e.message);
  } finally {
    checked++;
    await page.close();
  }
}

// ── Phase 2: role-blind Info panel + no cross-track bleed, once per scenario ──
// The Phase 2 checks guard two more classes of student-facing bugs:
//   - the role-exclusive briefing has exactly ONE home — the role briefing
//     card in the student app (it owns the "share with my team" workflow).
//     The viewer's Info panel must stay role-blind: identical for every role
//     and never leaking a role's private text (issue role-info-duplication:
//     the panel used to repeat the secret in a "for your eyes only" box), and
//   - making a decision must not pull another track's content into the scene.
//     The legacy story-flow orchestrator used to do exactly that (auto-loading
//     HVAC content and running a shadow tally after any decision); the fix deleted
//     it, so the probe below watches for the SYMPTOM rather than for that one
//     module's globals.
let scenarioChecks = 0;
for (const sc of SCENES.filter((s) => s.location === 0)) {
  scenarioChecks++;
  const infoFor = async (role) => {
    const p = await ctx.newPage();
    await p.goto(`${BASE}/scene-viewer.html?scenario=${sc.id}&location=0&role=${role}`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(
      () => window.AROverlay && window.AROverlay._state && window.AROverlay._state.active,
      null, { timeout: 15000 }).catch(() => {});
    const txt = await p.evaluate(() => {
      if (typeof window.toggleInfoPanel === 'function') window.toggleInfoPanel();
      const el = document.getElementById('ar-info-content');
      return el ? el.textContent.trim() : '';
    });
    return { p, txt };
  };

  let nav, rec;
  try {
    nav = await infoFor('navigator');
    rec = await infoFor('recorder');
    if (!nav.txt || !rec.txt) add(sc, 'Role-info', 'Info panel rendered empty for a role');
    else {
      if (nav.txt !== rec.txt)
        add(sc, 'Role-info', 'navigator and recorder see DIFFERENT Info content — role-dependent text is rendering in the shared Info panel (the role briefing card is its only home)');
      // Neither role's authored secret may surface in the panel. Probe with a
      // distinctive normalized slice of the secret (every scenario authors
      // "NAVIGATOR ONLY: …" / "RECORDER ONLY: …" style leads at location 0).
      const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
      for (const [role, res] of [['navigator', nav], ['recorder', rec]]) {
        const probe = norm(sc.roleSecrets && sc.roleSecrets[role]).slice(0, 60);
        if (probe && norm(res.txt).includes(probe))
          add(sc, 'Role-info', `${role}'s role-exclusive briefing leaked into the Info panel — it must appear only on the role briefing card`);
      }
    }

    // Making a decision must not pull another track's content into the scene.
    // Run the probe on the RECORDER page: under the decision recorder-gate only
    // the Recorder submits the official answer (a navigator tap is just an
    // advisory suggestion), and the check must exercise a real submission.
    try {
      await rec.p.evaluate(() => { if (typeof window.triggerDecisionPoint === 'function') window.triggerDecisionPoint(); });
      const opt = rec.p.locator('#decision-options .decision-option').first();
      if (await opt.count()) {
        await opt.click();
        const ok = rec.p.locator('.decision-confirm-ok'); // styled in-app confirm
        if (await ok.count()) await ok.click();
      }
      await rec.p.waitForTimeout(150);
      // The deleted orchestrator's global must not come back under any name,
      // and its hard-coded HVAC cast must not appear in a tourism scene.
      const bleed = await rec.p.evaluate(() => ({
        ghost: typeof window.storyFlow !== 'undefined',
        body: (document.body.innerText || '').toLowerCase(),
      }));
      if (bleed.ghost) add(sc, 'Cross-track', 'window.storyFlow is defined again — the deleted orchestrator is back');
      if (!sc.id.startsWith('hvac') && bleed.body.includes('maria papadopoulos'))
        add(sc, 'Cross-track', 'the HVAC mentor appeared after a decision in a non-HVAC scenario');
    } catch (e) { add(sc, 'Cross-track', 'threw: ' + e.message); }
  } catch (e) {
    add(sc, 'Role-info', 'threw: ' + e.message);
  } finally {
    if (nav) await nav.p.close();
    if (rec) await rec.p.close();
  }
}

await browser.close();

// ── Report ───────────────────────────────────────────────────────────────
console.log(`\nLive-surface audit — ${checked} scenario×location surfaces exercised (Decide / Talk / no Vocab)`
  + `, ${scenarioChecks} scenarios checked for role-blind Info panel + cross-track bleed after a decision.`);
if (findings.length === 0) {
  console.log('CLEAN — every control rendered non-empty, scenario-authored, single-domain content.');
  process.exit(0);
}
console.log(`\n${findings.length} FINDING(S):`);
for (const f of findings) console.log(`  ✗ ${f.where}: ${f.issue}`);
process.exit(1);
