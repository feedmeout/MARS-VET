/**
 * The texts, the finding cards and the picture of one story say the same thing.
 *
 * A team reads a fact in four places: on the picture, on the finding card, in a
 * role's piece and in the options of the decision. On paper all four lie side
 * by side, so a card that gives the months since the last service as the months
 * overdue, or a sponsor with two names, is seen at once. What this file pins is
 * the facts that differed once.
 *
 * Run via:  cd tests && node --test unit/story-facts.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '..', '..', 'ar-app');
const read = (rel) => readFileSync(join(app, rel), 'utf8');

const AM = new Function('window', 'module', read('js/answer-match.js') + '\nreturn window.MARSVET_AnswerMatch;')({}, { exports: {} });

const DATA = (() => {
    const ctx = { window: {}, console };
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) vm.runInContext(read(f), ctx, { filename: f });
    return ctx.window.SCENARIOS_DATA;
})();
const SCENES = (() => {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    for (const f of readdirSync(join(app, 'js/ar-scenes')).filter((x) => x.endsWith('.js')).sort()) {
        vm.runInContext(read('js/ar-scenes/' + f), ctx, { filename: f });
    }
    return ctx.window.AR_SCENES;
})();

const story = (id) => Object.values(DATA).flatMap((e) => e.scenarios || []).find((s) => s.id === id);
const scene = (id, loc) => SCENES[id][loc];
const picture = (id, loc) => read(story(id).locations[loc].sceneImage);

function ring(v) {
    const off = v.ringOff || { x: 0, y: 0 };
    return { x: v.anchor.x + off.x, y: v.anchor.y + off.y };
}

const cooler = scene('hvac-refrigeration-01', 0);

test('the freezer floor reaches the door and both ice-cream tubs bulge', () => {
    const room = scene('hvac-refrigeration-02', 0);
    const pool = room.depth.parts.find((part) => part.id === 'puddle').box;
    for (const art of [read(room.targetImg), picture('hvac-refrigeration-02', 0)]) {
        const door = /<rect id="freezer-door" x="(\d+)" y="(\d+)" width="\d+" height="(\d+)"/.exec(art);
        assert.ok(door && Math.abs(+door[1] - pool.x - pool.w) < 70);
        assert.equal(+door[2] + +door[3], room.depth.wall.y);
        for (const colour of ['#e9dcc4', '#e7d3c0']) {
            const tub = art.split('\n').find((line) => line.includes('<path') && line.includes('fill="' + colour + '"'));
            assert.ok(tub, 'the tub has curved sides');
            const [left, , l, , , , right, r] = tub.split('"')[1].match(/\d+/g).map(Number);
            assert.ok(l < left && r > right, 'both sides bow out');
        }
    }
});

test('the freezer inventory number clears the thermometer and sits beside the tubs', () => {
    const v = scene('hvac-refrigeration-02', 0).visuals;
    const stock = ring(v.thawed_inventory_damage);
    const temp = ring(v.freezer_temp_critical);
    const coil = ring(v.dry_evaporator_coils);
    const water = ring(v.floor_water_evidence);
    assert.ok(Math.hypot(stock.x - temp.x, stock.y - temp.y) > 160, 'separate phone tap targets');
    assert.ok(stock.x - 46 > 740 && stock.x + 46 < 840 && stock.y > 394 && stock.y < 500);
    assert.ok(coil.x - 62 > 454 && temp.x - coil.x > 160);
    const log = ring(v.alarm_timeline_placard);
    assert.ok(log.x + 62 < 176 && log.y + 62 < 273, 'above the log and left of the coil');
    assert.ok(water.x - 46 > 786 && Math.abs(water.y - 683) < 30, 'beside the water at the door');
    const { anchor, mark } = v.floor_water_evidence;
    assert.ok(anchor.y - mark.h > 630 && anchor.y + mark.h > 705, 'reticle surrounds the pool below the meat');
});

test('the oil drop starts at the crankcase sight glass under the lockout tag', () => {
    const room = scene('hvac-refrigeration-02', 1);
    const oil = room.visuals.low_oil_sight_glass;
    const owner = room.depth.parts.find((part) => (part.clues || []).includes('low_oil_sight_glass'));
    assert.equal(owner.id, 'compressor');
    for (const art of [read(room.targetImg), picture('hvac-refrigeration-02', 1)]) {
        const glass = /Main compressor[\s\S]*?translate\((\d+),(\d+)\)[\s\S]*?oil sight glass on crankcase[\s\S]*?<circle cx="(\d+)" cy="(\d+)"/.exec(art);
        assert.equal(oil.anchor.x, +glass[1] + +glass[3]);
        assert.equal(oil.anchor.y, +glass[2] + +glass[4]);
    }
    assert.ok(ring(oil).x - 62 > 772 && ring(oil).y > 606, 'number beside the glass, off the tag');
    assert.ok(oil.anchor.x + oil.mark.dx > 900 && oil.anchor.y + oil.mark.dy > 700);
});

test('the machinery room numbers clear the code, K2 and the service label', () => {
    const { error_code_e07: code, burnt_contactor: k2, maintenance_log_overdue: log } = scene('hvac-refrigeration-02', 1).visuals;
    assert.ok(code.anchor.y + code.mark.dy + 32 < 320 && ring(code).x - 62 > 316);
    assert.ok(k2.anchor.y + k2.mark.dy + 95 < ring(k2).y && ring(k2).y + 62 < 320);
    const label = log.anchor.y + log.mark.dy;
    assert.ok(label - 32 > 484 && ring(log).y - 46 > label + 20);
});

test('the call excerpt is on the tablet alongside the signed record', () => {
    const room = scene('hvac-refrigeration-03', 0);
    const rec = room.visuals.phone_recording_excerpt;
    const wave = room.lively.visuals.phone_recording_excerpt;
    const tablet = room.depth.parts.find((part) => part.id === 'tablet');
    assert.ok(tablet.clues.includes('phone_recording_excerpt'));
    for (const art of [read(room.targetImg), picture('hvac-refrigeration-03', 0)]) {
        const panel = art.slice(art.indexOf('COMMISSIONING FORM'), art.indexOf('LIMITATIONS CHECKLIST'));
        assert.match(panel, /id="call-excerpt"/);
    }
    const paper = picture('hvac-refrigeration-03', 0);
    assert.match(paper.slice(paper.indexOf('COMMISSIONING FORM'), paper.indexOf('LIMITATIONS CHECKLIST')), /perfect cooling[\s\S]*within capacity/);
    assert.ok(rec.anchor.x - rec.mark.w > 235 && rec.anchor.x + rec.mark.w < 320);
    assert.ok(wave.rec.x > 240 && wave.rec.x < 310 && wave.rec.y > 630 && wave.rec.y < 720);
    assert.ok(wave.x >= 318 && wave.dir === 0 && wave.x + wave.r < ring(rec).x - 46);
    const signed = room.visuals.tech_install_records;
    assert.ok(signed.anchor.x + signed.mark.w < rec.anchor.x - rec.mark.w);
    assert.ok(ring(signed).y + 62 < 560 && ring(signed).x < 230);
});

test('the prompt of a document names the thing that holds it on the picture', () => {
    // Words and pictures were once corrected towards each other, and passed.
    const named = {
        'hvac-refrigeration-02': { compressor_unit: { low_oil_sight_glass: ['crankcase', 'κάρτερ'] } },
        'hvac-refrigeration-03': {
            technician_view: { tech_install_records: ['tablet', 'tablet'], phone_recording_excerpt: ['tablet', 'tablet'], blank_limitation_fields: ['wall', 'τοίχο'] },
            customer_view: { customer_temp_diary: ['coffee table', 'τραπεζάκι'], salesperson_email_promise: ['phone', 'κινητό'],
                consumer_law_printout: ['desk', 'γραφείο'], service_call_history: ['printout', 'εκτύπωση'] }
        }
    };
    for (const [id, stations] of Object.entries(named)) {
        const { locations } = story(id);
        for (const [station, clues] of Object.entries(stations)) {
            const { hotspots } = locations.find((l) => l.id === station).content;
            for (const [clue, [en, el]] of Object.entries(clues)) {
                const { observationPrompt } = hotspots.find((h) => h.id === clue);
                assert.ok(observationPrompt.en.includes(en), clue + ': ' + observationPrompt.en);
                assert.ok(observationPrompt.el.includes(el), clue + ': ' + observationPrompt.el);
            }
        }
    }
});

test('the customer evidence belongs to the device or sheet that the card names', () => {
    const room = scene('hvac-refrigeration-03', 1);
    const owners = { customer_temp_diary: 'table', salesperson_email_promise: 'side', neighbor_heat_testimony: 'testimony',
        consumer_law_printout: 'printout', service_call_history: 'calls' };
    for (const [clue, id] of Object.entries(owners)) {
        const part = room.depth.parts.find((p) => p.id === id);
        assert.ok(part && part.clues.includes(clue), clue);
    }
    for (const art of [read(room.targetImg), picture('hvac-refrigeration-03', 1)]) {
        const phone = art.slice(art.indexOf('translate(38,358)'), art.indexOf('Desk with the laptop'));
        assert.match(phone, /EMAIL — SALESPERSON[\s\S]*perfectly cool your/);
        assert.doesNotMatch(phone, /CALL LOG/);
        const law = /Consumer law printout[^>]+>\s*<g transform="translate\((\d+),(\d+)\)"/.exec(art);
        assert.ok(law && +law[1] >= 888 && +law[1] + 160 < 1116 && Math.abs(+law[2] + 160 - 676) < 3);
        assert.equal((art.match(/no reply<\/text>/g) || []).length, 5);
    }
});

test('the diary number and frame sit with the four entries, and the five counts follow the printout', () => {
    const room = scene('hvac-refrigeration-03', 1);
    const diary = room.visuals.customer_temp_diary;
    assert.ok(ring(diary).x + 62 < 340 && ring(diary).y > 580 && ring(diary).y < 652);
    assert.ok(diary.anchor.y + diary.mark.h <= 660 && diary.anchor.y - diary.mark.h <= 580);
    const live = room.lively.visuals;
    assert.deepEqual(Array.from(live.service_call_history.items, (line) => [line.x, line.y]),
        [323, 336, 349, 362, 375].map((y) => [646, y]));
    for (const line of live.salesperson_email_promise.items) assert.ok(line.x < 140 && line.y > 420 && line.y < 480);
    assert.ok(live.consumer_law_printout.items.some((line) => Math.abs(line.y - 585) < 5 && line.x > 930), 'fitness clause');
    assert.ok(live.neighbor_heat_testimony.items[0].x > 790 && live.neighbor_heat_testimony.items[0].x < 940);
});

test('the rooftop reticles match the empty breaker and the bend, with the stock number above the cylinder', () => {
    const roof = scene('hvac-refrigeration-04', 0);
    for (const id of ['hvac04_odu2_breaker_wait', 'hvac04_odu3_bend_hazard']) {
        const { anchor, mark } = roof.visuals[id];
        const slot = roof.lively.visuals[id];
        assert.ok(Math.abs(anchor.x - slot.x - slot.w / 2) <= 5, id);
        assert.ok(anchor.y - mark.h <= slot.y && anchor.y + mark.h >= slot.y + slot.h, id);
        assert.ok(mark.w >= slot.w / 2 && mark.w < 50 && mark.h < 45, id);
    }
    const bend = ring(roof.visuals.hvac04_odu3_bend_hazard);
    assert.ok(bend.x - 64 > 948 && bend.x < 1090 && bend.y < 330 && bend.y > 260);
    const stock = ring(roof.visuals.hvac04_materials_low);
    assert.ok(stock.x > 375 && stock.x < 430 && stock.y > 500 && stock.y + 64 < 608);
});

test('the hotel drip lands inside the tray and the tool and door numbers leave the evidence clear', () => {
    const v = scene('hvac-refrigeration-04', 1).visuals;
    const tray = v.hvac04_room105_drain;
    assert.ok(tray.anchor.y + tray.mark.fall * tray.mark.dir >= 664 && tray.anchor.y + tray.mark.fall * tray.mark.dir <= 669);
    assert.ok(ring(tray).x - 64 > 270 && ring(tray).x < 430);
    const fittings = ring(v.hvac04_room207_parts);
    assert.ok(fittings.y + 64 < 280 && fittings.y > 190 && fittings.x - 64 > 814 && fittings.x < 930);
    const floor = ring(v.hvac04_floor3_available);
    assert.ok(floor.y - 64 > 400 && floor.y < 525 && floor.x > 950);
    const tools = v.hvac04_tools_location;
    assert.ok(tools.anchor.x + tools.mark.dx > 360 && tools.anchor.y + tools.mark.dy > 704);
});

test('the valve number stays by the body and the restaurant instruments leave their scales and targets visible', () => {
    const v = scene('hvac-refrigeration-05', 0).visuals;
    const valve = ring(v.hvac05_tev_stuck_closed);
    const dial = ring(v.hvac05_suction_pressure_low);
    const panel = ring(v.hvac05_temp_climbing);
    assert.ok(valve.x + 64 < 465 && valve.x > 340 && valve.y > 260 && valve.y < 365);
    assert.ok(dial.x > 160 && dial.x < 275 && dial.y + 64 < 410);
    assert.ok(valve.x - dial.x > 136);
    assert.ok(panel.x > 790 && panel.x + 64 < 940 && panel.y > 185 && panel.y < 285);
});

test('the repair numbers identify the monitor, hot compressor, form and contract separately', () => {
    const v = scene('hvac-refrigeration-05', 1).visuals;
    const product = ring(v.hvac05_product_temp_12c);
    const motor = ring(v.hvac05_compressor_strain);
    const form = ring(v.hvac05_service_report_blank);
    const contract = ring(v.hvac05_catering_contract);
    const flag = v.hvac05_inspector_prior_flag;
    const touch = 40 * 1200 / (390 * 0.94);
    assert.ok(Math.max(Math.abs(product.x - motor.x), Math.abs(product.y - motor.y)) > touch, 'separate 40 px tap areas');
    assert.ok(product.x < 720 && product.x > 640 && product.y > 190 && product.y < 325);
    assert.ok(motor.x > 750 && motor.x < 848 && motor.y > 450 && motor.y < 600);
    assert.ok(form.x > 445 && form.x < 715 && form.y + 64 < 580 && form.y > 439);
    assert.ok(contract.x > 75 && contract.x < 220 && contract.y + 64 < 500);
    assert.ok(flag.anchor.y + flag.mark.dy < 150);
});

test('the server room numbers distinguish the two ceiling notices from the tray', () => {
    const v = scene('hvac-refrigeration-06', 0).visuals;
    const map = v.hvac06_cfd_thermal_data;
    assert.ok(map.anchor.y + map.mark.r < 705 && map.anchor.y + map.mark.dy > 745);
    for (const notice of [v.hvac06_pue_penalty_clause, v.hvac06_ceiling_load_rating]) {
        const pos = ring(notice);
        assert.ok(pos.y + 62 < 195 && Math.abs(600 - pos.x) < 225);
        assert.ok(notice.anchor.y + notice.mark.dy > 260, 'show the penalty and the load above the labels');
    }
});

test('the electrical room keeps the heat map inside the monitor and the budget visible', () => {
    const v = scene('hvac-refrigeration-06', 1).visuals;
    const screen = v.hvac06_duct_modification_results;
    const water = v.hvac06_pipe_route_conflict;
    const mail = v.hvac06_budget_cap_email;
    const radius = screen.mark.r * 1.06;
    assert.ok(screen.anchor.y - radius > 567 && screen.anchor.y + radius < 680);
    assert.ok(mail.anchor.y + mail.mark.dy < 510 && ring(mail).y < 480);
    assert.ok(water.anchor.y + water.mark.dy > 388);
    assert.ok(ring(v.hvac06_hybrid_pue_projection).x - 62 > 310);
    assert.ok(ring(v.hvac06_parallel_schedule).x + 62 < 850);
});

test('the electrical room day scale, bars and live measure agree on 3.5 days', () => {
    const id = 'hvac-refrigeration-06';
    const entry = scene(id, 1);
    const line = entry.lively.visuals.hvac06_parallel_schedule;
    for (const art of [read(entry.targetImg), picture(id, 1)]) {
        const chart = art.split('PARALLEL SCHEDULE')[1].split('<!-- Main switchgear')[0];
        const ticks = [...chart.matchAll(/<line x1="(\d+)" y1="26"/g)].map((m) => Number(m[1]));
        const day = ticks[1] - ticks[0];
        const bars = [...chart.matchAll(/<rect x="(\d+)" y="\d+" width="(\d+)" height="8"/g)];
        assert.equal(Number(bars[0][2]), day, 'raise the ducts in one day');
        assert.equal(bars.reduce((sum, m) => sum + Number(m[2]), 0), 5 * day, 'five days in sequence');
        assert.equal(line.x1, 860 + ticks[0]);
        assert.equal(line.x2, 860 + Math.max(...bars.map((m) => Number(m[1]) + Number(m[2]))));
        assert.equal(line.x2 - line.x1, 3.5 * day);
    }
});

test('the condenser numbers point to the intake and the record clear of the compressor and dial', () => {
    const items = scene('hvac-refrigeration-01', 1).visuals;
    const inlet = ring(items.blocked_air_intake);
    const record = ring(items.service_history_gap);
    const pressure = ring(items.elevated_high_pressure);
    const drum = ring(items.laboured_compressor);
    const card = items.service_history_gap;
    assert.ok(drum.x + 62 < 158 && drum.y > 646 && drum.y < 710);
    assert.ok(card.anchor.x + card.mark.dx + 200 < 940 && card.anchor.y + card.mark.dy < 765);
    assert.ok(inlet.x - 62 > 337 && inlet.x < 480 && inlet.y + 62 < 680);
    assert.ok(record.x > 940 && record.x < 1120 && record.y + 62 < 667);
    assert.ok(pressure.x > 800 && pressure.x < 920 && pressure.y + 62 < 507);
});

test('the thermometer number clears the display above the cartons on a phone', () => {
    const display = cooler.depth.parts.find((p) => p.id === 'display').box;
    const n = ring(cooler.visuals.temp_display_warning);
    assert.ok(n.x > display.x && n.x < display.x + display.w && n.y + 62 < display.y);
});

test('the cooler puddle and its ripple sit at the foot of the door', () => {
    const door = cooler.depth.parts.find((p) => p.id === 'door').box;
    const a = cooler.visuals.door_propping_evidence.anchor;
    const ripple = cooler.lively.visuals.door_propping_evidence;
    assert.ok(a.x - 60 >= door.x && a.x + 60 <= door.x + door.w && a.y >= cooler.depth.wall.y);
    assert.deepEqual([ripple.x, ripple.y], [a.x, a.y + 22], 'centre of the water ellipse');
});

test('neither door number hides the cracked section of the cooler seal', () => {
    const seal = ring(cooler.visuals.worn_door_gasket);
    const water = ring(cooler.visuals.door_propping_evidence);
    assert.ok(seal.y + 62 < 660 && water.x + 62 < 180, 'the crack starts at (180, 660)');
    assert.ok(Math.hypot(water.x - seal.x, water.y - seal.y) > 125);
});

test('the Ministry plant stands by a window and the licence number stays off the glass', () => {
    const id = 'week0-ministry-01', office = scene(id, 0);
    const plant = office.depth.parts.find((p) => p.id === 'plant').box;
    const frame = ring(office.visuals.licence_wall);
    const clipboard = ring(office.visuals.inspectors_clipboard);
    assert.ok(Math.hypot(frame.x - clipboard.x, frame.y - clipboard.y) > 40 * 1200 / 390, 'separate phone targets');
    for (const art of [picture(id, 0), read(office.targetImg)]) {
        const panes = [...art.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"[^>]*fill="url\(#co-window\)"/g)];
        assert.ok(panes.some((m) => {
            const [x, y, w, h] = m.slice(1).map(Number);
            const pot = office.visuals.ministry_plant.anchor.x;
            return x < pot && x + w > pot && y <= plant.y && y + h >= plant.y;
        }), 'the window is behind the leaves');
        for (const m of panes) {
            const [x, y, w, h] = m.slice(1).map(Number);
            assert.ok(frame.x + 48 < x || frame.x - 48 > x + w || frame.y + 48 < y || frame.y - 48 > y + h);
        }
    }
});

/** Every text of a story that somebody reads: not its ids, and not the words a blank accepts. */
const words = (node, key = '') => typeof node === 'string' ? [node]
    : !node || typeof node !== 'object' || key === 'accept' ? []
        : Object.entries(node).flatMap(([k, v]) => words(v, k));
const blank = (id, loc, n) => story(id).locations[loc].writingTask.scaffolding.high.answers[n];
const grade = (id, loc, n, text) => AM.gradeAgainstSpec(blank(id, loc, n), text);

test('the months overdue are the months since the last service less the interval', () => {
    for (const [id, since, every] of [['hvac-refrigeration-01', 8, 3], ['hvac-refrigeration-02', 14, 6]]) {
        const late = since - every;
        const placard = words(story(id)).find((s) => s.includes(`Last service: ${since} months ago`));
        assert.ok(placard, `${id}: the placard on the service`);
        assert.match(placard, new RegExp(`(Recommended interval: |Every )${every} months`), id);
        const card = Object.values(scene(id, 1).visuals).find((v) => /OVERDUE/.test(JSON.stringify(v)));
        assert.ok(card, `${id} has a card on the service`);
        assert.equal(card.mark.text.en, `OVERDUE · ${late} MO`);
        assert.equal(card.mark.text.el, `ΕΚΠΡΟΘΕΣΜΟ · ${late} Μ.`);
        const read = JSON.stringify(scene(id, 1)).match(/OVERDUE \d+ mo/g);
        assert.deepEqual([...new Set(read)], [`OVERDUE ${late} mo`], id);
    }
});

test('the sponsor of the festival has the name on the contract, and the older name is still accepted', () => {
    assert.match(picture('tourism-06', 1), /OLIO HELLAS/);
    const texts = words(story('tourism-06')).concat(words(scene('tourism-06', 0)), words(scene('tourism-06', 1)));
    assert.deepEqual(texts.filter((s) => /naxos/i.test(s)), []);
    assert.ok(texts.some((s) => /OLIO HELLAS/.test(s)));
    for (const [loc, n] of [[1, 5], [1, 6]]) {
        assert.equal(grade('tourism-06', loc, n, 'Olio Hellas'), 'correct', `station ${loc + 1}, blank ${n}`);
        assert.equal(grade('tourism-06', loc, n, 'Naxos Gold'), 'correct', `station ${loc + 1}, blank ${n}: as the page said before`);
    }
});

test('the coffee due at 10:00 came at 10:45, 45 minutes behind schedule', () => {
    const card = JSON.stringify(scene('tourism-02', 0));
    assert.match(card, /behind schedule/);
    assert.doesNotMatch(card, /overran|ξεπέρασε/);
    for (const [loc, n] of [[0, 6], [0, 8], [0, 9], [1, 3]]) {
        assert.equal(grade('tourism-02', loc, n, '10:45'), 'correct', `station ${loc + 1}, blank ${n}`);
        assert.ok(!Object.values(blank('tourism-02', loc, n).accept).flat().some((w) => /^0?9:45$/.test(w)), 'a time no text gives');
    }
});

test('the deadline of the sound permit is the date on the notice, and a report may give it', () => {
    assert.match(picture('tourism-06', 0), /deadline 15 Oct/);
    assert.equal(grade('tourism-06', 0, 8, 'Apply by 15 October'), 'correct');
    assert.equal(grade('tourism-06', 0, 8, 'Αίτηση έως τις 15 Οκτωβρίου'), 'correct');
});

test('Week 0: the motto the report asks for is on the Greek card as the picture has it', () => {
    const el = story('week0-ministry-01').locations[1].content;
    assert.match(el.roleExclusiveInfo.narrator.el, /«Four voices, one story\.»/);
    assert.match(el.narrativePerspectives.narrator.scene.el, /«Four voices, one story\.»/);
});

test('an open point of the extension draws what its words name, as the printed picture has it', () => {
    // The picture on the screen is the neutral one: bright copper, a filled sleeve,
    // a dry joint. Opened with a frame only, joint J7 stood there bright under the
    // question "Oxidised or clean?".
    const shapes = (list) => list.flatMap(([tag, attrs, inner]) => [[tag, attrs], ...(inner ? shapes(inner) : [])]);
    for (const [loc, id] of [[0, 'x1_leaking_tee_j4'], [0, 'x1_oxidised_joint_j7'], [0, 'x1_open_wall_sleeve'], [1, 'x1_flare_weeping']]) {
        const v = scene('hvac-refrigeration-x1', loc).visuals[id];
        assert.ok(Array.isArray(v.art) && v.art.length, id + ' has a drawing of its own');
        const paper = picture('hvac-refrigeration-x1', loc), screen = read(scene('hvac-refrigeration-x1', loc).targetImg);
        let onlyOnPaper = 0;
        for (const [tag, a] of shapes(v.art)) {
            if (tag === 'g') continue;
            const start = '<' + tag + ' ' + (tag === 'path' ? 'd="' + a.d + '"'
                : tag === 'rect' ? `x="${a.x}" y="${a.y}" width="${a.width}" height="${a.height}"`
                    : `cx="${a.cx}" cy="${a.cy}"`);
            assert.ok(paper.includes(start), id + ': the printed picture has ' + start);
            if (!screen.includes(start)) onlyOnPaper += 1;
        }
        assert.ok(onlyOnPaper || id === 'x1_open_wall_sleeve', id + ': the neutral picture leaves it out');
    }
    // What drips off a joint under leak spray is foam, not the alert's red, and no
    // pool of water hangs on the wall under a joint at the ceiling.
    for (const v of [scene('hvac-refrigeration-x1', 0).visuals.x1_leaking_tee_j4, scene('hvac-refrigeration-x1', 1).visuals.x1_flare_weeping]) {
        assert.equal(v.mark.pool, false);
        assert.ok(v.mark.color);
    }
    assert.equal(scene('hvac-refrigeration-x1', 0).visuals.x1_open_wall_sleeve.anim, 'gasket');
});

test('a picture shows what its card says', () => {
    // The cushion lies under the stamp's block at y 445.
    const ministry = 'week0-ministry-01';
    for (const art of [picture(ministry, 1), read(scene(ministry, 1).targetImg)]) {
        const counter = art.split('<!-- THE COUNTER -->')[1].split('<!-- CLERK')[0];
        const pad = counter.match(/<path d="M(\d+) 445 .*? (\d+) 445 /);
        assert.ok(pad && +pad[1] < 312 - 27 && +pad[2] > 312 + 27, 'the counter shows the cushion on both sides of the block');
    }
    // The log on the freezer wall runs from the last normal reading to the alarm.
    assert.match(picture('hvac-refrigeration-02', 0), /21:45 to 02:47/);
    // A unit that waits for its pressure test does not run.
    const roof = picture('hvac-refrigeration-04', 0);
    assert.match(roof, />OFF</);
    assert.doesNotMatch(roof, />ON</);
    // The rating slides from 4.7 towards 4.5 and has not reached it: the curve
    // falls all the way and the line of the threshold lies below it.
    const chart = picture('tourism-05', 1).match(/recent trend[\s\S]*?<\/g>/)[0];
    const threshold = Number(chart.match(/<line [^>]*y1="(\d+)"[^>]*stroke-dasharray/)[1]);
    const heights = chart.match(/<polyline points="([^"]+)"/)[1].split(' ').map((p) => Number(p.split(',')[1]));
    assert.ok(heights.length > 4 && heights.every((y, i) => i === 0 || y > heights[i - 1]), `the curve falls: ${heights}`);
    assert.ok(heights.every((y) => y < threshold), `the threshold (${threshold}) lies below the curve: ${heights}`);
    // The plan of the last cooling story fits four days, and nobody gives it ten.
    assert.deepEqual(words(story('hvac-refrigeration-06')).filter((s) => /10-day|10 ημερών/.test(s)), []);
});

// Fails against the unmodified tree: 1 of 1.
test('the low 3/8" stock on the rooftop is unions on the card, as in the clue and the writing tip', () => {
    const { judge, note } = scene('hvac-refrigeration-04', 0).visuals.hvac04_materials_low;
    const clue = story('hvac-refrigeration-04').locations[0].content.hotspots.find((h) => h.id === 'hvac04_materials_low');
    for (const [lang, right, wrong] of [['en', /unions/, /pipe/], ['el', /ρακόρ/, /σωλήνα/]]) {
        const card = [judge.q, note.pre, ...judge.opts.map((o) => o.why).filter(Boolean)].map((t) => t[lang]);
        for (const text of [...card, clue.expectedDiagnosis[lang]]) assert.match(text, right);
        for (const text of card) assert.doesNotMatch(text, wrong);
    }
});

// Fails against the unmodified tree: 1 of 1.
test('the feedback on the apartment case calls the unit too small, as the technician\'s record does', () => {
    const texts = words(story('hvac-refrigeration-03'));
    assert.ok(texts.some((t) => t.includes('I advised 18,000 BTU; Sofia chose 12,000')));
    assert.deepEqual(texts.filter((t) => /oversized|υπερμεγέθ/i.test(t)), []);
    assert.equal(texts.filter((t) => /sell the next customer a unit that is too small|επόμενο πελάτη μια μονάδα πολύ μικρή/.test(t)).length, 2);
});

// The suction line has three brazed joints and the picture shows one of them
// dark. Fails against the unmodified tree: 1 of 1.
test('the brazing log names the one joint that the picture shows dark', () => {
    const x1 = story('hvac-refrigeration-x1'), clue = scene('hvac-refrigeration-x1', 0).visuals.x1_oxidised_joint_j7;
    assert.match(clue.note.post.en, /unlike the clean joints beside it/);
    const log = words(x1).filter((t) => /J9/.test(t));
    assert.equal(log.length, 4);
    for (const text of log) assert.match(text, /J7 brazed without nitrogen, J9 with it|J7 χωρίς άζωτο, J9 με άζωτο/);
});

// Every story but the training one showed the people's names in Latin letters
// on a Greek screen, while its Greek texts write them in Greek. A guest from
// abroad keeps the Latin name, as the Greek texts of the story do.
// Fails against the unmodified tree: 1 of 1.
test('a person whom the Greek texts write in Greek has the Greek name on a Greek screen', () => {
    const latin = [];
    for (const s of Object.values(DATA).flatMap((e) => e.scenarios || [])) {
        for (const c of s.characters || []) {
            if (c.nameEl) { assert.match(c.nameEl, /[Α-ΩΆ-Ώα-ωά-ώ]/, `${s.id}: ${c.nameEl}`); continue; }
            const surname = c.name.split(' ').pop();
            if (!words(s).some((t) => /[α-ωά-ώ]/.test(t) && t.includes(surname))) latin.push(`${s.id}: ${c.name}`);
        }
    }
    assert.deepEqual(latin, []);
});

// Greek that no Greek speaker says, or that names a thing in English which the
// same story names in Greek. Fails against the unmodified tree: 1 of 1.
test('the Greek of the cards has no half-English or broken phrase', () => {
    const texts = [...words(DATA), ...words(SCENES)].filter((t) => /[α-ωά-ώ]/.test(t));
    const broken = /αναξιοποίητη|δεσμευτική δέσμευση|στο μόλις|[Ss]ession|Athena Room|banquet|Ένα bullet|^Μεταβλητής Ροής|κοινοποιημένες|Despina|αν μας επιτρέπει το/;
    assert.deepEqual(texts.filter((t) => broken.test(t)), []);
    // The customer of the apartment case is a woman.
    const flat = [...words(story('hvac-refrigeration-03').locations.map((l) => l.content.arContent)), ...words(SCENES['hvac-refrigeration-03'])];
    assert.deepEqual(flat.filter((t) => /του πελάτη|Ενημερώθηκε πελάτης/.test(t)), []);
});

// The answer cards print their text as it stands, so a word marked for italics
// showed its asterisks: "The protocol is upgrade *and* dinner".
// Fails against the unmodified tree: 1 of 1.
test('no story text carries asterisks around a word', () => {
    const texts = [...words(DATA), ...words(SCENES)];
    assert.deepEqual(texts.filter((t) => /(^|[^*\w])\*[^\s*][^*\n]*\*([^*\w]|$)/.test(t)), []);
});

// The word list of the hotel handover teaches "winterisation" and the report
// counts the words used, but the clue card spelt it "winterization", which the
// count does not take for the same word. Fails against the unmodified tree: 1 of 1.
test('the stories spell a thing one way, the British one', () => {
    const english = (node) => !node || typeof node !== 'object' ? []
        : Object.entries(node).flatMap(([k, v]) => k === 'accept' ? [] : k === 'en' ? words(v) : english(v));
    const texts = [...english(DATA), ...english(SCENES)];
    assert.deepEqual(texts.filter((t) => /winteriz|jewelry|\bcenters?\b|the elevator/i.test(t)), []);
});

// The team holds a claim of €6,000 and an invoice of €4,700, and one option of
// the deadline decision put the invoice first as "the largest amount".
// Fails against the unmodified tree: 1 of 1.
test('the hotel handover does not call the €4,700 invoice the largest amount', () => {
    const texts = words(story('tourism-04'));
    assert.ok(texts.some((t) => t.includes('€6,000 insurance claim')));
    assert.deepEqual(texts.filter((t) => /largest amount|biggest number|μεγαλύτερο ποσό|μεγαλύτερο αριθμό/i.test(t)), []);
});

// A team decides once; under the answer there is only "Continue". Two answers
// ended with "Pick again" and "Try again", in both languages.
// Fails against the unmodified tree: 1 of 1.
test('no answer to a decision tells the team to choose again', () => {
    const answers = Object.values(DATA).flatMap((subject) => subject.scenarios)
        .flatMap((s) => (s.decisionPoints || []).flatMap((d) => words(d.feedbackByOptionId || {})));
    assert.ok(answers.length > 150);
    assert.deepEqual(answers.filter((t) => /(pick|try|choose|vote) again\b|(διάλεξε|διαλέξτε|ψηφίστε|δοκίμασε) ξανά\.»?$/i.test(t)
        && !/φτιάξ' τη, δοκίμασε/.test(t)), []);
});

// The night team chooses the guest's room, and room 501 is taken. The Greek
// Narrator's key detail said "give the guest the 501", which reads as the room;
// the English says "extension 501".
// Fails against the unmodified tree: 1 of 1.
test('the late arrival: "give the guest 501" names the telephone extension, in both languages', () => {
    const texts = words(story('tourism-01'));
    const given = texts.filter((t) => /give the guest|δώσε στον πελάτη/i.test(t) && t.includes('501'));
    assert.equal(given.length, 2, 'the key detail, in English and in Greek');
    for (const t of given) assert.match(t, /extension 501|εσωτερικό 501/);
});

// The control wiring of a VRF system runs from unit to unit in a chain; a star
// loses signals. The Critic's record at the hotel handover gave the chain as the
// fault, so a class learnt it the wrong way round. The nitrogen test needs no
// power either, yet a finding let it wait for the electrician.
// Fails against the unmodified tree: 1 of 1.
test('the hotel handover: the star wiring is the fault, and only the start-up waits for power', () => {
    const texts = words(story('hvac-refrigeration-04'));
    const wiring = texts.filter((t) => /201 to 204|201 έως 204/.test(t));
    assert.equal(wiring.length, 4, 'the card and its scene, in English and in Greek');
    for (const t of wiring) assert.match(t, /star-wired, not chained|σε αστέρα, όχι σε αλυσίδα/);
    assert.equal(texts.filter((t) => /the star wiring loses communication|ο αστέρας χάνει επικοινωνία/.test(t)).length, 2);
    assert.equal(texts.filter((t) => /cannot start up ODU-2 until|θέσει σε λειτουργία την ODU-2 μέχρι/.test(t)).length, 2);
});

// The right answer to the overbooking crisis sends the journalist to the partner
// hotel, and the cheapest one was wrong because moving her "virtually guarantees
// a negative article". What tells the two apart is the interview she asked for.
// Fails against the unmodified tree: 1 of 1.
test('the overbooking crisis: moving the journalist is not wrong in one answer and right in another', () => {
    const last = story('tourism-05').decisionPoints.find((d) => d.id === 'dp_final_strategy');
    const outcome = (id) => last.options.find((o) => o.id === id).consequence;
    assert.match(outcome('tailored_hybrid').en, /gets the interview she asked for/);
    assert.match(outcome('tailored_hybrid').el, /παίρνει τη συνέντευξη που ζήτησε/);
    assert.match(outcome('cost_minimization').en, /Walking the journalist with no interview and no care virtually guarantees/);
    assert.match(outcome('cost_minimization').el, /Η μεταφορά της δημοσιογράφου χωρίς συνέντευξη και φροντίδα εγγυάται/);
});

// The rooftop card gave the nitrogen test of a VRF system at 28 bar. The high
// side of such a system is tested at 38 bar, and the pressure is held for 24
// hours, so the decision must not have ODU-1 signed off the same evening.
// Fails against the unmodified tree: 1 of 1.
test('the hotel handover: the pressure test is 38 bar for 24 hours, on the card and in the key', () => {
    const texts = words(story('hvac-refrigeration-04'));
    const given = texts.filter((t) => /\d+[ -]bar\b/.test(t));
    assert.equal(given.length, 2, 'the finding, in English and in Greek');
    for (const t of given) assert.match(t, /38 bar, held for 24 hours|38 bar για 24 ώρες/);
    assert.equal(grade('hvac-refrigeration-04', 0, 1, '38 bar'), 'correct');
    assert.notEqual(grade('hvac-refrigeration-04', 0, 1, '28 bar'), 'correct');
    const said = words(story('hvac-refrigeration-04').decisionPoints[0]);
    assert.equal(said.filter((t) => /signed off|υπογράφεται|επικυρωμένη βάση/.test(t)).length, 0);
    assert.equal(said.filter((t) => /for 24 hours|για 24 ώρες/.test(t)).length, 2);
});

// No law sets +7 °C for a cooler: a restaurant sets its limits in its own
// food-safety plan (HACCP). The story taught it as the "mandatory disposal
// threshold", gave a false report a fine of €5,000, and had a second violation
// within 12 months close the kitchen for 3–5 days by itself, on the picture too.
// Fails against the unmodified tree: 1 of 1.
test('the walk-in cooler: +7 °C is the limit of the restaurant\'s plan, and no rule closes it for a set time', () => {
    const texts = words(story('hvac-refrigeration-05'));
    const limit = texts.filter((t) => /7 ?°C/.test(t) && /limit|όριο|thrown away|πετιούνται/.test(t));
    assert.equal(limit.length, 11, 'two findings, the Critic\'s key detail, and the later card with its scene, in English and in Greek, and the line of the report form');
    for (const t of limit) assert.match(t, /plan|σχέδιο/i);
    const falseReport = texts.filter((t) => /5[.,]?000/.test(t));
    assert.equal(falseReport.length, 4, 'the card and its scene, in English and in Greek');
    for (const t of falseReport) assert.match(t, /by contract|βάσει σύμβασης/);
    const room = scene('hvac-refrigeration-05', 1);
    const shown = [...texts, picture('hvac-refrigeration-05', 1), read(room.targetImg)];
    const invented = /mandatory|υποχρεωτικής|disposal|όριο απόρριψης|12 months|12 μηνών|3[-–]5[ -](?:day|ημερ)|automatic|αυτόματη/;
    assert.deepEqual(shown.map((t) => (invented.exec(t) || [])[0]).filter(Boolean), []);
    for (const art of shown.slice(-2)) assert.match(art, /may be closed until put right/);
    assert.doesNotMatch(read('js/guide-lines.js'), /legal limit|νόμιμο όριο/, 'the hint at the thermometer');
});

// At the second station of the late arrival Room 507 has a leak and is out until
// the next afternoon, so releasing the group's block gives the guest no room. The
// panel, a finding and the note on the picture still told the night manager to
// override it. Only the Navigator knows what is wrong with the room, so the panel
// names the alert and not the leak. The guest gets Junior Suite 601: 504 looks on
// the garden. And the hint asked the team to hide the fault that the sample report
// explains honestly.
// Fails against the unmodified tree: 1 of 1.
test('the late arrival: no override frees a room under repair, 504 is no suite, and the honest answer counts', () => {
    const { content } = story('tourism-01').locations[1];
    const panel = content.arContent[0].content, held = content.hotspots.find((h) => /507/.test(h.label.en)).expectedDiagnosis;
    assert.match(panel.en, /^Room 507: maintenance alert/);
    assert.match(panel.el, /^Δωμάτιο 507: ειδοποίηση συντήρησης/);
    assert.match(held.en, /override is not enough tonight/);
    assert.match(held.el, /Απόψε η έγκριση \(override\) του διευθυντή δεν αρκεί/);
    for (const t of [panel.en, held.en, panel.el, held.el]) assert.doesNotMatch(t, /leak|διαρρο/i, 'the Navigator\'s own fact');
    for (const art of [picture('tourism-01', 1), read(scene('tourism-01', 1).targetImg)]) {
        assert.match(art, /507 has a maintenance alert/);
        assert.doesNotMatch(art, /override/i);
    }
    assert.equal(grade('tourism-01', 1, 7, 'Junior Suite 601'), 'correct');
    assert.notEqual(grade('tourism-01', 1, 7, '504 with a sea-view compensation'), 'correct');
    for (const t of ['We explained the leak honestly and apologised', 'a free upgrade', 'Εξηγήσαμε με ειλικρίνεια τη διαρροή', 'ζητήσαμε συγγνώμη']) {
        assert.equal(grade('tourism-01', 1, 9, t), 'correct', t);
    }
    assert.doesNotMatch(JSON.stringify(blank('tourism-01', 1, 9).hint), /forbids|απαγορεύει/);
});

// A hotel may film its entrances, the reception and the way to the lifts and the
// stairs; it may not film the corridor to the bedrooms or a pool. The missing
// valuables had both on the security screens. The attendant moved a guest's jewels
// and cash and told nobody, and the last decision said that she had done "exactly
// as she should". From 13:45 to 17:30 is no "five hours".
// Fails against the unmodified tree: 1 of 1.
test('the missing valuables: no camera in the corridor or at the pool, and valuables stay where they lie', () => {
    const texts = [...words(story('tourism-03')), ...words(scene('tourism-03', 1)), read('js/guide-lines.js')];
    assert.deepEqual(texts.filter((t) => /corridor (?:camera|footage)|κάμερα(?:ς)? (?:του )?διαδρόμου|πλάνα του διαδρόμου/i.test(t)), []);
    const record = story('tourism-03').locations[1].content.roleExclusiveInfo.navigator;
    assert.match(record.en, /My record shows the third-floor stairs camera off from 06:00 to 08:00\./);
    assert.match(record.el, /κλειστή την κάμερα σκάλας του τρίτου ορόφου από 06:00 έως 08:00\./);
    for (const art of [picture('tourism-03', 1), read(scene('tourism-03', 1).targetImg)]) {
        assert.match(art, /CAM-03 STAIRS 3F/);
        assert.match(art, /CAM-05 SIDE DOOR/);
        assert.doesNotMatch(art, /corridor|CAM-\d+ POOL/i);
    }
    const said = story('tourism-03').decisionPoints.flatMap((d) => Object.values(d.feedbackByOptionId || {}));
    const cleaning = said.find((f) => /[Tt]idier housekeeping/.test(f.en));
    assert.match(cleaning.en, /should have left the valuables in place and told her supervisor/);
    assert.match(cleaning.el, /έπρεπε να αφήσει τα τιμαλφή στη θέση τους και να ενημερώσει τον προϊστάμενό της/);
    assert.deepEqual(texts.filter((t) => /exactly as she should|ακριβώς όπως έπρεπε|five-hour|πεντάωρη/.test(t)), []);
});

// The timeline of the first report asks for confirmed facts, and its key took
// 08:00, when the wife only believed that her husband had sailed, and 17:00, when
// nothing happened in the room. Two hints of the second report asked for things
// that no text shows: what lay in the opened safe, and a final security review.
// Fails against the unmodified tree: 1 of 1.
test('the missing valuables: a belief is no confirmed fact, and each hint asks for something the team can find', () => {
    for (const n of [5, 6, 7, 8]) {
        for (const t of ['08:00', '8:00', '17:00']) assert.notEqual(grade('tourism-03', 0, n, t), 'correct', `blank ${n}: ${t}`);
        for (const t of ['10:00', '11:15', '13:45']) assert.equal(grade('tourism-03', 0, n, t), 'correct', `blank ${n}: ${t}`);
    }
    const hints = [5, 9].flatMap((n) => Object.values(blank('tourism-03', 1, n).hint));
    assert.deepEqual(hints.filter((t) => /finally opened|άνοιξε τελικά|security review|τελικός έλεγχος/.test(t)), []);
    for (const t of ['card 318-B at 11:15', "Mr Baxter's card", 'η κάρτα του κ. Baxter στις 11:15']) assert.equal(grade('tourism-03', 1, 5, t), 'correct', t);
});

// The Navigator holds water above live wiring and had to wait for the rains; no
// deadline of the decision named the room. The Greek law on two weeks' notice for
// a new hire does not exist, and a Greek hotel has no operating licence to renew:
// what the inspection keeps valid is the fire safety certificate. Pipes do not
// freeze on an island in October, and a statement can be signed anywhere.
// Fails against the unmodified tree: 1 of 1.
test('the hotel handover: the power goes off first, and no invented law or frost sets a deadline', () => {
    const s = story('tourism-04'), second = s.locations[1].content;
    assert.match(second.roleExclusiveInfo.navigator.en, /leak in Room 412: power off now, repair before October rains/);
    assert.match(second.roleExclusiveInfo.navigator.el, /διαρροή στο Δωμάτιο 412\. Κόψε το ρεύμα, επισκευή πριν τις βροχές/);
    const plan = s.decisionPoints[1];
    assert.match(plan.situation.en, /^The power in Room 412 is already off\./);
    assert.match(plan.situation.el, /^Το ρεύμα στο Δωμάτιο 412 έχει ήδη κοπεί\./);
    assert.match(second.narrativePerspectives.recorder.keyDetail.en, /fire safety certificate/);
    assert.match(second.narrativePerspectives.recorder.keyDetail.el, /πιστοποιητικό πυρασφάλειας/);
    const options = plan.options.flatMap((o) => [o.text.en, o.text.el]).join(' ');
    assert.doesNotMatch(options, /certificate|πιστοποιητικ/i, 'the certificate is the Recorder\'s to tell');
    const texts = [...words(s), ...words(scene('tourism-04', 1))].filter((t) => !/^operating licen[cs]e$/.test(t));
    assert.deepEqual(texts.filter((t) => /notice period for new hires|προειδοποίηση δύο εβδομάδων|legally fill|operating licence|άδεια λειτουργίας|losing the licence|freeze|παγετ|statement remotely|εξ αποστάσεως|courtesy|από ευγένεια/i.test(t)), []);
    for (const art of [picture('tourism-04', 1), read(scene('tourism-04', 1).targetImg)]) {
        assert.match(art, /storms in Nov!/);
        assert.doesNotMatch(art, /freeze/i);
    }
});

// "Document that must be collected before seasonal staff leave" took a uniform and a
// badge. The guide gave the disputed invoice a last day that the story does not
// know.
// Fails against the unmodified tree: 1 of 1.
test('the hotel handover: the document is the witness statement, and one invoice is disputed', () => {
    for (const t of ['uniforms', 'ID badges', 'οι στολές', 'οι κάρτες']) assert.notEqual(grade('tourism-04', 1, 7, t), 'correct', t);
    for (const t of ["Maria's witness statement", 'η κατάθεση της Μαρίας']) assert.equal(grade('tourism-04', 1, 7, t), 'correct', t);
    for (const t of ['the fire safety certificate', 'το πιστοποιητικό πυρασφάλειας']) assert.equal(grade('tourism-04', 1, 5, t), 'correct', t);
    assert.doesNotMatch(read('js/guide-lines.js'), /settled before 3 October|διευθετηθεί πριν από τις 3 Οκτωβρίου|appointment the licence depends on/);
});

// The hotel is full, and the praised plan gave the honeymooners a suite without a
// word on the guest who sleeps in it, and sent the guest with the walking stick to
// the villa unseen. "78% of walked guests" stood as a fact of the whole trade; it is
// this hotel's own record. Three guests less Mr Katsaros are the two who move, so
// the journalist is one of them.
// Fails against the unmodified tree: 1 of 1.
test('the double booking: a taken suite is given up by agreement, and the villa only without steps', () => {
    const [first, second, last] = story('tourism-05').decisionPoints;
    const plan = last.options.find((o) => o.id === 'tailored_hybrid').consequence;
    assert.match(plan.en, /One suite guest \(not the corporate clients\) must agree to move/);
    assert.match(plan.el, /Ένας πελάτης σουίτας \(όχι οι εταιρικοί\) πρέπει να δεχτεί/);
    assert.match(plan.en, /only if it has no steps and he agrees/);
    assert.match(plan.el, /μόνο αν δεν έχει σκαλιά και αν συμφωνεί/);
    assert.match(first.options[0].consequence.en, /our record shows that 78% of moved guests/);
    assert.match(first.options[0].consequence.el, /το αρχείο μας δείχνει ότι το 78%/);
    assert.match(second.options[0].consequence.en, /So the journalist would be one of the two/);
    assert.match(second.options[0].consequence.el, /Άρα η δημοσιογράφος θα ήταν μία από τους δύο/);
});

// Inspectors of the Michelin guide are anonymous and pay their bill: no hotel holds
// a private room for one. The sound permit comes from the municipality, and the
// praised answer had a guest of honour use her public office to hurry it.
// Fails against the unmodified tree: 1 of 1.
test('the festival: the private room is for a journalist, and the municipality is asked for the permit', () => {
    const s = story('tourism-06'), record = s.locations[1].content.roleExclusiveInfo.critic;
    assert.match(record.en, /private dining room is reserved for a “food journalist”/);
    assert.match(record.el, /κλεισμένη για «δημοσιογράφο γαστρονομίας»/);
    const texts = words(s);
    assert.deepEqual(texts.filter((t) => /inspector|επιθεωρητή/i.test(t)), []);
    assert.deepEqual(texts.filter((t) => /Papadaki|Παπαδάκη/.test(t) && !/VIP guest|καλεσμένη VIP/.test(t) && /permit|άδεια/.test(t)), []);
    assert.deepEqual(texts.filter((t) => /emergency (?:sound )?permit|επείγουσα άδεια|Regional Tourism Director is|specific person|συγκεκριμένο πρόσωπο/.test(t)), []);
    // The record on the permit pointed to somebody who "could help": the guest.
    assert.deepEqual(texts.filter((t) => /who could help|ποιος μπορεί να βοηθήσει/.test(t)), []);
    const choice = s.decisionPoints[0].options.find((o) => o.id === 'option_b_satellite_stations');
    assert.match(choice.text.en, /sound permit request to the municipality/);
    assert.match(choice.text.el, /αίτηση για άδεια ήχου στον δήμο/);
    assert.match(choice.consequence.en, /plans quiet music in case the answer is no/);
    assert.match(choice.consequence.el, /σχεδιάζει χαμηλή μουσική/);
    for (const n of [7, 8, 9, 10]) {
        for (const t of ['the municipality', 'στον δήμο έως αύριο', 'το δημαρχείο']) assert.equal(grade('tourism-06', 1, n, t), 'correct', `blank ${n}: ${t}`);
        assert.notEqual(grade('tourism-06', 1, n, 'η δημοσιογράφος'), 'correct', `blank ${n}: the journalist is no office`);
    }
});

// Fifteen metres from the pool leave five stations with a flame, and the plan had
// six. The contract wants the sponsor's logo in every filmed part, so the "proven"
// compromise needs the sponsor's yes. Two limits were called solved: the kitchen
// holds four stations, and two temporary staff are still missing.
// Fails against the unmodified tree: 1 of 1.
test('the festival: the numbers of the final plan meet, and what stays open is said', () => {
    const [first, conflicts, last] = story('tourism-06').decisionPoints;
    assert.match(last.situation.en, /\(5 gas \+ 2 induction\)/);
    assert.match(last.situation.el, /\(5 με αέριο \+ 2 επαγωγικοί\)/);
    assert.match(conflicts.options[1].consequence.en, /OLIO HELLAS must agree in writing/);
    assert.match(conflicts.options[1].consequence.el, /η OLIO HELLAS πρέπει να συμφωνήσει γραπτώς/);
    assert.match(last.options[2].consequence.en, /if the sponsor agrees in writing/);
    assert.match(last.options[2].consequence.el, /αν ο χορηγός συμφωνήσει γραπτώς/);
    assert.match(first.feedbackByOptionId.option_b_satellite_stations.en, /shared between the kitchen and the terrace/);
    assert.match(first.feedbackByOptionId.option_b_satellite_stations.el, /μοιρασμένοι στην κουζίνα και στη βεράντα/);
    assert.match(last.options[0].consequence.en, /Two limits stay open: the kitchen has only 4 of the 6 temporary staff/);
    assert.match(last.options[0].consequence.el, /Δύο όρια μένουν ανοιχτά: η κουζίνα έχει μόνο 4 από τους 6 έκτακτους/);
    const cover = story('tourism-06').locations[0].content.hotspots.find((h) => h.id === 'tour06_insurance_liability_gap').expectedDiagnosis;
    assert.doesNotMatch(cover.en + cover.el, /legally|νομικά/);
});

// The funding condition is the number of chefs, not the name of a sponsor; the
// policy that runs out is the building's, not the new cover for open flames; and
// no text gives six stations with a flame.
// Fails against the unmodified tree: 1 of 1.
test('the festival: the keys take the condition, the policy and the rule that the blank asks for', () => {
    for (const t of ['at least 10 chefs', 'τουλάχιστον 10 σεφ']) assert.equal(grade('tourism-06', 0, 6, t), 'correct', t);
    for (const t of ['OLIO HELLAS', 'banners at every station', 'seated gala for 200', 'πανό του χορηγού']) assert.notEqual(grade('tourism-06', 0, 6, t), 'correct', t);
    for (const t of ['building insurance, €4,500', 'η ασφάλιση του κτιρίου']) assert.equal(grade('tourism-06', 1, 12, t), 'correct', t);
    for (const t of ['the open flame rider', '€2,800', 'η πρόσθετη κάλυψη για φλόγα']) assert.notEqual(grade('tourism-06', 1, 12, t), 'correct', t);
    assert.notEqual(grade('tourism-06', 1, 11, '6'), 'correct');
    assert.equal(grade('tourism-06', 1, 11, '5 stations'), 'correct');
});

// No review platform makes a hotel answer within 72 hours: that rule is the hotel's.
// Fails against the unmodified tree: 1 of 1.
test('the guest review: the rule on the reply is the hotel\'s own', () => {
    const texts = words(story('tourism-x1'));
    assert.deepEqual(texts.filter((t) => /platform's reply rules|κανόνες απάντησης της πλατφόρμας/.test(t)), []);
    assert.equal(texts.filter((t) => /hotel's own reply rules|κανόνες απάντησης του ξενοδοχείου/.test(t)).length, 2);
});

// EU food law lists «καρκινοειδή» and «μαλάκια» as two allergens of their own, and to
// many Greeks «οστρακοειδή» means mussels and oysters only: a guest with a shellfish
// allergy could be served prawns. The keys still take the older word.
// Fails against the unmodified tree: 1 of 1.
test('a shellfish allergy names shrimps and mussels in Greek, as the allergen list does', () => {
    const texts = ['tourism-01', 'tourism-06'].flatMap((id) => [...words(story(id)), ...words(scene(id, 0))]);
    assert.deepEqual(texts.filter((t) => /οστρακοειδή/.test(t)), []);
    assert.ok(texts.filter((t) => /καρκινοειδή(?:, | και )μαλάκια/.test(t)).length >= 4);
    for (const [id, n] of [['tourism-01', 5], ['tourism-06', 4]]) {
        for (const t of ['αλλεργία σε καρκινοειδή', 'όχι μαλάκια', 'αλλεργία στα οστρακοειδή', 'shellfish allergy']) assert.equal(grade(id, 0, n, t), 'correct', `${id}: ${t}`);
    }
});

// The events department lost 30% of its staffing budget, as every record of the
// conference says, not 30% of its people. The last sentence on Elena read as if she
// had written the email that told her to do her best with less.
// Fails against the unmodified tree: 1 of 1.
test('the conference: the cut of 30% is in the staffing budget, and Elena did not write to herself', () => {
    const texts = words(story('tourism-02'));
    assert.deepEqual(texts.filter((t) => /staff cuts?\b|30% staffing cut|περικοπ(?:ή|ές) προσωπικού|30% στη στελέχωση|write Elena's email/.test(t)), []);
    const record = story('tourism-02').locations[1].content.roleExclusiveInfo.critic;
    assert.match(record.en, /a 30% cut in the staffing budget and 14 complaints/);
    assert.match(record.el, /περικοπή προϋπολογισμού προσωπικού 30% και 14 παράπονα/);
});

// The 96 words of the six hotel stories had the same line for an example: Use "…" in
// a professional hospitality context. An example is a short sentence that is true in
// its station and uses the word; and a night auditor closes the accounts of the day.
// Fails against the unmodified tree: 1 of 1.
test('each word of the hotel stories has an example of its own', () => {
    const seen = new Set();
    let count = 0;
    for (const id of ['tourism-01', 'tourism-02', 'tourism-03', 'tourism-04', 'tourism-05', 'tourism-06']) {
        story(id).locations.forEach((loc, i) => {
            for (const { term, example } of loc.content.vocabulary) {
                const at = `${id} station ${i + 1}, ${term}`, length = String(example).split(/\s+/).length;
                assert.ok(String(example).toLowerCase().includes(term.toLowerCase()), `${at}: the word is used`);
                assert.doesNotMatch(example, /professional hospitality context/, at);
                assert.ok(length >= 6 && length <= 14, `${at}: ${length} words`);
                assert.ok(!seen.has(example), `${at}: said once`);
                seen.add(example);
                count++;
            }
        });
    }
    assert.equal(count, 96);
    const auditor = story('tourism-04').locations[0].content.vocabulary.find((v) => v.term === 'night auditor').definition;
    assert.match(auditor.en, /closes the day's accounts/);
    assert.match(auditor.el, /κλείνει τους λογαριασμούς της ημέρας/);
});

// The overbooking story taught a rule that does not exist: 12 (and 14) hours'
// notice to the guests, €5,000 for each guest and €15,000 for a late notice. The
// law asks the hotel for a stay of the same category in the same area, with the
// transfer and any price difference paid, and the fine is €300 to €5,000. The
// 1 km was "the policy" of a real booking site; it belongs to the story's booking.
// Fails against the unmodified tree: 1 of 1.
test('the overbooking crisis: the law asks for the same category and area, not for hours of notice', () => {
    const texts = words(story('tourism-05')), all = words(DATA);
    const invented = /1[24]-hour|(?:12|14|fourteen) hours|1[24]ωρ[οη]|1[24] ωρ(?:ών|ες)|1[24] ώρες|δεκατέσσερις ώρες|notif|προθεσμία(?:ς)? ειδοποίησης|per guest|ανά πελάτη|platform|πλατφόρμ/i;
    assert.deepEqual(texts.filter((t) => invented.test(t)), []);
    assert.deepEqual(all.filter((t) => /missed-notification|legal notification|νομική προθεσμία ειδοποίησης|cannot legally be relocated/.test(t)), []);

    const card = texts.filter((t) => /same category|ίδιας κατηγορίας/.test(t) && /same area|ίδια περιοχή/.test(t));
    assert.equal(card.length, 6, 'the Critic\'s card, its scene and what is read out after the first vote, in English and in Greek');
    const fines = texts.filter((t) => /(?:^|[^\d])5[.,]000/.test(t));
    assert.equal(fines.length, 10, 'the key detail, the manager\'s problem, two texts on asking the owner and the last decision');
    for (const t of fines) assert.match(t, /up to (?:€5,000|5,000 euro)|reach €5,000|έως (?:€5\.000|5\.000 ευρώ)|φτάνει τα €5\.000/);
    for (const t of texts.filter((x) => /15[.,]000/.test(x))) assert.match(t, /followers|ακολούθους|bookings|κρατήσεις|revenue|έσοδα/);

    for (const t of texts.filter((x) => /(?:^|\D)1[ -]?km|(?:^|\D)1 χλμ|1 χιλιόμετρο|one kilometre|ένα χιλιόμετρο/.test(x))) {
        assert.match(t, /booking|κράτησ|insurance|ασφάλιση|Poseidon/i);
    }
    assert.deepEqual(texts.filter((t) => /Booking\.com/.test(t)).map((t) => /policy|πολιτική|legal|νομικ/i.test(t)), [false, false]);
    assert.match(story('tourism-05').characters[0].description.en, /4-star Meltemi Beach Hotel/, 'the Poseidon Palace has 4 stars too');

    for (const t of ['a hotel of the same category in the same area', 'pay the transfer', '€5,000', 'κατάλυμα ίδιας κατηγορίας']) {
        assert.equal(grade('tourism-05', 0, 8, t), 'correct', t);
    }
    for (const [loc, n] of [[0, 8], [1, 6]]) {
        for (const t of ['12 hours\' notice', 'notify the guests', 'ειδοποίηση 12 ώρες πριν']) assert.notEqual(grade('tourism-05', loc, n, t), 'correct', t);
    }
    assert.doesNotMatch(read('js/guide-lines.js'), /notification rule|κανόνα ειδοποίησης/, 'the guide to the Critic');
});

// Six attendants were planned and four came. 17 rooms each made 68 rooms and 13
// each made 78, so the card and the roster on the wall told of two different
// days. 4 × 18 and 6 × 12 are both 72.
// Fails against the unmodified tree: 1 of 1.
test('the housekeeping roster shares out the same rooms with four attendants as with six', () => {
    const roster = picture('tourism-x1', 1).match(/HOUSEKEEPING ROSTER[\s\S]*?Normal load: (\d+) rooms each/);
    const each = [...roster[0].matchAll(/On duty<\/text><text[^>]*>(\d+)</g)].map((m) => Number(m[1]));
    const [, planned, present] = roster[0].match(/Planned: (\d+) · On duty: (\d+)/).map(Number);
    assert.equal(each.length, present, 'the attendants on duty');
    assert.equal(each.reduce((a, b) => a + b, 0), planned * Number(roster[1]), 'the rooms of the day');
    assert.deepEqual([...new Set(each), Number(roster[1])], [18, 12]);
    assert.match(picture('tourism-x1', 0), /2 attendants off sick — 18 rooms each/);

    const texts = [...words(story('tourism-x1')), ...words(scene('tourism-x1', 1))];
    assert.deepEqual(texts.filter((t) => /\b1[37] (?:rooms|δωμ)|seventeen|thirteen|δεκαεπτά|δεκατρία/.test(t)), []);
    assert.equal(texts.filter((t) => /18 rooms|18 δωμ|eighteen rooms|δεκαοκτώ δωμάτια/.test(t)).length, 11,
        'the finding, the card and its scene, the decision, the scene\'s reading (English and Greek) and the word example');
    for (const t of ['18 rooms each', 'eighteen rooms', '18 δωμάτια', 'δεκαοκτώ δωμάτια']) assert.equal(grade('tourism-x1', 1, 4, t), 'correct', t);
    for (const t of ['17 rooms each', '17 δωμάτια']) assert.notEqual(grade('tourism-x1', 1, 4, t), 'correct', t);
});

// The keys and the cards above changed together, so the reports checked with the
// new keys carry a new version of the check, and the export register says so.
// Fails against the unmodified tree: 1 of 1.
test('the register dates the corrected facts, and the check has a new version for the new keys', () => {
    const ctx = { window: {}, console };
    vm.createContext(ctx);
    vm.runInContext(read('js/answer-match.js'), ctx);
    vm.runInContext(read('analytics/export-seams.js'), ctx);
    const seam = ctx.window.MARSVET_exportSeams().knownDiscontinuities.find((s) => s.id === 'STORY-FACTS-LAW');
    assert.ok(seam, 'the entry of this correction');
    for (const sector of ['hvac-refrigeration', 'tourism']) for (let n = 1; n <= 6; n++) assert.ok(seam.summary.includes(`${sector}-0${n}:`), `${sector}-0${n}`);
    for (const id of ['tourism-x1', 'week0-ministry-01']) assert.ok(seam.summary.includes(id), id);
    assert.ok(read('../docs/architecture/06-research-analytics.md').includes(seam.summary), 'the row of the docs says the same');
    const from = Number(seam.detection.match(/answerMatchVersion of (\d+) or higher/)[1]);
    assert.equal(from, 26);
    assert.ok(ctx.window.MARSVET_AnswerMatch.version >= from);
    assert.match(read('js/demo-mode.js'), new RegExp('answerMatchVersion: ' + ctx.window.MARSVET_AnswerMatch.version + ','));
});

// The story blamed a valve that is too SMALL for "hunting", which a valve that is
// too large does; let the compressor run on through the repair; had a fish at
// +12 °C two and a half hours after +5 °C, with a rise that gives +7 °C; and gave
// away in an option for everybody, wrongly, that the valve comes on Monday.
// Fails against the unmodified tree: 1 of 1.
test('the walk-in cooler: a small valve cools too little, and the best repair is on the list', () => {
    const texts = words(story('hvac-refrigeration-05')), all = [...texts, ...words(scene('hvac-refrigeration-05', 1))];
    assert.deepEqual(texts.filter((t) => /hunt|ταλάντ|ταλαντ/i.test(t)).sort(), ['hunting', 'ταλάντωση'], 'only the word of the list');
    const inList = story('hvac-refrigeration-05').locations[0].vocabulary.find((v) => v.term === 'hunting').definition;
    assert.match(inList.en, /too large/);
    assert.match(inList.el, /πολύ μεγάλη/);
    assert.equal(JSON.stringify(JSON.parse(read('js/vocab-spec.json')).dict.hunting.def), JSON.stringify(inList), 'the same definition in the dictionary');
    assert.equal(texts.filter((t) => /cooling is weak|weak cooling|ψύξη είναι αδύναμη|αδύναμη ψύξη|cool(?:s|ed) badly|ψύχει άσχημα|έψυχε άσχημα/.test(t)).length, 10);

    assert.deepEqual(all.filter((t) => /12 ?°C/.test(t)), [], 'no product at +12 °C');
    assert.match(picture('hvac-refrigeration-05', 1), />\+8°C<\/text>/);
    assert.equal(scene('hvac-refrigeration-05', 1).visuals.hvac05_product_temp_12c.readout.to, 8);
    assert.match(story('hvac-refrigeration-05').locations[1].content.hotspots[3].expectedDiagnosis.en, /Switch it off and isolate it before you open the system/);

    const [, wait] = story('hvac-refrigeration-05').decisionPoints[0].options;
    assert.doesNotMatch(words(wait).join(' '), /Monday|Δευτέρα|courier|ταχυμεταφορ|10 PM|guaranteed|εγγυημένη/, 'the option keeps the Recorder\'s fact for the Recorder');
    assert.match(story('hvac-refrigeration-05').decisionPoints[0].feedbackByOptionId['option-b'].en, /courier by 8:15 PM.*by 10 PM, not on Monday.*fish on ice.*call Chrysa/);
    assert.deepEqual(texts.filter((t) => /Municipal|Δημοτική|protects the technician's F-Gas|valve-seat|the valve seat|έδρα/.test(t)), []);
});

// The night shift was sent to press nitrogen into a network with open room ends, the
// tray filled with condensate before the system had ever cooled, the kinked pipe
// was to be cured with a bender, and a breaker that is not there kept tripping.
// Fails against the unmodified tree: 1 of 1.
test('the hotel handover: the open branches are capped, and the kinked pipe is cut out', () => {
    const [roof, rooms] = story('hvac-refrigeration-04').locations;
    assert.match(roof.content.hotspots[0].expectedDiagnosis.en, /open room branches are capped\..*Test again after the last rooms are connected/);
    assert.match(roof.content.hotspots[0].expectedDiagnosis.el, /ανοιχτές διακλαδώσεις των δωματίων έχουν κλείσει με τάπες\..*νέα δοκιμή/);
    for (const [panel, open] of [[rooms.content.arContent[0], ['108']], [rooms.content.arContent[1], ['207', '208']], [rooms.content.arContent[2], ['Floor 3', 'Floor 4']]]) {
        for (const room of open) assert.match(panel.content.en.split('\n').find((l) => l.startsWith(room)), /capped/, room);
        assert.equal(panel.content.el.match(/με τάπες/g).length, open.length);
    }

    assert.match(rooms.content.hotspots[0].expectedDiagnosis.en, /water from the drain test stays in the temporary tray\. Once the cooling runs/);
    assert.match(rooms.content.hotspots[0].expectedDiagnosis.el, /νερό από τη δοκιμή αποστράγγισης.*Μόλις δουλέψει η ψύξη/);
    assert.match(rooms.content.introduction.en, /8-10 hours after the cooling starts/);
    assert.doesNotMatch(rooms.writingTask.scaffolding.high.template, /Tested/, 'no unit has run, so none is tested');

    assert.match(roof.content.hotspots[2].expectedDiagnosis.en, /already kinked.*cut out this piece and make a new, wider bend/);
    assert.match(roof.content.hotspots[2].expectedDiagnosis.el, /ήδη τσακισμένη.*να κόψει αυτό το κομμάτι/);
    const texts = words(story('hvac-refrigeration-04'));
    assert.deepEqual(texts.filter((t) => /requiring a spring bender|απαιτεί κουρμπαδόρο|60%|tripping|πέφτει κάθε|closes a live circuit/.test(t)), []);
    assert.equal(texts.filter((t) => /tripped every 45 minutes; removed today|έπεφτε κάθε 45 λεπτά· σήμερα αφαιρέθηκε/.test(t)).length, 4);
});

// The printout quoted articles 534 and 540, with words that stand in neither: a
// product that matches the seller's description is article 535A of the Civil
// Code, repair or refund article 542. No maker gives minutes for a room, a
// thermal camera sees the grille and no air, and "shared costs" did not say what
// is shared although the low charge is the company's own fault.
// Fails against the unmodified tree: 1 of 1.
test('the customer\'s case: the articles say what the printout says, and the company pays for its own fault', () => {
    const all = [...words(story('hvac-refrigeration-03')), ...words(scene('hvac-refrigeration-03', 0)), ...words(scene('hvac-refrigeration-03', 1))];
    assert.deepEqual(all.filter((t) => /\b53[45]\b(?![AΑ])|\b540\b|consumer-law|manufacturer spec|κατασκευαστή;|προδιαγραφών του κατασκευαστή|completion form|φόρμα ολοκλήρωσης|Έντυπο Παράδοσης|αρχεία παράδοσης|xhaust|zoning|ζωνοποίηση/i.test(t)), []);
    assert.equal(all.filter((t) => /535[AΑ]/.test(t)).length, 12);
    for (const file of ['customer_view', 'customer_view_target']) {
        const art = read(`images/scenes/hvac-refrigeration-03_${file}.svg`).match(/>GREEK CIVIL CODE<[\s\S]*?refund</)[0];
        assert.deepEqual([...art.matchAll(/<text[^>]*>([^<]+)</g)].map((m) => m[1]),
            ['Article 535A', 'Goods must', "match the seller's", 'description.', 'Article 542', 'Buyer may ask for', 'repair or refund']);
    }
    const upgrade = story('hvac-refrigeration-03').decisionPoints[1].feedbackByOptionId.technical_upgrade;
    assert.match(upgrade.en, /refrigerant charge for free, because that fault is ours, and we share the cost of moving/);
    assert.match(upgrade.el, /Διορθώνουμε δωρεάν.*δικό μας, και μοιραζόμαστε το κόστος/);
});

// The praised answer was water over a live switchboard as "the mature answer", and
// the route without that risk was laughed at, while the finding and the scene of
// the same station call the crossing dangerous. The scene cited a "clearance" that
// was given in no text, and the real need of the fund was 13,900 and "maybe twelve".
// Fails against the unmodified tree: 1 of 1.
test('the data centre: the crossing has conditions, and the safest route is called the safest', () => {
    const [, routing, fund] = story('hvac-refrigeration-06').decisionPoints;
    const said = routing.feedbackByOptionId;
    assert.match(said['protected-transit'].en, /only if no other route fits our limits\..*written approval, a drip tray, leak detection and a shut-off valve/);
    assert.match(said['protected-transit'].el, /μόνο αν καμία άλλη διαδρομή δεν χωρά στα όριά μας\..*γραπτή έγκριση του επιθεωρητή, δίσκο συλλογής, ανίχνευση διαρροής και βάνα διακοπής/);
    assert.match(said['full-reroute'].en, /This is the safest route: no water near the switchboard/);
    assert.match(said['full-reroute'].el, /Αυτή είναι η ασφαλέστερη διαδρομή: κανένα νερό κοντά στον πίνακα/);
    assert.match(fund.feedbackByOptionId['request-full-fund'].en, /maybe fourteen of real need/);
    assert.match(fund.feedbackByOptionId['request-full-fund'].el, /ίσως για δεκατέσσερις/);

    const pipe = scene('hvac-refrigeration-06', 1).visuals.hvac06_pipe_route_conflict;
    assert.deepEqual(words(pipe).filter((t) => /IEC|clearance (is|breaks)|the standard|το πρότυπο|απόσταση ασφαλείας/.test(t)), []);
    assert.match(pipe.note.post.en, /no water above live equipment/);
    assert.match(pipe.note.post.el, /κανένα νερό πάνω από εξοπλισμό υπό τάση/);
});

// The compressor stopped once, at 00:23, and never ran again, so nothing froze a
// second time; the finding, a word example and the key of a gap said it did. The
// guard also reported the alarm, and that answer was refused.
// Fails against the unmodified tree: 1 of 1.
test('the supermarket freezer: everything thawed in one long failure', () => {
    const [freezer] = story('hvac-refrigeration-02').locations;
    const thaw = freezer.content.hotspots[1];
    assert.match(thaw.expectedDiagnosis.en, /everything thawed during one long failure\. Nothing can be sold or frozen again/);
    assert.match(thaw.expectedDiagnosis.el, /όλα ξεπάγωσαν σε μία μεγάλη διακοπή\. Τίποτα δεν μπορεί να πουληθεί ή να ξαναπαγώσει/);
    const all = words(story('hvac-refrigeration-02'));
    assert.deepEqual(all.filter((t) => /refr[eo]+z|temperature cycling|ξαναπάγω|00:23 (AM|π\.μ\.)|8 months ago|πριν 8 μήνες/.test(t)), []);

    for (const right of ['it thawed', 'a long failure', 'ξεπάγωσαν όλα', 'μια μεγάλη διακοπή']) assert.equal(grade('hvac-refrigeration-02', 0, 19, right), 'correct', right);
    for (const wrong of ['it was refrozen', 'a partial refreeze', 'temperature cycling', 'μερικό ξαναπάγωμα']) assert.equal(grade('hvac-refrigeration-02', 0, 19, wrong), 'wrong', wrong);
    for (const right of ['the alarm went off', 'χτύπησε ο συναγερμός', 'he heard a noise']) assert.equal(grade('hvac-refrigeration-02', 0, 7, right), 'correct', right);
});

// Only the gasket was "the root cause", while a finding of the same station says
// that the defrost stops after 8 of 25 minutes and the ice comes back every night.
// Fails against the unmodified tree: 1 of 1.
test('the restaurant cold room: the gasket and the defrost timer both let the ice come back', () => {
    const cold = story('hvac-refrigeration-01');
    const [first, service] = cold.decisionPoints;
    const both = { en: /gasket and (the|a faulty) defrost timer/, el: /λάστιχο( πόρτας)? και (ο|τον|χαλασμένο) χρονοδιακόπτη/ };
    for (const lang of ['en', 'el']) {
        for (const text of [first.explanation, first.feedbackByOptionId.opt2_ice_buildup, first.feedbackByOptionId.opt3_door_gasket, cold.locations[1].transitionHook]) {
            assert.match(text[lang], both[lang]);
        }
    }
    assert.match(cold.locations[1].transitionHook.en, /three causes/);
    assert.match(cold.locations[1].transitionHook.el, /τρεις αιτίες/);
    assert.match(cold.locations[0].keyDiscovery.en, /short defrost does not clear the ice/);
    assert.match(cold.locations[0].keyDiscovery.el, /σύντομη απόψυξη δεν λιώνει όλο τον πάγο/);
    assert.doesNotMatch(service.explanation.en, /industry standard/);
    assert.doesNotMatch(service.explanation.el, /πρότυπο του κλάδου/);
});

// The dictionary and a story explained the same word in two ways, airflow was only
// the air of a condenser, and the night auditor audited nothing. The Greek of
// "clipboard" was a notebook in one mission and two other words elsewhere.
// Fails against the unmodified tree: 1 of 1.
test('the dictionary: the definitions are right, and the stories use the same ones', () => {
    const dict = JSON.parse(read('js/vocab-spec.json')).dict;
    const inStory = (id, term) => story(id).locations.flatMap((l) => l.content.vocabulary || l.vocabulary || []).find((v) => v.term === term).definition;
    const plain = (def) => ({ en: def.en, el: def.el });
    assert.deepEqual(plain(dict.airflow.def), { en: 'The movement of air through equipment or a room', el: 'Η κίνηση του αέρα μέσα από μια συσκευή ή έναν χώρο' });
    assert.deepEqual(plain(dict.escalation.def), { en: 'When a complaint goes to a higher level because it was not solved', el: 'Όταν ένα παράπονο ανεβαίνει σε υψηλότερο επίπεδο επειδή δεν λύθηκε' });
    assert.deepEqual(plain(inStory('hvac-refrigeration-01', 'airflow')), plain(dict.airflow.def));
    assert.deepEqual(plain(inStory('hvac-refrigeration-03', 'escalation')), plain(dict.escalation.def));
    assert.match(dict['night-auditor'].def.en, /checks and closes the day's accounts/);
    assert.match(dict['night-auditor'].def.el, /ελέγχει και κλείνει τους λογαριασμούς της ημέρας/);
    for (const [id, term, greek] of [['hvac-refrigeration-06', 'cold aisle containment', 'περίκλειση ψυχρού διαδρόμου'], ['hvac-refrigeration-06', 'code compliance', 'συμμόρφωση με τους κανονισμούς']]) {
        const mine = story(id).locations.flatMap((l) => l.vocabulary || l.content.vocabulary || []).find((v) => v.term === term);
        assert.equal(mine.greekTranslation, greek);
        assert.equal(Object.values(dict).find((v) => v.en === term).el, greek, `${term}: the dictionary says the same`);
    }

    const week0 = [...words(story('week0-ministry-01')), ...words(scene('week0-ministry-01', 0))];
    assert.deepEqual(week0.filter((t) => /σημειωματάριο/.test(t)), []);
    assert.equal(words(story('week0-ministry-01')).filter((t) => /ντοσιέ με κλιπ/.test(t)).length, 5);
});

// Found by the reader of the changed stories: a hint asked for words that its key
// refused, and the paper arms heard a fact of the next station's Critic after the
// first vote. Fails without the changes: 1 of 1.
test('a key takes the direct answer to its own hint, and a first vote gives away no later card', () => {
    const says = [
        ['tourism-03', 1, 9, ['Mr Baxter moved them. Nothing was stolen.', 'Δεν κλάπηκε τίποτα', 'Δεν έγινε κλοπή', 'Δεν φταίει κανείς'], ['yes, she stole them', 'Ναι, κλάπηκαν']],
        ['tourism-06', 0, 6, ['The sponsor wants 10 or more', 'a minimum of 10', 'ελάχιστο 10', '10 ή περισσότεροι'], ['8 or more']],
        ['tourism-06', 1, 8, ['15 October', 'the city hall', 'Από τον δήμο, ως 15 Οκτωβρίου'], ['16 November']],
        ['tourism-05', 0, 8, ['ίδια αστέρια', 'παρόμοιο ξενοδοχείο', 'διαφορά στην τιμή'], []],
        ['hvac-refrigeration-03', 0, 11, ['Yes, it passed', 'Ναι, πέρασε'], []],
    ];
    for (const [id, at, n, right, wrong] of says) {
        const spec = story(id).locations[at].writingTask.scaffolding.high.answers[n];
        for (const answer of right) assert.equal(AM.gradeAgainstSpec(spec, answer), 'correct', `${id}: ${answer}`);
        for (const answer of wrong) assert.notEqual(AM.gradeAgainstSpec(spec, answer), 'correct', `${id}: ${answer}`);
    }
    const walk = story('tourism-05').decisionPoints[0].options[0].consequence;
    assert.doesNotMatch(walk.en, /4 stars|1 ?km/);
    assert.doesNotMatch(walk.el, /4 αστέρια|1 ?χλμ/);
});
