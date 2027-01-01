/**
 * englishLeft(page): the English a Greek teacher page still shows.
 *
 * Runs in the page. Walks every visible text node, the options of visible
 * selects, the placeholder / title / aria-label of visible elements and the
 * document title, and returns the pieces that still carry English words.
 * Not English, on purpose:
 *
 *   - text inside an element marked lang="en" (English content shown as
 *     English: a report a team wrote, an answer key, the «EN» option of the
 *     language switch) or translate="no" (a code, a name);
 *   - data shown as it was typed, passed in as `phrases` (class, team and
 *     student names, the session code), plus e-mail addresses and links;
 *   - single letters (Team A, grade B), codes that mix letters and digits
 *     (W4, SCH1, A2) and the names in ALLOWED.
 *
 * Used by tests/e2e/teacher-greek-coverage.spec.mjs, the gate that stops a
 * half-translated teacher side from coming back.
 */

/** Names and codes that stay in Latin letters in Greek too. */
export const ALLOWED = [
    'MARS', 'VET', 'MARS-VET', 'PET', 'SET', 'CEFR', 'QR', 'AR', 'PIN', 'CSV', 'JSON', 'PDF', 'ID', 'IDs',
    'HVAC', 'e-mail', 'email', 'mail', 'Excel', 'Google', 'Drive', 'YouTube', 'URL', 'SCH', 'PX', 'OK', 'LRS', 'xAPI',
    'Python', 'SPSS',
    'Wi-Fi', 'WiFi', 'Chrome', 'Safari', 'Firefox', 'Edge', 'iPhone', 'iPad', 'Android',
    'SVG', 'PNG', 'API', 'GDPR', 'UTF', 'TXT', 'min', 'km', 'kW', 'kg', 'cm', 'mm', 'px', 'MB', 'KB',
    // Proper names inside the Greek titles of the built-in scenarios.
    'VRF', 'VIP', 'Check-In', 'Aegean', 'Flavours', 'F&B',
];

/**
 * In the page: the English left on it. Called through page.evaluate with
 * { allowed, phrases } (the function is serialised into the page, so it
 * takes everything it needs as its one argument).
 */
export function englishLeftInPage(arg) {
    const allowed = Array.isArray(arg) ? arg : ((arg && arg.allowed) || []);
    const phrases = Array.isArray(arg) ? [] : ((arg && arg.phrases) || []);
    const allow = new Set(allowed.map((w) => w.toLowerCase()));
    const data = phrases.filter((p) => typeof p === 'string' && p.trim().length > 1)
        .sort((a, b) => b.length - a.length);
    const out = [];
    const seen = new Set();
    const html = document.documentElement;

    const visible = (el) => {
        if (!el || !el.isConnected) return false;
        if (typeof el.checkVisibility === 'function'
            && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
        const r = el.getClientRects();
        if (!r.length) return false;
        for (const x of r) { if (x.width > 0 && x.height > 0) return true; }
        return false;
    };
    const exempt = (el) => {
        const langEl = el.closest('[lang]');
        if (langEl && langEl !== html && /^en\b/i.test(langEl.getAttribute('lang') || '')) return true;
        if (el.closest('[translate="no"]')) return true;
        if (el.closest('script,style,noscript,template')) return true;
        return false;
    };
    const englishWords = (text) => {
        const words = String(text).match(/[A-Za-z][A-Za-z0-9'’&-]*/g) || [];
        return words.filter((w) => {
            const bare = w.replace(/['’&-]+$/, '');
            if (bare.length < 2) return false;
            if (allow.has(bare.toLowerCase()) || allow.has(w.toLowerCase())) return false;
            if (/\d/.test(bare)) return false;
            if (/^MARS-[A-Z0-9]{4}$/.test(bare)) return false; // a class session code
            return true;
        });
    };
    const describe = (el) => {
        const parts = [];
        let e = el;
        for (let i = 0; e && e !== document.body && i < 4; i++, e = e.parentElement) {
            let s = e.tagName.toLowerCase();
            if (e.id) { s += '#' + e.id; parts.unshift(s); break; }
            const cls = (typeof e.className === 'string' ? e.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
            if (cls.length) s += '.' + cls.join('.');
            parts.unshift(s);
        }
        return parts.join(' > ');
    };
    const note = (kind, el, text) => {
        const clean = String(text).replace(/\s+/g, ' ').trim();
        if (!clean) return;
        let scrubbed = clean;
        for (const p of data) scrubbed = scrubbed.split(p).join(' ');
        scrubbed = scrubbed.replace(/\S+@\S+/g, ' ').replace(/https?:\/\/\S+/g, ' ')
            .replace(/\b[\w-]+\.(html|js|json|csv|svg|png)\b/g, ' ');
        const bad = englishWords(scrubbed);
        if (!bad.length) return;
        const key = kind + '|' + clean;
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ kind, text: clean.slice(0, 160), words: bad.slice(0, 8), where: describe(el) });
    };

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const n = walker.currentNode;
        if (!n.nodeValue || !/[A-Za-z]/.test(n.nodeValue)) continue;
        const el = n.parentElement;
        if (!el || el.tagName === 'OPTION' || exempt(el) || !visible(el)) continue;
        note('text', el, n.nodeValue);
    }
    for (const sel of document.querySelectorAll('select')) {
        if (!visible(sel) || exempt(sel)) continue;
        for (const o of sel.options) { if (!exempt(o)) note('option', sel, o.textContent); }
    }
    for (const el of document.querySelectorAll('[placeholder],[title],[aria-label]')) {
        if (!visible(el) || exempt(el)) continue;
        if (el.hasAttribute('placeholder')) note('placeholder', el, el.getAttribute('placeholder'));
        if (el.hasAttribute('title')) note('title', el, el.getAttribute('title'));
        if (el.hasAttribute('aria-label')) note('aria-label', el, el.getAttribute('aria-label'));
    }
    if (/[A-Za-z]{2,}/.test(document.title)) note('document.title', html, document.title);
    return out;
}

/** In a Playwright test: the English left on `page` (or a frame). */
export async function englishLeft(pageOrFrame, phrases = []) {
    return pageOrFrame.evaluate(englishLeftInPage, { allowed: ALLOWED, phrases });
}

/**
 * The open demo's data, as it was typed: class, team and student names,
 * e-mail addresses, the teacher's name, session codes. Read from the demo's
 * own stand-in store and class list (js/demo-storage.js keeps them under the
 * demo's prefix, so the page reads its own keys).
 */
export async function demoDataPhrases(page) {
    return page.evaluate(() => {
        const out = new Set();
        const NAMES = /^(name|teamName|className|displayName|studentName|email|code|classCode|sessionCode|teacherName|members?)$/;
        const walk = (v, key, depth) => {
            if (depth > 8 || v == null) return;
            if (typeof v === 'string') {
                if (NAMES.test(key || '') && v.length < 80) out.add(v);
                return;
            }
            if (Array.isArray(v)) { v.forEach((x) => walk(x, key, depth + 1)); return; }
            if (typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
        };
        for (const k of ['__fakefs', 'marsvet-classes', 'marsvet-teams', 'mvet-teams']) {
            try { walk(JSON.parse(localStorage.getItem(k) || 'null'), '', 0); } catch (e) { /* not JSON */ }
        }
        // The teacher's name in the header.
        const who = document.getElementById('teacher-name');
        if (who && who.textContent.trim()) out.add(who.textContent.trim());
        return [...out];
    });
}
