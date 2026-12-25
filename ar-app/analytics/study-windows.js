/**
 * study-windows.js — a research export cut to one study by its days.
 *
 * No learner takes part in two studies (owner's decision of 18 December
 * 2026), and no platform record carries a study id: on the platform a study
 * is its days. The admin sets each platform study's first and last days in
 * the hub's Research programme (Arrange studies, js/research-archive.js),
 * which saves them to researchStages. This module turns those documents into
 * windows, cuts dated records to one window, and lists the participants
 * (teacher and pseudonym) seen in two studies' windows, so an analyst can
 * leave them out.
 *
 * A window is the days from `from` to `to`, both included. A study with only
 * one day set is that one day, as its card in the Research programme reads.
 * A record belongs to a window when its date, read as an Athens calendar
 * day, falls inside
 * it; a record whose date cannot be read belongs to no study. researchStages
 * holds no teacher set (isValidResearchStage in firestore.rules lists its
 * keys), so a window cuts by days alone.
 *
 * Only the designated admin may read researchStages. For anyone else the
 * read is refused and the export offers "All dates" alone, which is the
 * export with every date.
 *
 * A file of its own because the hub and the analytics dashboard both offer
 * the research export and neither can import the other's code.
 */
(function (root) {
    'use strict';

    const DAY = /^\d{4}-\d{2}-\d{2}$/;
    const STAGES = 'researchStages';
    const calendar = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit'
    });

    /**
     * The studies an export can be cut to: each platform study in
     * researchStages with a day set, in the admin's order.
     * @param {Array<{id: string, data: Object}>} docs
     * @returns {Array<{id: string, label: string, from: string, to: string}>}
     */
    function windowsFromStages(docs) {
        const out = [];
        (Array.isArray(docs) ? docs : []).forEach((doc) => {
            const d = (doc && doc.data) || {};
            if (d.kind !== 'platform') return;
            const from = DAY.test(d.from || '') ? d.from : '';
            const to = DAY.test(d.to || '') ? d.to : '';
            if (!from && !to) return;
            out.push({
                id: String(doc.id),
                label: typeof d.label === 'string' ? d.label : '',
                from: from || to,
                to: to || from,
                order: Number.isInteger(d.order) ? d.order : 999,
            });
        });
        return out
            .sort((a, b) => (a.order - b.order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
            .map(({ id, label, from, to }) => ({ id, label, from, to }));
    }

    /** The calendar day of a time (ISO string, Firestore Timestamp, Date or ms), YYYY-MM-DD, or ''. */
    function dayOf(t) {
        if (t === null || t === undefined || t === '') return '';
        let ms = NaN;
        if (typeof t === 'number') ms = t;
        else if (typeof t.toMillis === 'function') ms = t.toMillis();
        else if (typeof t.toDate === 'function') ms = t.toDate().getTime();
        else if (t instanceof Date) ms = t.getTime();
        else ms = Date.parse(t);
        if (!Number.isFinite(ms)) return '';
        const parts = {};
        for (const p of calendar.formatToParts(ms)) parts[p.type] = p.value;
        return `${parts.year}-${parts.month}-${parts.day}`;
    }

    /** Does the time fall on a day of the window? No window ("All dates") holds every record. */
    function inWindow(win, t) {
        if (!win) return true;
        const day = dayOf(t);
        return !!day && win.from <= day && day <= win.to;
    }

    /** The rows whose `field` falls in the window; every row when there is none. */
    function cut(rows, win, field) {
        const list = Array.isArray(rows) ? rows : [];
        return win ? list.filter((r) => inWindow(win, r && r[field])) : list;
    }

    /**
     * Records of { session, events } cut to the window: a session started in
     * it, with its events dated in it.
     */
    function cutRecords(records, win) {
        if (!win || !Array.isArray(records)) return records;
        return records
            .filter((r) => inWindow(win, r && r.session && r.session.startTime))
            .map((r) => Object.assign({}, r, { events: cut(r.events, win, 'timestamp') }));
    }

    /**
     * The participants seen in two studies' windows.
     *
     * A key (teacher and pseudonym) is listed when it has a record on a day
     * of one study that is not a day of the other, and a record on a day of
     * the other that is not a day of the first. Two studies that share days
     * cannot be told apart by date on those days, so a learner seen only on
     * shared days is not listed: two studies set to the same days are one
     * data collection, not two.
     *
     * @param {Array<{teacherUid: string, participant: string, at: *}>} records
     * @param {Array} windows  from windowsFromStages
     * @returns {Array<{teacherUid: string, participant: string, studies: string[], firstDay: string, lastDay: string}>}
     *          sorted by teacher, then participant; `studies` in the windows' order
     */
    function overlaps(records, windows) {
        const wins = Array.isArray(windows) ? windows : [];
        if (wins.length < 2) return [];
        const byKey = new Map();
        (Array.isArray(records) ? records : []).forEach((r) => {
            if (!r || !r.participant) return;
            const day = dayOf(r.at);
            if (!day) return;
            const inside = wins.filter((w) => w.from <= day && day <= w.to).map((w) => w.id);
            if (!inside.length) return;
            const key = JSON.stringify([r.teacherUid || '', String(r.participant)]);
            if (!byKey.has(key)) byKey.set(key, { teacherUid: r.teacherUid || '', participant: String(r.participant), days: new Map() });
            byKey.get(key).days.set(day, inside);
        });
        const out = [];
        byKey.forEach((k) => {
            const sets = [...k.days.values()];
            const seen = wins.map((w) => w.id).filter((id) => sets.some((s) => s.includes(id)));
            const apart = seen.some((a) => seen.some((b) => a !== b &&
                sets.some((s) => s.includes(a) && !s.includes(b)) &&
                sets.some((s) => s.includes(b) && !s.includes(a))));
            if (!apart) return;
            const days = [...k.days.keys()].sort();
            out.push({ teacherUid: k.teacherUid, participant: k.participant, studies: seen,
                firstDay: days[0], lastDay: days[days.length - 1] });
        });
        return out.sort((a, b) => (a.teacherUid < b.teacherUid ? -1 : a.teacherUid > b.teacherUid ? 1 : 0) ||
            (a.participant < b.participant ? -1 : a.participant > b.participant ? 1 : 0));
    }

    /**
     * The studies with days, read from researchStages; [] when the read is
     * refused (anyone but the designated admin) or fails.
     */
    async function readWindows(db) {
        if (!db || typeof db.collection !== 'function') return [];
        try {
            // From the server, as every read of the research programme is
            // (js/research-archive.js): a cached answer offline could hold
            // stale days, or none, and cut an export to the wrong window.
            const snap = await db.collection(STAGES).get({ source: 'server' });
            return windowsFromStages(snap.docs.map((d) => ({ id: d.id, data: d.data() })));
        } catch (e) {
            return [];
        }
    }

    /**
     * Is the signed-in account the designated admin (the `admin` claim), the
     * one account that may read researchStages? Asked before the read, so no
     * one else's page tries it. The panel can open on arrival (the live
     * dashboard's link), while the sign-in is still being restored and
     * currentUser is null: the answer waits for it.
     */
    async function mayRead() {
        try {
            const fb = root.firebase;
            const auth = fb && fb.apps && fb.apps.length && typeof fb.auth === 'function' ? fb.auth() : null;
            let user = auth && auth.currentUser;
            if (auth && !user && typeof auth.onAuthStateChanged === 'function') {
                let stop = null;
                user = await new Promise((settled) => { stop = auth.onAuthStateChanged(settled, () => settled(null)); });
                if (typeof stop === 'function') stop();
            }
            if (!user || typeof user.getIdTokenResult !== 'function') return false;
            const r = await user.getIdTokenResult();
            return !!(r && r.claims && r.claims.admin === true);
        } catch (e) {
            return false;
        }
    }

    // ── The study selector of an export panel ──────────────────────────────
    // The page's studies, read once (load) and kept here, so an export reads
    // its scope from the selector alone (scopeOf).
    let loaded = [];
    let loading = null;

    /** The page's studies, read on the first call; the same promise after. */
    function load(db) {
        if (!loading) loading = readWindows(db).then((w) => { loaded = w; return w; });
        return loading;
    }

    /**
     * Add one option per study after the selector's first ("All dates"),
     * once. `nameOf(window)` is the study's name in the page's language.
     */
    function fillSelect(select, windows, nameOf) {
        if (!select || !select.options || select.options.length > 1) return;
        (windows || []).forEach((w) => {
            const option = select.ownerDocument.createElement('option');
            option.value = w.id;
            option.textContent = `${nameOf(w)} (${w.from === w.to ? w.from : w.from + ' – ' + w.to})`;
            select.appendChild(option);
        });
    }

    /** The study a selector names (null for "All dates") and every study, for the overlap list. */
    function scopeOf(select) {
        const id = (select && select.value) || '';
        return { study: loaded.find((w) => w.id === id) || null, studies: loaded.slice() };
    }

    root.MARSVET_StudyWindows = {
        windowsFromStages, dayOf, inWindow, cut, cutRecords, overlaps, readWindows, mayRead, load, fillSelect, scopeOf,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = root.MARSVET_StudyWindows;
    }
})(typeof window !== 'undefined' ? window : globalThis);
