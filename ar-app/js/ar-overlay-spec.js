/* AR motion-storyboard spec — the ONLY copy of the spec in the repository.
 *
 * The header here used to read "AUTO-MIRRORED from
 * design/ar-slice/build-spec.json — do not hand-edit; regenerate with
 * scripts." That instruction cannot be followed: design/ar-slice/build-spec.json
 * has never existed in the repository's history, and no script here
 * regenerates ar-overlay-spec.js. It presumably named a design working file kept
 * outside version control.
 *
 * The effect was to forbid editing the only copy that exists while pointing
 * at a regeneration path that does not, so anyone needing to change an AR
 * overlay had to either give up or act against the instruction. Edit the
 * spec file directly; there is nothing to regenerate it from.
 *
 * Consumed by js/ar-overlay.js, which reads scene.coordinateSpace,
 * motionParams.directionA and meta.chosenDirection, and no-ops with a console
 * warning if window.AR_SLICE_SPEC is absent. A unit test pins that
 * contract, since a hand-edit is now the expected way to change the spec.
 *
 * The camera AR mode (js/camera-mode.js, behind its switch) also reads the
 * `scan` and `lock` beats: each names the tracking event that drives it
 * (`drivenBy`), the engine starts the intro at the lock beat's `start` when
 * the card is found, and the camera mode shows the scan caption while the
 * card is not in view and the lock caption when it is found.
 */
window.AR_SLICE_SPEC = {
  "$schema": "https://mars-vet.local/schema/ar-motion-storyboard.v1.json",
  "meta": {
    "product": "MARS-VET",
    "specialisation": "HVAC & Refrigeration",
    "week": 1,
    "scenarioTitle": "Walk-in Cooler Interior",
    "deliverable": "AR motion storyboard — approved creative direction",
    "chosenDirection": "A",
    "runtimeSeconds": 45,
    "buildTarget": "Lightweight web AR (MindAR image tracking + A-Frame), 2D/2.5D overlays, ~30fps on a 3-year-old phone",
    "languages": ["en", "el"],
    "orientation": "Phone held portrait; the landscape 3:2 printed scene is anchored in the center band; callouts may extend into the top/bottom letterbox margins.",
    "version": "1.0",
    "generated": "2026-05-30"
  },

  "scene": {
    "name": "Walk-in Cooler Interior",
    "sourceImage": "hvac-refrigeration-01_walk_in_cooler.svg",
    "role": "Static MindAR image-tracking target. Drawn neutral/baseline — the faults are the animated AR overlay, NOT baked into the print.",
    "coordinateSpace": { "width": 1200, "height": 800, "units": "px", "origin": "top-left" },
    "aspectRatio": "3:2",
    "note": "All anchor x/y below are in this 1200x800 space. Normalized fractions (fx,fy) are anchor / sceneSize — multiply by the tracked image's rendered width/height in A-Frame to place each entity."
  },

  "faults": [
    {
      "id": "temp",
      "revealOrder": 1,
      "title": { "en": "High temperature", "el": "Υψηλή θερμοκρασία" },
      "label": {
        "en": "Temperature reads 6 °C — too warm.",
        "en_sub": "Safe target is 2–4 °C.",
        "el": "Η θερμοκρασία δείχνει 6 °C — πολύ ζεστή.",
        "el_sub": "Ασφαλής στόχος 2–4 °C."
      },
      "vocab": [{ "en": "thermostat", "el": "θερμοστάτης" }],
      "anchor": { "x": 720, "y": 196, "fx": 0.600, "fy": 0.245 },
      "beatSeconds": { "start": 7.5, "end": 15.5 },
      "status": "danger"
    },
    {
      "id": "ice",
      "revealOrder": 2,
      "title": { "en": "Ice on coils", "el": "Πάγος στα στοιχεία" },
      "label": {
        "en": "Ice has built up on the evaporator coils.",
        "en_sub": "Frost blocks heat exchange.",
        "el": "Πάγος έχει σχηματιστεί στα στοιχεία του εξατμιστή.",
        "el_sub": "Ο πάγος εμποδίζει την ψύξη."
      },
      "vocab": [{ "en": "evaporator coils", "el": "στοιχεία εξατμιστή" }],
      "anchor": { "x": 315, "y": 238, "fx": 0.263, "fy": 0.298 },
      "beatSeconds": { "start": 15.5, "end": 23.5 },
      "status": "info"
    },
    {
      "id": "fan",
      "revealOrder": 3,
      "title": { "en": "Slow fan", "el": "Αργός ανεμιστήρας" },
      "label": {
        "en": "The fan is running slower than normal.",
        "en_sub": "Weak airflow over the coils.",
        "el": "Ο ανεμιστήρας λειτουργεί πιο αργά από το κανονικό.",
        "el_sub": "Αδύναμη ροή αέρα στα στοιχεία."
      },
      "vocab": [
        { "en": "condenser", "el": "συμπυκνωτής" },
        { "en": "refrigerant", "el": "ψυκτικό υγρό" }
      ],
      "anchor": { "x": 440, "y": 216, "fx": 0.367, "fy": 0.270 },
      "beatSeconds": { "start": 23.5, "end": 31.5 },
      "status": "info"
    },
    {
      "id": "gasket",
      "revealOrder": 4,
      "isRootCause": true,
      "title": { "en": "Worn door gasket (root cause)", "el": "Φθαρμένο λάστιχο πόρτας (βασική αιτία)" },
      "label": {
        "en": "Root cause: the door gasket is worn along the bottom.",
        "en_sub": "Warm, humid air leaks in — and feeds the other three faults.",
        "el": "Βασική αιτία: το λάστιχο της πόρτας είναι φθαρμένο στο κάτω μέρος.",
        "el_sub": "Ζεστός, υγρός αέρας μπαίνει μέσα — και τροφοδοτεί τα άλλα τρία."
      },
      "vocab": [
        { "en": "gasket", "el": "λάστιχο πόρτας" },
        { "en": "defrost", "el": "απόψυξη" }
      ],
      "anchor": { "x": 245, "y": 674, "fx": 0.204, "fy": 0.843 },
      "beatSeconds": { "start": 31.5, "end": 40.5 },
      "status": "beacon",
      "note": "Reveal LAST. It is the root cause that explains the others (warm air in → ice on coils → high temp). On reveal, faint connectors trace gasket → coils → temp."
    }
  ],

  "overlays": [
    {
      "id": "temp_gauge",
      "faultId": "temp",
      "anchor": { "x": 720, "y": 196, "fx": 0.600, "fy": 0.245 },
      "approxSize": { "w": 200, "h": 80, "units": "scene-px" },
      "motion": "7-seg numeric readout climbs 4.0 → 6.0 °C over ~1.8s (easeOutCubic), then holds and pulses a red glow. A green 'TARGET 2–4 °C' chip is pinned to its right.",
      "directionDependent": ["flashHz", "glow"]
    },
    {
      "id": "ice_growth",
      "faultId": "ice",
      "anchor": { "x": 360, "y": 232, "fx": 0.300, "fy": 0.290 },
      "spanScenePx": { "x0": 280, "x1": 472, "y": 238 },
      "approxSize": { "w": 230, "h": 70, "units": "scene-px" },
      "motion": "~9 crystalline frost glyphs scale-in staggered (0.12s apart, easeOutCubic) along the coil underside, plus a soft blurred frost haze that fades up.",
      "directionDependent": ["ice"]
    },
    {
      "id": "sluggish_fan",
      "faultId": "fan",
      "anchor": { "x": 440, "y": 216, "fx": 0.367, "fy": 0.270 },
      "approxSize": { "w": 120, "h": 120, "units": "scene-px" },
      "motion": "A single blade-sweep arc (NOT a full disc) rotates slowly to read as sluggish; an RPM readout counts up to ~420 RPM and is tagged LOW.",
      "directionDependent": ["fanArc", "rotationSpeed"]
    },
    {
      "id": "gasket_shimmer",
      "faultId": "gasket",
      "anchor": { "x": 245, "y": 674, "fx": 0.204, "fy": 0.843 },
      "approxSize": { "w": 130, "h": 60, "units": "scene-px" },
      "motion": "A heat-shimmer column of 3 wavy warm-air glyphs rises and fades in a loop at the worn seam, signalling warm air leaking in.",
      "directionDependent": ["shimmer"]
    },
    {
      "id": "root_cause_connectors",
      "faultId": "gasket",
      "from": { "x": 245, "y": 674 },
      "to": [{ "x": 360, "y": 236, "label": "coils" }, { "x": 720, "y": 196, "label": "temp" }],
      "motion": "Dashed amber arrows fade in ~1.6s after the gasket reveal, tracing gasket → coils → temperature to teach the causal chain.",
      "directionDependent": []
    },
    {
      "id": "hotspots",
      "appliesToFaults": ["temp", "ice", "fan", "gasket"],
      "behaviour": "Numbered pulsing ring markers (1→2→3→4) pop in (easeOutBack) as each fault is revealed, then remain TAPPABLE. Tapping pins that fault's callout open and pauses playback; tapping again or elsewhere resumes.",
      "size": { "diameter": 52, "units": "css-px" },
      "directionDependent": ["pulse", "ring"]
    }
  ],

  "beats": [
    { "id": "scan", "start": 0, "end": 2.5, "drivenBy": "targetLost", "appears": "Pulsing scan reticle over the printed page; camera feed only, no overlay.", "caption": { "en": "Point at the station card", "el": "Στρέψε την κάμερα στην κάρτα του σταθμού" }, "motionNote": "Half-second scan hint + dashed searching frame." },
    { "id": "lock", "start": 2.5, "end": 5.0, "drivenBy": "targetFound", "appears": "Corner brackets snap to the page, a scan-line sweeps, ANCHOR LOCKED badge.", "caption": { "en": "Target acquired", "el": "Στόχος εντοπίστηκε" }, "motionNote": "Printed scene dims & desaturates → becomes the static target layer." },
    { "id": "wake", "start": 5.0, "end": 7.5, "appears": "Overlay layer washes up (amber glow); guide bubble, layer legend, HUD and control bar slide in.", "caption": { "en": "Inspect the cooler. Something keeps it too warm.", "el": "Έλεγξε τον θάλαμο. Κάτι το κρατά πολύ ζεστό." }, "motionNote": "No fault revealed." },
    { "id": "fault_temp", "start": 7.5, "end": 15.5, "faultId": "temp", "appears": "Temp gauge + hotspot ① + bilingual callout.", "caption": { "en": "Temperature reads 6 °C — too warm.", "el": "Η θερμοκρασία δείχνει 6 °C — πολύ ζεστή." }, "motionNote": "Gauge climbs 4→6 °C then flashes red; spotlight focuses the display." },
    { "id": "fault_ice", "start": 15.5, "end": 23.5, "faultId": "ice", "appears": "Ice growth + hotspot ② + bilingual callout.", "caption": { "en": "Ice has built up on the evaporator coils.", "el": "Πάγος έχει σχηματιστεί στα στοιχεία του εξατμιστή." }, "motionNote": "Frost crystals scale in along the coils; previous callout collapses to its hotspot." },
    { "id": "fault_fan", "start": 23.5, "end": 31.5, "faultId": "fan", "appears": "Sluggish fan sweep + RPM readout + hotspot ③ + bilingual callout (bottom).", "caption": { "en": "The fan is running slower than normal.", "el": "Ο ανεμιστήρας λειτουργεί πιο αργά από το κανονικό." }, "motionNote": "Blade arc rotates slowly; RPM counts to ~420 LOW." },
    { "id": "fault_gasket", "start": 31.5, "end": 40.5, "faultId": "gasket", "appears": "Heat shimmer + warm-air arrows + root-cause connectors + hotspot ④ + ROOT CAUSE callout.", "caption": { "en": "Root cause: the door gasket is worn along the bottom.", "el": "Βασική αιτία: το λάστιχο της πόρτας είναι φθαρμένο στο κάτω μέρος." }, "motionNote": "Lands the aha: connectors trace gasket → coils → temp." },
    { "id": "report", "start": 40.5, "end": 45.0, "appears": "All four numbered hotspots remain tappable; 'Begin inspection report' CTA pulses.", "caption": { "en": "Now write your inspection report.", "el": "Τώρα γράψε την αναφορά ελέγχου." }, "motionNote": "CTA is the literal next app step." }
  ],

  "guide": [
    { "beatId": "wake", "en": "Inspect the cooler. Something keeps it too warm.", "el": "Έλεγξε τον θάλαμο. Κάτι το κρατά πολύ ζεστό." },
    { "beatId": "fault_temp", "en": "Check the temperature first.", "el": "Έλεγξε πρώτα τη θερμοκρασία." },
    { "beatId": "fault_ice", "en": "Look at the coils — what is forming?", "el": "Κοίτα τα στοιχεία — τι σχηματίζεται;" },
    { "beatId": "fault_fan", "en": "Watch the fan. Is it fast enough?", "el": "Πρόσεξε τον ανεμιστήρα. Είναι αρκετά γρήγορος;" },
    { "beatId": "fault_gasket", "en": "Here is why. Find the worn part.", "el": "Να γιατί. Βρες το φθαρμένο μέρος." },
    { "beatId": "report", "en": "Good work. Now write your inspection report.", "el": "Μπράβο. Τώρα γράψε την αναφορά ελέγχου." }
  ],
  "guideNote": "The 🧑‍🏫 Story Guide bubble is a REMOVABLE layer — ship the slice without it if it crowds a small screen.",

  "motionParams": {
    "shared": {
      "easing": "cubic-bezier(0.2, 0.7, 0.2, 1)",
      "durationsMs": { "fast": 120, "base": 220, "slow": 420 },
      "hotspotEntry": "easeOutBack, ~450ms",
      "calloutEntry": "easeOutCubic, ~450ms, 350ms after the hotspot",
      "totalRuntimeSeconds": 45,
      "prefersReducedMotion": "All continuous motion stops; render a single settled frame with all four faults revealed."
    },
    "directionA": {
      "name": "Calm / clinical (DEFAULT)",
      "blurb": "Subtle gauges, thin leader lines, muted glow, slow pulses. Reads as a quiet diagnostic instrument.",
      "glowOpacity": 0.35,
      "hotspotPulsePeriodSeconds": 2.4,
      "hotspotRingWidthPx": 2,
      "shimmerIntensity": 0.5,
      "iceIntensity": 0.7,
      "fanArcDegrees": 150,
      "tempFlashHz": 1.0,
      "spotlightDepth": 0.46,
      "cameraPushIn": 0.0
    },
    "directionB": {
      "name": "Higher-energy",
      "blurb": "Bolder pulses, thicker rings, pronounced shimmer & faster ice growth. More alive, still professional.",
      "glowOpacity": 0.7,
      "hotspotPulsePeriodSeconds": 1.4,
      "hotspotRingWidthPx": 3,
      "shimmerIntensity": 1.0,
      "iceIntensity": 1.0,
      "fanArcDegrees": 230,
      "tempFlashHz": 1.8,
      "spotlightDepth": 0.62,
      "cameraPushIn": 0.05
    }
  },

  "accessibility": {
    "reducedMotionFallback": "On prefers-reduced-motion, the experience shows ONE settled frame: all four faults revealed (gauge at 6 °C, ice present, fan arc static, shimmer static), no pulsing / flashing / spinning / shimmer animation. Hotspots remain tappable.",
    "minTapTargetPx": 44,
    "actualTapTargetsPx": { "hotspots": 52, "controlBar": 56 },
    "contrast": "HUD overlays use translucent ink (rgba(11,16,24,0.86)) + 12px backdrop blur with chalk (#F7F9FB) text. EN primary ≥19px, EL secondary ≥15px. Status colors meet AA on the ink HUD.",
    "brightRoomReadability": "High-contrast HUD chrome and hard-edged amber hotspots stay legible on a small screen in a bright classroom.",
    "bilingual": "EN + EL paired in this storyboard (EN primary, EL beneath). Callout boxes are sized to hold EITHER a single language alone OR both stacked, so switching to the live app's toggle-driven EN/EL mode will not break the layout."
  },

  "designTokens": {
    "source": "colors_and_type.css (MARS-VET design system)",
    "ink800": "#121A24",
    "ink900": "#0B1018",
    "beacon500": "#0D5DC1",
    "field500": "#11657D",
    "story500": "#A8265C",
    "chalk100": "#F7F9FB",
    "statusDanger": "#B3261E",
    "statusInfo": "#11657D",
    "fontDisplay": "Commissioner",
    "fontUI": "Commissioner",
    "fontMono": "JetBrains Mono",
    "hudBg": "rgba(11, 16, 24, 0.66)",
    "hudBgStrong": "rgba(11, 16, 24, 0.86)"
  }
};
