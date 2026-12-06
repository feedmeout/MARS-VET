/**
 * ADVERSARIAL pass on the grading mirror.
 *
 * NOT a re-run of its own tests. The unit tests were written alongside the
 * code and share its assumptions; the script tries to BREAK the alignment
 * instead — because a mis-aligned mirror shows a teacher one
 * blank's answer next to another blank's expected value, and student marks
 * come out of that screen.
 *
 * Attack surface: reconstructBlanks() walks the template's static prose to
 * locate each blank's value. So the attacks are values engineered to look
 * like that prose.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import vm from 'node:vm';

// fileURLToPath, not .pathname. On Windows a file URL's pathname is
// "/D:/AR/AR_CLEAN" — leading slash and all — and Node resolves that against
// the current drive, so every read became "D:\D:\AR\AR_CLEAN\..." and the
// audit could not run at all on the machine it most needed to run on.
// join() then keeps the separators native rather than hard-coding "/".
const repo = fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => readFileSync(join(repo, rel), 'utf8');

const AK = (() => {
    const src = load('ar-app/js/answer-match.js') + '\n' + load('ar-app/js/answer-key.js');
    return new Function('window', 'module', src + '\nreturn window.AnswerKey;')({}, { exports: {} });
})();

const DATA = (() => {
    const ctx = { window: {}, console };
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(load(`ar-app/${f}`), ctx, { filename: f });
    }
    return ctx.SCENARIOS_DATA || ctx.window.SCENARIOS_DATA;
})();

/** app.js's serializer, ported. */
function serialize(template, values, checks) {
    let vi = 0, ci = 0;
    return String(template).split('\n').map((raw) => (
        raw.replace(/═+/g, ' HR ').replace(/(___+|\[ \]|\[X\])/g, (tok) => {
            if (tok.charAt(0) === '_') { const v = values[vi++]; return v || '___'; }
            return checks[ci++] ? '[X]' : '[ ]';
        })
    )).join('\n').replace(/ HR /g, '\n---\n').replace(/\n{3,}/g, '\n\n').trim();
}

const keyed = [];
for (const sd of Object.values(DATA)) {
    for (const sc of sd.scenarios || []) {
        (sc.locations || []).forEach((loc, li) => {
            const h = loc?.writingTask?.scaffolding?.high;
            if (h && Array.isArray(h.answers) && h.answers.length) keyed.push({ id: sc.id, li, loc, h });
        });
    }
}

// ---------------------------------------------------------------------------
// The attacks. Each is a value a real team could type that is engineered to
// collide with the walk's anchors.
// ---------------------------------------------------------------------------

function attacksFor(template) {
    // Pull REAL static prose out of the template itself — the strongest
    // possible impersonation is the template's own words.
    const lines = template.split('\n')
        .map((l) => l.replace(/(___+|\[ \]|\[X\]|═+)/g, '').trim())
        .filter((l) => l.length > 6);
    const prose = lines.slice(0, 8);
    return [
        ['template prose verbatim', (i) => prose[i % prose.length] || 'x'],
        ['prose + trailing colon', (i) => (prose[i % prose.length] || 'x') + ':'],
        ['two prose lines joined', (i) => (prose[i % prose.length] || 'x') + ' ' + (prose[(i + 1) % prose.length] || 'y')],
        ['the blank marker itself', () => '___'],
        ['a longer blank marker', () => '_______________'],
        ['section-divider lookalike', () => '---'],
        ['checkbox lookalike', () => '[X]'],
        ['unchecked lookalike', () => '[ ]'],
        ['regex metacharacters', () => '.*+?^${}()|[]\\'],
        ['tab and nbsp', () => 'a\tb c'],
        ['zero-width joiner', () => 'a​b'],
        ['RTL override', () => '‮abc'],
        ['very long', () => 'z'.repeat(5000)],
        ['only whitespace', () => '   '],
        ['greek that matches a label', (i) => 'ΕΛΕΓΧΟΣ ' + i],
        ['emoji', () => '🧊❄️'],
        ['html injection', () => '<script>alert(1)</script>'],
        ['quote soup', () => `"'\`«»„“”`],
    ];
}

let cases = 0, misaligned = 0, refused = 0, ok = 0;
const failures = [];
const byAttack = {};

for (const k of keyed) {
    const tpl = k.h.template;
    const nB = (tpl.match(/___+/g) || []).length;
    const nC = (tpl.match(/\[ \]|\[X\]/g) || []).length;
    for (const [name, gen] of attacksFor(tpl)) {
        const values = Array.from({ length: nB }, (_, i) => gen(i));
        const checks = Array.from({ length: nC }, (_, i) => i % 2 === 0);
        const report = serialize(tpl, values, checks);
        const got = AK.reconstructBlanks(tpl, report);
        cases++;

        byAttack[name] = byAttack[name] || { ok: 0, refused: 0, bad: 0 };
        if (got === null) { refused++; byAttack[name].refused++; continue; }   // fail-closed

        // A value can never contain a newline (text inputs), and the
        // serializer trims. Compare on the same footing app.js would produce.
        // app.js takes input.value VERBATIM; the walk only trims. No other
        // normalisation exists, so inventing one here would manufacture
        // failures (it did: 24 of them, all from an unreachable CR attack).
        const want = values.map((v) => {
            const t = String(v).trim();
            return t === '___' ? '' : t;
        });
        const same = JSON.stringify(got) === JSON.stringify(want);
        if (same) { ok++; byAttack[name].ok++; continue; }

        misaligned++; byAttack[name].bad++;
        if (failures.length < 12) {
            const at = want.findIndex((w, i) => got[i] !== w);
            failures.push({
                id: k.id, li: k.li, attack: name, firstBadIndex: at,
                got: JSON.stringify(got[at] || '').slice(0, 70),
                want: JSON.stringify(want[at] || '').slice(0, 70),
            });
        }
    }
}

console.log(`adversarial cases : ${cases}`);
console.log(`  aligned correctly: ${ok}`);
console.log(`  refused (null)   : ${refused}   <- fail-closed, shows key only`);
console.log(`  MIS-ALIGNED      : ${misaligned}   <- the dangerous outcome`);
console.log('\nby attack (ok / refused / MIS-ALIGNED):');
Object.entries(byAttack).sort().forEach(([n, v]) =>
    console.log(`  ${String(v.bad).padStart(3)} bad  ${String(v.refused).padStart(3)} refused  ${String(v.ok).padStart(3)} ok   ${n}`));
if (failures.length) {
    console.log('\nfirst mis-alignments:');
    failures.forEach((f) => console.log(
        `  ${f.id}[${f.li}] "${f.attack}" blank ${f.firstBadIndex}\n      got  ${f.got}\n      want ${f.want}`));
}
process.exit(misaligned > 0 ? 1 : 0);
