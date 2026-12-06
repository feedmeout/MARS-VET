/**
 * The Create-Story wizard taught teachers to write medical reports.
 *
 * The Scaffolding Templates step showed
 *
 *     PATIENT ASSESSMENT REPORT
 *     Patient Name: ___
 *     - Blood Pressure: ___
 *     ASSESSMENT: Based on the symptoms, I believe the patient has ___
 *
 * on a platform whose two tracks are HVAC/Refrigeration and Tourism, with
 * hints reading "Review the allergy list, Use professional medical terms".
 *
 * And unlike EVERY sibling field in the same wizard — which show
 * "e.g., Walk-in Cooler", "e.g., Condenser Unit" and carry a
 * data-i18n-placeholder key — all four scaffolding placeholders were plain
 * hardcoded English with no key at all.
 *
 * So a teacher writing their first scenario was shown an example from the
 * wrong profession, in the wrong language, on the step that decides what the
 * study's HIGH and LOW scaffolding conditions actually look like.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');
const I18N = read('ar-app/js/hub-i18n.js');

const FIELDS = ['scaffold-high', 'scaffold-high-hints', 'scaffold-low', 'scaffold-low-hints'];
const KEYS = ['hub.ce.ph.scaffHigh', 'hub.ce.ph.scaffHighHints',
              'hub.ce.ph.scaffLow', 'hub.ce.ph.scaffLowHints'];

/** The opening tag of a given element id. */
function tag(id) {
    const at = HUB.indexOf(`id="${id}"`);
    assert.notEqual(at, -1, id + ' must still exist');
    const start = HUB.lastIndexOf('<', at);
    return HUB.slice(start, HUB.indexOf('>', at) + 1);
}

test('the wizard no longer shows a medical example', () => {
    // The finding. Scoped to the four fields, so the explanatory comment
    // above them (which quotes the old copy) does not mask a regression.
    for (const id of FIELDS) {
        const t = tag(id);
        for (const word of ['PATIENT', 'Patient Name', 'Blood Pressure', 'symptoms',
                            'allergy', 'medical']) {
            assert.ok(!t.includes(word), `${id} still says "${word}"`);
        }
    }
});

test('it shows an example from this platform\'s actual domain', () => {
    // The sibling placeholders in the same wizard are "Walk-in Cooler" and
    // "Condenser Unit", so refrigeration is the domain a teacher is already
    // being shown two steps earlier.
    const high = tag('scaffold-high');
    assert.match(high, /REFRIGERATION SERVICE REPORT/);
    assert.match(high, /Evaporator temperature: ___ °C/);
    assert.match(high, /Suction pressure: ___ bar/);
    assert.match(tag('scaffold-low'), /Write a complete service report/);
    assert.match(HUB, /placeholder="e\.g\., Walk-in Cooler"/, 'the sibling it matches');
});

test('the fill-in-the-blank SHAPE survives the rewrite', () => {
    // The template teaches the format, not the content: HIGH scaffolding is
    // "fill in the blanks with sentence starters", and a rewrite that lost
    // the ___ blanks would have replaced one wrong example with a useless one.
    const high = tag('scaffold-high');
    assert.ok((high.match(/___/g) || []).length >= 8, 'the blanks are the point');
    for (const heading of ['MEASUREMENTS:', 'DIAGNOSIS:', 'RECOMMENDATION:']) {
        assert.ok(high.includes(heading), 'missing section: ' + heading);
    }
    // And LOW stays hints-only, with no template — that IS the manipulation.
    const low = tag('scaffold-low');
    assert.ok(!low.includes('___'), 'LOW scaffolding must not gain a template');
    assert.match(low, /Remember to:/);
});

test('all four fields now carry an i18n key', () => {
    // They were the only fields in the wizard without one.
    for (let i = 0; i < FIELDS.length; i++) {
        assert.match(tag(FIELDS[i]), new RegExp(`data-i18n-placeholder="${KEYS[i]}"`),
            FIELDS[i] + ' needs a key');
    }
});

test('and each key is defined in both languages', () => {
    for (const key of KEYS) {
        const at = I18N.indexOf(`'${key}':`);
        assert.notEqual(at, -1, key + ' must be defined');
        const entry = I18N.slice(at, at + 1400);
        assert.match(entry, /en: '/, key + ' needs English');
        assert.match(entry, /el: '/, key + ' needs Greek');
    }
});

test('the Greek keeps the template structure', () => {
    // A translation that dropped the blanks or the sections would leave a
    // Greek-first teacher with a worse example than the English one.
    const at = I18N.indexOf("'hub.ce.ph.scaffHigh':");
    const entry = I18N.slice(at, I18N.indexOf("'hub.ce.ph.scaffHighHints':", at));
    const el = entry.slice(entry.indexOf('el:'));
    assert.ok((el.match(/___/g) || []).length >= 8, 'the Greek blanks');
    for (const heading of ['ΜΕΤΡΗΣΕΙΣ:', 'ΔΙΑΓΝΩΣΗ:', 'ΣΥΣΤΑΣΗ:']) {
        assert.ok(el.includes(heading), 'missing Greek section: ' + heading);
    }
});

test('the applier really does read data-i18n-placeholder', () => {
    // Adding the attribute is only half a fix if nothing consumes it.
    assert.match(I18N, /document\.querySelectorAll\('\[data-i18n-placeholder\]'\)\.forEach/);
});

test('the Document Type list is deliberately left alone', () => {
    // It still offers "Patient/Client Notes" — but that is a translated
    // option in a generic list beside Service Report and Work Order, and its
    // `value` is a persisted enum that scenario data may already use.
    // Changing a stored value for a cosmetic gain is a different change from
    // fixing a placeholder, and the row is not it.
    assert.match(HUB, /<option value="patient_notes" data-i18n="hub\.ce\.opt\.patientNotes">/);
    assert.match(HUB, /<option value="service_report"/);
});
