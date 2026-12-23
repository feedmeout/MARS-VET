/**
 * MARS-VET — a clue's judgement as the Inspection Loupe asks it, for paper.
 * ---------------------------------------------------------------------------
 *
 * The AR scene's finding card (scene-viewer.html, the Findings IIFE:
 * renderJudgment, pickCall, renderBuild) asks a student two things about each
 * clue they can see, and never shows the clue's expectedDiagnosis:
 *
 *   1. the judgement: the clue's observed and expected values, then a
 *      question with two calls. A wrong call shows that option's `why` and
 *      the student tries again; the right one opens step two.
 *   2. the Finding Builder: a finding sentence with its key word missing,
 *      the word's meaning as the clue, and three words. A wrong word shows
 *      its `why`; the right one completes the sentence, which is the finding
 *      the student carries to the report.
 *
 * The printed kit (hub.html, generateCaseMats) asks the same two things on
 * the team's sheets, with the answers printed upside down. This module reads
 * the content for it out of the scene configs (js/ar-scenes/*.js, which
 * self-register into window.AR_SCENES), so the paper and the card take every
 * string from the same place. The scene viewer keeps its own reading; this is the paper side's.
 *
 * Pure: no DOM, no network. The kit loads the configs (they register
 * themselves and call nothing else, so they need no ar-overlay.js) and this
 * module reads them.
 *
 * THE CARD'S RULES, AS READ IN scene-viewer.html, AND KEPT HERE
 *
 *   Order. The card shows the judgement's options and the cloze's words in
 *   js/option-order.js's fixed order for the clue (window.MarsOptionOrder),
 *   keyed by [scenarioId, locationId, clueId, part] joined by "|", part
 *   'call' for the judgement and 'cloze' for the words, since the configs
 *   list the right option first at nearly every clue. forClue orders both
 *   lists through it with the same keys (the kit loads it with the configs),
 *   so the paper prints the card's order; without it, the authored order.
 *   Each option carries its `ok`, so the answers are named by their text in
 *   any order.
 *
 *   The observed value. The card's "observed" line prints the config's
 *   `reading` when one is authored, else its `observed`
 *   (pick(m.reading) || pick(m.observed)). Most clues author both, worded
 *   differently, so `observed` below is the value the card shows, not the
 *   config's `observed` field as such.
 *
 *   The clue's name. The card calls a clue by its number and never by its
 *   label, "the answer the student is there to find" (ar-overlay.js ringName).
 *   So the kit prints the number, on the picture and at the question, and the
 *   label with the answers. placeOf gives the number, its place and the end
 *   of the line that joins it to its object.
 *
 *   Language. A field is { en, el }; the card picks the language asked for,
 *   then English, then Greek (pick). So does forClue, with one rule on top:
 *   in Greek, what a student copies into the report stays in English, the
 *   report's language (REPORT_LANG). So the cloze's words, the sentence around the gap, the
 *   right word, the finished sentence and the term are English in every
 *   language; the question, its calls, every `why`, the word's meaning
 *   (gloss) and the observed and expected values are the instructions and
 *   help around them, and follow `lang`. One language per text: nothing is
 *   given in both.
 *
 * WHAT IT RETURNS
 *
 *   forClue(scenarioId, locId, hotspotId, lang[, scenes]) ->
 *     {
 *       observed, expected,             // the card's comparison line ('' when not authored)
 *       question,                       // the judgement's question ('' when the clue has none)
 *       options: [{ label, ok, why }],  // the calls, in the card's order; why is '' for the right one
 *       cloze: {                        // null when the clue has no Finding Builder
 *         pre, post, term,              // in REPORT_LANG
 *         gloss,                        // in `lang`
 *         words: [{ word, ok, why }],   // the card's order; word in REPORT_LANG, why in `lang`
 *         answer,                       // the right word
 *         sentence                      // pre + answer + post: the finding the card logs
 *       }
 *     }
 *   or null when the clue has neither a judgement nor a cloze: a teacher-made
 *   scene (Scene Builder scenes author neither), a clue with no visuals entry,
 *   or a scenario whose configs are not loaded. The kit then prints the clue's
 *   label and observation alone, as it always did for teacher-made scenes.
 *
 *   `locId` is the location's id or its index: each config registers under
 *   both. `scenes` defaults to window.AR_SCENES; tests pass their own.
 *
 *   placeOf(scenarioId, locId, hotspotId[, scenes]) ->
 *     { order, x, y, to: { x, y } }
 *   the rank the clue's number comes from (the ring's `order`), where the
 *   number stands on the printed picture and where its line ends, both in
 *   percent of the picture (PAPER_PLACES). A scene without paper places of its
 *   own has them where its ring and its object are (ar-overlay.js
 *   buildFaults: `anchor` moved by `ringOff`). null when the clue has no ring.
 *
 *   configSrc(scenarioId, locId) is the path of a built-in scene config, for
 *   the kit to load.
 */
(function (root) {
    'use strict';

    // The language of the report, which a Greek class writes in English too:
    // the cloze's words and sentence are picked in it (see "Language" above).
    var REPORT_LANG = 'en';

    function pick(v, lang) {
        if (!v) return '';
        if (typeof v === 'string') return v;
        return v[lang] || v.en || v.el || '';
    }

    function hasJudge(v) {
        var j = v && v.judge;
        return !!(j && j.q && Array.isArray(j.opts) && j.opts.length);
    }

    function hasNote(v) {
        var n = v && v.note;
        return !!(n && Array.isArray(n.options) && n.options.length);
    }

    function visualsFor(scenarioId, locId, hotspotId, scenes) {
        var all = scenes || root.AR_SCENES;
        var byScenario = all && all[scenarioId];
        var scene = byScenario && byScenario[locId];
        var vis = scene && scene.visuals;
        return (vis && Object.prototype.hasOwnProperty.call(vis, hotspotId)) ? vis[hotspotId] : null;
    }

    // The card's display order (js/option-order.js) when the page has it,
    // else the authored order. A result of another length is not an order.
    function ordered(list, scene, hotspotId, part) {
        var oo = root.MarsOptionOrder;
        if (!oo || typeof oo.apply !== 'function' || !scene) return list;
        var out = oo.apply(list, [scene.scenarioId, scene.locationId, hotspotId, part].join('|'));
        return (Array.isArray(out) && out.length === list.length) ? out : list;
    }

    function forClue(scenarioId, locId, hotspotId, lang, scenes) {
        var all = scenes || root.AR_SCENES;
        var scene = all && all[scenarioId] && all[scenarioId][locId];
        var v = visualsFor(scenarioId, locId, hotspotId, scenes);
        if (!v || !(hasJudge(v) || hasNote(v))) return null;
        var j = hasJudge(v) ? v.judge : null;
        var n = hasNote(v) ? v.note : null;
        var cloze = null;
        if (n) {
            var words = ordered(n.options.map(function (o) {
                var ok = !!(o && o.ok);
                return { word: pick(o && o.word, REPORT_LANG), ok: ok, why: ok ? '' : pick(o && o.why, lang) };
            }), scene, hotspotId, 'cloze');
            var right = words.filter(function (w) { return w.ok; })[0];
            var pre = pick(n.pre, REPORT_LANG), post = pick(n.post, REPORT_LANG);
            cloze = {
                pre: pre,
                post: post,
                gloss: pick(n.gloss, lang),
                term: pick(n.term, REPORT_LANG),
                words: words,
                answer: right ? right.word : '',
                sentence: right ? pre + right.word + post : ''
            };
        }
        return {
            observed: pick(v.reading, lang) || pick(v.observed, lang),
            expected: pick(v.expected, lang),
            question: j ? pick(j.q, lang) : '',
            options: j ? ordered(j.opts.map(function (o) {
                var ok = !!(o && o.ok);
                return { label: pick(o && o.label, lang), ok: ok, why: ok ? '' : pick(o && o.why, lang) };
            }), scene, hotspotId, 'call') : [],
            cloze: cloze
        };
    }

    // Where a clue's number stands on the printed picture, and where its line
    // ends: [number x, number y, end x, end y] in the scene's own units. Set by
    // eye, picture by picture: the number beside its object and never on
    // lettering, the line up to the object's edge or to the part that counts.
    // A tap on the phone's ring frames the object. Paper has nothing in that
    // place, and a number between two objects would leave the student to guess.
    var PAPER_PLACES = {
        'hvac-refrigeration-01': {
            'walk_in_cooler': {
                temp_display_warning: [720, 266, 720, 232],
                frost_on_evaporator: [378, 120, 378, 232],
                defrost_timer_fault: [985, 332, 985, 296],
                door_propping_evidence: [844, 632, 842, 684],
                worn_door_gasket: [150, 628, 196, 666]
            },
            'condenser_unit': {
                elevated_high_pressure: [1000, 455, 912, 530],
                dirty_condenser_coils: [552, 560, 552, 656],
                blocked_air_intake: [370, 652, 370, 692],
                laboured_compressor: [96, 661, 170, 668],
                service_history_gap: [1130, 590, 1098, 678]
            }
        },
        'hvac-refrigeration-02': {
            'freezer_interior': {
                freezer_temp_critical: [640, 183, 710, 183],
                dry_evaporator_coils: [482, 186, 437, 186],
                thawed_inventory_damage: [800, 345, 724, 350],
                floor_water_evidence: [915, 645, 855, 675],
                alarm_timeline_placard: [320, 360, 278, 360]
            },
            'compressor_unit': {
                silent_compressor: [585, 476, 585, 520],
                error_code_e07: [350, 355, 304, 355],
                burnt_contactor: [990, 292, 964, 372],
                low_oil_sight_glass: [722, 240, 672, 290],
                maintenance_log_overdue: [1076, 288, 1076, 336]
            }
        },
        'hvac-refrigeration-03': {
            'technician_view': {
                tech_install_records: [190, 513, 190, 562],
                wall_extension_blockage: [936, 376, 854, 352],
                thermal_camera_scan: [505, 668, 562, 616],
                blank_limitation_fields: [260, 245, 226, 245],
                phone_recording_excerpt: [1035, 660, 1077, 660]
            },
            'customer_view': {
                customer_temp_diary: [497, 610, 448, 610],
                salesperson_email_promise: [850, 659, 938, 642],
                neighbor_heat_testimony: [1155, 522, 1155, 456],
                consumer_law_printout: [500, 352, 583, 352],
                service_call_history: [198, 428, 141, 428]
            }
        },
        'hvac-refrigeration-04': {
            'outdoor_unit_area': {
                hvac04_odu1_ready: [220, 290, 220, 352],
                hvac04_odu2_breaker_wait: [767, 440, 685, 425],
                hvac04_odu3_bend_hazard: [906, 380, 904, 340],
                hvac04_materials_low: [592, 668, 536, 672]
            },
            'indoor_units_area': {
                hvac04_room105_drain: [320, 660, 268, 667],
                hvac04_room207_parts: [665, 220, 721, 216],
                hvac04_floor3_available: [913, 335, 952, 335],
                hvac04_tools_location: [68, 629, 78, 714]
            }
        },
        'hvac-refrigeration-05': {
            'walk-in-cooler': {
                hvac05_tev_stuck_closed: [625, 335, 557, 331],
                hvac05_suction_pressure_low: [345, 480, 298, 478],
                hvac05_temp_climbing: [904, 224, 942, 224],
                hvac05_substitute_valve_van: [882, 660, 922, 655],
                hvac05_previous_repair_marks: [948, 392, 1015, 424]
            },
            'repair-in-progress': {
                hvac05_inspector_prior_flag: [495, 310, 449, 310],
                hvac05_product_temp_12c: [890, 366, 890, 337],
                hvac05_compressor_strain: [1128, 352, 1056, 388],
                hvac05_service_report_blank: [820, 680, 778, 672],
                hvac05_catering_contract: [210, 468, 210, 502]
            }
        },
        'hvac-refrigeration-06': {
            'server-room': {
                hvac06_cable_tray_crossing: [750, 242, 634, 236],
                hvac06_cfd_thermal_data: [405, 647, 358, 647],
                hvac06_electrical_cost_sheet: [970, 518, 970, 559],
                hvac06_ceiling_load_rating: [1118, 120, 1077, 120],
                hvac06_pue_penalty_clause: [62, 120, 102, 120]
            },
            'electrical-room': {
                hvac06_pipe_route_conflict: [750, 184, 696, 252],
                hvac06_duct_modification_results: [1152, 580, 1095, 580],
                hvac06_budget_cap_email: [226, 612, 283, 612],
                hvac06_parallel_schedule: [815, 155, 858, 155],
                hvac06_hybrid_pue_projection: [345, 155, 298, 155]
            }
        },
        'hvac-refrigeration-x1': {
            'pipe_run': {
                x1_test_pressure_fall: [445, 400, 389, 378],
                x1_leaking_tee_j4: [840, 336, 870, 264],
                x1_oxidised_joint_j7: [168, 314, 234, 244],
                x1_unsupported_span: [575, 354, 575, 292],
                x1_open_wall_sleeve: [1052, 250, 995, 250]
            },
            'condensing_unit': {
                x1_vacuum_not_holding: [1030, 478, 981, 436],
                x1_flare_weeping: [724, 637, 723, 556],
                x1_vapour_charging: [1164, 448, 1116, 448],
                x1_rigid_mounting: [215, 544, 293, 570],
                x1_unsigned_sheet: [264, 304, 195, 304]
            }
        },
        'tourism-01': {
            'tourism_01_loc1': {
                pms_room_conflict: [118, 316, 172, 316],
                arrivals_log_entry: [516, 520, 516, 411],
                passport_verification: [430, 318, 425, 366],
                keycard_dispenser_ready: [820, 364, 820, 419],
                call_bell_unused: [1044, 336, 986, 346]
            },
            'tourism_01_loc2': {
                vip_room_blocked: [945, 366, 932, 321],
                sea_view_availability: [192, 364, 192, 321],
                standard_rooms_free: [606, 364, 594, 312],
                lower_floor_tradeoff: [600, 552, 600, 595],
                vip_special_request: [1060, 184, 1014, 206]
            }
        },
        'tourism-02': {
            'tourism_02_loc1': {
                contract_premium_package: [642, 468, 635, 399],
                av_technician_downgrade: [95, 262, 150, 261],
                coffee_break_delay_log: [975, 386, 914, 386],
                projector_failure_log: [625, 552, 571, 551],
                feedback_satisfaction_score: [1052, 224, 1004, 224]
            },
            'tourism_02_loc2': {
                contract_vs_delivery_comparison: [500, 404, 512, 338],
                elena_personal_timeline: [108, 333, 154, 333],
                missing_breakout_room: [930, 256, 872, 256],
                wifi_network_mismatch: [512, 540, 446, 537],
                staffing_budget_cut_memo: [925, 532, 863, 534]
            }
        },
        'tourism-03': {
            'tourism_03_loc1': {
                nightstand_items_missing: [516, 352, 480, 382],
                housekeeping_service_card: [1136, 404, 1136, 297],
                vip_inspection_checklist: [86, 366, 86, 315],
                keycard_audit_trail: [738, 232, 781, 232],
                guest_statement: [478, 174, 542, 174]
            },
            'tourism_03_loc2': {
                cctv_maintenance_tag: [713, 250, 676, 251],
                footage_gap_analysis: [36, 232, 162, 276],
                handwritten_desk_note: [1000, 380, 914, 378],
                pms_safe_reset_call: [892, 44, 841, 40],
                excursion_departure_record: [338, 480, 389, 482]
            }
        },
        'tourism-04': {
            'tourism_04_loc1': {
                tour04_booking_system: [868, 421, 801, 421],
                tour04_wedding_oct: [372, 400, 346, 276],
                tour04_corporate_nov: [942, 400, 870, 276],
                tour04_loyalty_records: [330, 486, 330, 533]
            },
            'tourism_04_loc2': {
                tour04_flagged_rooms: [796, 422, 729, 422],
                tour04_winter_menu: [370, 372, 370, 321],
                tour04_pool_winterize: [905, 350, 915, 293],
                tour04_supplier_contracts: [600, 616, 516, 580]
            }
        },
        'tourism-05': {
            'tourism_05_loc1': {
                tour05_pms_error_screen: [838, 312, 771, 305],
                tour05_honeymoon_reservation: [316, 584, 316, 534],
                tour05_occupancy_board: [962, 170, 900, 170],
                tour05_vip_loyalty_flag: [880, 552, 818, 556],
                tour05_arrival_timeline: [148, 133, 239, 133]
            },
            'tourism_05_loc2': {
                tour05_partner_capacity_update: [541, 262, 541, 316],
                tour05_villa_location_map: [432, 480, 420, 414],
                tour05_mobility_note: [1122, 420, 1067, 424],
                tour05_cost_comparison: [916, 185, 861, 185],
                tour05_online_review_risk: [456, 744, 384, 652]
            }
        },
        'tourism-06': {
            'tourism_06_loc1': {
                tour06_festival_master_schedule: [834, 250, 764, 256],
                tour06_kitchen_capacity_clash: [985, 466, 934, 470],
                tour06_dietary_conflicts: [152, 468, 207, 470],
                tour06_noise_ordinance: [628, 668, 686, 670],
                tour06_insurance_liability_gap: [156, 264, 211, 265]
            },
            'tourism_06_loc2': {
                tour06_rooftop_exclusivity_demand: [828, 250, 763, 250],
                tour06_rooftop_revenue_loss: [985, 405, 924, 412],
                tour06_sponsor_logo_clause: [152, 550, 214, 550],
                tour06_terrace_double_booking: [996, 608, 840, 626],
                tour06_ballroom_capacity_limit: [176, 236, 245, 238]
            }
        },
        'tourism-x1': {
            'tourism_x1_loc1': {
                review_on_screen: [384, 124, 455, 124],
                arrival_pms_record: [388, 236, 331, 238],
                inspection_sheet_305: [432, 568, 362, 571],
                buffet_refill_log: [806, 222, 860, 224],
                folio_dinner_charge: [728, 566, 790, 567]
            },
            'tourism_x1_loc2': {
                recovery_policy_card: [186, 382, 186, 439],
                housekeeping_roster: [470, 392, 470, 448],
                refund_form_pending: [756, 388, 756, 442],
                gesture_voucher_draft: [1036, 396, 1036, 456],
                action_plan_whiteboard: [880, 146, 798, 140]
            }
        },
        'week0-ministry-01': {
            'calibration_office': {
                inspectors_clipboard: [568, 342, 580, 403],
                bureau_tron_jam: [1118, 360, 1046, 374],
                licence_wall: [386, 310, 192, 294],
                ministry_plant: [300, 576, 240, 634]
            },
            'licensing_counter': {
                licence_form: [738, 520, 682, 520],
                queue_dispenser: [1098, 455, 1032, 454],
                stavroulas_stamp: [312, 324, 312, 385],
                complaints_bell: [48, 320, 132, 344]
            }
        }
    };

    function placeOf(scenarioId, locId, hotspotId, scenes) {
        var v = visualsFor(scenarioId, locId, hotspotId, scenes);
        if (!v || !v.anchor || !(v.order > 0)) return null;
        var scene = (scenes || root.AR_SCENES)[scenarioId][locId];
        var space = scene.coordinateSpace || { width: 1200, height: 800 };
        var off = v.ringOff || { x: 0, y: 0 };
        var p = ((PAPER_PLACES[scene.scenarioId] || {})[scene.locationId] || {})[hotspotId]
            || [v.anchor.x + off.x, v.anchor.y + off.y, v.anchor.x, v.anchor.y];
        var at = function (x, y) { return { x: x / space.width * 100, y: y / space.height * 100 }; };
        var number = at(p[0], p[1]);
        return { order: v.order, x: number.x, y: number.y, to: at(p[2], p[3]) };
    }

    function configSrc(scenarioId, locId) {
        return 'js/ar-scenes/' + encodeURIComponent(String(scenarioId)) + '_'
            + encodeURIComponent(String(locId)) + '.js';
    }

    var api = { forClue: forClue, placeOf: placeOf, configSrc: configSrc, pick: pick, REPORT_LANG: REPORT_LANG, PAPER_PLACES: PAPER_PLACES };
    root.MARSVET_ClueJudgement = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
}(typeof window !== 'undefined' ? window : globalThis));
