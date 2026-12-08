/**
 * MARS-VET — what a role reads at a station before the scene, as data.
 * ---------------------------------------------------------------------------
 *
 * Pure: no DOM, no app state. Given a location of the catalogue (or a
 * teacher-made one) it returns the items the station page shows for a role,
 * in the order the page shows them:
 *
 *     forRole(location, role, lang)  ->  { role, when, who, scene,
 *                                          clueHeading, clueLines, clueBlocks,
 *                                          keyDetail, job, jobSteps }
 *     forStation(location, lang)     ->  { line, order }
 *
 * The role card and the shared team brief (js/briefing-v3.js) are drawn from
 * these objects, and the printed slips are to take their text from the same
 * calls (plan addendum 3.1b), so the card and the slip cannot drift apart.
 *
 * Text is returned as authored, trimmed, never cut: a teacher's long text is
 * shown in full. Nothing here escapes HTML; the renderers do, at the sink.
 *
 * The role marker ("NAVIGATOR ONLY:") goes through js/role-marker.js, the one
 * home of the two rules: stripLeading for a role's own card (the default),
 * stripAll for the shared brief, where every role's piece is on one page.
 * Loaded before app.js as a plain global, like role-marker.js.
 */
(function (root) {
    'use strict';

    var ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

    /** A bilingual field in one language, the way app.getText reads it. */
    function text(v, lang) {
        if (v == null) return '';
        if (typeof v === 'string') return v;
        if (typeof v === 'object') return String(v[lang || 'en'] || v.en || '');
        return String(v);
    }

    function content(loc) { return (loc && loc.content) || {}; }

    // Both shapes are in use: the templates keep these under content, the
    // two later HVAC scenarios at the location (js/scenario-normalize.js
    // moves them at load; a published copy may not have been through it).
    function perspectives(loc) {
        return content(loc).narrativePerspectives || (loc && loc.narrativePerspectives) || {};
    }
    function clues(loc) {
        return content(loc).roleExclusiveInfo || (loc && loc.roleExclusiveInfo) || {};
    }
    function jobs(loc) {
        return content(loc).roleInstructions || (loc && loc.roleSpecificInstructions) || {};
    }

    /** The four roles in the station's time order (its timelineOrder). */
    function order(loc) {
        var c = content(loc);
        var given = Array.isArray(c.timelineOrder) ? c.timelineOrder
            : (loc && Array.isArray(loc.timelineOrder) ? loc.timelineOrder : []);
        var out = [];
        given.forEach(function (r) { if (ROLES.indexOf(r) !== -1 && out.indexOf(r) === -1) out.push(r); });
        ROLES.forEach(function (r) { if (out.indexOf(r) === -1) out.push(r); });
        return out;
    }

    function stripMarker(s, mode) {
        var rm = root.MARSVET_RoleMarker;
        if (!rm) return String(s || '');
        return mode === 'all' ? rm.stripAll(s) : rm.stripLeading(s);
    }

    // A line that opens with a bullet glyph: the glyph is the author's way of
    // writing a list item, so it goes when the line is drawn as one.
    var BULLET = /^[•▪●‣⁃*\-–]\s+/;

    /** A short line that introduces what follows ("From the dispatch log:"). */
    function isLead(line) {
        return /:$/.test(line) && line.split(/\s+/).length <= 14;
    }

    /**
     * The clue as blocks: a blank line starts a new block, and a block's first
     * line is its lead-in when it ends with a colon and something follows.
     *   "From the dispatch log:\nThe call came at 7:12 PM.\nNo other ..."
     *     -> [{ head: 'From the dispatch log:', lines: ['The call came ...', 'No other ...'] }]
     */
    function clueBlocks(s) {
        var blocks = [];
        String(s || '').split(/\r?\n\s*\r?\n/).forEach(function (chunk) {
            var lines = chunk.split(/\r?\n/)
                .map(function (l) { return l.trim(); })
                .filter(function (l) { return l !== ''; });
            if (!lines.length) return;
            var head = '';
            if (lines.length > 1 && isLead(lines[0])) head = lines.shift();
            else if (lines.length === 1 && isLead(lines[0]) && blocks.length === 0) {
                // A lone lead-in whose material is the next block ("… reads:"
                // then the quote after a blank line) stays its block's head.
                head = lines.shift();
            }
            blocks.push({ head: head, lines: lines.map(function (l) { return l.replace(BULLET, ''); }) });
        });
        // A lead-in left without lines of its own leads the next block.
        for (var i = 0; i < blocks.length - 1; i++) {
            if (blocks[i].head && !blocks[i].lines.length && !blocks[i + 1].head) {
                blocks[i + 1].head = blocks[i].head;
                blocks.splice(i, 1);
                i--;
            }
        }
        return blocks;
    }

    /**
     * A job written as numbered steps ("1. … 2. …") as its steps, numbers
     * dropped; anything else as one step. The step rule is the app's
     * (formatRoleInstructions): a whole 1-2 digit token at the start or after
     * whitespace, so "for 207." is prose, not steps 2, 0 and 07.
     */
    function jobSteps(job) {
        var t = String(job || '').trim();
        if (!t) return [];
        if (/(?:^|\s)\d{1,2}[.)]\s/.test(t)) {
            var steps = t.split(/(?:^|\s)(?=\d{1,2}[.)]\s)/)
                .map(function (s) { return s.trim().replace(/^\d{1,2}[.)]\s*/, '').trim(); })
                .filter(Boolean);
            if (steps.length > 1) return steps;
        }
        return [t];
    }

    /**
     * Does text b already say all of text a (equal, or a inside b), once
     * markers and spacing are set aside? Only that way round: a scene line
     * that says more than its clue is printed.
     */
    function sameText(a, b) {
        var x = stripMarker(String(a || ''), 'all').replace(/\s+/g, ' ').trim().toLowerCase();
        var y = stripMarker(String(b || ''), 'all').replace(/\s+/g, ' ').trim().toLowerCase();
        if (!x || !y) return false;
        return x === y || y.indexOf(x) !== -1;
    }

    /**
     * What one role reads at the station.
     * @param {object} location   a scenario location
     * @param {string} role       navigator | narrator | recorder | critic
     * @param {string} [lang]     'en' (default) or 'el'; a missing Greek field reads English
     * @param {object} [opts]     { marker: 'leading' (default) | 'all',
     *                              transform: function applied to the clue
     *                              after the marker goes, e.g. the shared
     *                              brief's team wording (app.js
     *                              MARSVETApp._teamWordedPiece) }
     */
    function forRole(location, role, lang, opts) {
        var o = opts || {};
        var p = perspectives(location)[role] || {};
        var clueText = stripMarker(text(clues(location)[role], lang), o.marker === 'all' ? 'all' : 'leading');
        if (typeof o.transform === 'function') clueText = String(o.transform(clueText) || '');
        clueText = clueText.trim();
        var blocks = clueBlocks(clueText);
        var lines = [];
        blocks.forEach(function (b) { lines = lines.concat(b.lines); });
        var job = text(jobs(location)[role], lang).trim();
        var scene = text(p.scene, lang).trim();
        // Printed once: in 56 of the catalogue's 120 role cards (English) the
        // scene line was the clue itself, or a part of it, so the card read it
        // twice (owner's test of 7 Dec 2026). The clue stays: it is what the
        // student tells, and what the printed slip carries. No card has a
        // scene line that holds more than its clue, so nothing is lost.
        if (sameText(scene, clueText)) scene = '';
        // The witness line too (owner's test of 7 Dec 2026, second round): in
        // 50 of the catalogue's 256 role cards, English and Greek, it was the
        // opening of the clue word for word (every tourism station), so the
        // card printed it in grey and again under "Tell your team". Printed
        // once, in the clue; also when a scene line kept above already holds it.
        var who = text(p.witness, lang).trim();
        if (who && (sameText(who, clueText) || (scene && sameText(who, scene)))) who = '';
        return {
            role: role,
            when: text(p.timeframe, lang).trim(),
            who: who,
            scene: scene,
            clueText: clueText,
            clueHeading: blocks.length ? blocks[0].head : '',
            clueLines: lines,
            clueBlocks: blocks,
            keyDetail: text(p.keyDetail, lang).trim(),
            job: job,
            jobSteps: jobSteps(job)
        };
    }

    /** The station line and the roles in time order. */
    function forStation(location, lang) {
        return {
            line: text(content(location).scenario, lang).trim(),
            order: order(location)
        };
    }

    /** Does the model hold anything to show? */
    function isEmpty(m) {
        return !(m && (m.when || m.who || m.scene || m.clueLines.length || m.clueHeading || m.keyDetail || m.job));
    }

    root.MARSVET_BriefModel = {
        ROLES: ROLES.slice(),
        forRole: forRole,
        forStation: forStation,
        order: order,
        clueBlocks: clueBlocks,
        jobSteps: jobSteps,
        isEmpty: isEmpty,
        sameText: sameText,
        text: text
    };
}(typeof window !== 'undefined' ? window : globalThis));
