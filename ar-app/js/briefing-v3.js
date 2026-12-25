/* ============================================================
   briefing-v3.js — the station page before the scene

   What a student sees at a station, top to bottom:

     station line (index.html #scenario-panel, filled by app.js)
     role card      roleCard()    — or the shared team brief, teamBrief()
     scene doorway  doorway()     — the station's scene, one tap to the AR view
     team pieces    renderStrip() — the share button and the four pieces
     words          words()       — the station's vocabulary as chips

   The order is read, see, tell: the share button comes after the scene,
   in the team block, not under the card the student has just read
   (pressed straight after reading, before
   telling anyone, it would record a share that had not happened). From
   768 px wide the words move under the card (placeWords), never the team
   block, so the two columns balance and the order holds.

   Every text comes from js/brief-model.js (MARSVET_BriefModel), which the
   printed slips are to read too, so the card and the slip say the same.

   Not an overlay. briefing-v2 patched the app prototype after load and
   repainted through a MutationObserver and a poll; that design filed
   station_content_delivered twice in the symmetric arm (see the v2 history
   in git). Here app.js calls these functions by name from the methods that
   own the page (renderAsymmetricConditionContent,
   renderSymmetricConditionContent, renderTimelineAssembly, renderVocabulary,
   _renderLocationScene), once per render, and nothing repaints by itself.
   Loaded before app.js as a plain global.

   Research rules kept from briefing-v2 (its comments record why):
   - cases_exclusive_info_viewed: once per held role per render of the
     asymmetric card, never on a language repaint (app._retranslating).
   - no share button for a guest (a press writes a sharing event for a
     student who has no teammates), and none on the shared brief.
   - the share button keeps its id (share-info-btn-<n>) and its handler
     (window.app.markInfoShared(), which reads event.target), and holds
     text only, so the target is the button.
   - a station revisit shows the button done when every held role is
     already marked shared.
   - in class the team pieces show a role and a tick, never the sharer's
     text: in the asymmetric arm the piece is the sharer's to say. Only the
     open demo, whose teammates are simulated and cannot speak, opens a told
     piece to its text.
   - the asymmetric card strips the opening role marker only
     (stripLeading); the shared brief strips every marker (stripAll).
   - every authored or teacher-typed text is escaped at the sink.
   ============================================================ */
(function () {
    'use strict';

    // Role names, icons and colours. The inks are the darker set the role
    // card already used in app.js (showRoleActions), with the Narrator's
    // taken one step darker (#8F5A14, from the accessibility work):
    // role-coloured text sits on the role's tint in the key
    // detail and the team pieces, and #A05F12 reads 4.3:1 there.
    var ROLE = {
        navigator: { icon: 'micon-compass',    ink: '#1F7A4D', tint: '#E7F1E3', name: { en: 'Navigator', el: 'Πλοηγός' } },
        narrator:  { icon: 'micon-mic',        ink: '#8F5A14', tint: '#F5EDDC', name: { en: 'Narrator',  el: 'Αφηγητής' } },
        recorder:  { icon: 'micon-square-pen', ink: '#11657D', tint: '#E4EEF3', name: { en: 'Recorder',  el: 'Καταγραφέας' } },
        critic:    { icon: 'micon-search',     ink: '#4E5F94', tint: '#EEF1F8', name: { en: 'Critic',    el: 'Κριτικός' } }
    };

    // The page's own words, EN and EL. Scenario text comes from the model.
    var T = {
        lock:       { en: 'Only you can see your card', el: 'Μόνο εσύ βλέπεις την κάρτα σου' },
        lockSolo:   { en: 'Private to you', el: 'Μόνο για σένα' },
        tell:       { en: 'Tell your team', el: 'Πες το στην ομάδα σου' },
        tellSolo:   { en: 'What only you know', el: 'Τι ξέρεις μόνο εσύ' },
        keyDetail:  { en: 'Key detail', el: 'Βασικό στοιχείο' },
        job:        { en: 'Your job', el: 'Η δουλειά σου' },
        jobs:       { en: 'Your jobs', el: 'Οι δουλειές σου' },
        share:      { en: 'Mark shared with my team', el: 'Το είπα στην ομάδα' },
        shared:     { en: '✓ Shared!', el: '✓ Το είπες!' },
        merged:     { en: 'Small team: you hold two roles', el: 'Μικρή ομάδα: κρατάς δύο ρόλους' },
        brief:      { en: 'Team brief', el: 'Ενημέρωση ομάδας' },
        briefLead:  { en: 'Each piece is written to the role that holds it. Read yours aloud when it is your turn.',
                      el: 'Κάθε κομμάτι είναι γραμμένο για τον ρόλο που το κρατά. Διάβασε το δικό σου δυνατά όταν έρθει η σειρά σου.' },
        yourRole:   { en: 'Your role', el: 'Ο ρόλος σου' },
        allJobs:    { en: 'Everyone’s job', el: 'Η δουλειά του καθενός' },
        door:       { en: 'Open AR View', el: 'Άνοιξε την Προβολή AR' },
        doorAgain:  { en: 'Open AR View again', el: 'Άνοιξε ξανά την Προβολή AR' },
        strip:      { en: 'Team pieces', el: 'Τα κομμάτια της ομάδας' },
        count:      { en: '{n} of {t} told', el: '{n} από {t} ειπώθηκαν' },
        allTold:    { en: 'All four told. Write the report together.', el: 'Ειπώθηκαν και τα τέσσερα. Γράψε την αναφορά μαζί με την ομάδα σου.' },
        told:       { en: 'Told', el: 'Ειπώθηκε' },
        waiting:    { en: 'Not yet', el: 'Όχι ακόμα' },
        covered:    { en: 'Told with a paired role', el: 'Ειπώθηκε μαζί με άλλο ρόλο' },
        you:        { en: 'You', el: 'Εσύ' },
        announce:   { en: '{role} told their piece. {n} of {t} told.', el: '{role}: το κομμάτι ειπώθηκε. {n} από {t}.' },
        demoNote:   { en: 'Demo: tap a teammate to see what they said.',
                      el: 'Δοκιμή: πάτησε έναν συμπαίκτη για να δεις τι είπε.' },
        words:      { en: 'Words', el: 'Λέξεις' },
        wordsHint:  { en: 'Tap a word to see what it means.', el: 'Πάτησε μια λέξη για να δεις τι σημαίνει.' },
        wordExample: { en: 'Example:', el: 'Παράδειγμα:' },
        noWords:    { en: 'No vocabulary for the current station.', el: 'Δεν υπάρχει λεξιλόγιο για αυτόν τον σταθμό.' }
    };

    function L(lang, key) {
        var e = T[key];
        if (!e) return key;
        return e[lang] || e.en;
    }
    function fill(s, map) {
        return String(s).replace(/\{(\w+)\}/g, function (m, k) { return map[k] != null ? map[k] : m; });
    }
    function esc(s) {
        return MV.html.escape(s);
    }
    function meta(role) { return ROLE[role] || ROLE.navigator; }
    function roleName(role, lang) { return meta(role).name[lang] || meta(role).name.en; }
    function icon(cls) { return '<span class="micon ' + cls + '" aria-hidden="true"></span>'; }
    function inkStyle(role) { var m = meta(role); return '--ink:' + m.ink + ';--tint:' + m.tint; }
    function isEmpty(m) { return window.MARSVET_BriefModel.isEmpty(m); }

    /* ------------------------------------------------------------------
       Pure renderers: a view in, an HTML string out. No app state.
       ------------------------------------------------------------------ */

    /** The clue: each block a lead-in, then a list (two lines or more) or a line. */
    function clueHTML(m) {
        return m.clueBlocks.map(function (b) {
            var out = b.head ? '<p class="bv3-clue-lead">' + esc(b.head) + '</p>' : '';
            if (b.lines.length > 1) {
                out += '<ul class="bv3-clue">' + b.lines.map(function (l) {
                    return '<li>' + esc(l) + '</li>';
                }).join('') + '</ul>';
            } else if (b.lines.length === 1) {
                out += '<p class="bv3-clue-line">' + esc(b.lines[0]) + '</p>';
            }
            return out;
        }).join('');
    }

    /** A job: numbered steps as a list, one or two sentences as a line. */
    function jobHTML(m) {
        if (m.jobSteps.length > 1) {
            return '<ol class="bv3-steps">' + m.jobSteps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
        }
        return m.job ? '<p class="bv3-job-text">' + esc(m.job) + '</p>' : '';
    }

    function whoHTML(m) {
        var who = [m.who, m.scene].filter(Boolean).map(esc).join(' ');
        return who ? '<p class="bv3-who">' + who + '</p>' : '';
    }

    function keyHTML(m, lang, h) {
        if (!m.keyDetail) return '';
        return '<div class="bv3-key">'
            + '<h' + h + ' class="bv3-key-h">' + icon('micon-key') + L(lang, 'keyDetail') + '</h' + h + '>'
            + '<p>' + esc(m.keyDetail) + '</p></div>';
    }

    function clockHTML(when) {
        return when ? '<span class="bv3-clock">' + icon('micon-clock') + '<span>' + esc(when) + '</span></span>' : '';
    }

    /**
     * One role's piece. The single card shows it without a role line (the
     * card's own heading names the role); a merged card, the team brief and
     * an opened team piece show it with one.
     *   o.lang, o.h (level of the piece's heading), o.label (role line),
     *   o.mine (marks "Your role"), o.tell (heading over the clue: 'tell' |
     *   'tellSolo' | ''), o.who (who and scene lines; default on)
     */
    function pieceHTML(m, o) {
        var lang = o.lang || 'en';
        var h = o.h || 3;
        var sub = o.label ? h + 1 : h;
        var html = '<div class="bv3-piece' + (o.mine ? ' is-mine' : '') + '" data-role="' + esc(m.role) + '" style="' + inkStyle(m.role) + '">';
        if (o.label) {
            html += '<div class="bv3-piece-head">'
                + '<h' + h + ' class="bv3-piece-role">' + icon(meta(m.role).icon) + '<span>' + esc(roleName(m.role, lang)) + '</span></h' + h + '>'
                + clockHTML(m.when)
                + (o.mine ? '<span class="bv3-tag">' + L(lang, 'yourRole') + '</span>' : '')
                + '</div>';
        }
        if (o.who !== false) html += whoHTML(m);
        var clue = clueHTML(m);
        if (clue) {
            if (o.tell) html += '<h' + sub + ' class="bv3-h">' + L(lang, o.tell) + '</h' + sub + '>';
            html += '<div class="bv3-clue-box">' + clue + '</div>';
        }
        html += keyHTML(m, lang, sub);
        html += '</div>';
        return html;
    }

    /**
     * The role card (asymmetric arm, a role-divided class without an arm,
     * guest, demo).
     *   v.lang, v.models (one per held role), v.solo
     */
    function cardHTML(v) {
        var lang = v.lang || 'en';
        var models = v.models;
        if (!models.length) return '';
        var merged = models.length > 1;
        var first = models[0];
        var name = models.map(function (m) { return esc(roleName(m.role, lang)); }).join(' + ');
        var icons = models.map(function (m) { return '<span style="color:' + meta(m.role).ink + '">' + icon(meta(m.role).icon) + '</span>'; }).join('');
        var html = '<article class="bv3-card' + (merged ? ' is-merged' : '') + (v.solo ? ' is-solo' : '') + '"'
            + ' data-roles="' + esc(models.map(function (m) { return m.role; }).join(' ')) + '"'
            + ' style="' + inkStyle(first.role) + '" aria-labelledby="bv3-card-name">';
        html += '<header class="bv3-card-head">'
            + '<h2 id="bv3-card-name" class="bv3-card-name"><span class="bv3-card-icons">' + icons + '</span><span>' + name + '</span></h2>'
            + (merged ? '' : clockHTML(first.when))
            + '<p class="bv3-lock">' + icon('micon-lock') + '<span>' + L(lang, v.solo ? 'lockSolo' : 'lock') + '</span></p>'
            + (merged ? '<p class="bv3-merged">' + L(lang, 'merged') + '</p>' : '')
            + '</header>';
        var tell = v.solo ? 'tellSolo' : 'tell';
        models.forEach(function (m) {
            html += pieceHTML(m, { lang: lang, h: 3, label: merged, tell: tell });
        });
        var withJob = models.filter(function (m) { return m.job; });
        if (withJob.length) {
            html += '<div class="bv3-job">';
            html += '<h3 class="bv3-h bv3-job-h">' + L(lang, withJob.length > 1 ? 'jobs' : 'job') + '</h3>';
            if (withJob.length > 1) {
                html += '<ul class="bv3-jobs">' + withJob.map(function (m) {
                    return '<li style="' + inkStyle(m.role) + '"><span class="bv3-jobs-role">' + icon(meta(m.role).icon) + esc(roleName(m.role, lang)) + '</span>' + jobHTML(m) + '</li>';
                }).join('') + '</ul>';
            } else {
                html += jobHTML(withJob[0]);
            }
            html += '</div>';
        }
        html += '</article>';
        return html;
    }

    /**
     * The shared team brief (symmetric arm, a Shared class, Week 0).
     *   v.lang, v.models (all four, time order), v.mine (roles the seat holds)
     */
    function teamBriefHTML(v) {
        var lang = v.lang || 'en';
        var models = v.models.filter(function (m) { return !isEmpty(m); });
        if (!models.length) return '';
        var mine = v.mine || [];
        var html = '<section class="bv3-brief" aria-labelledby="bv3-brief-title">'
            + '<div class="bv3-brief-head"><h2 id="bv3-brief-title" class="bv3-brief-title">' + L(lang, 'brief') + '</h2>'
            + '<p class="bv3-brief-lead">' + L(lang, 'briefLead') + '</p></div>'
            + '<div class="bv3-brief-grid">';
        models.forEach(function (m) {
            var isMine = mine.indexOf(m.role) !== -1;
            html += '<article class="bv3-brief-piece' + (isMine ? ' is-mine' : '') + '" style="' + inkStyle(m.role) + '">'
                + pieceHTML(m, { lang: lang, h: 3, label: true, mine: isMine, tell: '' })
                + '</article>';
        });
        html += '</div>';
        var withJob = models.filter(function (m) { return m.job; });
        if (withJob.length) {
            html += '<h3 class="bv3-h bv3-brief-jobs-h">' + L(lang, 'allJobs') + '</h3><ul class="bv3-jobs bv3-brief-jobs">'
                + withJob.map(function (m) {
                    var isMine = mine.indexOf(m.role) !== -1;
                    return '<li class="' + (isMine ? 'is-mine' : '') + '" style="' + inkStyle(m.role) + '">'
                        + '<span class="bv3-jobs-role">' + icon(meta(m.role).icon) + esc(roleName(m.role, lang))
                        + (isMine ? '<span class="bv3-tag">' + L(lang, 'yourRole') + '</span>' : '') + '</span>'
                        + jobHTML(m) + '</li>';
                }).join('') + '</ul>';
        }
        html += '</section>';
        return html;
    }

    /**
     * What a simulated teammate says when the demo visitor taps their tile:
     * one line, as speech.
     */
    var SAID_MAX_WORDS = 30;
    function saidLine(m) {
        if (!m) return '';
        // The piece itself when it is short (the training mission's pinned
        // pieces; every station once the shorter station texts land), else
        // its key detail. The line is shown as speech, so a line quoted
        // whole loses its marks; a closing mark that ends a quoted phrase
        // inside the line stays with its opening one.
        var unquote = function (t) {
            var line = String(t || '').trim();
            var whole = line.match(/^["\u201C\u00AB]\s*([\s\S]*?)\s*["\u201D\u00BB]$/);
            return (whole && !/["\u201C\u201D\u00AB\u00BB]/.test(whole[1])) ? whole[1] : line;
        };
        var words = function (t) { return String(t || '').split(/\s+/).filter(Boolean).length; };
        // A long text says its opening sentences, as many as fit the line,
        // and always the whole first one: a line is never cut inside a
        // sentence. Today's key details often open with one long sentence;
        // the shorter station texts bring each under the limit.
        var opening = function (t) {
            // A sentence ends at . ! or ? (a closing quote or bracket may
            // follow) before a space, or at a blank line. No look-behind in
            // the pattern: Safari before 16.4 rejects it and would drop this
            // whole file on older iPhones.
            var sentences = String(t || '').trim()
                .replace(/\n\s*\n/g, '\u0000')
                .replace(/([.!?]["'\u201D\u2019\u00BB)]?)\s+/g, '$1\u0000')
                .split('\u0000')
                .map(function (x) { return x.replace(/\s+/g, ' ').trim(); })
                .filter(Boolean);
            var out = [];
            for (var i = 0; i < sentences.length; i++) {
                if (out.length && words(out.concat(sentences[i]).join(' ')) > SAID_MAX_WORDS) break;
                out.push(sentences[i]);
            }
            return out.join(' ');
        };
        var clue = (m.clueLines || []).join(' ').trim();
        if (clue && words(clue) <= SAID_MAX_WORDS) return unquote(clue);
        if (m.keyDetail) return unquote(opening(m.keyDetail));
        return unquote(opening((m.clueLines && m.clueLines[0]) || ''));
    }
    function saidHTML(m, lang) {
        var line = saidLine(m);
        if (!line) return '';
        return '<p class="bv3-said" style="' + inkStyle(m.role) + '">'
            + '<span class="bv3-said-who">' + icon(meta(m.role).icon) + '<span>' + esc(roleName(m.role, lang || 'en')) + '</span></span>'
            + '<q class="bv3-said-line">' + esc(line) + '</q></p>';
    }

    /**
     * The team block: its heading, the share button, and (where the class
     * tracks who has told) the four pieces.
     *   v.lang, v.demo,
     *   v.button: null | { id, done, label, role } (null: no button),
     *   v.tiles: null | [{ role, state: 'told'|'covered'|'waiting', mine,
     *            piece: model|null (the demo only, a told teammate) }]
     */
    function stripHTML(v) {
        var lang = v.lang || 'en';
        var tiles = v.tiles || null;
        var total = tiles ? tiles.length : 0;
        var told = tiles ? tiles.filter(function (t) { return t.state !== 'waiting'; }).length : 0;
        var html = '<div class="bv3-strip-head"><h2 id="bv3-strip-title" class="bv3-strip-title">' + L(lang, 'strip') + '</h2>';
        if (tiles) html += '<span class="bv3-strip-count' + (told === total ? ' is-full' : '') + '">' + fill(L(lang, 'count'), { n: told, t: total }) + '</span>';
        if (v.button) {
            // Text only inside the button: markInfoShared() reads event.target.
            var b = v.button;
            html += b.done
                ? '<button type="button" class="bv3-share is-done" id="' + esc(b.id) + '" style="' + inkStyle(b.role) + '" disabled>' + esc(b.label) + '</button>'
                : '<button type="button" class="bv3-share" id="' + esc(b.id) + '" style="' + inkStyle(b.role) + '" data-on-click="window.app.markInfoShared()">' + esc(b.label) + '</button>';
        }
        html += '</div>';
        if (!tiles) return html;
        html += '<ul class="bv3-square">';
        var pieces = '';
        tiles.forEach(function (t) {
            var m = meta(t.role);
            var state = t.state === 'told'
                ? icon('micon-check') + '<span>' + L(lang, 'told') + '</span>'
                : (t.state === 'covered' ? icon('micon-check') + '<span>' + L(lang, 'covered') + '</span>'
                    : '<span>' + L(lang, 'waiting') + '</span>');
            var inner = '<span class="bv3-tile-name">' + icon(m.icon) + '<span>' + esc(roleName(t.role, lang)) + '</span>'
                + (t.mine ? '<span class="bv3-tag">' + L(lang, 'you') + '</span>' : '') + '</span>'
                + '<span class="bv3-tile-state">' + state + '</span>';
            var cls = 'bv3-tile is-' + t.state + (t.mine ? ' is-mine' : '');
            if (t.piece) {
                var pid = 'bv3-piece-' + t.role;
                html += '<li class="' + cls + ' has-piece" style="' + inkStyle(t.role) + '">'
                    + '<button type="button" class="bv3-tile-btn" aria-expanded="false" aria-controls="' + pid + '"'
                    + ' data-on-click="window.MarsBriefingV3.togglePiece(this)">' + inner + '</button></li>';
                pieces += '<div class="bv3-strip-piece" id="' + pid + '" hidden>'
                    + saidHTML(t.piece, lang)
                    + '</div>';
            } else {
                html += '<li class="' + cls + '" style="' + inkStyle(t.role) + '">' + inner + '</li>';
            }
        });
        html += '</ul>' + pieces;
        if (total && told === total) html += '<p class="bv3-strip-done">' + icon('micon-circle-check') + '<span>' + L(lang, 'allTold') + '</span></p>';
        if (v.demo && told > 0) html += '<p class="bv3-strip-note">' + L(lang, 'demoNote') + '</p>';
        return html;
    }

    /**
     * The words: each term a chip; a tap opens its meaning under the row.
     * The chip keeps the classes and the handler the app counts look-ups
     * with (.vocab-item, data-vocab-idx, trackVocabTapAt).
     *   v.lang, v.items: [{ term, def, example? }], v.open: index or -1,
     *   v.emptyText
     */
    function wordsHTML(v) {
        var lang = v.lang || 'en';
        var html = '<div class="bv3-words-head"><h2 id="bv3-words-title" class="bv3-words-title">' + L(lang, 'words') + '</h2>';
        if (!v.items.length) return html + '</div><p class="bv3-words-none">' + esc(v.emptyText || L(lang, 'noWords')) + '</p>';
        html += '<p class="bv3-words-hint">' + L(lang, 'wordsHint') + '</p></div><div class="bv3-chips">';
        var open = typeof v.open === 'number' ? v.open : -1;
        v.items.forEach(function (w, i) {
            html += '<button type="button" class="vocab-item bv3-chip" data-vocab-idx="' + i + '"'
                + ' lang="en" data-def="' + esc(w.def) + '"'
                + (w.example ? ' data-example="' + esc(w.example) + '"' : '') + ' aria-expanded="' + (i === open ? 'true' : 'false') + '"'
                + ' aria-controls="bv3-word-def" data-on-click="window.app.trackVocabTapAt(this)">'
                + '<span class="vocab-term">' + esc(w.term) + '</span></button>';
        });
        html += '</div>';
        var cur = v.items[open];
        html += '<div id="bv3-word-def" class="bv3-def" aria-live="polite">'
            + (cur ? defInner(cur.term, cur.def, cur.example, lang) : '') + '</div>';
        return html;
    }
    function defInner(term, def, example, pageLang) {
        // A missing Greek definition falls back to English.
        var langIn = function (t) { return /[Ͱ-Ͽἀ-῿]/.test(t) ? 'el' : 'en'; };
        return '<p class="bv3-def-term" lang="en">' + esc(term) + '</p><p class="bv3-def-text" lang="' + langIn(def) + '">' + esc(def) + '</p>'
            + (example ? '<p class="bv3-def-text">' + L(pageLang, 'wordExample') + ' <span lang="' + langIn(example) + '">' + esc(example) + '</span></p>' : '');
    }

    /**
     * May the words of this story show their example sentences? Not where a
     * report is checked against an answer key (the ready stories and a
     * teacher's copy of one): their examples use words that the key accepts.
     * A story from the hub's story builder has no key.
     */
    function showsExamples(scenario) {
        return !!scenario && !(scenario.locations || []).some(function (loc) {
            var task = (loc && loc.writingTask) || {};
            var high = (task.scaffolding && task.scaffolding.high) || {};
            return Array.isArray(high.answers) && high.answers.some(Boolean);
        });
    }

    /**
     * The scene doorway: the station's scene as a picture that is itself
     * the one button into the AR view (openARCameraView, which logs
     * ar_view_opened, as the old bottom bar's AR View did). Its name is its
     * label; the picture has an empty alt.
     *   v.lang, v.image ('' for none), v.again
     */
    function doorwayHTML(v) {
        var lang = v.lang || 'en';
        var label = L(lang, v.again ? 'doorAgain' : 'door');
        return '<button type="button" class="bv3-door' + (v.image ? ' has-image' : '') + (v.again ? ' is-again' : '') + '"'
            + ' data-on-click="openARCameraView()">'
            + (v.image ? '<img class="bv3-door-img" src="' + esc(v.image) + '" alt="" decoding="async">' : '')
            + '<span class="bv3-door-label">' + icon('micon-camera') + '<span>' + label + '</span></span>'
            + '</button>';
    }

    /* ------------------------------------------------------------------
       App glue: read the app's state, call the renderers. app.js calls
       these by name; each runs once per render.
       ------------------------------------------------------------------ */

    function langOf(app) { return (app && app.currentLanguage) || 'en'; }

    function effectiveRoles(app) {
        var roles = null;
        if (app && typeof app._getEffectiveRoles === 'function') {
            try { roles = app._getEffectiveRoles(); } catch (e) { roles = null; }
        }
        if (!roles || !roles.length) roles = [app && app.currentRole];
        return roles.filter(Boolean);
    }

    function isSolo(app) {
        try { return !!(app && typeof app._isGuestSolo === 'function' && app._isGuestSolo()); }
        catch (e) { return false; }
    }

    function i18n(key, fallback) {
        return (typeof window.i18nT === 'function') ? window.i18nT(key, fallback) : fallback;
    }

    function model(location, role, lang, opts) {
        return window.MARSVET_BriefModel.forRole(location, role, lang, opts);
    }

    function exclusiveOf(location) {
        return (location && ((location.content && location.content.roleExclusiveInfo) || location.roleExclusiveInfo)) || {};
    }

    /**
     * The asymmetric role card. Returns HTML; app.showRoleActions() puts it
     * in place and files station_content_delivered as before.
     */
    function roleCard(app, location) {
        // Start the Rashomon engine on this surface if the path that brought
        // the student here did not (the live-session, QR and resume paths go
        // through loadScenarioById, which never did): the share button, the
        // team pieces and their revisit state read it. A no-op when it runs
        // already, and only in the asymmetric arm, as in briefing-v2.
        var cs = window.ConditionSystem;
        var rn = window.RashomonNarrative;
        if (cs && typeof cs.isAsymmetric === 'function' && cs.isAsymmetric()
            && rn && typeof rn.init === 'function' && typeof rn.isActive === 'function'
            && app.currentScenario && !rn.isActive(app.currentScenario.id, app.teamId, app._roleClaimWeek)) {
            try {
                rn.init(app.currentScenario, app.currentRole, app.currentLocationIndex || 0,
                    (typeof app._rashomonOptions === 'function') ? app._rashomonOptions() : undefined);
            } catch (e) { /* the card still renders; the share state stays local */ }
        }

        var lang = langOf(app);
        var roles = effectiveRoles(app);
        var models = roles.map(function (r) { return model(location, r, lang); })
            .filter(function (m) { return !isEmpty(m); });
        if (!models.length) return '';

        // Research: the held roles' exclusive information was shown. Not on a
        // language repaint (app._retranslating): renderCurrentLocation keeps
        // its lifecycle events out of the EN/EL toggle, and this card is drawn
        // through showRoleActions, outside that guard.
        var exclusive = exclusiveOf(location);
        var held = roles.filter(function (r) { return exclusive[r]; });
        if (window.CASES && app.casesEnabled && !app._retranslating) {
            held.forEach(function (role) {
                try { window.CASES.trackExclusiveInfoViewed(role, app.currentLocationIndex, 'exclusive_' + role); } catch (e) { /* never break the card */ }
            });
        }
        return cardHTML({ lang: lang, models: models, solo: isSolo(app) });
    }

    /** The shared team brief. Returns HTML. */
    function teamBrief(app, location) {
        var lang = langOf(app);
        var order = window.MARSVET_BriefModel.order(location);
        // In the demo and in a class without
        // a research arm each piece is worded for the whole team ("The torn
        // piece … reads:", no "Share this with your team."); the study's
        // shared arm keeps the words it had.
        var study = (typeof app._hasResearchArm === 'function') ? app._hasResearchArm() : true;
        var reword = (!study && app.constructor && typeof app.constructor._teamWordedPiece === 'function')
            ? app.constructor._teamWordedPiece : null;
        var models = order.map(function (r) {
            return model(location, r, lang, { marker: 'all', transform: reword });
        });
        return teamBriefHTML({ lang: lang, models: models, mine: effectiveRoles(app) });
    }

    /**
     * The share button for the seat, or null: none for a guest, none when
     * the seat holds no clue here. Done when every held role is already
     * marked shared at the station (a revisit).
     */
    function shareButton(app, location) {
        if (isSolo(app)) return null;
        var roles = effectiveRoles(app);
        var exclusive = exclusiveOf(location);
        var held = roles.filter(function (r) { return exclusive[r]; });
        if (!held.length) return null;
        var done = false;
        var rn = window.RashomonNarrative;
        try {
            if (rn && rn.isActive() && typeof rn.isPerspectiveShared === 'function') {
                done = held.every(function (r) { return rn.isPerspectiveShared(r); });
            }
        } catch (e) { done = false; }
        var lang = langOf(app);
        return {
            id: 'share-info-btn-' + app.currentLocationIndex,
            done: done,
            label: done ? i18n('panel.sharedDone', L(lang, 'shared')) : L(lang, 'share'),
            role: roles[0]
        };
    }

    // The last count drawn per station, so a change is announced once.
    var stripMemo = { key: null, roles: null, since: 0 };

    function stationKey(app) {
        return (app && app.currentScenario && app.currentScenario.id) + '::' + (app && app.currentLocationIndex);
    }

    /**
     * The team block, drawn into #rashomon-timeline-panel by
     * app.renderTimelineAssembly(), which decides who has told.
     *   s: null (no pieces tracked in this class: the button alone) or
     *      { order, shared, covered, mine, demo } (role lists)
     */
    function renderStrip(app, location, s) {
        var host = document.getElementById('rashomon-timeline-panel');
        if (!host) {
            // Put back in its place (index.html's side column, after the
            // scene) if anything took it out of the page.
            var door = document.getElementById('scene-illustration-host') || document.getElementById('scene-doorway');
            if (!door || !door.parentNode) return;
            host = document.createElement('div');
            host.id = 'rashomon-timeline-panel';
            door.parentNode.insertBefore(host, door.nextSibling);
        }
        var lang = langOf(app);
        var tiles = null;
        if (s) {
            var reword = (app.constructor && typeof app.constructor._teamWordedPiece === 'function')
                ? app.constructor._teamWordedPiece : null;
            tiles = s.order.map(function (role) {
                var state = s.shared.indexOf(role) !== -1 ? 'told' : (s.covered.indexOf(role) !== -1 ? 'covered' : 'waiting');
                var mine = s.mine.indexOf(role) !== -1;
                var piece = null;
                if (s.demo && !mine && state === 'told') {
                    piece = model(location, role, lang, { transform: reword });
                    if (isEmpty(piece)) piece = null;
                }
                return { role: role, state: state, mine: mine, piece: piece };
            });
        }
        var button = shareButton(app, location);
        if (!tiles && !button) { clearStrip(); return; }
        // Keep a teammate's piece open across a repaint (a new share or the
        // language toggle redraws the block).
        var open = host.querySelector('.bv3-tile-btn[aria-expanded="true"]');
        var openId = open ? open.getAttribute('aria-controls') : null;
        var body = host.querySelector('.bv3-strip-body');
        var live = host.querySelector('.bv3-strip-live');
        if (!body || !live) {
            host.innerHTML = '<section class="bv3-strip" aria-labelledby="bv3-strip-title"><div class="bv3-strip-body"></div>'
                + '<p class="bv3-strip-live sr-only" role="status" aria-live="polite"></p></section>';
            body = host.querySelector('.bv3-strip-body');
            live = host.querySelector('.bv3-strip-live');
        }
        body.innerHTML = stripHTML({ lang: lang, tiles: tiles, demo: !!(s && s.demo), button: button });
        if (openId) {
            var btn = body.querySelector('.bv3-tile-btn[aria-controls="' + openId + '"]');
            if (btn) setPiece(btn, true);
        }
        // Announce a newly told piece, once: never on the first paint of a
        // station or the shares that come back with it (a revisit replays
        // the team's earlier shares within the first moments), never on a
        // repaint with the same pieces (the language toggle).
        var key = stationKey(app);
        var toldRoles = tiles ? tiles.filter(function (t) { return t.state !== 'waiting'; }).map(function (t) { return t.role; }) : [];
        var now = Date.now();
        var fresh = stripMemo.key !== key;
        if (tiles && !fresh && stripMemo.roles && toldRoles.length > stripMemo.roles.length && now - stripMemo.since > 2000) {
            var newest = toldRoles.filter(function (r) { return stripMemo.roles.indexOf(r) === -1; })[0];
            live.textContent = fill(L(lang, 'announce'), {
                role: newest ? roleName(newest, lang) : '', n: toldRoles.length, t: tiles.length
            });
        }
        stripMemo = { key: key, roles: toldRoles, since: fresh ? now : stripMemo.since };
        host.hidden = false;
        placeWords();
    }

    function clearStrip() {
        var host = document.getElementById('rashomon-timeline-panel');
        if (host) { host.innerHTML = ''; host.hidden = true; }
        placeWords();
    }

    /**
     * Where the words sit. From 768 px wide the page has two columns, and
     * the words go under the role card, in the main column, so the two
     * columns end at about the same height; the team block stays after the
     * scene, so the page still reads in the order read, see, tell. On a
     * phone (one column), and on the shared brief (both columns, its
     * doorway and words side by side under it), they keep index.html's
     * place in the side column, before the way on. Run after every paint of
     * the card or the brief (renderStrip and clearStrip end with it) and
     * when the window crosses 768 px (a tablet or phone turned): a move of
     * the same block, never a repaint.
     */
    var WIDE = '(min-width: 768px)';
    function childOf(parent, cls) {
        var kids = (parent && parent.children) || [];
        for (var i = 0; i < kids.length; i++) if (kids[i].classList && kids[i].classList.contains(cls)) return kids[i];
        return null;
    }
    function placeWords() {
        try {
            var words = document.getElementById('vocab-panel');
            var main = document.getElementById('bv3-main');
            var content = document.getElementById('ar-content');
            var side = childOf(content, 'bv3-side');
            if (!words || !main || !side || main.parentNode !== content) return;
            var wide = !!(window.matchMedia && window.matchMedia(WIDE).matches);
            var brief = !!content.querySelector('.bv3-brief');
            if (wide && !brief) {
                if (words.parentNode !== main) main.appendChild(words);
            } else if (words.parentNode !== side) {
                side.insertBefore(words, childOf(side, 'ar-navigation'));
            }
        } catch (e) { /* the words keep their place */ }
    }
    try {
        var wideQuery = window.matchMedia && window.matchMedia(WIDE);
        if (wideQuery && wideQuery.addEventListener) wideQuery.addEventListener('change', placeWords);
        else if (wideQuery && wideQuery.addListener) wideQuery.addListener(placeWords);
    } catch (e) { /* no media queries: the words keep their place */ }

    function setPiece(btn, on) {
        var id = btn.getAttribute('aria-controls');
        var panel = id && document.getElementById(id);
        btn.setAttribute('aria-expanded', on ? 'true' : 'false');
        if (panel) panel.hidden = !on;
    }

    /** Open one told teammate's piece (the demo only); a second tap closes it. */
    function togglePiece(btn) {
        var on = btn.getAttribute('aria-expanded') !== 'true';
        var strip = btn.closest('.bv3-strip-body');
        if (strip) {
            Array.prototype.forEach.call(strip.querySelectorAll('.bv3-tile-btn[aria-expanded="true"]'), function (b) {
                if (b !== btn) setPiece(b, false);
            });
        }
        setPiece(btn, on);
    }

    // The open word, per station, so the language toggle keeps it open.
    var wordMemo = { key: null, open: -1 };

    /** The words block. Returns HTML for #vocab-content. */
    function words(app, vocabulary) {
        var lang = langOf(app);
        var key = stationKey(app);
        if (wordMemo.key !== key) wordMemo = { key: key, open: -1 };
        var list = Array.isArray(vocabulary) ? vocabulary : [];
        var examples = showsExamples(app && app.currentScenario);
        var items = list.map(function (v) {
            return {
                term: v && v.term, def: window.MARSVET_BriefModel.text(v && v.definition, lang),
                example: examples ? window.MARSVET_BriefModel.text(v && v.example, lang).trim() : ''
            };
        });
        if (wordMemo.open >= items.length) wordMemo.open = -1;
        return wordsHTML({
            lang: lang, items: items, open: wordMemo.open,
            emptyText: i18n('app.noVocabForLocation', L(lang, 'noWords'))
        });
    }

    function toggleWord(chip) {
        var box = chip.closest('#vocab-content') || document;
        var idx = Number(chip.getAttribute('data-vocab-idx'));
        var on = chip.getAttribute('aria-expanded') !== 'true';
        Array.prototype.forEach.call(box.querySelectorAll('.bv3-chip[aria-expanded="true"]'), function (c) {
            c.setAttribute('aria-expanded', 'false');
        });
        chip.setAttribute('aria-expanded', on ? 'true' : 'false');
        var def = document.getElementById('bv3-word-def');
        if (def) {
            var term = chip.querySelector('.vocab-term');
            def.innerHTML = on ? defInner(term ? term.textContent : '', chip.getAttribute('data-def') || '',
                chip.getAttribute('data-example') || '', langOf(window.app)) : '';
        }
        wordMemo.open = on ? idx : -1;
    }

    // One listener for the chips' own behaviour (open and close). The
    // look-up itself is counted by the chip's onclick (app.trackVocabTapAt),
    // which runs first and counts an opening only.
    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('click', function (e) {
            var chip = e.target && e.target.closest ? e.target.closest('.bv3-chip') : null;
            if (chip) toggleWord(chip);
        });
    }

    /**
     * Has this device already been in the station's scene? Read from what
     * it holds, with nothing new written: the ar_view_opened record the
     * analytics module keeps for the session (openARCameraView logs it;
     * none for a guest), the findings the scene stores for each role, or
     * the scene's own marks of what was tapped.
     */
    function sceneSeen(app, scenario, location) {
        if (!scenario) return false;
        var idx = app.currentLocationIndex;
        try {
            var events = (window.LA && Array.isArray(window.LA.events)) ? window.LA.events : [];
            for (var i = events.length - 1; i >= 0; i--) {
                var e = events[i];
                if (e && e.eventType === 'ar_view_opened' && e.data
                    && e.data.scenarioId === scenario.id && Number(e.data.locationIndex) === Number(idx)) return true;
            }
        } catch (e1) { /* fall through to the stored traces */ }
        try {
            var roles = effectiveRoles(app);
            for (var j = 0; j < roles.length; j++) {
                if (localStorage.getItem('marsvet:findings:' + scenario.id + '::' + idx + '::' + roles[j])) return true;
            }
            if (location && location.id) {
                var tapped = JSON.parse(localStorage.getItem('mvet:tapped:' + scenario.id + '::' + location.id) || '[]');
                if (Array.isArray(tapped) && tapped.length) return true;
            }
        } catch (e2) { /* storage blocked: not seen */ }
        return false;
    }

    /**
     * Draw the scene doorway into #scene-doorway. The picture is the
     * station's own scene image (sceneImage); a teacher's scene, on a story of
     * the teacher's or in place of a ready station's, gets the doorway as a
     * plain button (its photo shows in the scene illustration below it, as
     * before). The same rule marks the page for
     * the Writing Task button: an outline before the scene (the doorway is
     * the filled action), filled after it.
     */
    function doorway(app, scenario, location) {
        var host = document.getElementById('scene-doorway');
        if (!host) return;
        var again = sceneSeen(app, scenario, location);
        var image = (location && !location.customSceneId && typeof location.sceneImage === 'string') ? location.sceneImage : '';
        host.innerHTML = doorwayHTML({ lang: langOf(app), image: image, again: again });
        var screen = document.getElementById('ar-screen');
        if (screen) screen.classList.toggle('bv3-scene-seen', again);
    }

    window.MarsBriefingV3 = {
        roleCard: roleCard,
        teamBrief: teamBrief,
        renderStrip: renderStrip,
        clearStrip: clearStrip,
        placeWords: placeWords,
        words: words,
        doorway: doorway,
        togglePiece: togglePiece,
        sceneSeen: sceneSeen,
        // The pure renderers and the strings, for the tests and the prototype.
        html: {
            card: cardHTML,
            teamBrief: teamBriefHTML,
            strip: stripHTML,
            words: wordsHTML,
            doorway: doorwayHTML,
            piece: pieceHTML,
            said: saidHTML
        },
        saidLine: saidLine,
        ROLE: ROLE,
        T: T
    };
})();

// The handlers of the markup this file writes (js/event-actions.js): each
// key is the text of one of its data-on-<event> attributes, and the function
// under it runs that text, with `this` the element and `event` the event.
if (typeof window !== 'undefined' && window.MVActions) window.MVActions.define({
    "window.app.markInfoShared()": function (event) {
        window.app.markInfoShared()
    },
    "window.MarsBriefingV3.togglePiece(this)": function (event) {
        window.MarsBriefingV3.togglePiece(this)
    },
    "window.app.trackVocabTapAt(this)": function (event) {
        window.app.trackVocabTapAt(this)
    },
    "openARCameraView()": function (event) {
        openARCameraView()
    },
});
