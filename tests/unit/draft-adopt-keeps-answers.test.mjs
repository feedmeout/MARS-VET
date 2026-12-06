/**
 * "Yes, continue them" deleted the very answers it adopted.
 *
 * The kiosk hand-over bar added in an earlier fix offers an unclaimed draft to whoever is
 * at the tablet now: "There are unfinished answers on the device. Are they
 * yours?" Saying yes merged the draft back into the stash and re-rendered —
 * and renderForm() opens with stashAnswers(), which reads the LIVE controls
 * and deletes any stash entry whose control is empty:
 *
 *     if (picked) answerStash[code] = picked.value;
 *     else delete answerStash[code];
 *
 * The controls live at that moment are the empty ones the student has been
 * looking at since the page loaded, so the delete branch ran once per item and
 * removed exactly what adopt() had just put back. restoreAnswers() then had
 * nothing to restore, and the saveDraft() on the next line persisted the
 * emptied stash — so the answers were not merely unshown, they were gone, and
 * a second reload offered nothing.
 *
 * MEASURED in a real browser against the served page, five answered items:
 *
 *                                   before              after
 *   radios checked after "yes"      0                   5
 *   stored draft                    {"a":{}}            all five
 *
 * The same-student auto-adopt in init() never had the bug: it runs before the
 * first render, when #form-host is still the empty <div> in the markup. That
 * is also the fix — empty the host before re-rendering, the idiom
 * clearAnswers() already uses in the questionnaire for the mirror-image reason.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const Q = readFileSync(resolve(repo, 'ar-app/research-questionnaire.html'), 'utf8');

/** A slice of the questionnaire's script, by its start and the next marker. */
function slice(from, to) {
    const a = Q.indexOf(from);
    assert.notEqual(a, -1, 'missing anchor: ' + from);
    const b = Q.indexOf(to, a);
    assert.notEqual(b, -1, 'missing anchor: ' + to);
    return Q.slice(a, b);
}

/** Parse the subset of markup renderForm actually emits. */
function parse(html) {
    const groups = new Map();
    for (const m of html.matchAll(/<fieldset class="item" data-code="([^"]+)"/g)) {
        groups.set(m[1], []);
    }
    for (const m of html.matchAll(/<input type="radio" name="([^"]+)" value="([^"]+)"/g)) {
        if (groups.has(m[1])) groups.get(m[1]).push({ value: m[2], checked: false });
    }
    const byId = new Map();
    for (const m of html.matchAll(/<input type="(number|text)" id="(f-[^"]+)"/g)) {
        byId.set(m[2], { tagName: 'INPUT', value: '', options: [] });
    }
    for (const m of html.matchAll(/<select id="(f-[^"]+)">([\s\S]*?)<\/select>/g)) {
        const options = [...m[2].matchAll(/<option value="([^"]*)"([^>]*)>/g)]
            .map((o) => ({ value: o[1], disabled: /\bdisabled\b/.test(o[2]) }));
        byId.set(m[1], { tagName: 'SELECT', value: '', options });
    }
    const fieldsets = [...groups.entries()].map(([code, radios]) => ({
        code,
        radios,
        getAttribute: (n) => (n === 'data-code' ? code : null),
        querySelector: (sel) => (/checked/.test(sel) ? radios.find((r) => r.checked) || null : null),
        querySelectorAll: () => radios,
    }));
    return { fieldsets, byId };
}

/** A control the page reads by id and nothing else. */
const el = (extra) => Object.assign({ style: {}, textContent: '', value: '', onclick: null }, extra);

/**
 * The questionnaire's draft + render machinery, running.
 *
 * Everything below comes out of the page itself — the stash, the draft
 * save/offer/restore, and renderForm — so the sequence under test is the one
 * a student's tap actually runs, not a paraphrase of it.
 */
function page({ wave = 'T1', lang = 'en', autoId = '' } = {}) {
    let dom = { fieldsets: [], byId: new Map() };
    const host = {
        style: {},
        set innerHTML(v) { dom = parse(v); },
        get innerHTML() { return ''; },
    };
    const bar = el(), txt = el(), yes = el(), no = el();
    const name = el(), klass = el();
    const fixed = {
        'form-host': host,
        'submit-btn': { parentElement: { style: {} } },
        'draft-resume': bar,
        'draft-resume-text': txt,
        'draft-resume-yes': yes,
        'draft-resume-no': no,
        'student-name': name,
        'class-name': klass,
        timepoint: el(),
    };
    const document_ = {
        getElementById: (id) => (id in fixed ? fixed[id] : (dom.byId.get(id) || null)),
        querySelectorAll: (sel) => {
            assert.match(sel, /#form-host fieldset\[data-code\]/);
            return dom.fieldsets;
        },
    };
    const store = new Map();
    const sessionStorage_ = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };

    let currentWave = wave, isLocked = false;
    const src = slice('const SCALES = {', '    let lang = localStorage')
        + slice('    // ── A re-render must not eat', '    /**\n     * Escape a value')
        + slice('    function attr(s) {', '\n    // ── EL/EN toggle')
        + '\nreturn { renderForm, offerDraft, saveDraft, clearAnswers, restoreAnswers,'
        + '         stashAnswers, stash: answerStash, DRAFT_KEY };';
    const api = new Function('document', 'sessionStorage', 'lang', 'AUTO_ID',
                             'currentWave', 'waveLocked', src)(
        document_, sessionStorage_, lang, autoId, () => currentWave, () => isLocked);

    return {
        ...api,
        els: { bar, txt, yes, no, name, klass },
        stored: () => sessionStorage_.getItem(api.DRAFT_KEY),
        setWave: (w) => { currentWave = w; },
        pick: (code, value) => {
            const fs = dom.fieldsets.find((f) => f.code === code);
            assert.ok(fs, code + ' is not on screen');
            const r = fs.radios.find((x) => x.value === String(value));
            assert.ok(r, code + ' has no option ' + value);
            fs.radios.forEach((x) => { x.checked = false; });
            r.checked = true;
        },
        picked: (code) => {
            const fs = dom.fieldsets.find((f) => f.code === code);
            if (!fs) return undefined;
            const r = fs.radios.find((x) => x.checked);
            return r ? r.value : null;
        },
        codesOnScreen: () => dom.fieldsets.map((f) => f.code),
        checkedCount: () => dom.fieldsets.filter((f) => f.radios.some((r) => r.checked)).length,
    };
}

/** Student A part-fills the form, then walks away. Returns their draft JSON. */
function abandonedDraft(items) {
    const p = page();
    p.els.name.value = 'Anna A';
    p.els.klass.value = 'B2';
    p.renderForm();
    const codes = p.codesOnScreen().slice(0, items);
    assert.equal(codes.length, items, 'the T1 wave should render at least ' + items + ' items');
    // What the page's own listener does on every answer:
    //   host.addEventListener('change', () => { stashAnswers(); saveDraft(); });
    codes.forEach((c, i) => { p.pick(c, (i % 5) + 1); p.stashAnswers(); p.saveDraft(); });
    const raw = p.stored();
    assert.ok(raw, 'A left no draft to hand over');
    return { raw, codes };
}

// ── the behaviour ───────────────────────────────────────────────────────────

test('adopting an offered draft puts every answer back on screen', () => {
    const { raw, codes } = abandonedDraft(5);
    const draft = JSON.parse(raw);
    assert.equal(Object.keys(draft.a).length, 5, 'the draft itself must hold five answers');

    // Student B picks the tablet up: the page has loaded and rendered an empty
    // form, and the bar is offering A's answers.
    const b = page();
    b.renderForm();
    assert.equal(b.checkedCount(), 0, 'B starts on an empty form');
    b.offerDraft(() => Object.assign(b.stash, draft.a));

    b.els.yes.onclick();

    assert.equal(b.checkedCount(), 5,
        'the adopted answers must be checked on the re-rendered form');
    for (const c of codes) {
        assert.equal(b.picked(c), draft.a[c], c + ' came back wrong');
    }
});

test('and does not empty the stash it just filled', () => {
    const { raw } = abandonedDraft(5);
    const draft = JSON.parse(raw);
    const b = page();
    b.renderForm();
    b.offerDraft(() => Object.assign(b.stash, draft.a));
    b.els.yes.onclick();
    assert.deepEqual(Object.keys(b.stash).sort(), Object.keys(draft.a).sort());
});

test('nor the persisted draft, which is the only recoverable copy', () => {
    // The half that made the loss permanent: the re-stamp on the line
    // after renderForm() wrote the emptied stash back over the draft, so the
    // answers could not be offered again on the next load.
    const { raw } = abandonedDraft(5);
    const draft = JSON.parse(raw);
    const b = page();
    b.renderForm();
    b.offerDraft(() => Object.assign(b.stash, draft.a));
    b.els.yes.onclick();
    const after = JSON.parse(b.stored());
    assert.deepEqual(after.a, draft.a, 'the stored draft was overwritten with the empty stash');
});

test('"No, start fresh" still discards everything', () => {
    // The other button must keep discarding — the fix must not have made the
    // stash survive a refusal.
    const { raw } = abandonedDraft(5);
    const draft = JSON.parse(raw);
    const b = page();
    b.renderForm();
    b.offerDraft(() => Object.assign(b.stash, draft.a));
    b.els.no.onclick();
    assert.deepEqual(Object.keys(b.stash), []);
    assert.equal(b.checkedCount(), 0);
    assert.equal(b.stored(), null, 'refusing must drop the persisted draft too');
});

test('the same-student auto-adopt is unaffected', () => {
    // init() adopts before the first render, when #form-host is still empty.
    // That path was always safe and must stay safe.
    const { raw, codes } = abandonedDraft(5);
    const draft = JSON.parse(raw);
    const b = page();
    Object.assign(b.stash, draft.a);   // adopt(), pre-render
    b.renderForm();
    assert.equal(b.checkedCount(), 5);
    for (const c of codes) assert.equal(b.picked(c), draft.a[c]);
});

test('a wave switch still keeps answers the other wave shares', () => {
    // The stash outliving a re-render is the whole point of that finding, and the fix
    // must not have turned renderForm() into something that stops reading the
    // live controls. Answer on T2, switch to T3, come back.
    const p = page({ wave: 'T2' });
    p.renderForm();
    const code = p.codesOnScreen()[0];
    p.pick(code, 4);
    p.setWave('T3');
    p.renderForm();
    p.setWave('T2');
    p.renderForm();
    assert.equal(p.picked(code), '4', 'a live answer must survive a wave round-trip');
});

// ── the shape of the fix, so it cannot be "simplified" back out ─────────────

test('the yes handler clears the host before re-rendering', () => {
    const at = Q.indexOf('yes.onclick = () => {');
    assert.notEqual(at, -1, 'the offer bar has no yes handler');
    // Comments stripped first: the note that explains the fix names
    // renderForm() several lines above the call, and a bare indexOf would
    // read the explanation as the code.
    const raw = Q.slice(at, Q.indexOf('no.onclick', at));
    const body = raw.replace(/^[ \t]*\/\/.*$/gm, '');
    const iClear = body.indexOf("host.innerHTML = ''");
    const iRender = body.indexOf('renderForm()');
    assert.notEqual(iClear, -1, 'the host is no longer emptied — the wipe is back');
    assert.ok(iClear < iRender, 'it has to happen BEFORE the re-render');
    // On the UNSTRIPPED text — the reason lives in the comments the
    // assertion's siblings had to strip out.
    assert.match(raw, /The host is emptied FIRST/,
        'the reason has to stay written down next to the line');
});

test('renderForm still stashes on the way in', () => {
    // The alternative fix — dropping the leading stashAnswers() — would have
    // reintroduced the defect (a language toggle eating the answers). Pin that the
    // fix was made at the call site instead.
    const at = Q.indexOf('function renderForm() {');
    const body = Q.slice(at, Q.indexOf('\n    }', Q.indexOf('restoreAnswers();', at)));
    assert.ok(body.indexOf('stashAnswers();') < body.indexOf("host.innerHTML = '<div class=\"card\""),
        'the entry stash must still run before anything replaces the host');
});
