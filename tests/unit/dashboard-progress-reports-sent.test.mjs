/**
 * A team's progress on the teacher dashboard is the share of its stations
 * whose report is sent.
 *
 * Codex QA of 18 Dec 2026 (main 32080e9): the dashboard showed 100% while a
 * team was drafting its second report. The card read the station figure
 * (sessions.progressPercentage, (station + 1) / stations), which reaches
 * 100% on arriving at the last station. That figure stays as it is for the
 * research export; the card, its details and the class average now read
 * the reports the team has sent this lesson (teamDrafts, the feed the
 * card's "Writing" line reads), and the station figure only where the feed
 * is not live for the team.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMethod } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DASH = readFileSync(resolve(here, '..', '..', 'ar-app', 'teacher-dashboard', 'dashboard.js'), 'utf8');

function shown(group, drafts) {
    const fn = loadMethod(DASH, '_displayProgress');
    return fn.call({ STATIONS_PER_SESSION: 2, _teamLessonDrafts: () => drafts }, group);
}

const atStation2 = { hasProgress: true, currentLocation: 1, progress: 100 };

test('drafting the second report, after the first was sent: 50%, not 100%', () => {
    assert.equal(shown(atStation2, [
        { locationIndex: 0, submitted: true },
        { locationIndex: 1, submitted: false, text: 'Draft' },
    ]), 50);
});

test('both reports sent: 100%; none yet: 0%', () => {
    assert.equal(shown(atStation2, [{ locationIndex: 0, submitted: true }, { locationIndex: 1, submitted: true }]), 100);
    assert.equal(shown({ hasProgress: true, currentLocation: 0, progress: 50 }, []), 0);
});

test('a report sent twice (an Undo and a resend) counts once', () => {
    assert.equal(shown(atStation2, [{ locationIndex: 0, submitted: true }, { locationIndex: 0, submitted: true }]), 50);
});

test('without the feed for the team, the station figure as before; before any report, a dash', () => {
    assert.equal(shown(atStation2, null), 100);
    assert.equal(shown({ hasProgress: false, progress: null }, []), null);
});

test('the card, its details and the class average all read it', () => {
    const uses = (DASH.match(/this\._displayProgress\(/g) || []).length;
    assert.equal(uses, 3);
    assert.match(DASH, /\.map\(id => this\._displayProgress\(this\.groups\[id\]\)\)/);
});

// Codex QA on ff6500c: one team, no report yet, after a reload: Avg Progress
// read 50% (the station figure it was first drawn with) beside a card and a
// detail that read 0%, for as long as was watched. The drafts feed repainted
// the cards but not the KPI row.
test('when the drafts feed arrives, the KPI row is drawn again with the cards', () => {
    const at = DASH.indexOf("window.addEventListener('mv:team-drafts'");
    assert.notEqual(at, -1);
    const handler = DASH.slice(at, DASH.indexOf('\n            });', at));
    assert.match(handler, /this\.renderGroupCard\(id\)/);
    assert.match(handler, /this\.updateKPIs\(\)/);
});

test('the reports beside the current one are "other" reports', () => {
    const i18n = readFileSync(resolve(here, '..', '..', 'ar-app', 'teacher-dashboard', 'dashboard-i18n.js'), 'utf8');
    assert.match(i18n, /'dash\.writing\.sentOne':\s*\{ en: ' · 1 other report sent',\s*el: ' · 1 άλλη αναφορά στάλθηκε' \}/);
    assert.match(i18n, /'dash\.writing\.sent':\s*\{ en: ' · \{n\} other reports sent',\s*el: ' · \{n\} άλλες αναφορές στάλθηκαν' \}/);
});
