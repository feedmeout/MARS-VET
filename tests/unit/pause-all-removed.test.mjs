/**
 * "Pause All" was a silent no-op.
 *
 * The control wrote `paused` / `pausedAt` onto the classSessions doc, flipped
 * its own label to "Resume All", and logged "Session paused for all groups" in
 * the activity feed.
 *
 * Nothing on the student side ever read either field. Every student device
 * kept running the AR task and the timer uninterrupted while the teacher
 * believed the class was frozen — and a teacher pauses in order to give
 * instructions, so they act on that belief immediately.
 *
 * A control that lies about a class-wide freeze is worse than no control, so
 * the button and its handler are removed. Restoring it means building the
 * receiving half: the student app has to suspend SessionTimer and the
 * writing-task timer, block input, show why, and put all of it back on resume
 * without a device that reloads while paused losing the resume. That is a
 * feature with its own design, not a wiring fix.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const DASH_HTML = read('ar-app/teacher-dashboard/index.html');

// Code only — the removal explains the old write in its comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

/** Every student-reachable source file. */
function studentSources() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'vendor' || name === 'node_modules' || name === 'teacher-dashboard') continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (/\.(js|html)$/.test(name)) out.push(full);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('no student surface reads a pause flag — the finding', () => {
    // The whole basis for removing it rather than repairing it. If a receiver
    // ever appears, the test fails and the button can come back.
    const offenders = studentSources().filter((f) => {
        const src = code(readSource(f, 'utf8'));
        return /\bpausedAt\b/.test(src) ||
               /\.paused\b/.test(src) ||
               /data\.paused/.test(src);
    });
    assert.deepEqual(offenders, [], 'a pause receiver exists now — revisit the removal');
});

test('the control is gone from the dashboard', () => {
    assert.ok(!/pause-session-btn/.test(DASH_HTML));
    assert.ok(!/Pause All/.test(code(DASH_HTML)));
    assert.ok(!/toggleSessionPause/.test(code(DASH_HTML)));
});

test('the handler is gone too, not just the button', () => {
    // A hidden button is still callable from the console and still writes
    // state that misleads whoever reads the doc.
    assert.ok(!/toggleSessionPause/.test(code(DASH)));
    assert.ok(!/sessionPaused/.test(code(DASH)));
    assert.ok(!/paused: this\.sessionPaused/.test(code(DASH)));
});

test('and it no longer writes a field nobody consumes', () => {
    assert.ok(!/pausedAt/.test(code(DASH)));
    assert.ok(!/Session paused for all groups/.test(code(DASH)));
});

test('the removal explains what restoring it would take', () => {
    // So the next person reaches for the feature rather than re-adding the
    // button.
    assert.match(DASH, /"Pause All" was REMOVED, control and handler both/);
    assert.match(DASH, /suspend SessionTimer and the/);
    assert.match(DASH_HTML, /wrote a pause flag no student/);
});

test('the other session controls are untouched', () => {
    // Lock, End and Broadcast all have real receivers. Removing one dead
    // control must not thin out the row it sat in.
    for (const fn of ['lockCurrentSession', 'endCurrentSession', 'broadcastMessage']) {
        assert.match(DASH_HTML, new RegExp('Dashboard\\.' + fn + '\\(\\)'), fn + ' must stay');
    }
    assert.match(code(DASH), /async lockCurrentSession\(\) \{/);
    assert.match(code(DASH), /async endCurrentSession\(\) \{/);
});

test('Broadcast really does reach students — the stated alternative', () => {
    // The comment tells the teacher-facing story that Broadcast covers "tell
    // everyone something". That has to be true.
    assert.match(code(DASH), /sendMessageToGroup|collection\('hints'\)/);
    const app = read('ar-app/app.js');
    assert.match(app, /_initTeacherHintsListener/);
});
