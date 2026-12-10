/**
 * Copy linter for user-facing strings (read-only, static — no browser).
 *
 * The recurring polish failure is dev-/machine-written wording leaking into
 * copy a teacher or student actually reads: backend product names ("Firebase",
 * "Firestore"), storage internals ("localStorage"), or casual/hype phrasing
 * ("do a lap of the room", "seamless", "leverage"), and "this"/"these" in
 * place of naming the thing. The i18n catalogues are
 * covered by the `en:`-value pass below plus tests/unit/i18n-key-coverage.test.mjs
 * and tests/unit/hub-greek-coverage.test.mjs; the audit also covers the
 * INLINE / JS-generated copy that has no key, which is exactly where those
 * tells hide.
 *
 * It scans only strings a user can see — it does NOT flag code or comments:
 *   1. i18n `en:` values in hub-i18n.js / login-i18n.js;
 *   2. static HTML text nodes (markup with <script>/<style>/comments removed),
 *      and the double-quoted aria-label / title / alt / placeholder attribute
 *      values a screen reader speaks or a tooltip shows;
 *   3. JS string + template literals assigned to a DOM-output sink
 *      (innerHTML / textContent / innerText / placeholder) or passed to
 *      alert() / confirm(), plus any template literal that carries HTML tags;
 *   4. in the scanned JS files, `text:` and `en:` string values — the
 *      teacher-dashboard modules write hint and nudge payloads that the
 *      student app renders verbatim, and keep their bilingual chrome as
 *      `{ en, el }` objects. Single-line quoted literals only: a value built
 *      by a ternary, a concatenation or a template literal is not seen here,
 *      and tests/unit/attention-copy-no-markers.test.mjs pins those payloads;
 *   5. the English values (`.en`) of the attention-rail spec
 *      (teacher-dashboard/attention-spec.json): every signal's headline,
 *      detail and action labels, read by a JSON walk.
 * Comments (HTML <!-- -->, JS // and /* *\/) are stripped first, and
 * console.*()/log arguments are never treated as user-facing.
 *
 * Run:  node audit-copy.mjs        (exit 1 if any finding)
 */
import fs from 'node:fs';

const ROOT = new URL('../ar-app/', import.meta.url);

// Files whose user-facing copy we police. (i18n files get the en-value pass;
// everything else gets the HTML-text + JS-sink pass.)
const I18N_FILES = ['js/hub-i18n.js', 'js/login-i18n.js'];
const SURFACE_FILES = [
    'hub.html', 'index.html', 'student-login.html', 'student-progress.html',
    'scene-viewer.html', 'teacher-dashboard/attention-queue.js',
    'teacher-dashboard/dashboard.js', 'teacher-dashboard/index.html',
    // The walkthrough guide (its steps are `text:` values) and its entry page.
    'js/demo-walkthrough.js', 'demo.html',
    // The camera AR mode: its copy table, the scene-viewer module, the
    // station cards in the hub and the camera demo (see CAMERA_MODE_FILES below).
    'js/camera-ar-config.js', 'js/camera-mode.js', 'js/station-cards.js',
    'camera-demo.html', 'js/camera-demo.js',
    // The station page: its own words live in a bilingual table there.
    'js/briefing-v3.js',
    // The 3D view of a scene a teacher built, in the screen view (it sets
    // words from the copy table in js/camera-ar-config.js).
    'js/scene-3d.js',
];
// The camera AR mode's own files. What they show renders only while the
// camera safety switch (CAMERA_AR_ENABLED in js/camera-ar-config.js) is on, or
// in the camera demo (camera-demo.html: a demonstration tab on sample data
// that saves nothing), so camera wording is allowed there: every rule runs on
// them except `no-markers`, which describes the screen view a student sees
// with the switch off. tests/unit/camera-ar-switch.test.mjs pins how the
// switch ships and that, set off, nothing in these
// files reaches a student's page.
const CAMERA_MODE_FILES = new Set(['js/camera-ar-config.js', 'js/camera-mode.js', 'js/station-cards.js',
    'camera-demo.html', 'js/camera-demo.js']);
// JSON copy specs: the English value of each signal's headline, detail and
// action labels. Kept out of I18N_FILES, whose `en:` pass reads JS object
// literals, not JSON.
const SPEC_FILES = ['teacher-dashboard/attention-spec.json'];

// What we flag, and why. Each test runs against an already-extracted
// user-facing string, so a match is copy a real user would read.
const RULES = [
    { id: 'backend-name', re: /\b(Firebase|Firestore)\b/,
      why: 'names the backend product in user-facing copy' },
    { id: 'storage-internal', re: /\b(localStorage|sessionStorage)\b/,
      why: 'exposes a storage internal in user-facing copy' },
    // The rule matched "check the console" only, and hub.html was shipping
    // "Could not start the session. See console." to teachers on the live-session
    // failure path. Widened to the other natural phrasings, since the rule's
    // intent is the ADVICE, not one wording of it.
    { id: 'dev-console', re: /\b(check|see|open|view|look at|refer to) (the )?(browser |dev(eloper)? )?console\b/i,
      why: 'tells a non-developer to look at the browser console' },
    { id: 'casual', re: /\bdo a lap of the room\b/i,
      why: 'casual/chatty phrasing — keep a formal register' },
    { id: 'hype', re: /\b(seamless(ly)?|effortless(ly)?|supercharge[ds]?|leverage[ds]?|delve|robustly|game[- ]?changer|world[- ]class|cutting[- ]edge|unleash)\b/i,
      why: 'marketing/hype word — keep copy plain' },
    // The AR view is a 2D scene (js/ar-overlay.js, scene-viewer.html): it
    // tracks no marker and opens no camera. Copy that tells a student to
    // find a marker or point a camera, or tells a teacher that a team cannot
    // find one, describes a product that does not exist. Narrow on purpose:
    // story content may mention a CCTV or thermal camera, and the hub's QR
    // codes are scanned with the phone's own camera app.
    { id: 'no-markers', re: /\bAR markers?\b|\bmarkers? scanner\b|\bat the marker\b|\bmarker re-?acquires\b|\btracking lost\b|\b(AR|augmented reality) camera\b|\bcamera (permission|access|activations?|view|feed|controls)\b|\b(point|aim) (your|the) camera\b|\b(enable|allow) (the |your )?camera\b/i,
      why: 'describes marker tracking or a camera; the AR view is a 2D scene and uses neither' },
    // The owner reads "This is…", "these rows", "this class" as machine-written
    // prose: name the thing instead ("the class", "your class", "the rows").
    // Research instruments keep their validated wording and are not scanned
    // here (research-questionnaire.html, components/paper-micro-survey.js), nor
    // are the PX tasks the walkthrough quotes verbatim (its `task:` values).
    { id: 'demonstrative', re: /\b(this|these)\b/i,
      why: '"this"/"these" stands in for the thing; name it ("the class", "your class")' },
];

// Exact user-facing strings that legitimately contain a flagged token
// (none today; add sparingly with a reason).
const ALLOW = new Set([]);

const findings = [];
const record = (file, text) => {
    const s = text.trim();
    if (!s || ALLOW.has(s)) return;
    for (const rule of RULES) {
        if (rule.id === 'no-markers' && CAMERA_MODE_FILES.has(file)) continue;
        const m = s.match(rule.re);
        if (m) findings.push({ file, rule: rule.id, why: rule.why,
            hit: m[0], ctx: s.length > 90 ? s.slice(0, 90) + '…' : s });
    }
};

// ── comment stripping ──────────────────────────────────────────────────────
const stripJsComments = (src) =>
    src.replace(/\/\*[\s\S]*?\*\//g, ' ')      // block
       .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1 '); // line (skip http://)
const stripHtmlComments = (src) => src.replace(/<!--[\s\S]*?-->/g, ' ');

// ── i18n en-value pass ─────────────────────────────────────────────────────
for (const rel of I18N_FILES) {
    const src = stripJsComments(fs.readFileSync(new URL(rel, ROOT), 'utf8'));
    // en: '...'  | en: "..."  (values may contain escaped quotes)
    const re = /\ben:\s*'((?:[^'\\]|\\.)*)'|\ben:\s*"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(src))) record(rel, (m[1] ?? m[2]).replace(/<[^>]+>/g, ' '));
}

// ── HTML static-text pass ──────────────────────────────────────────────────
const htmlTextNodes = (src) => {
    let s = stripHtmlComments(src)
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ');
    const out = [];
    const re = />([^<]+)</g;
    let m;
    while ((m = re.exec(s))) {
        const t = m[1].replace(/&[a-z#0-9]+;/gi, ' ').trim();
        if (t) out.push(t);
    }
    return out;
};

// ── JS UI-output-string pass ───────────────────────────────────────────────
// Pull string + template literals that are assigned to a DOM-output sink or
// passed to alert()/confirm(), plus any template literal carrying an HTML tag.
const jsUiStrings = (src) => {
    const s = stripJsComments(src);
    const out = [];
    // sink = '...' | "..." | `...`   and   alert('...') / confirm("...")
    const sinkRe = /(?:\.(?:innerHTML|textContent|innerText|placeholder)\s*=\s*|(?:alert|confirm)\s*\(\s*)(`(?:[^`\\]|\\.)*`|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g;
    let m;
    while ((m = sinkRe.exec(s))) out.push(m[1]);
    // any template literal that contains an HTML tag (JS-built markup blocks)
    const tplRe = /`((?:[^`\\]|\\.)*)`/g;
    while ((m = tplRe.exec(s))) { if (/<[a-zA-Z/]/.test(m[1])) out.push('`' + m[1] + '`'); }
    return out;
};

// ── HTML attribute pass ────────────────────────────────────────────────────
// aria-label is what a screen reader speaks in place of the text; title,
// alt and placeholder are read or shown as well.
const htmlAttrValues = (src) => {
    const s = stripHtmlComments(src)
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ');
    return [...s.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)]
        .map((m) => m[1].replace(/&[a-z#0-9]+;/gi, ' '));
};

// ── JS payload pass ────────────────────────────────────────────────────────
// `text: '…'` and `en: '…'` values: hint/nudge payloads written for the
// student app to render, and `{ en, el }` chrome objects.
const jsPayloadStrings = (src) => {
    const s = stripJsComments(src);
    return [...s.matchAll(/\b(?:text|en):\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)].map((m) => m[1]);
};

// strip the quote wrapper + inline tags, decode a couple of entities
const unwrap = (lit) => lit.slice(1, -1).replace(/<[^>]+>/g, ' ')
    .replace(/\$\{[^}]*\}/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');

for (const rel of SURFACE_FILES) {
    const src = fs.readFileSync(new URL(rel, ROOT), 'utf8');
    if (rel.endsWith('.html')) {
        for (const t of htmlTextNodes(src)) record(rel, t);
        for (const t of htmlAttrValues(src)) record(rel, t);
        // inline <script> blocks → JS pass
        const scripts = src.match(/<script[\s\S]*?<\/script>/gi) || [];
        for (const sc of scripts) for (const lit of jsUiStrings(sc)) record(rel, unwrap(lit));
    } else {
        for (const lit of jsUiStrings(src)) record(rel, unwrap(lit));
        for (const lit of jsPayloadStrings(src)) record(rel, unwrap(lit));
    }
}

// ── JSON spec pass ─────────────────────────────────────────────────────────
for (const rel of SPEC_FILES) {
    const spec = JSON.parse(fs.readFileSync(new URL(rel, ROOT), 'utf8'));
    for (const sig of Object.values(spec.signals || {})) {
        for (const part of [sig.headline, sig.detail, ...(sig.actions || []).map((a) => a.label)]) {
            if (part && typeof part.en === 'string') record(rel, part.en);
        }
    }
}

// ── report ─────────────────────────────────────────────────────────────────
if (findings.length === 0) {
    console.log('CLEAN — no backend names, storage internals, dev-console hints, hype/casual phrasing, marker/camera wording, or "this"/"these" in user-facing copy.');
    process.exit(0);
}
console.log(`${findings.length} copy finding(s):\n`);
for (const f of findings) {
    console.log(`  [${f.rule}] ${f.file} — "${f.hit}" (${f.why})`);
    console.log(`      ${f.ctx}`);
}
process.exit(1);
