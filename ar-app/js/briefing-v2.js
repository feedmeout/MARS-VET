/* ============================================================
   briefing-v2.js — Redesigned role briefing card (overlay)

   Restructures the AR_ASYMMETRIC role briefing into a two-tab
   card — "Read" (the report, shown ONCE) and "Your job" (tasks +
   what to share) — replacing the old stacked layout where the
   italic intro, the body paragraph and the "Secret Info" box all
   repeated the same report under six labelled layers.

   briefing-v2.js is an ADDITIVE overlay: it overrides one method on the app
   prototype (renderAsymmetricConditionContent) and changes nothing
   else. All data fields, language handling, combined-role support,
   CASES tracking and the share/timeline-assembly hook are preserved.
   Loaded after app.js. Remove the <script>/<link> tags to revert.
   ============================================================ */
(function () {
  'use strict';

  // Role accent + tint + localized name. Mirrors the palette in app.js.
  var ROLE = {
    // The Navigator's and the Narrator's accents are a shade darker than
    // they were (#3F7A5B, #C77F1E): the role's name and headings are written
    // in it, and white on it, at 4.4:1 and 2.9-3.2:1 (axe, 2 Dec 2026). The
    // shared brief (app.js renderSymmetricConditionContent) uses the same four.
    navigator: { icon: '🧭', accent: '#356B4F', bg: '#E7F1E3', name: { en: 'Navigator', el: 'Πλοηγός' } },
    narrator:  { icon: '🎤', accent: '#8F5A14', bg: '#FBF7E6', name: { en: 'Narrator',  el: 'Αφηγητής' } },
    recorder:  { icon: '📝', accent: '#2A6F7C', bg: '#E9F1F2', name: { en: 'Recorder',  el: 'Καταγραφέας' } },
    critic:    { icon: '🔍', accent: '#7A4FA3', bg: '#F6EEFA', name: { en: 'Critic',    el: 'Κριτικός' } }
  };
  // Role display names come from ROLE[r].name (bilingual) via L(app, …).

  // UI strings (EN/EL). Scenario content itself is localized via app.getText().
  var T = {
    read:        { en: 'Read',     el: 'Διάβασε' },
    job:         { en: 'Your job', el: 'Η δουλειά σου' },
    // The header line read "Private to you — share it with your team", which says
    // two opposite things in one line, at the top of the card, to a student
    // reading a second language under time pressure. Both halves are true of
    // DIFFERENT things — nobody else can see the material, and your job is to
    // tell them what is in it — but the second half already has a section of
    // its own headed "What to share with your team" and a button reading
    // "Mark shared with my team". Saying it a third time, contradictorily, in
    // the header is what made it read as nonsense. The header now states only
    // the fact the lock icon is about: who can see the briefing.
    privateLine: { en: 'Only you can see your briefing', el: 'Μόνο εσύ βλέπεις αυτή την ενημέρωση' },
    report:      { en: 'The report you hold', el: 'Η αναφορά που κρατάς' },
    keyDetail:   { en: 'KEY DETAIL', el: 'ΒΑΣΙΚΟ ΣΤΟΙΧΕΙΟ' },
    todo:        { en: 'What to do', el: 'Τι να κάνεις' },
    toShare:     { en: 'What to share with your team', el: 'Τι να μοιραστείς με την ομάδα' },
    shareBtn:    { en: 'Mark shared with my team', el: 'Το είπα στην ομάδα' },
    // Names the tab strip below. Its selected state used to live only
    // in a CSS class, so a screen-reader student was told neither that the
    // two buttons were tabs nor which one they were on.
    tabsLabel:   { en: 'Briefing sections', el: 'Ενότητες ενημέρωσης' },
    combined:    { en: 'Small team — you hold both roles for the session',
                   el: 'Μικρή ομάδα — κρατάς και τους δύο ρόλους σε αυτή τη συνεδρία' },
    asRole:      { en: 'As', el: 'Ως' },
    // The same two lines for a student who has no team. A guest is an
    // untracked SOLO user: there is nobody to share with, so "share it
    // with your team" is an instruction they cannot follow.
    privateSolo: { en: 'Private to you', el: 'Μόνο για σένα' },
    toShareSolo: { en: 'What only you can see here', el: 'Τι βλέπεις μόνο εσύ εδώ' }
  };

  /** Is the student solo, with no team to share with? */
  function isSolo(app) {
    try { return !!(app && typeof app._isGuestSolo === 'function' && app._isGuestSolo()); }
    catch (e) { return false; }
  }

  function L(app, obj) {
    var lang = (app && app.currentLanguage) || 'en';
    return obj[lang] || obj.en;
  }

  // Escape teacher-authored text before it reaches innerHTML: the
  // perspective fields (getPerspective) and the defensive formatter
  // fallbacks below (the app's own formatters escape internally).
  function bv2Esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function getPerspective(app, role) {
    if (!(window.RashomonNarrative && typeof window.RashomonNarrative.getRawPerspective === 'function')) return null;
    var raw = window.RashomonNarrative.getRawPerspective(role);
    if (!raw) return null;
    // Escaped here, once: every field is only ever concatenated into the
    // card's innerHTML, and a custom scene's keyDetail (hub Scene Builder)
    // is teacher-typed text that must never parse as markup on a student
    // device. Newlines are left as they were (they collapse inside <p>).
    // A Scene Builder perspective can carry a key detail and nothing else
    // (hub.html rebuilds narrativePerspectives[role].keyDetail from the
    // scene's hotspots, creating the entry if needed), and app.getText()
    // throws on a missing field — which took the whole briefing down. A
    // missing field reads as empty instead.
    var txt = function (v) { return v ? (app.getText(v) || '') : ''; };
    return {
      timeframe: bv2Esc(txt(raw.timeframe)),
      witness:   bv2Esc(txt(raw.witness)),
      scene:     bv2Esc(txt(raw.scene)),
      keyDetail: bv2Esc(txt(raw.keyDetail)),
      // The other two of the six facets: the emotional tone (a label line)
      // and the AR overlay (chips). js/perspective-facets.js labels the
      // authoring keys in EN/EL and escapes every value it emits.
      facets: (window.PerspectiveFacets && typeof window.PerspectiveFacets.html === 'function')
        ? window.PerspectiveFacets.html(raw, (app && app.currentLanguage) || 'en')
        : ''
    };
  }

  function effectiveRoles(app) {
    var roles;
    if (typeof app._getEffectiveRoles === 'function') {
      try { roles = app._getEffectiveRoles(); } catch (e) { roles = null; }
    }
    if (!roles || !roles.length) roles = [app.currentRole];
    return roles.filter(Boolean);
  }

  function rashomonActive() {
    return !!(window.ConditionSystem && typeof window.ConditionSystem.isAsymmetric === 'function' && window.ConditionSystem.isAsymmetric()
      && window.RashomonNarrative && typeof window.RashomonNarrative.isActive === 'function' && window.RashomonNarrative.isActive());
  }

  /* The override. `this` is the app instance (called as a method). */
  function renderAsymmetricConditionContent(location, roleName) {
    var app = this;
    // (Removed) a per-render "NEW render running" console line. It dated from
    // the rollout of the bv2 renderer, when the question was whether it was
    // running at all; that has been settled for many rounds, and it fired on
    // every station render on every student device.

    /* Self-heal the Rashomon engine on the briefing surface. startScenario() inits it,
       but the live-session / QR / URL-resume path (loadScenarioById) never
       did — so on the ar-screen reached that way isActive() stayed false, the
       "Read" tab lost its perspective content and the briefing collapsed to
       "Your job" only (perspectives appeared only in the scene-viewer, which
       runs its own init). Init here is a no-op whenever the engine is already
       active, and only fires while an asymmetric briefing is being rendered. */
    if (window.ConditionSystem && typeof window.ConditionSystem.isAsymmetric === 'function' && window.ConditionSystem.isAsymmetric()
        && window.RashomonNarrative && typeof window.RashomonNarrative.init === 'function'
        && typeof window.RashomonNarrative.isActive === 'function' && !window.RashomonNarrative.isActive()
        && app.currentScenario) {
      try {
        // With the team and the week (see app._rashomonOptions). The
        // self-heal is the init that actually runs on the live-session and
        // resume paths, so leaving the identity off here left it off on the
        // paths a real lesson takes.
        window.RashomonNarrative.init(app.currentScenario, app.currentRole,
          app.currentLocationIndex || 0,
          (typeof app._rashomonOptions === 'function') ? app._rashomonOptions() : undefined);
      } catch (e) { /* keep the briefing rendering — Read tab just stays hidden */ }
    }

    var roles = effectiveRoles(app);
    var primary = roles[0] || app.currentRole || 'navigator';
    var meta = ROLE[primary] || ROLE.navigator;
    var headWhen = '';

    /* ---------- READ tab: the report (witness + scene) ---------- */
    var readHTML = '';
    var hasRead = false;
    // Key details render OUTSIDE the card now (see the keybox below),
    // collected here per role so a merged-role card keeps its attribution.
    var keyParts = [];
    if (rashomonActive()) {
      roles.forEach(function (role) {
        var p = getPerspective(app, role);
        if (!p) return;
        var rm = ROLE[role] || ROLE.navigator;
        if (!headWhen && p.timeframe) headWhen = p.timeframe;
        // The key detail leaves the Read tab for its own box below, so
        // collect it BEFORE deciding whether the perspective still has any
        // Read-tab content of its own (a keyDetail-only perspective must not
        // leave an empty block behind in the tab).
        if (p.keyDetail) {
          keyParts.push({
            chip: roles.length > 1
              ? '<div class="bv2-rolechip" style="background:' + rm.accent + '">' + rm.icon + ' ' + L(app, rm.name) + '</div>'
              : '',
            text: p.keyDetail
          });
        }
        // Column wrappers mirror the job tab: on desktop the witness account
        // sits beside "the report you hold" with a divider; on phones both
        // are transparent block wrappers (same stacking as before). A lone
        // column gets -solo so it spans the whole row.
        var whenCol = '';
        // Do not print the timeframe twice. headWhen is taken from the
        // first perspective (just above), so on a single-role card the header
        // and the .bv2-when line were the same string one under the other.
        if (p.timeframe && p.timeframe !== headWhen) {
          whenCol += '<div class="bv2-when">' + p.timeframe + '</div>';
        }
        if (p.witness)   whenCol += '<p class="bv2-lead">' + p.witness + '</p>';
        if (p.facets)    whenCol += p.facets;
        var reportCol = '';
        if (p.scene)     reportCol += '<h3 class="bv2-kick">' + L(app, T.report) + '</h3><p class="bv2-body">' + p.scene + '</p>';
        if (!whenCol && !reportCol) return;
        hasRead = true;
        readHTML += '<div class="bv2-persp">';
        if (roles.length > 1) {
          readHTML += '<div class="bv2-rolechip" style="background:' + rm.accent + '">' + rm.icon + ' ' + L(app, rm.name) + '</div>';
        }
        var both = !!(whenCol && reportCol);
        if (whenCol)   readHTML += '<div class="bv2-readcol bv2-readcol-when' + (both ? '' : ' bv2-readcol-solo') + '">' + whenCol + '</div>';
        if (reportCol) readHTML += '<div class="bv2-readcol bv2-readcol-report' + (both ? '' : ' bv2-readcol-solo') + '">' + reportCol + '</div>';
        readHTML += '</div>';
      });
    }

    /* ---------- JOB tab: tasks + what to share + share button ---------- */
    var jobHTML = '';
    var hasJob = false;
    var todoHTML = '';
    var shareHTML = '';

    var roleInstructions = (location.content && location.content.roleInstructions) || location.roleSpecificInstructions;
    if (roleInstructions) {
      var rolesWithTasks = roles.filter(function (r) { return roleInstructions[r]; });
      if (rolesWithTasks.length) {
        hasJob = true;
        todoHTML += '<h3 class="bv2-kick">' + L(app, T.todo) + '</h3>';
        // ONE labelled section per held role. The old join('\n\n') of two
        // already-numbered lists rendered as 01 02 03 01 02 03 with no hint
        // of which tasks belonged to which role — unreadable exactly for the
        // merged-role (3-member team) students who need it most.
        rolesWithTasks.forEach(function (r) {
          var txt = app.getText(roleInstructions[r]) || '';
          // The app formatters escape teacher-authored text; the
          // defensive fallback must too — the text reaches innerHTML.
          var formatted = (typeof app.formatRoleInstructions === 'function')
            ? app.formatRoleInstructions(txt)
            : bv2Esc(txt).replace(/\n/g, '<br>');
          if (rolesWithTasks.length > 1) {
            var rm2 = ROLE[r] || ROLE.navigator;
            todoHTML += '<div class="bv2-rolesec" style="--rs:' + rm2.accent + '">'
              + '<h4 class="bv2-rolesec-head">' + rm2.icon + ' ' + L(app, T.asRole) + ' ' + L(app, rm2.name) + '</h4>'
              + '<div class="bv2-tasks">' + formatted + '</div></div>';
          } else {
            todoHTML += '<div class="bv2-tasks">' + formatted + '</div>';
          }
        });
      }
    }

    var roleExclusiveInfo = (location.content && location.content.roleExclusiveInfo) || location.roleExclusiveInfo;
    var shareBtnHTML = '';
    if (roleExclusiveInfo) {
      var blocks = roles.filter(function (r) { return roleExclusiveInfo[r]; });
      if (blocks.length) {
        hasJob = true;
        // Preserve research instrumentation: mark exclusive info as viewed.
        //
        // But NOT on a language repaint. app._retranslating marks a
        // render driven by the EN/EL toggle rather than by arriving at a
        // station, and renderCurrentLocation suppresses its own lifecycle
        // events with it. The briefing render is reached through showRoleActions(),
        // which sits outside that guard, so every tap of the toggle logged a
        // fresh cases_exclusive_info_viewed PER HELD ROLE — two for a
        // merged-role trio. cases-framework has no dedupe of its own here
        // (its sibling trackInfoSharing added one for exactly the same class of
        // double-count), and the event exists only in the ASYMMETRIC arm, so
        // the inflation landed on one side of the design.
        if (window.CASES && app.casesEnabled && !app._retranslating) {
          blocks.forEach(function (role) {
            try { window.CASES.trackExclusiveInfoViewed(role, app.currentLocationIndex, 'exclusive_' + role); } catch (e) {}
          });
        }
        var exHTML = '';
        blocks.forEach(function (role) {
          var txt = app.getText(roleExclusiveInfo[role]) || '';
          /* The ASYMMETRIC rule, not the symmetric one.
             The strip here was an inline copy of the pattern carrying `gimu`, i.e.
             role-marker.js's stripAll: it deleted EVERY role heading, not just
             the opening one. But the enclosing function is renderAsymmetricConditionContent
             — AR_SYMMETRIC goes to renderSymmetricConditionContent instead — and
             the asymmetric rule is stripLeading: the card header already names
             the role, so the first heading is redundant, while the INTERIOR ones
             separate the two blocks of a concatenated roleExclusiveInfo (48 such
             strings ship in the catalogue). Stripping them made two independent
             pieces of evidence read as one passage, and left the AR_ASYMMETRIC
             student's briefing differing from the PAPER_ASYMMETRIC printed slip,
             which keeps them — an unauthored difference inside one factor level.
             role-marker.js was extracted to end exactly the copy drift and missed
             the fifth copy in briefing-v2.js, because its guard named two files
             instead of sweeping the tree. */
          txt = (window.MARSVET_RoleMarker && window.MARSVET_RoleMarker.stripLeading)
            ? window.MARSVET_RoleMarker.stripLeading(txt)
            : txt;
          var fmt = (typeof app.formatExclusiveInfo === 'function') ? app.formatExclusiveInfo(txt) : bv2Esc(txt).replace(/\n/g, '<br>');
          if (blocks.length > 1) {
            var rc = ROLE[role] || ROLE.navigator;
            exHTML += '<div class="bv2-sharerole" style="color:' + rc.accent + '">' + rc.icon + ' ' + L(app, rc.name) + '</div>';
          }
          exHTML += '<div class="bv2-sharetext">' + fmt + '</div>';
        });
        // A solo student keeps the CONTENT (it is their briefing) but
        // not the team framing.
        shareHTML = '<h3 class="bv2-kick bv2-kick-share">'
          + L(app, isSolo(app) ? T.toShareSolo : T.toShare)
          + '</h3><div class="bv2-share-info">' + exHTML + '</div>';
        // Share button — drives markInfoShared() => CASES tracking + Rashomon
        // perspective-shared => timeline assembly. Kept (relocated here) so the
        // research/pedagogy flow is unchanged. If every role the student
        // holds is already marked shared here (a station revisit), render it
        // done — a fresh button after coming back read as a lost share.
        var alreadyShared = false;
        try {
          var rn = window.RashomonNarrative;
          if (rn && rn.isActive() && typeof rn.isPerspectiveShared === 'function') {
            alreadyShared = blocks.every(function (r) { return rn.isPerspectiveShared(r); });
          }
        } catch (e) { alreadyShared = false; }
        if (isSolo(app)) {
          // No button at all for a solo student. It is not merely
          // pointless: markInfoShared() is not a no-op, it fires
          // CASES.trackInfoSharing and RashomonNarrative.markPerspectiveShared.
          // A guest pressing it wrote a collaboration event — an act of sharing
          // between teammates — into the research dataset for a student who has
          // no teammates. Removing the affordance is what stops the false row.
          shareBtnHTML = '';
        } else if (alreadyShared) {
          var doneLabel = window.i18nT ? window.i18nT('panel.sharedDone', '✓ Shared!') : '✓ Shared!';
          shareBtnHTML = '<button class="bv2-sharebtn" id="share-info-btn-' + app.currentLocationIndex + '" disabled style="background:#1F7A4D;border-color:#15613B">' + doneLabel + '</button>';
        } else {
          shareBtnHTML = '<button class="bv2-sharebtn" id="share-info-btn-' + app.currentLocationIndex + '" onclick="window.app.markInfoShared()">' + L(app, T.shareBtn) + '</button>';
        }
      }
    }
    // Column wrappers let the desktop grid sit "what to do" beside "what to
    // share"; on phones they are transparent block wrappers. The CTA stays a
    // flat last child so it can span the full row.
    if (todoHTML)  jobHTML += '<div class="bv2-jobcol bv2-jobcol-do">' + todoHTML + '</div>';
    if (shareHTML) jobHTML += '<div class="bv2-jobcol bv2-jobcol-share">' + shareHTML + '</div>';
    jobHTML += shareBtnHTML;

    if (!hasRead && !hasJob && !keyParts.length) return '';

    /* ---------- assemble card ---------- */
    /* "Your job" first and default-selected, so students land on what they
       have to DO; the report sits one tap away on the "Read" tab. */
    var initialTab = hasJob ? 'job' : 'read';
    var showTabs = hasRead && hasJob;

    // Header names EVERY held role ("Recorder + Critic"), and a one-line
    // explainer says WHY there are two — the merged-role contingency looked
    // like a bug to students (and teachers) when it arrived unannounced.
    var headName = roles.length > 1
      ? roles.map(function (r) { return L(app, (ROLE[r] || ROLE.navigator).name); }).join(' + ')
      : L(app, meta.name);
    var html = '<div class="bv2-card" data-tab="' + initialTab + '" style="--a:' + meta.accent + ';--abg:' + meta.bg + '">';
    html += '<div class="bv2-head"><span class="bv2-em">' + meta.icon + '</span><div class="bv2-meta"><h2 class="bv2-name">' + headName + '</h2>';
    if (headWhen) html += '<div class="bv2-headwhen">' + headWhen + '</div>';
    if (roles.length > 1) html += '<div class="bv2-combined">' + L(app, T.combined) + '</div>';
    html += '</div></div>';
    html += '<div class="bv2-private"><span class="bv2-lock">🔒</span><span>'
      + L(app, isSolo(app) ? T.privateSolo : T.privateLine) + '</span></div>';
    if (showTabs) {
      html += '<div class="bv2-tabs" role="tablist" aria-label="' + L(app, T.tabsLabel) + '">'
        // data-bv2-tab lets a tab be re-selected by NAME after the card
        // is rebuilt. Matching on the onclick string would work today and
        // break the moment the handler is rewritten.
        // aria-selected mirrors the `on` class; applyTab keeps the two
        // in step so the click path and restoreTab cannot drift apart.
        // A tab must NAME the panel it controls. role="tab" and
        // role="tabpanel" were both present and nothing joined them: the
        // panels carried a bare aria-label, so assistive tech was told "a tab"
        // and "a tab panel" without being told which belonged to which.
        // aria-controls + aria-labelledby is the join.
        //
        // tabindex is roving (0 on the selected tab, -1 on the other) —
        // applyTab keeps it in step. A tablist is ONE tab stop; two
        // independently focusable buttons is the pattern the tablist markup was
        // claiming not to be.
        + '<button type="button" id="bv2-tab-job" class="bv2-tab on" role="tab" aria-selected="true" aria-controls="bv2-panel-job" tabindex="0" data-bv2-tab="job" onclick="window.MarsBriefingV2.tab(this,\'job\')"><span class="bv2-ti" aria-hidden="true">✅</span>' + L(app, T.job) + '</button>'
        + '<button type="button" id="bv2-tab-read" class="bv2-tab" role="tab" aria-selected="false" aria-controls="bv2-panel-read" tabindex="-1" data-bv2-tab="read" onclick="window.MarsBriefingV2.tab(this,\'read\')"><span class="bv2-ti" aria-hidden="true">📖</span>' + L(app, T.read) + '</button>'
        + '</div>';
    }
    // Tab semantics ONLY when the strip exists. A single-panel card has no
    // tablist, and a lone tabpanel with nothing to switch between is a lie —
    // the same reasoning restoreTab already applies.
    var panelRole = showTabs ? ' role="tabpanel"' : '';
    // Labelled BY the tab rather than by a duplicated string, so the
    // two can never disagree, and given the id the tab's aria-controls names.
    var jobLabel = showTabs ? ' id="bv2-panel-job" aria-labelledby="bv2-tab-job"' : '';
    var readLabel = showTabs ? ' id="bv2-panel-read" aria-labelledby="bv2-tab-read"' : '';
    html += '<div class="bv2-panel bv2-panel-job"' + panelRole + jobLabel + '>' + (hasJob ? jobHTML : '') + '</div>';
    html += '<div class="bv2-panel bv2-panel-read"' + panelRole + readLabel + '>' + (hasRead ? readHTML : '') + '</div>';
    html += '</div>';

    /* Key detail is its own box (a recorded project decision, 2026-08).
       It used to be an accent rule inside the Read tab, invisible until the
       second tab was opened — and the one fact the briefing most needs a
       student to hold was the one thing a tab hid. It now stands as a
       sibling of the card, dressed in the location screen's own
       .content-panel / .panel-header classes so it reads exactly like the
       Vocabulary box beside it. The heading keeps .bv2-ktab (the outline
       work) at h3: the box is a section of the page now, not a subsection
       of the Read column. */
    if (keyParts.length) {
      html += '<section class="content-panel bv2-keybox" style="--a:' + meta.accent + '">'
        + '<div class="panel-header bv2-keybox-head"><span class="panel-icon" aria-hidden="true">🔑</span>'
        + '<h3 class="bv2-ktab">' + L(app, T.keyDetail) + '</h3></div>'
        + '<div class="panel-body">'
        + keyParts.map(function (k) {
            return '<div class="bv2-key">' + k.chip + '<p>' + k.text + '</p></div>';
          }).join('')
        + '</div></section>';
    }
    return html;
  }

  // Tab switching for the injected (innerHTML) card.
  window.MarsBriefingV2 = {
    tab: function (btn, which) {
      var card = btn.closest('.bv2-card');
      if (!card) return;
      applyTab(card, btn, which);
    },

    /**
     * Re-select a tab by name on a freshly rebuilt card.
     *
     * The card is rendered with data-tab hardcoded to `hasJob ? 'job' :
     * 'read'` and the job button hardcoded to `.on`, so ANY rebuild — the
     * language toggle being the common one — silently threw the
     * student back to "Your job" mid-read.
     *
     * Returns false when there is nothing to restore (no card, or a
     * single-tab card with no tab strip), so a caller can tell "put it back"
     * from "there was nothing to put back".
     *
     * @param {string} which  'job' or 'read'
     * @returns {boolean}
     */
    restoreTab: function (which) {
      if (!which) return false;
      var card = document.querySelector('.bv2-card');
      if (!card) return false;
      var btn = card.querySelector('.bv2-tab[data-bv2-tab="' + which + '"]');
      // No strip means one tab only — nothing to restore, and forcing
      // data-tab would show a panel the card has no way back from.
      if (!btn) return false;
      applyTab(card, btn, which);
      return true;
    },

    /** The tab currently showing, or null. Read before a rebuild. */
    currentTab: function () {
      var card = document.querySelector('.bv2-card');
      return card ? card.getAttribute('data-tab') : null;
    }
  };

  /** The one place that knows what "select a tab" means. */
  function applyTab(card, btn, which) {
    card.setAttribute('data-tab', which);
    var tabs = card.querySelectorAll('.bv2-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.remove('on');
      // aria-selected moves with the class, here and nowhere else, so
      // the click path and restoreTab can never disagree about which tab is
      // announced as current. Guarded: the tab tests build mock buttons with
      // classList but no setAttribute.
      if (typeof tabs[i].setAttribute === 'function') {
        tabs[i].setAttribute('aria-selected', 'false');
        // Roving tabindex, moved in the same place as aria-selected for
        // the same reason: a tablist is ONE tab stop, and two separately
        // reachable buttons is not the pattern the tablist markup claims to be.
        tabs[i].setAttribute('tabindex', '-1');
      }
    }
    btn.classList.add('on');
    if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('aria-selected', 'true');
      btn.setAttribute('tabindex', '0');
    }
  }

  // Repaint the role briefing so the new card replaces a pre-patch render.
  // The briefing is drawn by app.showRoleActions() (NOT renderCurrentLocation) —
  // it builds the role card and writes `.role-specific-content`. We only repaint
  // when a STALE card is on screen (a `.role-specific-content` that isn't yet a
  // `.bv2-card`), so we never double-fire showRoleActions()'s research tracking
  // (trackStationContentDelivery) when the new card already rendered naturally.
  //   returns: true  = settled (new card present, or repainted)
  //            false = not ready yet (no scenario / briefing not drawn) — keep waiting
  function repaintRoleBriefing() {
    try {
      if (!window.app || !window.app.currentScenario) return false;
      // Target the VISIBLE role's briefing box. There are four role-action-group
      // containers (navigator/narrator/recorder/critic); a plain querySelector
      // returns the FIRST (navigator), so for any other role (e.g. narrator) we'd
      // check the wrong hidden box and never repaint the visible stale card.
      var box = document.querySelector('.role-action-group:not(.hidden) .role-specific-content')
        || document.querySelector('.role-specific-content');
      if (!box) return false;                       // briefing not drawn yet
      if (box.querySelector('.bv2-card')) return true; // already the new card — done
      if (typeof window.app.showRoleActions === 'function') {
        window.app.showRoleActions();               // rebuild via the patched method
        return true;
      }
    } catch (e) { /* no-op */ }
    return false;
  }

  // Repaint stale (non-bv2) role briefings whenever they appear. The briefing
  // can render LONG after page load (e.g. only after the live-session lobby ends
  // and the teacher goes live), so a fixed poll window misses it — a
  // MutationObserver catches the briefing whenever it is drawn. A per-card flag
  // (`__bv2Tried`) guards against a repaint loop if a render ever stays non-bv2.
  /**
   * Is the device in the arm briefing-v2.js renders for?
   *
   * Read at CALL time, not at load: the arm is resolved asynchronously
   * (ConditionSystem hydrates from storage and can be corrected by an
   * authoritative read or a teacher reassignment mid-session), so a value
   * captured when the observer was installed would be the wrong one for
   * exactly the students whose arm arrived late.
   *
   * Unknown counts as NOT asymmetric. The cost of being wrong that way is a
   * briefing that keeps its old rendering; the cost of the other way is a
   * duplicated research event, and only one of those is recoverable.
   */
  function isAsymmetricArm() {
    try {
      return !!(window.ConditionSystem
        && typeof window.ConditionSystem.isAsymmetric === 'function'
        && window.ConditionSystem.isAsymmetric());
    } catch (e) {
      return false;
    }
  }

  function startRepaintObserver() {
    if (window.__bv2Observer) return;
    try {
      var obs = new MutationObserver(function () {
        // Not in the symmetric arm. briefing-v2.js renders only the
        // ASYMMETRIC briefing (it overrides renderAsymmetricConditionContent
        // and nothing else), so `.bv2-card` is a thing only that arm ever
        // produces. renderSymmetricConditionContent lives in app.js and never
        // makes one — which meant the guard below could never be satisfied
        // there, and the first paint of every symmetric station triggered one
        // extra showRoleActions().
        //
        // showRoleActions logs station_content_delivered unconditionally on
        // entry, so that arm filed the event TWICE per station while the
        // asymmetric arm filed it once — an event the module that defines it
        // calls "RESEARCH CRITICAL … records what content was shown based on
        // condition", made arm-dependent by the instrumentation rather than
        // by the design. __bv2Tried capped it at two rather than looping,
        // which is why it read as stable instead of broken.
        //
        // The comment above repaintRoleBriefing() claimed the opposite ("we never
        // double-fire showRoleActions()'s research tracking"); it reasoned
        // only about the asymmetric case the file was written for.
        if (!isAsymmetricArm()) return;
        var box = document.querySelector('.role-action-group:not(.hidden) .role-specific-content')
          || document.querySelector('.role-specific-content');
        if (!box || box.querySelector('.bv2-card')) return;   // absent or already new
        // The shared brief is not a stale card either. An asymmetric-arm
        // student on the Week-0 training scenario reads it by design
        // (app._sharedInformation: practice runs shared in every arm), and
        // repainting it would file station_content_delivered twice.
        if (box.querySelector('.symc')) return;
        if (box.__bv2Tried) return;                           // tried the card once already
        if (window.app && window.app.currentScenario && typeof window.app.showRoleActions === 'function') {
          box.__bv2Tried = true;
          window.app.showRoleActions();                       // rebuild via the patched method
        }
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
      window.__bv2Observer = obs;
    } catch (e) { /* no-op */ }
  }

  // Install the override once the app exists. We patch BOTH the prototype AND the
  // live `window.app` instance: if anything ever gives the instance its own copy
  // of the method (binding, a wrapper, a runtime re-assignment), an own property
  // shadows the prototype — patching the instance too guarantees the new card
  // actually renders.
  // The real app object is a MARSVETApp instance (exposes showRoleActions +
  // renderAsymmetricConditionContent and is NOT a DOM node).
  function isRealApp(a) {
    return !!(a && typeof a === 'object' && a.nodeType === undefined
      && typeof a.showRoleActions === 'function'
      && typeof a.renderAsymmetricConditionContent === 'function'
      && a.constructor && a.constructor.prototype);
  }

  function install() {
    // CRITICAL: index.html has <div id="app">, so `window.app` resolves to that
    // ELEMENT (named-element access) until app.js assigns the real instance on
    // DOMContentLoaded. The IIFE runs at parse time — before that assignment —
    // so a naive `if (window.app ...)` here would latch onto the <div>, patch
    // HTMLDivElement.prototype, log success and return true, and the real
    // MARSVETApp.prototype would NEVER be patched (students keep the old card).
    // Guard on the real app instance so we wait for it, not the element.
    var app = window.app;
    if (!isRealApp(app)) return false;
    var proto = app.constructor.prototype;
    if (proto.__bv2Patched && app.__bv2InstancePatched) return true;
    proto.renderAsymmetricConditionContent = renderAsymmetricConditionContent;
    proto.__bv2Patched = true;
    try {
      app.renderAsymmetricConditionContent = renderAsymmetricConditionContent;
      app.__bv2InstancePatched = true;
    } catch (e) { /* no-op */ }
    console.log('[MARS-VET] briefing-v2: role briefing redesign active (proto + instance patched)');
    startRepaintObserver();
    // Repaint anything already on screen. window.app is created lazily on
    // DOMContentLoaded, so install() can land AFTER the briefing was first
    // painted by the original method — a one-shot repaint loses that race. Poll
    // briefly (~4s) until the visible briefing is found and repainted to bv2.
    (function pollRepaint(n) {
      if (repaintRoleBriefing()) return;
      if (n > 0) setTimeout(function () { pollRepaint(n - 1); }, 100);
    })(40);
    return true;
  }

  if (!install()) {
    var tries = 0;
    var iv = setInterval(function () {
      if (install() || ++tries > 100) clearInterval(iv);
    }, 100);
  }
})();
