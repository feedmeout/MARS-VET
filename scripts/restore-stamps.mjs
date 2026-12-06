#!/usr/bin/env node
/**
 * Puts back the pristine copies of the tracked files that bump-version.mjs
 * stamps during predeploy (sw.js CACHE_NAME + the marsvet-build meta in the
 * HTML pages), so a deploy leaves the working tree clean and the next
 * `git pull` never aborts on locally-modified files.
 *
 * Wired into firebase.json hosting.postdeploy. Safe to run any time — if
 * there is nothing to restore it exits quietly. bump-version.mjs also
 * self-heals from leftover backups when a deploy died in between.
 */

import { existsSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const backupDir = join(root, '.stamp-backup');

if (!existsSync(backupDir)) {
    console.log('[restore-stamps] nothing to restore');
} else {
    for (const name of readdirSync(backupDir)) {
        // '~~' encodes the ar-app-relative path separator (see
        // bump-version.mjs backupKey) so subdirectory pages restore to
        // their own location instead of being dropped at the root.
        const relParts = name.split('~~');
        copyFileSync(join(backupDir, name), join(root, 'ar-app', ...relParts));
        console.log(`[restore-stamps] restored ar-app/${relParts.join('/')}`);
    }
    rmSync(backupDir, { recursive: true, force: true });
}
