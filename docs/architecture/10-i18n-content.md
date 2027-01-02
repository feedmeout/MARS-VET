# Bilingual content and authoring

Two separate mechanisms carry English and Greek, and they must not be
confused:

| Mechanism | Where the strings live | What it translates |
|---|---|---|
| **Key tables** — flat `'key': { en, el }` maps walked by a DOM applier | `ar-app/js/login-i18n.js` (student tier), the teacher tables on the teacher layer `ar-app/js/i18n-core.js` (`ar-app/js/hub-i18n.js`, `ar-app/teacher-dashboard/dashboard-i18n.js`, the analytics dashboard's `TD_I18N`), plus page-local tables in `ar-app/scene-viewer.html`, `ar-app/research-questionnaire.html` and the hub's print kit | *chrome*: buttons, labels, toasts, headings |
| **Inline bilingual objects** — `{ en: '…', el: '…' }` written straight into the data | `ar-app/scenarios-data.js`, Firestore `customScenarios` / `customScenes` / `subjects` | *content*: scenario prose, hotspots, vocabulary, decision points |

Chrome is resolved by key. Content is resolved by picking a field off the
object at render time. An author touches both.

---

## The key tables

### Shape

Both shared tables are IIFEs holding one flat object. From
`ar-app/js/login-i18n.js`:

```js
const STORAGE_KEY = 'marsvet_language';
const DEFAULT_LANG = 'en';

const i18n = {
    signInBtn:        { en: 'Sign In',   el: 'Σύνδεση' },
    'vocab.close':    { en: 'Close',     el: 'Κλείσιμο' },
    'app.alreadyCompletedScenario': {
        en: 'You\'ve already completed "{scenario}". …',
        el: 'Έχεις ήδη ολοκληρώσει το «{scenario}». …' },
};
```

Keys are flat strings — dotted namespaces (`hub.mc.modal.title`) are
convention, not structure. Values may carry `{placeholder}` tokens that the
call site substitutes. Values may be built by `+` concatenation across
lines (`ar-app/js/hub-i18n.js` `hub.mc.teams.condSyncFailed`).

Counted with the same regex the coverage test uses
(`/'([a-zA-Z0-9_.]+)':\s*\{/g`), `login-i18n.js` defines 561 keys and
`hub-i18n.js` 1171. That pattern excludes hyphens, so hyphenated keys such
as `grading.header-strong` — present in **both** tables — are not counted by
it, and (see *Invariants*) are not scanned by it either.

### The applier

`applyLoginLanguage(lang)` in `ar-app/js/login-i18n.js` and the identical
`apply(lang)` in `ar-app/js/hub-i18n.js` walk the document once per call:

| Attribute | Effect |
|---|---|
| `data-i18n` | `el.textContent = entry[target] ?? entry.en` |
| `data-i18n-html` | `el.innerHTML = …` — for values carrying `<strong>`/`<em>` |
| `data-i18n-placeholder` | `el.placeholder = …` |
| `data-i18n-title` | `el.title = …` |
| `data-i18n-aria-label` | `el.setAttribute('aria-label', …)` |
| `title[data-i18n]` | `document.title = …` |
| `[data-lang-toggle]` | button label set to the **other** language's name (no page has one since 2 Dec 2026) |

Both appliers also stamp `document.documentElement.lang = target` (the
login one does it inside `applyLoginLanguage`, so the auto-apply path on
`DOMContentLoaded` sets it too, not just explicit toggles).

**Resolution is fail-soft, per element.** A missing key leaves the element's
inline text untouched (`if (!entry) return;`); a key present with only `en`
falls back to English (`entry[target] ?? entry.en`). Both failures render
English on a Greek page silently — which is why the invariants below exist.

Neither applier preserves child elements: `data-i18n` is a plain
`textContent` swap. An element that must keep a child (an icon, a link)
wraps only its text in a `<span data-i18n>`; a translation that needs
inline markup uses `data-i18n-html`. (An earlier `[data-i18n-keep]` /
`key + '_prefix'` branch in `login-i18n.js` never had a matching attribute
or key anywhere in the repo and has been removed.)

Because it is a walker, the applier only reaches markup already in the DOM.
JS-generated regions must either be re-rendered or have `HubI18n.apply()`
called again after insertion — `ar-app/hub.html` does the latter after
`addVocabItemNew()` and `renderVocabEditList()`.

### Resolving a key from JavaScript: `window.i18nT(key, fallback)`

Every page that resolves keys from script does it through
`window.i18nT(key, fallback)`. Which implementation you get depends on the
page; the two guarded definitions yield to whatever is already installed:

| Page | `window.i18nT` defined at | Guard | Resolves against |
|---|---|---|---|
| `index.html` | `ar-app/app.js` (top-level `window.i18nT = function`) | none — parse-time | `window.LoginI18n.map` |
| `hub.html` | `ar-app/js/hub-i18n.js` (`window.i18nT = function`, after the hub table) | `if (typeof window.i18nT !== 'function')` on the line before | the hub table |
| `scene-viewer.html` | `ar-app/scene-viewer.html` (`window.i18nT = function`) | same guard on the line before | a page-local `DECISION_I18N` |
| `research-questionnaire.html` | `ar-app/research-questionnaire.html` (`window.i18nT = function`) | none | a 5-key `OFFLINE_I18N` shim (it loads neither shared table) |

(Line numbers are deliberately not given: `grep -n 'window.i18nT = ' ar-app/app.js ar-app/js/hub-i18n.js ar-app/scene-viewer.html ar-app/research-questionnaire.html` finds all four.)

All four are built with `MV.i18n.makeT(table, opts)` from
`ar-app/js/shared/mv-core.js`, and keep their own rules through its options:
which values count as a missing translation (`null` and `undefined` on
`index.html`, also `''` on `hub.html`, anything falsy on the scene viewer and
the questionnaire), what a key the table lacks gives (the fallback, or the key
itself when there is none, on `index.html` and `hub.html`, which first asks
`MarsI18n`), and whether a falsy English value gives the fallback (the scene
viewer). `tests/unit/mv-core.test.mjs` runs each against its copy as it was,
over every kind of entry.

`hub.html` additionally wraps it as `hubT(key, fallback)`; `subjT`,
`sbT` and `tbeT`
(`ar-app/js/template-block-editor.js`) are byte-identical copies of the
same one-line forwarder — `return (typeof window.i18nT === 'function') ?
window.i18nT(key, fallback) : fallback;`.
`analytics/teacher-dashboard.html` instead defines `tdT(key, fallbackEn)`
against its own inline `TD_I18N`. Modules that must run on more than one page read
`window.LoginI18n.map` directly rather than assuming a resolver — e.g.
`ar-app/app.js` `_statesT` (through `MV.i18n.makeT`; `ms-states.js`,
`session-resume.js` and the leaderboard use `MV.i18n.loginT`, the same lookup
in LoginI18n's language), and the local `t(key, fallbackEn, fallbackEl)`
in `ar-app/js/collaboration-ui.js`, which picks a language-correct
fallback itself. `ar-app/js/decision-system.js` declares `_t(key, en, el)`
with the same property.

### The page-local tables

Besides `DECISION_I18N` and `OFFLINE_I18N` above:

- **`ar-app/scene-viewer.html`** owns `UI_STRINGS`, a *nested*
  `{ en: {…}, el: {…} }` pack read by `t(key)` with an English
  fallback. It loads neither shared table.
- **`ar-app/analytics/teacher-dashboard.html`** owns `TD_I18N`, also nested
  `en`/`el`, applied by `applyTDLang()`.
- **`ar-app/paper-survey.html`** uses no table at all: bilingual copy lives
  in `data-en` / `data-el` (and `data-en-placeholder` / `data-el-placeholder`)
  attributes on the markup, and `applyLang(lang)` copies
  `getAttribute('data-' + lang)` into `textContent`.

---

## Language preference: storage, defaults, toggles

One `localStorage` key is shared app-wide: **`marsvet_language`**, values
`'en'` or `'el'`.

| Surface | Reads | Default when unset |
|---|---|---|
| `login-i18n.js` `getLanguage()` | `marsvet_language` | `'en'` |
| `ar-app/app.js` `this.currentLanguage` | `marsvet_language` | `'en'` |
| `scene-viewer.html` (`currentLang`) | `?lang=` URL param **first**, then `marsvet_language` | `'en'` |
| `paper-survey.html`, `research-questionnaire.html` | `marsvet_language` | **`'el'`** |
| `i18n-core.js` `MarsI18n.lang()` (every teacher page) | `marsvet_language` | the browser's first language, stored nowhere |
| `hub-i18n.js` `getLanguage()`, `analytics/teacher-dashboard.html` `tdReadLang()` | through `MarsI18n.lang()` | as above |
| `teacher-login.html` (`login-i18n.js`, `<html data-mv-teacher-page>`) | `marsvet_language` | through `MarsI18n.lang()` |

The open demo only: on a first visit `js/demo-mode.js` stores `'el'` when the
browser's first language is Greek, in the demo's own storage and before any
page reads the key, so a Greek phone opens the demo in Greek. Real classes keep
English until the student switches (`docs/AR_SCENE_PLAYBOOK.md` section 8, a
research-integrity rule).

Writers: `LoginI18n.setLanguage` (`login-i18n.js`), `MarsI18n.set` (the
teacher pages' switch, also behind `HubI18n.setLanguage`), `app.js` `setLanguage` (storing
`marsvet_language`), `scene-viewer.html` `toggleLanguage` (which also rewrites `?lang=` in
the address bar so a refresh does not revert), `paper-survey.html`
`toggleLang` and `research-questionnaire.html` `toggleLang`.

**What the research record keeps.** Both student toggles that run with the
analytics module loaded log `language_changed` (`from`, `to`, `surface`):
`app.js` `setLanguage` with `surface: 'app'` and the open screen's id, and
`scene-viewer.html` `toggleLanguage` with `surface: 'scene'`. Every
`session_start` / `session_resume` carries `language`, the interface language
the session starts in, so a student who never switches is on the record too.
The login page's toggle (no participant yet) and the two survey pages' toggles
(no `la-module.js`) are not logged. See `06-research-analytics.md`.

The first four dispatch `document`-level
`CustomEvent('marsvet-language-changed', { detail: { lang } })` —
`login-i18n.js`, `hub-i18n.js`, `scene-viewer.html`, and
`app.js` indirectly through its `LoginI18n.setLanguage` call. **The two
survey pages do not dispatch it**: they repaint only their own markup, so a
listener registered elsewhere never hears their toggle. Listeners
that repaint on it: `ar-app/js/vocab.js`, `ar-app/js/tour.js` (`state.onLangChange`),
`ar-app/index.html` (`updateButtonVisibility`), `ar-app/hub.html` (two listeners),
`ar-app/student-progress.html` (`applyTabLang`),
`ar-app/teacher-dashboard/attention-queue.js` (`state.langListener`),
`ar-app/analytics/teacher-dashboard.html`, and `hub-i18n.js`
(which re-applies, always in English).

### The language switch: «ΕΛ | EN» on every student page

Every student page (`index.html`, `scene-viewer.html`, `student-login.html`,
`paper-survey.html`, `research-questionnaire.html`) carries the same switch
since 2 Dec 2026, and the demo's start page (`demo.html`) since the owner's
decision of 18 Dec 2026 (before, it had its own «EN | ΕΛ», English first): a
`.mv-lang-switch` group with two buttons, `ΕΛ` then `EN`,
the one in use marked with `aria-pressed="true"`. Each option is named in its
own language (`aria-label="Ελληνικά"` / `"English"`, with `lang`), and the
group is named "Language" / «Γλώσσα» in the page's language. Each option is at
least 44 px high and wide. `js/lang-switch.js`, loaded in each page's
`<head>`, holds the style and `MarsvetLangSwitch.paint(lang)`, which marks the
option in use; it paints from `<html lang>` on load, and the pages call it when
their language changes (`app.js` `updateLanguageToggleUI`, the applier in
`login-i18n.js`, `scene-viewer.html` `applyChromeLang`, the two kiosk pages'
`applyLang`). Each page keeps its own switching function, called with the
option's language (`toggleLanguage('el')`, `LoginI18n.choose('el')`,
`toggleLang('el')`); a tap on the option in use changes nothing. The demo's
start page wires the two options in `js/pages/demo/language.js`, which keeps
its own memory: the browser's language until the visitor picks one, the
choice kept for the tab and written to the two demos' own copies of the
language key (`demo-open:`, `demo-cam:`), never the real one.

It replaced a single button that showed the language in use as a code
(`EN` / `ΕΛ`, and `EL` in Latin letters on the AR page), which a Greek
student on an English screen did not read as the way to Greek (user test of
2 Dec 2026). The teacher pages carry the same switch since the same day
(hub, live dashboard, analytics dashboard, teacher sign-in page; see *The
teacher language layer*); the sign-in page's single `[data-lang-toggle]`
button went.

The student sign-in page reads `student.*` keys for the labels it shared with
the teacher sign-in page (`student.forgotPassword` «Ξέχασες τον κωδικό;» beside
`forgotPassword` «Ξεχάσατε τον κωδικό;»): the student tier speaks to a student
in the singular, the teacher page keeps the polite plural.

---

## What a toggle repaints, and what it does not

`app.js` `setLanguage(lang)` is the widest repaint in the app,
and its body is the list of everything the attribute walker cannot reach.
In order it: stores the preference; calls `LoginI18n.setLanguage` (which
runs the walker, re-stamps `<html lang>` and fires the event); then pushes
the language into `MarsVocab`, `LivingStory` and `RashomonNarrative`
(each of which caches a language); then re-renders the JS-built regions —
the current location, the scenario list, the subject picker, the role
picker, the waiting room, the resume banner, the guest landing state, the
team-size panel, the team-members paragraph, the consent line, the writing
task's genre badge, its instruction, the scaffold hints and the writing
supports' toggles (the student's open/closed choices are kept).

Two properties of that path are pinned by tests and must survive edits:

- **A toggle is a translation pass, not a lifecycle event.** Re-entering the
  station on a language tap flushed `location_duration`, re-logged
  `location_visit` and started a fresh phase clock, fragmenting the exported
  `station_duration_seconds` and inflating `locations_visited` — for
  bilingual students only. `this._retranslating` guards the re-render
  (`app.js` `setLanguage`).
- **The completion screen retranslates from cached state**, never by
  re-rendering the hidden AR location (`app.js` `setLanguage`).

`tests/unit/language-toggle-stale-copy.test.mjs` pins the JS-written regions
the walker could not reach — `#task-type` (the genre badge, never translated
in any language), `#team-members-info` and `#consent-status-text` — and the
casing rule that comes with the badge, in **both** halves: **never
`toUpperCase()` Greek in JavaScript** (it keeps the tonos, `Έκθεση` →
`ΈΚΘΕΣΗ`, a misspelling in all-caps Greek), *and* `.task-badge` must still
carry `text-transform: uppercase`, which applies the locale rule. Fixing one
half without the other gives lower-case badges or accented capitals. The
print kit does the same with its `upper()` helper (`hub.html`).

---

## The teacher language layer

Until 2 Dec 2026 the teacher tier was English-only by decision:
`HubI18n.getLanguage()` and the analytics dashboard's `tdReadLang()`
hard-returned `'en'`, so that a half-translated hub could not show a blend of
the two languages. On 2 Dec 2026 the owner decided that the teacher hub is in
Greek too, "because at a later point we will make MARS-PET and MARS-SET for
primary and secondary education". So the teacher side now runs on one layer,
built to be reused by those products: `ar-app/js/i18n-core.js`
(`window.MarsI18n`).

### What the layer holds

| Part | What it does |
|---|---|
| `MarsI18n.lang()` | The page's language: the choice stored under `marsvet_language`, else the browser's **first** language (`el*` → `'el'`, anything else → `'en'`). A first visit stores nothing. |
| `addTable(table, name)` | Adds a flat `{ key: { en, el } }` table. A later table wins on a shared key; `teacher-i18n-tables.test.mjs` requires shared keys to agree. |
| `t(key, fallback, params)` | The string in the page's language, `{name}` filled from `params`. The fallback (the English the call site carries) is used only for a key no table defines. |
| `pick({ en, el })` | A bilingual value from the data (a scenario's name, a station's title) in the page's language. |
| `apply(root)` | The walker: `data-i18n`, `data-i18n-html`, `data-i18n-aria-label`, `data-i18n-title`, `data-i18n-placeholder`, `<title data-i18n>`; stamps `<html lang>` and marks the switch. |
| `choose(lang)` / `set(lang)` | The «ΕΛ \| EN» switch: stores the choice, applies it and fires `marsvet-language-changed`. The option already in use changes nothing and stores nothing. |
| `formatDate` / `formatTime` / `formatDateTime` / `formatNumber` | Greek as `el-GR` on a 24-hour clock; English in the browser's own English format (`'en'` on a browser that is not English), as before. |
| `common.*` | The words every page shares (`common.cancel`, `common.confirmTitle`, `common.close`): `js/ui-dialogs.js` takes its default buttons from them on a page that loads the layer. |

A `storage` event on the key re-applies the page and fires the event, so a
choice made in one tab reaches the others — and the analytics dashboard in
the hub's Analytics tab, which is a frame of the same origin.

### The pages on it

| Page | Table | Script-side helper | Switch |
|---|---|---|---|
| `hub.html` | `js/hub-i18n.js` (`HubI18n`, keys `hub.*`, `team.*`, …) | `hubT(key, fallback)` / `window.i18nT` | header, `HubI18n.choose` |
| `teacher-dashboard/index.html` | `teacher-dashboard/dashboard-i18n.js` (`dash.*`) | `dashT(key, fallback, params)` | header, `MarsI18n.choose` |
| `analytics/teacher-dashboard.html` | its inline `TD_I18N` (`td.*`), joined as `'analytics'` | `tdT(key, fallback)` | header, shown only when the page is not inside the hub's frame |
| `teacher-login.html` | `js/login-i18n.js` (shared with the student sign-in page) | `tT(key, fallback)` | top right, `LoginI18n.choose` |

The sign-in page keeps the student table because it shares labels with the
student sign-in page; it marks `<html data-mv-teacher-page>` and loads the
layer first, and `LoginI18n.getLanguage()` then follows the layer when nothing
is stored. Every other page that loads `login-i18n.js` carries no mark and
keeps English until a choice is made.

The attention rail (`teacher-dashboard/attention-queue.js`, on the hub and the
live dashboard) asks `MarsI18n.lang()` first, then `HubI18n`, then
`LoginI18n`.

### What the hub draws again on a switch

`HubI18n.apply()` reaches marked-up text only; what a script drew stays in the
language it was drawn in. `hubRedrawInLanguage()`
(`ar-app/js/pages/hub/controller.js`) draws those parts again on
`marsvet-language-changed`: the rows and lists of the Scenario editor, the
block editor (`TemplateBlockEditor.relabel()`), the editor of a ready story,
the Scene Builder, the print forms (`StationCards.relabel()`), the New class
and subject forms, and the administrators' lists.

- Each part is drawn from its own state, so a chosen story, an open station,
  typed text and work not saved yet stay as they were.
- A part that was never opened is left alone.
- The cards that hold the page while open (the story preview, the scene
  library, a question) are left out: the switch cannot be pressed under them.
- A new part that a script draws on the hub goes there too, or carries
  `data-i18n` so that `apply()` reaches it.
- An element is written by the table or by a script, not by both: `apply()`
  writes a `data-i18n` element's marked words over a script's. The script takes
  the mark off (the open class's name) or sets the mark's key (the heading of
  the subject form).
- A pane that is drawn again takes its fields with it. What is typed in one and
  not saved yet is kept apart and put back: the grade forms by report
  (`window._mcGradeDrafts`), a class's new name, a paper class's log.

The cloud service words its errors in English only: `hubErrorText(err)` says
the ones a teacher can meet in the teacher's language.

### What stays as it is, on purpose

- **The student app keeps English by default** (`docs/AR_SCENE_PLAYBOOK.md`
  section 8, research integrity). No student page loads the layer, and a
  teacher's first visit stores nothing, so it never decides a student's
  language. A choice a teacher makes with the switch *is* stored, and then
  holds on every page of that browser, the student app included: the same
  shared key as before, and the same as the teacher sign-in page's old
  toggle did.
- **What students see and what the study records do not change.** Messages a
  teacher sends to a team (hints, quick messages) keep their wording; the
  dashboard only shows the teacher their Greek side. Names a teacher typed
  (classes, teams), the team's report, the answer key and the vocabulary are
  content and are shown as written, marked `lang="en"` where they are English
  in a Greek page.
- **Printed matter follows the print language**, not the screen: the station
  kit (`#print-lang-select`), the QR card and the camera station cards print
  in English unless the teacher picks Greek under "Print language".
- **PX sessions run in English**: the
  runbook starts the browser with `--lang=en-US`, and `px-tasks.spec.mjs` pins
  `locale: 'en-US'`.

### The Greek voice and the glossary

The teacher Greek speaks to the teacher in the polite plural (εσείς:
«Επιλέξτε», «Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά»), as the teacher
sign-in page always did; buttons and headings are nouns («Αποθήκευση»,
«Νέα τάξη»); sentence case, not Title Case; plain words rather than research
terms on ordinary screens. Keys shared with the student table (`grading.*`,
`progress.*`, most `leaderboard.*`) keep the student's Greek byte for byte,
because the same module shows them to students; so do the scenario editor's
example texts that show what a student reads. A quotation in Greek stands in
«…», and one inside it in “…”, in every story too
(`tests/unit/correct-greek-and-uk-english.test.mjs`).

| English | Greek |
|---|---|
| class | τάξη |
| team | ομάδα |
| station (location) | σταθμός |
| scenario | σενάριο |
| teacher | εκπαιδευτικός |
| Teacher Hub | χώρος εκπαιδευτικού |
| session, lesson (the live class) | μάθημα («Έναρξη μαθήματος», tab «Μάθημα») |
| a student's app session (analytics, research) | συνεδρία |
| subject (HVAC, Tourism) | ειδικότητα |
| report | αναφορά |
| grading, grade | βαθμολόγηση, βαθμός |
| Navigator, Narrator, Recorder, Critic | Πλοηγός, Αφηγητής, Καταγραφέας, Κριτικός |
| hint | υπόδειξη |
| live dashboard | Παρακολούθηση μαθήματος |
| analytics | Αναλυτικά στοιχεία |
| writing supports, scaffolding | βοήθεια στο γράψιμο (πλήρης / λίγη) |
| discussion time before a team decision | Χρόνος συζήτησης πριν από την απόφαση της ομάδας |
| Information (role-divided / shared) | Τι βλέπει κάθε μαθητής (Ανά ρόλο / Τα ίδια για όλους) |
| writing word bank | λέξεις για το γράψιμο |
| Training (week 0) | Εκπαίδευση (as the student app) |
| Needs attention | Χρειάζονται προσοχή |
| leaderboard | πίνακας κατάταξης |
| turn balance | ισορροπία συμμετοχής |
| Print Materials | Υλικό εκτύπωσης |
| research mode, research condition | λειτουργία έρευνας, ερευνητική συνθήκη |
| sandbox class | δοκιμαστική τάξη |
| English level (CEFR) | Επίπεδο αγγλικών (CEFR) |

The Greek has not yet been reviewed by a native speaker; the
table keeps its "AWAITS A NATIVE SPEAKER'S REVIEW" markers until then.

### What keeps the blend away

- `tests/e2e/teacher-greek-coverage.spec.mjs` opens the open demo as a teacher
  with a Greek browser and walks the hub's tabs, each class's tabs, the
  Content Library's sections, the lesson dialogs (start, grade), the
  Analytics tab and its frame, the live dashboard and the switch, then again
  in research mode. It fails on any visible English (text, options,
  placeholders, tooltips, aria-labels, the tab title), except English content
  marked `lang="en"`, codes and names marked `translate="no"`, the demo's own
  data as typed, and a short list of names that stay in Latin letters
  (`tests/e2e/fixtures/english-left.mjs`: MARS-VET, CEFR, QR, AR, HVAC, …).
- `tests/e2e/hub-language-switch.spec.mjs` fills in the hub's authoring screens
  in English, presses «ΕΛ» there and fails on any English left. It also checks
  that what was chosen and typed is still there, that «EN» leaves no Greek
  behind, and that the tabs of a class say the same words after a switch there
  and back. The live dashboard, the analytics dashboard and the sign-in page
  have a test each there. The analytics dashboard asks the hub around its frame
  for a story's name (`hubStoryNameOf`); opened on its own, it shows the code.
- `tests/unit/teacher-i18n-tables.test.mjs`: every key of the four tables has
  English and Greek, the same `{placeholders}`, no English words left in the
  Greek beyond names and codes, the polite plural, and every member of a key
  family built at run time.
- `tests/unit/teacher-tier-language.test.mjs`: the layer's rules (stored
  choice, browser on a first visit, nothing stored by a first visit, 24-hour
  Greek time), every teacher page on it, and the student pages off it.

### Adding a product (MARS-PET, MARS-SET) or a page

1. Load the layer before any table, and the switch:
   `<link rel="stylesheet" href="lang-switch.css">`,
   `<script src="js/lang-switch.js"></script>`,
   `<script src="js/i18n-core.js"></script>`, then the product's tables.
2. Write each table as a flat `{ 'pet.key': { en: '…', el: '…' } }` in its own
   file and end it with `window.MarsI18n.addTable(table, 'pet')`. Give the keys
   a product prefix (`pet.*`, `set.*`) so two products' tables can load on one
   page without a clash; reuse `common.*` for the shared words.
3. Mark static text with `data-i18n*` (keep the English inline: it is what
   shows before the walker runs, and what the English page is), resolve
   script-built text with `MarsI18n.t(key, 'English', params)`, re-render on
   `marsvet-language-changed`, and format dates with `MarsI18n.formatDate` /
   `formatTime`.
4. Put the «ΕΛ | EN» switch in the header: a `.mv-lang-switch` group of two
   `.mv-lang-opt` buttons (`data-lang="el"` first), each calling
   `MarsI18n.choose(...)`.
5. Mark English content inside a Greek page with `lang="en"`, and names and
   codes with `translate="no"`. The mark also keeps the words whole: Greek
   running text may break at syllables, a text inside it would inherit that,
   and the last rule of `lang-switch.css` takes it back for English.
6. Add the product's tables to `teacher-i18n-tables.test.mjs` and its screens
   to a coverage walk like `teacher-greek-coverage.spec.mjs`.
7. A product with its own study rules may give the layer its own storage key
   (`STORAGE_KEY` in `i18n-core.js` is the one place it is named); MARS-VET
   keeps `marsvet_language`, which its student app shares.

---

## The i18n invariants the suite enforces

Stated as rules an author must follow. Each is a real assertion in
`tests/unit/`.

**1. Every key a page can resolve must exist in *that page's* table, in both
languages.** (`i18n-key-coverage.test.mjs`)
Resolution is per page, not per table. The test discovers each HTML page's
`<script src>` set, decides which shared table that page loads
(`hub.html` → `hub-i18n.js`; `index.html`, `student-login.html`,
`teacher-login.html`, `student-progress.html` → `login-i18n.js`), and checks
every `i18nT(' … ')` / `_t(' … ')` / `tdT(' … ')` / `hubT(' … ')` call it can
reach against it. A module loaded by two pages (`leaderboard-ui.js`) must be
covered by **both** tables — that was a real bug in which the student page
was correct and the Greek hub rendered English.

**2. `KNOWN_GAPS` is empty and may only shrink.** Adding a key to that
baseline is a regression, not a backlog entry. A key listed there that has
since been defined must be removed, or the test fails.

**3. A defined key must carry `el`, not just `en`, in both tables.** A key
with only English is the same bug as a missing key.

**4. Shared keys must carry byte-identical Greek in both tables.** Two
tables with two translations of one key is the next bug in the family and
nothing else would catch it; the test compares raw source slices.

**5. A table entry's English must equal the call site's fallback, byte for
byte.** (`hub-greek-coverage.test.mjs`) Curly apostrophes, the em dash in
`Paper class — accounts only`, the ellipsis in `Refreshing roster…`: all of it.
Copying a string into a table invites "improving" it, and an improved entry
silently changes what a teacher reads with no diff near the page. The test
parses the fallbacks out of `hub.html` and `js/team-manager-ui.js`
themselves, handling `+` concatenation and escapes. Scope: a fixed set of 38
hub keys — it asserts `KEYS.length === 38` and that all 38 call sites were
found, so a renamed key fails rather than silently drops out.

**6. Placeholders must survive translation.** `{n}`, `{scenario}`, `{x}`:
the sorted set of `{\w+}` tokens in `el` must equal the set in `en`. Same
file, same 38-key scope.

**7. An English value contains no Greek.** (`i18n-no-bilingual-blend.test.mjs`)
The reported instance was `hub.pm.lang.label`, whose *English* value read
`Print language / Γλώσσα εκτύπωσης`. The key resolved fine and every
existing check passed — the blend was inside the value, so no toggle could
undo it. The check covers both shared tables. There is exactly one
allowlisted exception, `hub.subj.ph.nameEl`, and the test additionally
asserts *why*: it is the placeholder for the field that asks for a subject's
**Greek** name, so a Greek example is correct in both languages.

**8. The inline fallback in the markup must match the table's English.**
(also `i18n-no-bilingual-blend.test.mjs`, which pins
`<span data-i18n="hub.pm.lang.label">Print language</span>` verbatim.) The
element ships its English inline and the applier replaces it; a blended
inline fallback shows for the first paint and for ever on any path that does
not run `apply()`.

**9. A story's id does not come from its title.** (`story-slug-greek.test.mjs`)
`collectStoryData` in the hub mints `custom-` plus a random id once per draft
(`storyDraftId`), and `storyToScenario` keeps it, so a title in any script, edited or
not, publishes over the same scenario. The id used to be a slug of the title, which
stripped every Greek letter and made a new scenario at each publish; stories published
then keep their old slugs. The `custom-` prefix is unconditional: `scene-viewer` keys on
it to suppress the built-in HVAC fallback quiz.

**Coverage boundary, stated honestly.** The scan's key pattern is
`[a-zA-Z0-9_.]+` on both the definition side and the use side, so keys
containing a hyphen (the `grading.*` family) are outside it in both
directions, and call sites using a bare local `t(...)` helper
(`collaboration-ui.js`) are not matched by its
`(?:i18nT|_t|tdT|hubT)\(` prefix. `analytics/teacher-dashboard.html` is
skipped by design as the one genuine inline-dictionary page, and
`decision-system.js` is excluded because its `_t(key, en, el)` picks a
language-correct fallback itself.

---

## Content authoring: the scenario catalogue

### The file layout and the build step

`ar-app/scenarios-data.js` is the **canonical, hand-maintained source of
truth** and is *not loaded by any deployed page*. `scripts/build-scenarios.mjs`
splits it into three files that are:

```
ar-app/scenarios-shared.js    header + CEFR content model template + helpers + empty root
ar-app/scenarios-hvac.js      window.SCENARIOS_DATA["hvac-refrigeration"]
ar-app/scenarios-tourism.js   window.SCENARIOS_DATA["tourism"]
```

`hub.html`, `index.html`, `scene-viewer.html` and `student-progress.html`
each load all three, in that order; all three are in the service worker's
install list (`ar-app/sw.js` `CACHE_FILES`).

The splitter is **line-anchored, not a parser**. `findSplitPoints` requires
the lines below to exist verbatim:

```
const SCENARIOS_DATA = {          // at column 0
  "hvac-refrigeration": {         // exactly two leading spaces
  "tourism": {                    // exactly two leading spaces
  },                              // sector close (or `  }` for the last)
};                                // at column 0
```

Reformatting the canonical file's indentation breaks the build with
`build-scenarios: failed to locate "<point>" in source`. `buildSector` also
throws `unexpected sector end line: "…"` if the closing line is neither
`  },` nor `  }`.

```bash
node scripts/build-scenarios.mjs           # rewrite the three outputs
node scripts/build-scenarios.mjs --check   # CI gate; exit 1 on drift
```

`--check` runs in `.github/workflows/tests.yml` and in
`.github/workflows/firebase-deploy.yml`. **Never edit the split files** —
`docs/OPERATIONS.md` says the same.

### What ships today

| Bucket | Scenarios | Locations each | Decision points |
|---|---|---|---|
| `hvac-refrigeration` | 7 (`week0-ministry-01`, `hvac-refrigeration-01`…`-06`) | 2 | 2–3 |
| `tourism` | 7 (`week0-ministry-01`, `tourism-01`…`-06`) | 2 | 2–3 |

The buckets also hold the library's **extension scenarios**, outside the
six-week sequence and outside the table: today `tourism-x1` (*Four Out of
Ten: Answering an Online Review*, two stations, three decision points) in
`tourism` and `hvac-refrigeration-x1` (*The Commissioning: New Cold-Room
Installation*, two stations, two decision points) in `hvac-refrigeration`. See *Extension scenarios* below.

`week0-ministry-01` is the shared training scenario and **exists in both
buckets** — every consumer that walks the catalogue must therefore either
de-duplicate by id (the hub's dropdowns use a `seen` set) or deliberately
not `break` after the first hit (`app.js` `loadCustomScenarios`, so a
published edit replaces every copy).

### Scenario-level fields

From `week0-ministry-01` (`ar-app/scenarios-data.js`):

```jsonc
{
  "id": "week0-ministry-01",
  "version": "1.0.0",
  "sector": "Training",
  "specialization": "Onboarding",
  "templateType": "guided-protocol",
  "practice": true,               // week-0 only: never locked, not counted as a week
  "week": 0,
  "name":        { "en": "…", "el": "…" },
  "description": { "en": "…", "el": "…" },
  "narrativeFlow": "linear",
  "targetLevel": "A2-B1",
  "estimatedDuration": 45,        // minutes; drives per-station time on the print kit
  "groupSize": { "min": 3, "max": 4 },
  "scaffoldingLevel": "high",
  "languageFocus": [ … ],
  "characters": [ … ],
  "collaborativeRoles": { … },
  "groupSizeAdaptation": { … },
  "locations": [ … ],
  "decisionPoints": [ … ]
}
```

Load-bearing in shipped code: `id`, `week`, `practice`, `name`,
`description`, `specialization`, `groupSize`, `estimatedDuration`,
`locations`, `decisionPoints`. `scenario.practice === true` makes the card
never lock (`app.js` `loadScenarioList`), excludes it from the "every week covered"
course-completion check (`_courseComplete`), and gates a practice-only briefing
(`_renderTrainingGuide`). `scenario.extension === true` marks library content outside the
sequence (next section).

### Extension scenarios (the library)

The manuscript's inventory is twelve scenarios, six per specialisation, plus
training; the content gaps the formative participants named are answered by
**extension scenarios**: catalogue entries with `"extension": true` and **no
`week`**, authored in the full built-in shape (two stations, four roles,
six-facet perspectives, judgement + Finding Builder clues with authored
feedback, HIGH and LOW writing scaffolding with a worked example, CEFR
variants and tiers). The mechanism is data-driven, so a second one needs only
its data, its scene configs and art, and their registration:

| Where | What it does with `extension: true` |
|---|---|
| canonical header → `scenarios-shared.js` | `isExtensionScenario(s)`; `getScaffoldingWeekForScenario(s, classWeek)` — a sequence scenario's own week, an extension's the class's current week (0–6), week 1 when no class week is known |
| hub My Classes → Session | listed after the weeks in an optgroup *Library — outside the six-week sequence*; the week pre-selection and `mcV2ResolveScenarioForWeek` never pick one |
| hub Content Library lists, printed set | labelled *Library* in place of *Week n* (`scenarioLibraryLabel`), on the sheets too («Βιβλιοθήκη»), which print the fuller (HIGH) support, since the set is not tied to a class; a second entry of the print list, *weeks 4–6, lighter support* (`printLevel: 'low'`), prints the LOW sheets a class in weeks 4–6 writes on in the app, so its paper teams match its AR teams |
| hub grading mirror | the level is the selected class's week |
| live dashboard | `_resolveScenarioForClass` never picks one |
| `app.js` | the live session drops into it like any scenario; the picker lists it (labelled *Library*) only when the session names it or no teacher runs the device (guest, demo, revision); `_courseComplete` skips it; the writing screen runs at the class week's level |
| `ar-hotspots.js` | the card thumbnail is the first station's `sceneImage` |

It is graded, logged and exported like curricular content: LA records the
class's week as the session week (so the export's scaffolding level is the
one served), and the id (`<subject>-x<n>`) parses as no week in
`extractWeekNumber`. The suite's inventory pins (124 observation tasks, 63
tags, the 24 HIGH templates, 132 vocabulary links, the answer-key figures)
leave extension scenarios out explicitly;
`tests/unit/extension-scenarios.test.mjs` holds every extension scenario to
the same rules and checks it is reachable from the library and absent from
week sequencing.

**Authored but never read off a scenario or location object** — grep across
`ar-app/` for `.<field>`, all `.js` and `.html`, excluding the generated
scenario files: `collaborativeRoles`, `groupSizeAdaptation`, `languageFocus`,
`targetLevel`, `templateType`, `narrativeFlow`, `scaffoldingLevel`, `sector`,
`version`, plus location-level `keyDiscovery`, `transitionHook` and
`markerId`. Two of the fields do appear elsewhere under the same name and
are easy to mistake for readers: `narrativeFlow` is read off the hub's
`TEMPLATE_DEFINITIONS` entries (`hub.html`), and
`markerId` is read off an AR marker-detection event against a hardcoded
two-entry map (`js/dialogue-system.js`) — neither touches the catalogue.
`scaffoldingLevel` is likewise a live session/metrics field in the analytics
modules, unrelated to the authored one. Note `collaborativeRoles` uses a
*third* bilingual convention — `title` + `titleEl`, `description` +
`descriptionEl` suffixes — which no reader implements.

**Character `role` titles are `{ en, el }`** like the character's
`description`, with the Greek title agreeing in gender with the character
(`Ιδιοκτήτρια Εστιατορίου`, `Διευθυντής Εστιατορίου`). The two readers take a
pair or a teacher's plain string: `scene-viewer.html` (the Characters panel
card and the greeting's `localized`) resolves the active language, and the
hub's scenario editor (`renderEditCharactersList`) shows the English, the
language the content is written in, whatever the hub's language; editing the
field there stores the teacher's plain
string in place of the pair. No other page reads `.characters`;
`tests/unit/bilingual-scene-content.test.mjs` keeps that list and both
readers pinned.

**A character's Greek name is `nameEl`**, beside the English `name`, in the form
the story's Greek texts use; the Characters panel, the character's own line and
the guide's header show it on a Greek screen. A guest from abroad has none, as
the Greek texts keep the Latin name. A teacher who renames a character in the
story form drops it (`updateEditCharacter`).

### CEFR content model

Every built-in scenario declares `cefrVariants`, mapping the four CEFR
reference levels to `{ vocabularyTier, scaffoldingMode, supports: { wordBank,
sentenceStarters, examples, hints } }`:

```jsonc
"cefrVariants": {
  "A1": { "vocabularyTier": "A2", "scaffoldingMode": "full",      "supports": { "wordBank": true,  "sentenceStarters": true,  "examples": true,  "hints": true } },
  "A2": { "vocabularyTier": "A2", "scaffoldingMode": "full",      "supports": { "wordBank": true,  "sentenceStarters": true,  "examples": false, "hints": true } },
  "B1": { "vocabularyTier": "B1", "scaffoldingMode": "collapsed", "supports": { "wordBank": true,  "sentenceStarters": false, "examples": false, "hints": true } },
  "B2": { "vocabularyTier": "B2", "scaffoldingMode": "minimal",   "supports": { "wordBank": false, "sentenceStarters": false, "examples": false, "hints": false } }
}
```

That is the weeks 1–3 profile (and `CEFR_VARIANTS_TEMPLATE`, which a
teacher-made scenario falls back to, level by level). The weeks 4–6
scenarios open sentence starters at B1 (the template is withdrawn there); the
training scenario opens every support up to B1 and keeps the hints at B2.
The level in force is the **class's**, set by the educator in the hub
(`classes[i].cefrLevel`, absent is B1; see `02-teacher-flow.md`);
per-learner levels are specified in the model and not implemented.

`supports` says which writing supports **start shown**; the week's two-level
fade decides which are **allowed** (`ResearchConfig.getScaffoldingFeatures`):
HIGH shows the template, the word bank visible and the worked example
available; LOW withdraws the template, hides the word bank (revealable) and
offers no example; NONE (the Same tool study without scaffolding) allows nothing. The fade fixes the word bank's starting state in both
phases, so `supports.wordBank` does not override it. `app.js`
`_resolveWritingSupports` combines the two; the student toggles each allowed
support, and each toggle is logged (`writing_support_toggled`).

Helpers in the shared header, all on `window`: `getCEFRVariantsForScenario`,
`getCEFRVariant(scenario, level)` (unknown level → B1),
`getCEFRWordBankTerms(location, tier)` (the entries at or below the tier, an
untiered entry at every tier, the location's easiest entries when none
qualifies, then helper words up to six, see "Helper words"), `isCEFRVariant`, `CEFR_LEVELS`, `CEFR_DEFAULT_LEVEL`, and
`getSentenceStartersForTask(task)` (the sentence starters for the task's
`genreFamily`, see "Writing task, scaffolding and answer keys").
`tests/unit/cefr-content-model.test.mjs` holds the coverage: all four levels
on every scenario, a tier on every vocabulary entry, an example on every
HIGH-week task.

### Location-level fields

Two locations per scenario ("stations"). Canonical shape:

```jsonc
{
  "id": "calibration_office",
  "order": 1,
  "name":        { "en": "…", "el": "…" },
  "type": "interior",
  "description": { "en": "…", "el": "…" },
  "markerId": "marker_week0_office",
  "sceneImage": "images/scenes/week0-ministry-01_calibration_office.svg",
  "characterId": "inspector_pixel",
  "content": {
    "introduction": { "en": "…", "el": "…" },
    "scenario":     { "en": "…", "el": "…" },
    "arContent":    [ { "type": "info_panel", "id": "…",
                        "title": {en,el}, "content": {en,el},
                        "position": {x,y,z},
                        "style": "alert|info|warning|success" } ],
    "hotspots":     [ … ],
    "vocabulary":   [ … ],
    "roleInstructions":     { "navigator": {en,el}, … },
    "roleExclusiveInfo":    { "navigator": {en,el}, … },
    "narrativePerspectives":{ "navigator": { "timeframe": {en,el},
                                             "witness":   {en,el},
                                             "scene":     {en,el},
                                             "keyDetail": {en,el},
                                             "emotionalTone": "…",
                                             "arVisuals": { … } }, … },
    "timelineOrder": ["navigator","narrator","recorder","critic"]
  },
  "keyInformation": [ {en,el}, … ],
  "writingTask": { … },
  "keyDiscovery":   { "en": "…", "el": "…" },
  "transitionHook": { "en": "…", "el": "…" },
  "timelineOrder": [ … ]
}
```

`timelineOrder` is authored in two places: 22 of the 28 locations carry it at
the location level, 6 under `content`. `js/rashomon-narrative.js`
`_getTimelineOrder` prefers `content.timelineOrder`, falls back to
`location.timelineOrder`, then to its own default order.

A hotspot (the unit of AR/paper evidence):

```jsonc
{
  "id": "inspectors_clipboard",
  "label":             { "en": "…", "el": "…" },
  "observationPrompt": { "en": "…", "el": "…" },
  "position": { "x": 0, "y": 1.0, "z": 0.4 },   // AR space
  "sceneX": 48, "sceneY": 62,                    // percent, illustration space
  "visualStyle": "info|alert|warning|neutral",
  "roleVisibility": ["navigator","narrator","recorder","critic"],
  "expectedDiagnosis": { "en": "…", "el": "…" },
  "reportFieldKey": "signature_boxes",
  "required": true,
  "vocabularyLink": "calibration"
}
```

Notes an author needs:

- **`roleVisibility` is the asymmetry.** A hotspot listing fewer than all
  four roles is role-gated. The printed set collapses gating for the symmetric
  arm at one point (`generateCaseMats`,
  `if (symmetric) items.forEach((it) => { it.roles = null; });`), after which
  every item is the whole team's.
- **`roleExclusiveInfo` is the graded ground truth.** `app.js`
  `extractRequiredInfoElements` reads
  `location.content.roleExclusiveInfo || location.roleExclusiveInfo` and
  mines "distinctive, largely language-invariant tokens" from **both** the
  `en` and `el` text (`_extractKeyTerms`) — proper nouns, numbers,
  times, codes, quoted phrases — as the terms a report must integrate. The
  sentence on what the card does not show gives none. A
  location that yields **zero** requirements falls silently into a
  length-only scoring fallback; `tests/unit/scenario-grading-data.test.mjs`
  asserts every shipped location yields at least one, with non-empty terms.
  The report check looks for a term with `answer-match.js` `usesDetail`, in every
  form in which students write it ("8 minutes" for 8-minute, "4700" for €4,700),
  one blank at a time, without the date and the names at the head and foot of
  the form. `tests/unit/report-uses-the-cards.test.mjs` holds what students
  write for each card of every built-in station: a new story adds its two rows.
- **`vocabularyLink` is a display string, not a key.** The AR surfaces print
  it raw (`scene-viewer.html` `findingText`/`renderJudgment`,
  `ar-overlay.js`). The catalogue carries **132** `vocabularyLink` values,
  and **43** of them name a term no word bank defines when resolved against
  the scenario-wide corpus the printed set pools. The set prints the term
  either way and adds a gloss only when one resolves (`chipFor`);
  `tests/unit/kit-vocab-chips.test.mjs` pins `total` at exactly 132 and
  the unresolved count as a **ceiling** (`unresolved <= 48`), not an
  equality, so a new bad link cannot slip in unnoticed. 43 is what the
  shipped catalogue measures (the comment beside `chipFor` says so too);
  48 is the ceiling, not a count.
- **`keyInformation`** is the only source for the "key information" panel —
  `app.js` `renderKeyInformation` returns `''` when a location has none.
- **`keyDiscovery`, `transitionHook`, `markerId`, `marker`** are authored
  throughout and read off no location object anywhere in `ar-app/` — see the
  scenario-field note above for the `markerId` lookalike.
- **`sceneImage`** is the illustration the AR page renders
  (`scene-viewer.html`) and the printed set shows on its first side when the
  teacher has built no scene.

### Scene configs: overlay tags and authored feedback

The AR scene configs (`ar-app/js/ar-scenes/*.js`, shape in
[05-ar-runtime.md](05-ar-runtime.md)) sit outside the catalogue but carry
learner text under the same rule:

- **Overlay tags** — `mark.text` is `{ en, el }` on all 63 built-in tags
  of the twelve scenarios and training (and on every extension scene's tags)
  (`ar-overlay.js` `markText` resolves it; `setLang` repaints it in place).
  The Greek stays about as short as the English: capitals without tonos, the
  abbreviations a Greek technician or receptionist writes (`ΕΚΠΡΟΘΕΣΜΟ · 8 Μ.`,
  `ΑΝΑΜΟΝΗ ΔΙΑΚΟΠΤΗ 63A`, `ΚΛΗΣΗ ΥΠΕΥΘ. ΝΥΧΤΑΣ;`). A tag made only of codes,
  numbers and proper names keeps the English form (`E07 · 00:23`,
  `23:15 HARRINGTON`). A tag never prints its own cloze answer, in either
  language.
- **Authored feedback** — each of the 124 observation tasks pairs a
  two-option `judge` with a three-word `note` cloze, and every wrong choice
  carries `why: { en, el }`: the wrong judgement option
  (`judge.opts[i].why`) and both cloze distractors (`note.options[i].why`),
  in one shape so one renderer reads both. Style: one or two short sentences
  saying what the choice would mean, then `— but` the evidence in the scene
  (Greek `το «…» σημαίνει / θα σήμαινε … — όμως …`). The feedback points to
  the right idea and never prints the withheld word (a judgement's feedback
  may quote its own label).

`tests/unit/bilingual-scene-content.test.mjs` fails when any tag, cloze
distractor or wrong judgement option lacks a non-empty `en` and `el`, when
the Greek copies the English, or when feedback or a tag prints the cloze
answer.

### Writing task, scaffolding and answer keys

```jsonc
"writingTask": {
  "type": "diagnostic_notes",
  "genre": "Calibration slip",
  "genreFamily": "report",                        // report | reply | note, see below
  "instruction": { "en": "…", "el": "…" },
  "instructionWithoutForm": { "en": "…", "el": "…" },  // optional, see below
  "languageAim": { "en": "…", "el": "…" },        // optional, see below
  "scaffolding": {
    "high": {
      "template": "MINISTRY OF AUGMENTATION — CALIBRATION SLIP\n\nTeam name: _______________\n…\n[ ] All four roles shared their report piece",
      "answers": [ null, null, { … }, … ],       // one entry per ___ blank
      "hints":   [ {en,el}, … ],
      "example": "MINISTRY OF AUGMENTATION — CALIBRATION SLIP\nTeam name: Team Delta\n…"
    },
    "low": { "hints": [ {en,el}, … ] }
  }
}
```

Which level renders is decided by **week, not condition**:
`ResearchConfig.getScaffoldingLevel` (`ar-app/js/research-config.js`) —
week 0 → HIGH, weeks 1–3 → HIGH, weeks 4–6 → LOW. There is no MEDIUM. The one
exception is the Same tool study, where the condition decides: HIGH or NONE in
every week but training. A class of it can therefore reach the form of any week,
so every built-in story needs one.

**Language aim.** With the template on screen the task line shows the
instruction's first sentence only (`app.js` `_renderTaskInstruction`), so a
task whose later sentences ask for a kind of language carries that aim in
`languageAim`, bilingual like the instruction, and the line under the first
sentence shows it (owner's decision of 18 December 2026, seam
`LANGUAGE-AIM`). Where the instruction says it in a sentence of its own, the
aim quotes that sentence word for word (`hvac-refrigeration-01` station 2,
`hvac-refrigeration-02` both stations); the two `tourism-x1` stations, whose
instruction names the language only within a longer sentence, carry an aim
drawn from it and from their hints. The printed set's report side prints the
aim under the task where the form prints, unless the printed instruction
already holds it (`generateCaseMats`). Without the template the whole
instruction stands and no aim line is added.
`tests/unit/writing-language-aim.test.mjs` holds it.

**Without the form.** Four tasks ask the team to complete a form or a record
(`hvac-refrigeration-01`, `hvac-refrigeration-x1`, `tourism-01` and
`tourism-03`, first station each). The Same tool group without scaffolding has
no form, so there the page shows `instructionWithoutForm` in its place ("Write
the incident report …", the rest word for word). A new task that speaks of a
form needs one too (`tests/unit/same-tool-study.test.mjs`). An instruction that
a teacher rewrote is shown as they wrote it.

**Sentence starters.** The writing supports' starters follow the task's
genre (owner's decision of 18 December 2026, seam `STARTERS-BY-GENRE`).
`genreFamily` names it: `report` (a fault, inspection or incident report),
`reply` (a reply or message to a customer or guest) or `note` (an internal
note: a handover, a brief, a plan, a message to a manager or colleagues).
The lists are kept in one place, the shared header of `scenarios-data.js`
(`SENTENCE_STARTERS_BY_GENRE`, with `SENTENCE_STARTERS_GENERAL` for a task
without a genre: a teacher-made task, the training scenario's licence form),
and read through `getSentenceStartersForTask(task)` by `app.js`
`getSentenceStarters` and by the printed set's report side. They are
English, name no fact of any station, and hold eight starters each, as the
general list does, so `sentenceStartersCount` is the same for every task.
Where they are offered and whether they start open is unchanged (the fade
and the class's CEFR level). `tests/unit/sentence-starters-by-genre.test.mjs`
holds the lists, the tags and both readers.

**Worked examples.** Every HIGH-week task (weeks 1–3, both sectors, both
stations) and the training scenario's two tasks carry
`scaffolding.high.example`: one short model text, 60 to 110 words, in the
task's genre and under the task's own headings. It is English only (the
target language); the panel's label and note are bilingual
(`writing.supports.example`, `writing.supports.exampleNote`). Each model is
written for a **similar case** in the scenario's world (another client,
another guest, another unit), so it shows the moves of the genre without
handing over the station's own answers. Weeks 4–6 tasks carry none: the
fade offers no example under lighter support.

**Template grammar** (parsed by `app.js` `renderStructuredTemplate`, ported
into `ar-app/js/answer-key.js` `blankLabels`, and produced by
`ar-app/js/template-block-editor.js`):

| Token | Renders as |
|---|---|
| a run of 3+ `_` | a text input (one *answer entry* each) |
| `[ ]` / `[X]` | a checkbox |
| a run of `═` | a horizontal rule |
| `Label: ___` | a labelled field |
| any other line | a heading / prose |

The aria-label a student hears for a blank is the prose immediately before
it on its line; failing that, the most recent label seen; failing that,
`Fill in the blank N`. The teacher's grading mirror derives the *same*
labels, so drift here shows the teacher a different field name from the one
the student heard.

**`answers` must align 1:1 with the blanks, in template order.** `null`
means an open blank (no single right answer). A non-null entry carries
**exactly one** of `accept` / `num` / `range`, plus a bilingual `hint`:

```jsonc
{ "accept": { "en": ["4","four"], "el": ["4","τεσσερ"] },
  "hint":   { "en": "Count the signature boxes…", "el": "Μετρήστε…" } }
{ "accept": { "en": ["was not informed"], "el": ["δεν ενημερώθηκε"],
              "also": ["not told","nobody told"] }, "hint": {en,el} }
{ "num":   { "value": 22, "tol": 1 }, "unit": "bar", "hint": {en,el} }
{ "range": { "min": 2, "max": 4 },    "unit": "°C",  "hint": {en,el} }
```

`accept.en` and `accept.el` are the answer as people read it: the teacher's
key, the printed key, the student's result, the hub's editor and the demo take
it from there. `accept.also` (optional) holds everyday wordings of the same
answer that only the check takes. A wording that also fits the opposite or
another fact of the station carries the words that tell the two apart ("not
told", not "told"), or the mark of its place: `^planning` counts only where it
opens a clause and `it works$` only where it closes one, so "good planning" and
"it works badly" do not count. Write into the list only what a text, a clue or
the picture of that station states.
When a teacher corrects an answer in the hub, its `also` list goes, so the
corrected answer stands alone.

The matcher (`ar-app/js/answer-match.js`) also reads the following as the keys
write them, so a key needs one form of each:

- a date: `15 march` takes 15th March, the 15th of March, March 15, March the
  15th, 15-March and Mar 15;
- a clock time: `15:00` takes 3 pm, three p.m., 3:00, three o'clock, at 3 and
  3 in the afternoon. "At night" is before midnight for 6 to 11 and after it for
  12 to 5. A span ("from 2 to 3 pm") is read as typed, not as a single time;
- short forms ("wasn't", "can't"), a hyphen between two letters, "minus 17", and
  a count in words with ago, late or left after it.

"I do not know", "I am not sure" or "no idea" (δεν ξέρω, δεν γνωρίζω, δεν είμαι
σίγουρος, δεν έχω ιδέα) in the present tense is left out before the check, in
number blanks too, and with it a clause that it opens ("if it is dirty", "about
the drain", «αν …»), up to a full stop, a dash, a "but" or a comma that no "if"
follows. What comes with "why" stays, since it states the fact, and so does an
answer after the phrase ("not sure, 22 bar"). What a person of the story did not
know stays an answer. A blank for what is not known yet has `"asksUnknown": true`
beside its key; there only the phrase itself is left out.

`tests/unit/scenario-grading-data.test.mjs` asserts the shape across the
whole catalogue (blanks counted as `/_{3,}/g`), plus that the split sector
files carry `answers` arrays `JSON.stringify`-identical to the canonical
file's, plus tripwires: exactly 28 high templates, ≥300 blanks, ≥200 answered
blanks — today 28 / 442 / 280. **Bump the 28 deliberately
when you add or remove a scenario.** (It was 24 until the two HVAC stories of
weeks 5 and 6 got their forms with the "Same tool" study type, whose group
with scaffolding writes on a form in every week.)

`ar-app/js/answer-key.js` `buildMirror` refuses to render a key at all when
`blankLabels(template).length !== answers.length` — an off-by-one key beside
a team's report is worse than no key. It is also fail-closed on
reconstruction: it walks the static prose runs between blanks and returns
`null` rather than a guess when the report cannot be aligned with certainty.

### The answer-matching rule

`ar-app/js/answer-match.js` is the single implementation shared by the
student's live grade (`cases-framework.js`, loaded by `index.html`) and the
teacher's mirror (`answer-key.js`, loaded by `hub.html`). It normalises
case, strips diacritics (NFD), folds final sigma `ς`→`σ`, and collapses
whitespace. The matching rule an author must author against:

- A **numeric** alternative matches the whole numerical token. A delay of
  45 minutes cannot be inferred from the time 09:45. A signed reading keeps
  its sign. Numeric and range keys compare both endpoints and check any
  recognised units, with the printed unit assumed when none is typed.
- A **Latin alternative of ≤3 characters** must match a **whole word** —
  every such entry in the catalogue is a complete word or acronym (`no`,
  `id`, `av`, `hot`, `spa`, `vip`, `mcb`).
- **Anything else** must match at a **word start**, so prefix stems work in
  both scripts. Greek inflects heavily and stems are a deliberate authoring
  tool: `ζεστ` catches ζεστός/ζεστή/ζεστό, `νερ` catches νερό, `comm`
  catches commissioning.
- A **hyphen between two letters** reads as a space, in the key and in the
  answer: `wake-up` and `wake up` are one key. A key written with the hyphen
  also takes the words joined ("wakeup"). A hyphen beside a digit stays a
  range, a minus sign or part of a code (`2-4`, `-18`, `ma-45`).
- An answer that fails as typed is read once more with its **dates, clock
  times and short forms** written as the keys write them: "the 15th of March"
  is 15 march, "3 p.m." and "3:00" are 15:00, "wasn't" is was not. Author a
  date as `15 march`, a time as `15:00` and a denial with `not`.
- Word boundaries use `\p{L}\p{N}`, never `\w` — `\w` is ASCII-only and
  would treat every Greek letter as a boundary.
- **Known residual, deliberately not fixed:** negation. `"not hot"` still
  matches an accept list containing `hot`. Detecting negation across EN and
  EL reliably would risk marking correct answers wrong.

`accept.en` and `accept.el` are concatenated — students may mix languages —
so an alternative in either list matches a value in either language.

Two suites hold the two graders together:
`tests/unit/grading-answer-key.test.mjs` compares them across the authored
corpus plus tidy near-misses, and `tests/adversarial-grade-agreement.mjs`
(run by `npm run test:adversarial`, which also runs
`tests/adversarial-mirror.mjs`) pushes values designed to fall in the cracks —
accent forms, final sigma, comma decimals, embedded numbers, unit suffixes,
substring boundaries. A disagreement means a teacher sees a green tick on a
blank the auto-grade counted wrong, on the screen that decides marks.
`tests/unit/answer-match-boundaries.test.mjs` pins the boundary rule
itself.

### Vocabulary and the pronunciation dictionary

Two files, two shapes, and a hard coverage rule between them.

**In the scenario** (`location.content.vocabulary[]`):

```jsonc
{ "term": "calibration",                          // a bare string, NOT bilingual
  "cefr": "B2",                                   // the drafted CEFR tier: A2 | B1 | B2
  "definition": { "en": "…", "el": "…" },         // bilingual
  "example": "The team passed calibration by …",  // a bare string
  "pronunciation": "/ˌkælɪˈbreɪʃən/" }
```

The station's word card (`ar-app/js/briefing-v3.js` `words`) shows the term, the
definition and, only in a story whose reports have no answer key, the
`example`. The examples of the ready stories use words that their keys accept,
so they stay off the card there and in a teacher's copy (`showsExamples`).

`cefr` is the term's vocabulary tier, which the writing word bank filters on
(a class sees the terms at or below its level's `vocabularyTier`). Every one
of the 180 entries of the twelve scenarios and training carries one (as
does every extension scenario's entry), and a term shared by two scenarios carries the
same tier. **The tiers are drafted** — judged as a general-English learner
meets the word, a compound at the level of its hardest part, a specialised
technical sense at B2 — **and await an EFL specialist's review** before they
are cited as validated.

No location leaves a class at B1 or below with B2 terms only. The two
stations that did, `hvac-refrigeration-02`'s machinery room and
`hvac-refrigeration-03`'s customer station, carry two B1 support terms each
since the owner's decision of 18 December 2026 (seam `WORD-BANK-B1`): "error
code" and "warning", "salesperson" and "service call", words of the
station's own text that no blank of its report key accepts. Their A1, A2
and B1 classes get those two terms, a B2 class all six.
`tests/unit/word-bank-below-b2.test.mjs` holds it.

**Helper words** (`writingTask.helperWords[]`, since 1 January 2027, seam
`WORD-BANK-SIX-WORDS`) fill the word bank up to six words
(`CEFR_WORD_BANK_FILL`) for a class at any level:

```jsonc
{ "term": "moisture", "cefr": "B1", "el": "υγρασία" }   // cefr: A2 | B1; el: short Greek
```

The easier a class's level, the fewer terms it has below it: at B1, ten of the
twelve refrigeration stations of weeks 1–6 gave one or two words. Helper words
are everyday words of the station's own text which no blank of its scenario
accepts. They come after the terms, the class's own level first. They are not
vocabulary: the station page, the dictionary, the glossary and every measure of
vocabulary use leave them out. Their levels are those of a published list (A1
counts as A2): The CEFR-J Wordlist Version 1.5. Compiled by Yukio Tono, Tokyo
University of Foreign Studies. Retrieved from
http://www.cefr-j.org/download.html. A word can be easier as a noun than as a
verb, or the other way round: it has the level of the easier kind, and where its
station uses the other kind, its Greek names both, the verb first (`promise`:
`υπόσχομαι, υπόσχεση`). On a Greek page each word of the bank shows its Greek, a
term's from the dictionary; the printed report sheet has the helper words on one
line under the terms. A teacher edits them in the story editor ("Simple words for
the word bank"); a teacher's own has no level and is offered to every class.
`tests/unit/word-bank-every-level.test.mjs` holds it.

**In the dictionary** (`ar-app/js/vocab-spec.json`, 180 `dict` entries for
the twelve scenarios and training, plus the extension scenarios' new terms):

```jsonc
"condenser": {
  "en": "condenser",
  "el": "συμπυκνωτής",
  "ipa": "/kənˈdɛn.sə/",
  "def": { "en": "The component that releases heat …",
           "el": "Το εξάρτημα που απελευθερώνει …" }
}
```

The file also carries `$schema`, `$version` (2), `$how-to-use`, and
`location-targets` — 14 entries mapping `<sector>-<scene>-loc<N>` to slug
lists: the ten seed entries, and one per extension station keyed
`<scenario id>-loc<N>` (`hvac-refrigeration-x1-loc1`/`-loc2`,
`tourism-x1-loc1`/`-loc2`) with that station's authored vocabulary, in
authored order (owner's decision, 30 October 2026). `location-targets` is read
by `ar-app/analytics/la-module.js` `_getSectorVocabulary`, which
pools every key whose prefix matches the sector (`hvac-` / `tourism-`) into
the professional-vocabulary wordlists used for learner-text analysis, and by
its two mirrors, `scripts/px-fixtures.mjs` and `ar-app/js/demo-walkthrough.js`
`vocabularyMetrics`. It is **not** the per-location target list the
`$how-to-use` note describes.

The dictionary is fetched at boot with `{ cache: 'no-cache' }` by
`app.js` `_loadVocabSpec` and by `scene-viewer.html`,
parked on `window.__vocabSpec`, and handed to
`MarsVocab.init({ dict, lang })`. `app.js` `_wrapVocabTargets`
then wraps the **first** occurrence per paragraph of each slug's `en` *and*
`el` surface form in a tappable `<span class="vocab-word" data-term="…">`.
Entries are sorted longest-surface-first so `service panel` beats `service`.
Greek surfaces need explicit boundaries because JS `\b` is ASCII-based
(the code uses a leading capture group plus a lookahead — no lookbehind, for
iOS Safari < 16.4).

On the way back from a station's scene (`?resume=ar`) the page is drawn before
the dictionary has arrived. `_loadVocabSpec` then draws again what reads it: the
station's opening line (`_renderScenarioText`) and the word bank's chips
(`_renderWordBank`). Anything new that reads `window.__vocabSpec` while a page is
drawn belongs there too.

`ar-app/js/vocab.js` renders the popover: term, IPA, `el` translation, the
language-selected `def`, a Speak button (Web Speech API, `u.lang = 'en-GB'`,
rate 0.72 when slow) and a "mark as known" toggle persisted under
`mars-vet:vocab-state-v1`. `ar-app/js/vocab-popup.js` `show()` defers to
`MarsVocab` when the term is in the dictionary and only falls back to its
own modal otherwise.

**The coverage rule** (`tests/unit/vocab-coverage.test.mjs`):

1. **Every `"term"` authored anywhere in `scenarios-data.js` must have a
   `dict` entry whose `en` matches it** (case-insensitively, trimmed).
   Add a term to a scenario and you must add it to `vocab-spec.json`, or
   the test fails.
2. Every dict entry must have: non-empty `en`; an `el` that actually
   contains Greek; an `ipa` delimited by `/…/`; a `def` with both `en` and
   `el`; and a kebab-case slug (`^[a-z0-9-]+$`).
3. **The dictionary's `def.en` must be the catalogue's `definition.en`
   verbatim** for every entry whose `en` matches a catalogue term — the
   definitions are research content and must be quoted, not re-authored.
4. A sanity floor (≥150 catalogue terms) so rule 1 cannot pass vacuously.

`tests/unit/vocabulary-focus.test.mjs` re-measures the same property
against the *split* files.

**The catalogue's own `pronunciation` field is read by nothing** — grep over
all of `ar-app/` finds no consumer. Only `vocab-spec.json`'s `ipa` reaches
the popover. Author both; only one ships.

### Decision points

Authored at scenario level (`scenario.decisionPoints[]`). All 35 carry a
`location`. The week-0 shape:

```jsonc
{ "id": "dp1_jammed_machine",
  "location": "calibration_office",
  "question": { "en": "…", "el": "…" },
  "options": [ { "id": "opt2_ask_teammates",
                 "text":        { "en": "…", "el": "…" },
                 "consequence": { "en": "…", "el": "…" } } ],
  "correctAnswer": "opt2_ask_teammates",
  "explanation": { "en": "…", "el": "…" },
  "feedbackByOptionId": { "opt1_…": {en,el}, … } }
```

Later weeks add fields the week-0 shape does not show (`order`, `trigger`,
`learningFocus`, `discussionQuestions`, `votingEnabled`, `requiredConsensus`,
`timeLimit`, `stakeholderApproval`; options gain `label`, `isOptimal`,
`riskLevel`, `consequences`). Whether each is read is not documented here.

The prompt itself is authored **four different ways** across the catalogue,
and `ar-app/js/decision-text.js` is the single resolver both the AR arm and
the printed kit call:

```
{ question: {…} }                      week 0
{ prompt:   {…} }                      weeks 1-2
{ title: {…}, description: {…} }       weeks 3, 5, 6 (hvac)
{ title: {…}, situation:   {…} }       weeks 4-6
```

`build(dp)` returns `question` → `prompt` → `title` joined to
`situation`/`description` with ` — ` → whichever exists → `{en:'',el:''}`.
The join is **per language, never across languages** (`joinI18n`). The file
exists because the print kit previously resolved only the first two shapes
and silently dropped 23 of the catalogue's 35 decision points — every one in
weeks 3–6, in both subjects. That is a confound on the medium variable, not
a print bug. Prefer `question`/`prompt` for new content; if you use
`title` + body, verify both surfaces.

### Legacy shapes and the normaliser

Four locations still use the original authoring shape:
`hvac-refrigeration-05` and `hvac-refrigeration-06`, both stations each.
They put `vocabulary` and `roleSpecificInstructions` at the **location**
level rather than under `content`, and write `writingTask.prompt` / `.genre`
instead of `.instruction` / `.type`, and `scaffolding.low.promptQuestions`
instead of `.hints`. The normaliser also maps `.lowScaffolding` and
`.highScaffolding`, which a copy saved by a teacher may still hold.

`ar-app/js/scenario-normalize.js` repairs them, idempotently (every branch is
`if (!modern && legacy)`), mutating in place:

| Legacy | Canonical |
|---|---|
| `location.vocabulary` | `location.content.vocabulary` |
| `location.roleSpecificInstructions` | `location.content.roleInstructions` |
| `writingTask.genre` (slugified) | `writingTask.type` (else `'writing_task'`) |
| `writingTask.prompt` | `writingTask.instruction` |
| `writingTask.lowScaffolding` / `.highScaffolding` | `writingTask.scaffolding.low` / `.high` |
| `scaffolding[level].promptQuestions` | `scaffolding[level].hints` |

It is a **file** rather than a method because `hub.html` — which generates
the paper arm's printed set — does not load `app.js`. Before it existed, the
paper arm's HVAC kit for weeks 5–6 printed with no writing task, no
scaffolding hints, no role task steps and no words: a manipulation
failure on one of the two independent variables. Both callers run it:
`app.js` `_normalizeScenarioShape` (a thin delegate) and
`hub.html` (`generateCaseMats`) before generating the kit. Three other defensive
special-cases for the same shape remain in `condition-system.js` (×2) and
`js/brief-model.js` (it reads both shapes, as `briefing-v2.js`, which it replaced,
did); a **fifth inline copy is what the file exists to prevent**.

Prefer authoring in the canonical shape. The normaliser is a repair, not a
supported alternative.

---

## The printed set

The paper conditions get a printed set from the Content Library →
Print Materials pane: four sides of A4 for each station and one sheet for the
teacher ([02-teacher-flow.md](02-teacher-flow.md) has what is on each side).
Three explicit controls, none inferred from the selected class (the pane is a
subtab, so the selected class need not be the class being printed for):

| Control | Default | Feeds |
|---|---|---|
| `#print-lang-select` | `en` | `cardLang` — the set's own words and content resolution |
| `#print-mech-select` | `ASYMMETRIC` | a card for each role vs one sheet for the whole team |
| Print buttons | the team's sheets, the teacher's sheet | `CM_SUBSETS` |

The set's own words are its own bilingual table, `CM_LABELS`
(`{ key: {en, el} }`). The sides that the team reads together speak to the
team (plural in Greek), a role's card to the one student who holds it
(singular, as the AR card does). The symmetric version has words of its own
(`shared*`, `sym*`): a sheet that everyone reads must not speak of a private
card. Role names and colours live in `CM_ROLE_META`.

Three helpers shape how authored content reaches paper:

- `tl(obj)` picks `obj[cardLang] || obj.en || obj.el || ''` and **escapes**
  at that single choke point — every teacher-authored field printed flows
  through it.
- `tlx = together(deAR(tl(obj)))` additionally rewrites the app's phrasing into
  its equivalent on paper, in both languages ("Open the AR view" → "Study
  the printed scene"; "Ανοίξτε την προβολή AR" → "Μελετήστε την τυπωμένη
  σκηνή"; Week 0's "The Recorder types" → "The Recorder writes"), and keeps a
  number and its unit on one line. **If you author new "AR view" phrasing, add
  its `deAR` pair**: `tests/unit/print-set-four-sides.test.mjs` fails on a side
  that tells a paper team of a view it does not have.
- `upper(s)` wraps in `text-transform:uppercase` rather than calling
  `toUpperCase()`, for the Greek tonos reason above.

Each station's report side prints that station's `content.vocabulary`, `term`
with the language-selected `definition`, for the whole team, as the app's word
list is open to every student. A question's chip takes its gloss from **every
location's** vocabulary, pooled for the scenario (`kitVocabByTerm`, `chipFor`),
since a clue may name a word of the other station.

---

## The in-hub authoring tools

Four distinct tools live in `ar-app/hub.html`, writing to three Firestore
collections. All scenario and scene documents are **owner-keyed**: the doc
id embeds the teacher's uid and the payload carries `ownerUid`, so a
teacher's edits reach only their own classes and the built-ins stay pristine
for everyone else.

| Tool | Produces | Written to |
|---|---|---|
| Story wizard (Create New Story) | a full scenario object | `customScenarios/{uid}__{scenarioId}` |
| Scenario editor (Edit Existing) | an edited copy of a built-in | `customScenarios/{uid}__{scenarioId}` |
| Scene Builder | a photo + hotspots, **plus** a scenario rewrite | `customScenes/cs__{uid}__{scenarioId}__{locationId}` and `customScenarios/…` |
| Subject manager | a bilingual subject | `subjects/{subjectId}` |

Each also mirrors its save into the hub's in-memory `SCENARIOS_DATA` and
repopulates the dropdowns, so print materials and class screens see it
without a reload. On the student side, `app.js` `loadCustomScenarios`
queries `customScenarios where ownerUid == <the joined class's
teacher>` as the app starts, and the lesson's own story by its name before
each lesson opens, and overlays by id — with no class link, no overlay at
all. It starts from the ready stories every time, so a copy that the teacher
has taken back does not stay.

### The story wizard

`collectStoryData()` (`hub.html`) reads the wizard form into a `story`
object; `storyToScenario(story)` converts it to the catalogue
shape; `publishStory()` validates and writes. The same conversion
backs preview, JSON export and publish, so what a teacher exports is what
students get.

What the form collects: title, subject, week; character cards
(`.char-name` / `.char-role` / `.char-description`); two scene cards
(`.scene-location` / `.scene-description` / `.scene-narrative` /
`.scene-character`); one **global** role-exclusive info box per role
(`#collab-navigator-info` …); decision points
(`.decision-question` / `.decision-options`, comma-split /
`.decision-location`); a writing task (`#writing-type` from a fixed 8-option
list, `#writing-instructions`, `#scaffold-high` + `-hints`, `#scaffold-low`
+ `-hints`); media rows; and vocabulary rows
(`.vocab-term` / `.vocab-definition` / `.vocab-example`).

Conversion rules worth knowing before authoring with it:

- **Everything is written English-only**: `name: { en: story.meta.title,
  el: '' }`, and the same `el: ''` for descriptions, scene text, decision
  questions and options, media captions and the writing instruction. The
  readers' `getText(obj)` is `obj[lang] || obj.en || ''`, and `''` is falsy,
  so a Greek student sees the English. **A wizard-published scenario is
  monolingual unless someone fills the Greek in afterwards.**
- **Publishing asks for what students cannot do without**: a title, at least one
  non-empty scene, a subject that exists in `SubjectsRegistry`, two options or
  more for each question, and something to write from: a `___` blank in weeks 1
  to 3, the writing instructions from week 4 on. A question without a right
  answer (a discussion) and a station without a scene are published.
- The single global role split is **mirrored into every location** as
  `content.roleExclusiveInfo`, or `null` when empty — `null` rather than
  `undefined`, because Firestore's `set()` rejects `undefined` outright and
  the minimal realistic story failed to publish.
- Decision points are emitted at the **root** `decisionPoints` field, not
  only under `collaboration` — every student surface reads the root one.
- The vocabulary lands on the **first** scene only. A row's example is optional,
  and students read it under the definition when they tap the word.
- The writing task lands on the **last** scene only.
- **LOW never carries a `template`** — a structured fill-in surface at LOW
  would *be* the HIGH condition. The Low Scaffolding textarea's lines are
  split and appended to `scaffolding.low.hints`, the one LOW surface
  students see.
- The scenario keeps the draft's id across edits and publishes, which is what
  makes republishing replace the stored story rather than add a second one.
  Its scenes stay. The teacher is asked before anything else that was written
  in it after the publish is lost, the Greek above all.

### Template blocks

`ar-app/js/template-block-editor.js` attaches an **opt-in** block builder
over the two HIGH-scaffolding textareas (`#scaffold-high`,
`#edit-scaffold-high`). Default mode is `Text`, so nothing changes unless
the teacher opts in. Blocks are typed — `heading`, `field`, `sentence`,
`checkbox`, `spacer` — and add / drag-reorder / ↑↓ / delete, serialising to
**the same text `app.js` already parses**: no new data model, no new
rendering path.

`parse` / `serialize` are pure and exported (with `attach` and `resync`, on
`window.TemplateBlockEditor`). `serializeBlock` is the template grammar in
one switch: `field` → `Label: ___`, `checkbox` → `[x] Label` / `[ ] Label`,
`spacer` → an empty line, `sentence` / `heading` → the line verbatim.
`parseLine` reads it back: blank → `spacer`, `^[ xX]` bracket → `checkbox`,
`^(.+?):\s*_{3,}\s*$` → `field`, any other line containing `___` →
`sentence`, else `heading`.

One trap it fixed and must keep fixing: `TemplateBlockEditor.resync(textarea)`
must be called when a caller sets `.value` programmatically (the hub loading
a *different* scenario into the same editor). `ctx.blocks` is re-parsed in
exactly one place — entering blocks mode — so without it a teacher already
in blocks mode kept editing the previous scenario's rows, and the next
`sync()` wrote them into the new scenario's template.

### The template gallery

`TEMPLATE_DEFINITIONS` (`hub.html`) holds six narrative templates
(Guided Protocol, Reconstruction, Parallel Worlds, Inheritance, Ripple,
Confluence) with `week`, `narrativeFlow`, `scenes`, `phases`, `roles`,
`scaffolding`, `writingTasks`, `languageFocus`, `description`.

Be honest about what selecting one does: `applyTemplateToWizard`
sets `#story-week`, rewrites the wizard heading, shows a banner with the
template's plan for the two stations and the writing task
(`hub.tpl.<id>.plan`) and its language focus, and
assigns `window.currentTemplate` — **which nothing ever reads**: the only two
occurrences in `ar-app/` are that write and the `null` in `clearTemplate`. The `scenes` / `phases` / `roles` / `writingTasks`
metadata is neither displayed nor applied. A template has one name in each
language: its card, the banner and the comparison table say the same
(`teacher-i18n-tables.test.mjs`). Separately,
`loadTemplate(templateId)` would prefill a title and
specialization, but **no call site invokes it**, and its `genre` / `tone` /
`hook` / `conflict` / `stakes` fields have no matching form elements. Both
carry a "NOT WIRED" note in the source; removal or completion is an open
decision in [known-unknowns.md](known-unknowns.md).

### Scene Builder (custom scenes)

Authors a workplace photo with numbered, role-gated hotspots for a **built-in**
scenario location. `ar-app/js/custom-scenes.js` documents the doc shape:

```
customScenes/cs__<ownerUid>__<scenarioId>__<locationId>
  id, subjectId, scenarioId, locationId, week, subjectWeekKey,
  title {en,el}, image (JPEG data-URL — this project has no Storage bucket —
                        or a scene-library path, assets/scene-library/<pack>/<file>.svg,
                        or, with objects placed, one SVG data-URL joining the
                        background, the objects and their motions),
  imageW, imageH,
  objects?: [{ pack, id, x, y, w, motion }],   // object pool; reopen and edit
  base?: 'assets/scene-library/…svg' | 'photo',
  hotspots: [{ n, x, y,                  // percentages, centre-anchored
               label       {en,el},
               observation {en,el},
               roles: ['navigator',…] | null,   // null/empty = all roles
               keyDetail {en,el}?, keyDetailRole?,
               vocab?: 'term',
               anim?: { type, status, text {en,el}, dir } }]
  createdBy, createdAt, updatedAt
```

**The Scene Builder is the one authoring surface that enforces bilingual
completeness.** `sbValidate()` (`hub.html`) refuses to save unless:

- an image is uploaded and at least one hotspot placed (the cap is
  `SB_MAX_HOTSPOTS = 8`, `hub.html`; shipped built-in locations carry
  4 or 5);
- every hotspot has a **title and observation prompt in BOTH languages**;
- a key detail, if present at all, is present in **both** languages **and**
  names the role that receives it;
- an animation tag is bilingual-or-blank — "the same one-language-at-a-time
  research invariant as every other authored pair".

On save it writes the scene doc **and** rewrites the scenario doc: the
location gets `customSceneId`, `content.hotspots` derived by
`CustomScenes.toScenarioHotspots` (so the observation tracker and role gating
run through the built-ins' own code paths), and per-role
`content.narrativePerspectives[role].keyDetail` rebuilt from scratch on every
save (`keyDetailSource: 'customScene'` marks what it owns; a role that loses
its key detail gets back the one of the ready story, if it had one).
`toEngineScene` builds a runtime AR-overlay config only when some hotspot
carries an `anim`; the offered types (`mark`, `thermal`, `electrical`,
`leak`, `vibration`, `airflow`) and statuses (`danger`, `info`, `beacon`,
`success`) are exactly what the engine can draw.

The legacy global id `cs__<scenarioId>__<locationId>` stays **readable** as
a fallback so already-published scenes keep rendering; nothing writes one.

### The scenario editor

Edits a built-in into an owner-keyed copy. `createNewScenario()` — defined in
`hub.html` but **not wired to any control** (no button, handler or script calls
it, and it is not exported on `window`) — seeds an empty two-location scenario with bilingual
`name` / `description` / location `name` / `introduction` / `scenario`
objects — Greek keys present but empty, except the two station names, which
ship real Greek (`Station 1`/`Σταθμός 1`, `Station 2`/`Σταθμός 2`).

Scoping to be aware of when using it:

- Each station keeps its own writing task and vocabulary list. Under Light
  writing help, the teacher edits one English hint per line and can open Greek
  to edit its translation. `collectEditHints` follows unchanged lines when they
  move. A revised line keeps its Greek marked `elStale` until it is translated.
  The separate sentence starters come from the task's genre.
- The vocabulary panel edits the selected station's definitions
  (`updateVocabItem`). It normalises the
  wizard's plain-string `definition` to `{en, el}` on first edit. Blank rows
  are pruned before save.
- "Back to the original" (`resetScenarioChanges`) deletes the teacher's own copy
  (the doc keyed by the teacher), or writes the delivered story over it with the
  teacher's scenes wired in, and reloads it, reverting only that teacher's
  classes. A story of the teacher's own has no original, and no such button.

### Subjects

`ar-app/js/subjects-registry.js` is the single source for specialisations.
Two built-ins are hardcoded and always present offline
(`hvac-refrigeration`, `tourism`) — **their ids must match the
`SCENARIOS_DATA` bucket keys**, which is the join used by the overlay, the
student picker and the hub. Custom subjects live in `subjects/{id}` and are
cached in `localStorage` under `marsvet-subjects-cache`.

`validateDraft` **requires both `name.en` and `name.el`**, plus a
short code of ≥2 characters and a `trackColor` from `TRACK_PALETTE`. Display
resolves via `labelFor(id, lang)` → `name[lang] || name.en || name.el || id`.

---

## The copy audit

`tests/audit-copy.mjs` (`cd tests && npm run test:copy`, and a CI step in
`.github/workflows/tests.yml`) is a read-only static linter over
**user-facing strings only**. It exits 1 on any finding.

What it reads:

1. every `en:` value in `ar-app/js/hub-i18n.js` and `ar-app/js/login-i18n.js`;
2. static HTML text nodes in `hub.html`, `index.html`, `student-login.html`,
   `student-progress.html`, `scene-viewer.html` (scripts, styles and comments
   stripped first);
3. JS string and template literals assigned to a DOM-output sink
   (`innerHTML`, `textContent`, `innerText`, `placeholder`) or passed to
   `alert()` / `confirm()`, plus any template literal containing an HTML tag
   — in those pages' own scripts (`ar-app/js/pages/`) and in
   `teacher-dashboard/attention-queue.js`.

Comments (HTML and JS) are stripped, and `console.*` arguments are never
treated as user-facing.

What it flags:

| Rule | Pattern | Why |
|---|---|---|
| `backend-name` | `Firebase`, `Firestore` | names the backend product to a teacher or student |
| `storage-internal` | `localStorage`, `sessionStorage` | exposes a storage internal |
| `dev-console` | `check/see/open/view/look at/refer to (the) (browser/dev) console` | tells a non-developer to open the browser console |
| `casual` | `do a lap of the room` | casual phrasing — keep a formal register |
| `hype` | `seamless(ly)`, `effortless(ly)`, `supercharge`, `leverage`, `delve`, `robustly`, `game-changer`, `world-class`, `cutting-edge`, `unleash` | marketing words — keep copy plain |

`ALLOW` is an exact-string allowlist and is **empty today**; add to it
sparingly and with a reason.

Note: the catalogues are covered by the audit's own `en:`-value pass
plus the unit tests above (the file's header names them; an earlier header
credited a non-existent `audit-i18n` script). It scans eight files in all
(`I18N_FILES` two, `SURFACE_FILES` six); it is not repo-wide.

---

## Adding a scenario — checklist

1. **Edit `ar-app/scenarios-data.js` only.** Add the scenario object to the
   right sector bucket, keeping the exact indentation the splitter anchors on
   (two spaces before `"hvac-refrigeration":` / `"tourism":`, `};` at column 0).
2. **Author every content string as `{ en, el }`.** No `el: ''`. No string
   carrying both languages (invariant 7). Both stations, both hotspot labels
   and prompts, both `expectedDiagnosis`, both hints, both decision-point
   texts and option texts, and every character `role`. In the scene config,
   every `mark.text` tag and a `why` for every wrong choice.
3. **Two locations.** `ResearchConfig.STATIONS_PER_SESSION` is 2 and the
   analytics assume it.
4. **Give every location a `roleExclusiveInfo` with concrete, distinctive
   detail per role** — proper nouns, numbers, times, codes. That text *is*
   the grading ground truth; a location that mines zero terms falls into the
   length-only fallback, and `scenario-grading-data.test.mjs` fails.
5. **Set `roleVisibility` on hotspots deliberately.** Fewer than four roles
   means role-gated; the symmetric arm collapses it at print/render time.
6. **Author the HIGH template with the block grammar** (`Label: ___`,
   `[ ]`, `═`), then write **one `answers` entry per `___`, in order** —
   `null` for open, else exactly one of `accept` / `num` / `range` plus a
   bilingual `hint`. Author `accept.el` as stems where Greek inflects; keep
   Latin alternatives of ≤3 characters to real whole words.
7. **Author `scaffolding.low.hints`** — at weeks 4–6 that is all students see.
8. **A library extension scenario** sets `"extension": true`, carries no
   `week` and no `prerequisite`, and takes an id of the form
   `<subject>-x<n>`; nothing else in the code needs changing (see
   *Extension scenarios*).
9. **Add every new vocabulary term to `ar-app/js/vocab-spec.json`**: kebab
   slug, `en`, a Greek `el`, a slash-delimited `ipa`, and a `def` whose `en`
   is the catalogue's `definition.en` **verbatim**. Otherwise
   `vocab-coverage.test.mjs` fails and the term loses Speak coverage.
10. **Point `vocabularyLink` at a term the scenario actually defines** where
   you can — an unresolved link prints the bare term with no gloss.
11. **Use `question` or `prompt` for decision points** (the two shapes both
    surfaces have always handled); if you use `title` + `situation`, check
    the printed set as well as the AR screen.
12. **Add any new "AR view" phrasing to the `deAR` map** in `hub.html` so the
    paper arm is not told to open a view it does not have.
13. **Add every new UI string as a key in the right table**, in both
    languages, with the English matching the call-site fallback byte for
    byte, and the same `{placeholder}` set on both sides.
14. **Bump the tripwires you have changed on purpose** — the `24` high
    templates and the `300` / `200` floors in
    `tests/unit/scenario-grading-data.test.mjs`, and in
    `tests/unit/kit-vocab-chips.test.mjs` both the `total === 132`
    equality (any added or removed `vocabularyLink` trips it) and the
    `unresolved <= 48` ceiling.
15. **Regenerate and verify:**

```bash
node scripts/build-scenarios.mjs            # from repo root
node scripts/build-scenarios.mjs --check    # must print OK
cd tests && npm run test:unit
cd tests && npm run test:copy
cd tests && npm run test:adversarial
```

16. **Check both arms by eye.** Open the scenario in `index.html` in EN and
    in EL (toggle mid-station, not just at boot), and look at its printed set
    in the hub in **both** print languages and **both** mechanisms.

---

[← Architecture index](../ARCHITECTURE.md) · [Firestore data model](../DATA_MODEL.md)
