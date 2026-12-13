/**
 * The app's own code, read the way the pages run it, for scripts/prescene-lint.mjs.
 *
 * The pre-scene lint checks the texts students read before the AR scene
 * against the code that consumes them, so it must not carry its own copies of
 * that code: a copy drifts, and then the lint passes texts the app treats
 * differently. Everything here is taken from the source files at run time:
 *
 *   ar-app/js/role-marker.js        loaded in a sandbox as the page loads it
 *   ar-app/js/answer-match.js       the answer matcher both graders share
 *   ar-app/js/answer-key.js         blank labels, for readable answer ids
 *   ar-app/js/scenario-normalize.js the legacy-shape repair the app runs
 *   ar-app/js/ar-scenes/*.js        the scene configs, self-registering
 *   ar-app/app.js                   _extractKeyTerms and
 *                                   extractRequiredInfoElements, lifted by
 *                                   brace matching (the grading terms), and
 *                                   _teamWordedPiece (Week 0's pinned lines)
 *   ar-app/js/cases-framework.js    hasTerm, the grader's term match
 *   ar-app/hub.html                 deAR and the role-task split of the
 *                                   case-mat generator (the printed kit)
 *   tests/audit-copy.mjs            its RULES array (the copy rules)
 *   tests/unit/greek-student-voice.test.mjs
 *                                   its PLURAL / NOT_PLURAL patterns
 *
 * A lifted piece that cannot be found, or does not compile, throws: a lint
 * that silently skipped a rule would read as a pass.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

// ── A small JavaScript scanner ─────────────────────────────────────────────
//
// Brace matching that knows where code is: it skips strings, template
// literals (and walks into their ${…} substitutions), comments and regular
// expression literals. _extractKeyTerms holds regex literals with quote
// characters in them and deAR holds regex literals with brackets, so a plain
// character count would end in the wrong place.

const REGEX_AFTER_WORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete',
    'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const REGEX_AFTER_CHARS = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';',
    '+', '-', '*', '%', '<', '>', '~', '^']);

/** End index (exclusive) of the string literal that opens at `i`. */
function skipString(src, i) {
    const q = src[i];
    let j = i + 1;
    while (j < src.length) {
        const c = src[j];
        if (c === '\\') { j += 2; continue; }
        if (c === q) return j + 1;
        if (c === '\n') throw new Error('unterminated string literal at ' + i);
        j++;
    }
    throw new Error('unterminated string literal at ' + i);
}

/**
 * End index (exclusive) of the regex literal that opens at `i`, flags
 * included, or -1 when the slash cannot open one (a line ends first).
 */
export function skipRegex(src, i) {
    let j = i + 1;
    let inClass = false;
    while (j < src.length) {
        const c = src[j];
        if (c === '\n') return -1;
        if (c === '\\') { j += 2; continue; }
        if (inClass) { if (c === ']') inClass = false; j++; continue; }
        if (c === '[') { inClass = true; j++; continue; }
        if (c === '/') {
            j++;
            while (j < src.length && /[a-z]/i.test(src[j])) j++;
            return j;
        }
        j++;
    }
    return -1;
}

/**
 * Walk the code characters of `src` from `from`, calling visit(ch, index) for
 * each one outside strings, comments and regex literals (the code inside a
 * template literal's ${…} is visited; the template's own text is not).
 * visit returns true to stop; scanCode then returns that index, else -1.
 */
export function scanCode(src, from, visit) {
    let i = from;
    let braceDepth = 0;
    const tplStack = [];
    let lastSig = null;
    let lastWord = '';
    const resumeTemplate = (k) => {
        // k is just past the opening backtick or a closing `}` of ${…}
        let j = k;
        while (j < src.length) {
            const c = src[j];
            if (c === '\\') { j += 2; continue; }
            if (c === '`') return { end: j + 1, sub: false };
            if (c === '$' && src[j + 1] === '{') return { end: j + 2, sub: true };
            j++;
        }
        throw new Error('unterminated template literal');
    };
    while (i < src.length) {
        const c = src[i];
        const n = src[i + 1];
        if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
        if (c === '/' && n === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; continue; }
        if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
        if (c === '"' || c === "'") { i = skipString(src, i); lastSig = 'lit'; lastWord = ''; continue; }
        if (c === '`') {
            const r = resumeTemplate(i + 1);
            i = r.end;
            if (r.sub) { braceDepth++; tplStack.push(braceDepth); lastSig = '{'; lastWord = ''; }
            else { lastSig = 'lit'; lastWord = ''; }
            continue;
        }
        if (c === '/') {
            const regexOk = lastSig === null || REGEX_AFTER_CHARS.has(lastSig) || REGEX_AFTER_WORDS.has(lastWord);
            if (regexOk) {
                const e = skipRegex(src, i);
                if (e > 0) { i = e; lastSig = 'lit'; lastWord = ''; continue; }
            }
        }
        if (c === '}' && tplStack.length && tplStack[tplStack.length - 1] === braceDepth) {
            tplStack.pop();
            braceDepth--;
            const r = resumeTemplate(i + 1);
            i = r.end;
            if (r.sub) { braceDepth++; tplStack.push(braceDepth); lastSig = '{'; lastWord = ''; }
            else { lastSig = 'lit'; lastWord = ''; }
            continue;
        }
        if (/[A-Za-z_$0-9]/.test(c)) {
            let j = i;
            while (j < src.length && /[A-Za-z_$0-9]/.test(src[j])) j++;
            lastWord = src.slice(i, j);
            lastSig = 'word';
            i = j;
            continue;
        }
        if (c === '{') braceDepth++;
        else if (c === '}') braceDepth--;
        if (visit(c, i)) return i;
        lastSig = c;
        lastWord = '';
        i++;
    }
    return -1;
}

const CLOSE = { '{': '}', '[': ']', '(': ')' };

/** Index of the bracket that closes the one at `openIdx`. */
export function matchBracket(src, openIdx) {
    const open = src[openIdx];
    if (!CLOSE[open]) throw new Error('matchBracket: no bracket at ' + openIdx);
    const stack = [];
    const end = scanCode(src, openIdx, (ch, i) => {
        if (CLOSE[ch]) { stack.push(CLOSE[ch]); return false; }
        if (ch === '}' || ch === ']' || ch === ')') {
            const want = stack.pop();
            if (want !== ch) throw new Error(`matchBracket: ${ch} at ${i} closes ${want}`);
            return stack.length === 0;
        }
        return false;
    });
    if (end < 0) throw new Error('matchBracket: unbalanced from ' + openIdx);
    return end;
}

/** Index of the first `;` at bracket depth 0 from `from`. */
function statementEnd(src, from) {
    let depth = 0;
    const end = scanCode(src, from, (ch) => {
        if (CLOSE[ch]) depth++;
        else if (ch === '}' || ch === ']' || ch === ')') depth--;
        else if (ch === ';' && depth === 0) return true;
        return false;
    });
    if (end < 0) throw new Error('statementEnd: no terminating semicolon');
    return end;
}

/**
 * A class or object method of `src` (`\n<indent>name(params) {…}`), by brace
 * matching. Exactly one definition must exist. Returns { params, body, text }.
 */
export function liftMethod(src, name) {
    const re = new RegExp('\\n([ \\t]+)(?:static\\s+)?(?:async\\s+)?' + name.replace(/\$/g, '\\$') + '\\s*\\(([^)]*)\\)\\s*\\{', 'g');
    const hits = [...src.matchAll(re)];
    if (hits.length !== 1) throw new Error(`liftMethod: ${name} defined ${hits.length} times`);
    const m = hits[0];
    const open = m.index + m[0].length - 1;
    const close = matchBracket(src, open);
    return { params: m[2].trim(), body: src.slice(open + 1, close), text: src.slice(m.index + 1, close + 1) };
}

/** A `function name(params) {…}` declaration of `src`, by brace matching. */
export function liftFunction(src, name) {
    const re = new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\(([^)]*)\\)\\s*\\{', 'g');
    const hits = [...src.matchAll(re)];
    if (hits.length !== 1) throw new Error(`liftFunction: ${name} defined ${hits.length} times`);
    const m = hits[0];
    const open = m.index + m[0].length - 1;
    const close = matchBracket(src, open);
    return { params: m[1].trim(), body: src.slice(open + 1, close), text: src.slice(m.index, close + 1) };
}

/** The initialiser of `const name = …;` inside `src` (first occurrence). */
export function liftConstExpression(src, name, from = 0) {
    const decl = 'const ' + name + ' = ';
    const at = src.indexOf(decl, from);
    if (at < 0) throw new Error(`liftConstExpression: ${decl}not found`);
    const start = at + decl.length;
    const end = statementEnd(src, start);
    return src.slice(start, end).trim();
}

/** The regex literal assigned by `const name = /…/flags;` in `src`. */
export function liftRegexConst(src, name) {
    const decl = 'const ' + name + ' = /';
    const at = src.indexOf(decl);
    if (at < 0) throw new Error(`liftRegexConst: ${name} not found`);
    const start = at + decl.length - 1;
    const end = skipRegex(src, start);
    if (end < 0) throw new Error(`liftRegexConst: ${name} is not a regex literal`);
    return evalExpression(src.slice(start, end));
}

/** Evaluate a lifted expression with nothing in scope. */
export function evalExpression(text) {
    return new Function('"use strict"; return (' + text + ');')();
}

// ── Loading the app's modules ──────────────────────────────────────────────

/** Run classic scripts in a fresh sandbox with a bare `window`; return it. */
export function runScripts(files, extra = {}) {
    const window = { console: { log() {}, warn() {}, error() {} }, ...extra };
    const ctx = { window, console: window.console, ...extra };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of files) {
        vm.runInContext(readFileSync(f, 'utf8'), ctx, { filename: f });
    }
    return { window: ctx.window, ctx };
}

/** Where the repository's files are. */
export function repoPaths(repo) {
    const arApp = join(repo, 'ar-app');
    return {
        repo,
        arApp,
        data: join(arApp, 'scenarios-data.js'),
        app: join(arApp, 'app.js'),
        // hub.html's own code, which the page loads from js/pages/hub/ (the
        // Content-Security-Policy refuses inline script).
        hub: join(arApp, 'js', 'pages', 'hub', 'controller.js'),
        cases: join(arApp, 'js', 'cases-framework.js'),
        roleMarker: join(arApp, 'js', 'role-marker.js'),
        briefModel: join(arApp, 'js', 'brief-model.js'),
        answerMatch: join(arApp, 'js', 'answer-match.js'),
        answerKey: join(arApp, 'js', 'answer-key.js'),
        normalize: join(arApp, 'js', 'scenario-normalize.js'),
        scenes: join(arApp, 'js', 'ar-scenes'),
        auditCopy: join(repo, 'tests', 'audit-copy.mjs'),
        greekVoiceTest: join(repo, 'tests', 'unit', 'greek-student-voice.test.mjs'),
    };
}

/** js/role-marker.js as the page loads it. */
export function loadRoleMarker(paths) {
    const rm = runScripts([paths.roleMarker]).window.MARSVET_RoleMarker;
    if (!rm || typeof rm.stripLeading !== 'function' || typeof rm.stripAll !== 'function') {
        throw new Error('role-marker.js did not register MARSVET_RoleMarker');
    }
    return rm;
}

/** js/brief-model.js, after js/role-marker.js, which it reads, as the pages load them. */
export function loadBriefModel(paths) {
    const bm = runScripts([paths.roleMarker, paths.briefModel]).window.MARSVET_BriefModel;
    if (!bm || typeof bm.forRole !== 'function') throw new Error('brief-model.js did not register MARSVET_BriefModel');
    return bm;
}

/** js/answer-match.js and js/answer-key.js, in the order hub.html loads them. */
export function loadAnswerModules(paths) {
    const { window } = runScripts([paths.answerMatch, paths.answerKey]);
    if (!window.MARSVET_AnswerMatch || !window.AnswerKey) throw new Error('answer modules did not register');
    return { match: window.MARSVET_AnswerMatch, key: window.AnswerKey };
}

/** js/scenario-normalize.js, the legacy-shape repair app.js and hub.html run. */
export function loadNormalizer(paths) {
    const fn = runScripts([paths.normalize]).window.MARSVET_normalizeScenarioShape;
    if (typeof fn !== 'function') throw new Error('scenario-normalize.js did not register');
    return fn;
}

/**
 * The grading-term extractor of app.js: the real _extractKeyTerms and
 * extractRequiredInfoElements, lifted by brace matching and bound to one
 * object, so extractRequiredInfoElements reaches _extractKeyTerms through
 * `this` exactly as it does on the app.
 */
export function loadTermExtractor(paths) {
    const src = readFileSync(paths.app, 'utf8');
    const terms = liftMethod(src, '_extractKeyTerms');
    const req = liftMethod(src, 'extractRequiredInfoElements');
    const obj = {};
    obj._extractKeyTerms = new Function(terms.params, terms.body);
    obj.extractRequiredInfoElements = new Function(req.params, req.body);
    return obj;
}

/**
 * app.js's static _teamWordedPiece(text): a piece worded for the whole team,
 * that is without the frame every Week 0 piece carries by design (plan rule
 * 9, SPEC-handoff): the opening "Your torn piece of … reads:" («Το κομμάτι …
 * σας γράφει:») loses its "Your" («σας») and the closing "Share this with
 * your team." (and its Greek forms) goes. The lint reads Week 0 pieces this
 * way for the copy rules and the Greek plural check, so the pinned words are
 * not held against a writer, and the frame is whatever the app matches.
 */
export function loadTeamWorded(paths) {
    const m = liftMethod(readFileSync(paths.app, 'utf8'), '_teamWordedPiece');
    return new Function(m.params, m.body);
}

/**
 * The grader's own term match (js/cases-framework.js hasTerm): a term counts
 * when it stands in the text between non-letters/digits, case-insensitive.
 * The framework holds it twice, as closures over the text it grades, each
 * after its own escapeRe; every copy is lifted, with the escapeRe declared
 * before it, and they must agree (the text variable aside), or the lift
 * throws. Returns hasTerm(term, text).
 */
export function loadGraderHasTerm(paths) {
    const src = readFileSync(paths.cases, 'utf8');
    const decl = 'const hasTerm = (term) => {';
    const found = [];
    let at = src.indexOf(decl);
    while (at >= 0) {
        const open = at + decl.length - 1;
        const close = matchBracket(src, open);
        const body = src.slice(open + 1, close);
        const v = /\.test\((\w+)\)/.exec(body);
        if (!v) throw new Error('cases-framework.js hasTerm: no .test(<text>) in its body');
        const escAt = src.lastIndexOf('const escapeRe = ', at);
        if (escAt < 0) throw new Error('cases-framework.js hasTerm: no escapeRe declared before it');
        found.push({ body, textVar: v[1], escape: liftConstExpression(src, 'escapeRe', escAt) });
        at = src.indexOf(decl, close);
    }
    if (!found.length) throw new Error('cases-framework.js: hasTerm not found');
    const same = (f) => f.escape + '\n' + f.body.replace(new RegExp('\\b' + f.textVar + '\\b', 'g'), 'TEXT').replace(/\s+/g, ' ');
    if (new Set(found.map(same)).size !== 1) throw new Error('cases-framework.js: the copies of hasTerm (or their escapeRe) differ');
    const f = found[0];
    const make = new Function(f.textVar, 'const escapeRe = ' + f.escape + ';\nreturn (term) => {' + f.body + '};');
    return (term, text) => make(String(text == null ? '' : text))(term);
}

/**
 * The printed kit's own text handling, from hub.html's case-mat generator
 * (generateCaseMats): deAR, which rewrites AR wording for paper teams, and
 * the split that turns a role's instructions into task items. Both are
 * lifted from inside the generator, so a change there reaches the lint.
 */
export function loadKitText(paths) {
    const hub = readFileSync(paths.hub, 'utf8');
    const gen = liftFunction(hub, 'generateCaseMats');
    const deAR = evalExpression(liftConstExpression(gen.body, 'deAR'));
    if (typeof deAR !== 'function') throw new Error('hub.html deAR is not a function');
    const splits = [];
    let at = gen.body.indexOf('.split(/');
    while (at >= 0) {
        const recv = /([A-Za-z_$][\w$]*)$/.exec(gen.body.slice(Math.max(0, at - 40), at));
        const end = skipRegex(gen.body, at + 7);
        if (recv && /stepsraw$/i.test(recv[1]) && end > 0) {
            splits.push({ receiver: recv[1], literal: gen.body.slice(at + 7, end), after: gen.body.slice(end, end + 18) });
        }
        at = gen.body.indexOf('.split(/', at + 1);
    }
    if (!splits.length) throw new Error('hub.html: no role-task split found in generateCaseMats');
    const literals = [...new Set(splits.map((s) => s.literal))];
    if (literals.length !== 1) throw new Error('hub.html: the role-task splits differ: ' + literals.join(' / '));
    for (const s of splits) {
        if (!s.after.startsWith(').filter(Boolean)')) {
            throw new Error(`hub.html: ${s.receiver}.split is no longer followed by .filter(Boolean)`);
        }
    }
    const splitRe = evalExpression(literals[0]);
    /**
     * The kit's task items for one role's instructions, as quadHtml (the A3
     * mat's role boxes) builds them. The slips take a job's steps from
     * js/brief-model.js jobSteps, as the AR card does.
     */
    const taskItems = (text) => String(text || '').split(splitRe).filter(Boolean).map((s) => s.trim());
    return { deAR, splitRe, splitSource: literals[0], taskItems, receivers: splits.map((s) => s.receiver) };
}

/** tests/audit-copy.mjs's RULES array, read out of its source. */
export function loadCopyRules(paths) {
    const src = readFileSync(paths.auditCopy, 'utf8');
    const at = src.indexOf('const RULES = [');
    if (at < 0) throw new Error('tests/audit-copy.mjs: const RULES = [ not found');
    const open = at + 'const RULES = '.length;
    const close = matchBracket(src, open);
    const rules = evalExpression(src.slice(open, close + 1));
    if (!Array.isArray(rules) || !rules.length || !rules.every((r) => r && r.id && r.re instanceof RegExp)) {
        throw new Error('tests/audit-copy.mjs: RULES did not evaluate to { id, re } entries');
    }
    return rules;
}

/** The second-person-plural heuristics of tests/unit/greek-student-voice.test.mjs. */
export function loadGreekPlural(paths) {
    const src = readFileSync(paths.greekVoiceTest, 'utf8');
    const PLURAL = liftRegexConst(src, 'PLURAL');
    const NOT_PLURAL = liftRegexConst(src, 'NOT_PLURAL');
    // pluralWords() of the test, re-stated over the lifted patterns.
    const pluralWords = (text) => [...String(text).matchAll(PLURAL)].map((m) => m[2]).filter((w) => !NOT_PLURAL.test(w));
    return { PLURAL, NOT_PLURAL, pluralWords };
}

// ── Scenario data ──────────────────────────────────────────────────────────

const DATA_OPEN = 'const SCENARIOS_DATA = ';

/**
 * SCENARIOS_DATA out of a scenarios-data.js text. The object is strict JSON
 * (tools/sdpatch.mjs relies on the same fact), so it parses without running
 * the file.
 */
export function parseScenariosData(text) {
    const a = text.indexOf(DATA_OPEN);
    if (a < 0) throw new Error('SCENARIOS_DATA not found');
    const start = a + DATA_OPEN.length;
    const end = text.indexOf('\n};', start);
    if (end < 0) throw new Error('SCENARIOS_DATA: closing \\n}; not found');
    return JSON.parse(text.slice(start, end + 2));
}

// ── Scene configs and scene art ────────────────────────────────────────────

/** Every scene config, keyed `<scenarioId>#<locationIndex>`. */
export function loadSceneConfigs(paths) {
    const out = {};
    if (!existsSync(paths.scenes)) return out;
    const files = readdirSync(paths.scenes).filter((f) => f.endsWith('.js')).sort();
    const { window } = runScripts(files.map((f) => join(paths.scenes, f)));
    const all = window.AR_SCENES || {};
    for (const sid of Object.keys(all)) {
        for (const key of Object.keys(all[sid])) {
            const e = all[sid][key];
            if (e && typeof e.locationIndex === 'number') out[sid + '#' + e.locationIndex] = e;
        }
    }
    return out;
}

/** Every string leaf of a value (keys excluded). */
export function stringLeaves(v, out = []) {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => stringLeaves(x, out));
    else if (v && typeof v === 'object') Object.keys(v).forEach((k) => stringLeaves(v[k], out));
    return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The words drawn on an SVG scene: the text of its <text> elements. */
export function svgText(file) {
    if (!file || !existsSync(file)) return [];
    const svg = readFileSync(file, 'utf8');
    const out = [];
    for (const m of svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)) {
        const t = m[1].replace(/<[^>]+>/g, ' ')
            .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
                if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
                return ENTITIES[e.toLowerCase()] ?? all;
            })
            .replace(/\s+/g, ' ').trim();
        if (t) out.push(t);
    }
    return out;
}
