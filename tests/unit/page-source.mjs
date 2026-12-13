/**
 * The source of a page as the tests read it: the HTML with the code it used to
 * hold inline put back where its <script src> tag stands.
 *
 * The Content-Security-Policy in firebase.json refuses inline script, so every
 * inline block of every page moved, word for word, into a file under
 * ar-app/js/pages/ that the page loads at the same place. Many tests pin a
 * page's behaviour by reading the page's text; reading the page alone would
 * now miss the code, and a test that asserts something is ABSENT would pass
 * for the wrong reason. readSource() gives them the page with each such file
 * written back inside its tag, so they check what they always checked.
 *
 * Only ar-app/js/pages/ is put back. The other scripts a page loads were
 * always separate files and stay tags, as do the handler registries in
 * ar-app/js/actions/. Any file that is not an ar-app page is returned as
 * fs.readFileSync(path, 'utf8') would return it.
 *
 * tests/unit/csp-no-inline-code.test.mjs reads the pages raw: there, an
 * inline block or an on…= attribute is the failure.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const APP = resolve(here, '..', '..', 'ar-app');
const PAGES_DIR = resolve(APP, 'js', 'pages');

const HEADER = /^\/\/ Part of [^\n]*, loaded by its <script> tag where the code used to sit\r?\n\/\/ inline \(the Content-Security-Policy in firebase\.json refuses inline script\)\.\r?\n/;
const TAG = /<script\b([^>]*?)\ssrc="([^"]+)"([^>]*)><\/script>/g;

function inApp(path) {
    const rel = relative(APP, path);
    return rel && !rel.startsWith('..') && !rel.includes(':');
}

/** The page at `path` with its ar-app/js/pages/ scripts written back inline. */
export function inlinePageScripts(path, html) {
    const pageDir = dirname(path);
    return html.replace(TAG, (tag, before, src, after) => {
        if (/^(https?:)?\/\//.test(src)) return tag;
        const file = src.startsWith('/') ? resolve(APP, '.' + src) : resolve(pageDir, src);
        const rel = relative(PAGES_DIR, file);
        if (!rel || rel.startsWith('..') || rel.includes(':')) return tag;
        // The two-line note at the top of each moved file says where it came
        // from; it was not part of the inline block.
        const code = readFileSync(file, 'utf8').replace(HEADER, '');
        return `<script${before}${after}>\n${code}</script>`;
    });
}

/**
 * Read a file as text. An HTML page under ar-app comes back with the code it
 * loads from ar-app/js/pages/ written back inline; anything else as is.
 * The encoding argument is accepted for drop-in use and must be utf8.
 */
export function readSource(path, encoding = 'utf8') {
    const p = typeof path === 'string' ? path : fileURLToPath(path);
    const enc = (encoding && typeof encoding === 'object') ? encoding.encoding : encoding;
    const text = readFileSync(p, enc || 'utf8');
    if (!/\.html$/i.test(p) || !inApp(resolve(p))) return text;
    return inlinePageScripts(resolve(p), text);
}


/**
 * Whether `path` is one of the files readSource() writes back into its page
 * (ar-app/js/pages/). A sweep over ar-app that reads the pages through
 * readSource() skips these, so each line of page code is seen once, under
 * the page it belongs to.
 */
export function isInlinedPageScript(path) {
    const rel = relative(PAGES_DIR, resolve(typeof path === 'string' ? path : fileURLToPath(path)));
    return !!rel && !rel.startsWith('..') && !rel.includes(':');
}
