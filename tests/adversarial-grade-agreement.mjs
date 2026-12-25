/**
 * ADVERSARIAL: can the mirror's tick disagree with the score?
 *
 * answer-key.js#gradeBlank is a PORT of CASESFramework#gradeAnswerBlank —
 * cases-framework is a ~1650-line student runtime the Hub does not load. The
 * unit test compares them on the authored answers plus tidy near-misses.
 *
 * The script pushes both with values designed to fall in the CRACKS between them:
 * accent forms, final sigma, comma decimals, embedded numbers, unit suffixes,
 * substring boundaries. A disagreement means the teacher sees a green tick on
 * a blank the auto-grade counted wrong (or vice versa) — on the screen that
 * decides marks.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import vm from 'node:vm';

// fileURLToPath, not .pathname — see the note in adversarial-mirror.mjs. On
// Windows the pathname is "/D:/AR/AR_CLEAN", which Node resolves against the
// current drive into "D:\D:\AR\AR_CLEAN\...".
const repo = fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => readFileSync(join(repo, rel), 'utf8');

// Both graders delegate to js/answer-match.js, which the pages load
// ahead of them. Prepend it here too, in the same order, or the shared matcher
// is simply absent and every grade throws.
const MATCH = load('ar-app/js/answer-match.js');

const AK = new Function('window', 'module',
    MATCH + '\n' + load('ar-app/js/answer-key.js') + '\nreturn window.AnswerKey;')({}, { exports: {} });

const Ctor = new Function('window', 'module',
    MATCH + '\n' + load('ar-app/js/cases-framework.js') + '\nreturn module.exports;')({}, { exports: {} });
const proto = Ctor.prototype;
// Object.create rather than a hand-listed bag of methods: enumerating the
// grader's internals broke the moment it gained a fourth one.
const cases = (spec, v) => proto.gradeAnswerBlank.call(Object.create(proto), spec, v);

const ctx = { window: {}, console };
vm.createContext(ctx);
for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js'])
    vm.runInContext(load(`ar-app/${f}`), ctx, { filename: f });
const DATA = ctx.SCENARIOS_DATA || ctx.window.SCENARIOS_DATA;

const specs = [];
for (const sd of Object.values(DATA))
    for (const sc of sd.scenarios || [])
        (sc.locations || []).forEach((loc, li) => {
            const h = loc?.writingTask?.scaffolding?.high;
            if (Array.isArray(h?.answers)) h.answers.forEach((a, i) => {
                if (a) specs.push({ spec: a, where: `${sc.id}[${li}] blank ${i}` });
            });
        });

/** Values engineered to sit in the cracks between two normalisers. */
function probes(spec) {
    const out = ['', '   ', 'N/A', 'δεν ξέρω', '0', '-1', '1e3', 'NaN', 'null'];
    const acc = spec.accept ? [].concat(spec.accept.en || [], spec.accept.el || [], spec.accept.also || []) : [];
    for (const a of acc) {
        const s = String(a);
        out.push(s, s.toUpperCase(), s.toLowerCase(),
            s + '.', '.' + s, ' ' + s + ' ', s + s,
            s.replace(/ς/g, 'σ'), s.replace(/σ/g, 'ς'),          // final sigma
            s.normalize('NFD'), s.normalize('NFC'),               // accent forms
            s.split('').join(' '),                                // spaced out
            s.slice(0, Math.max(1, s.length - 1)),                // truncated
            'not ' + s, s + ' not', 'δεν ' + s,                   // negated
            s + '123', '123' + s, s.replace(/\s+/g, ''),          // glued digits
            s.replace(/\s+/g, '-'), s.replace(/\s+/g, '\u2011'),    // hyphens for spaces
            s.replace(/-/g, ' '), s.replace(/-/g, ''));           // and none
    }
    if (spec.num) {
        const v = spec.num.value, tol = spec.num.tol || 0;
        out.push(String(v), String(v).replace('.', ','),          // comma decimal
            `${v}`, ` ${v} `, `${v}.0`, `+${v}`, `${v}°C`, `${v} °C`,
            `about ${v}`, `~${v}`, `${v}-${v}`, `${v}/${v}`,
            String(v + tol), String(v - tol),
            String(v + tol + 0.0001), String(v - tol - 0.0001),   // just outside
            `x${v}`, `${v}x`, `1${v}`, `${v}1`);
    }
    if (spec.range) {
        const { min, max } = spec.range;
        out.push(String(min), String(max), String(min - 0.0001), String(max + 0.0001),
            `${min}-${max}`, `${min} to ${max}`, String((min + max) / 2).replace('.', ','));
    }
    return out;
}

let compared = 0;
const diffs = [];
for (const { spec, where } of specs) {
    for (const p of probes(spec)) {
        const a = AK.gradeBlank(spec, p);
        const b = cases(spec, p);
        compared++;
        if (a !== b && diffs.length < 15) {
            diffs.push({ where, value: JSON.stringify(p).slice(0, 40), mirror: a, autograde: b });
        } else if (a !== b) diffs.push({ where: '…' });
    }
}
console.log(`grade comparisons : ${compared}`);
console.log(`DISAGREEMENTS     : ${diffs.length}`);
diffs.slice(0, 15).forEach((d) => d.where === '…' ? null : console.log(
    `  ${d.where}  value=${d.value}\n      mirror shows "${d.mirror}"  auto-grade counted "${d.autograde}"`));
process.exit(diffs.length ? 1 : 0);
