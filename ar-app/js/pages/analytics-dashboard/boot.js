// Part of analytics/teacher-dashboard.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    // Read a JSON blob from localStorage without ever throwing.
    //
    // The plan's own anchors ('marsvet-team', 'marsvet-active-session') turned
    // out to be guarded already; the other keys were not. An unguarded parse here
    // is a white screen: the throw escapes into whatever was rendering.
    //
    // Two failure modes, and the second is the one a plain try/catch misses:
    // invalid JSON throws, but VALID JSON OF THE WRONG SHAPE does not —
    // JSON.parse('42') succeeds and the caller's .forEach/.includes throws one
    // line later. So the parsed value is checked against the fallback's shape.
    function safeParseStored(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw);
            if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : fallback;
            if (fallback && typeof fallback === 'object') {
                return (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
                    ? parsed : fallback;
            }
            return parsed == null ? fallback : parsed;
        } catch (e) {
            return fallback;
        }
    }

        if (typeof Chart === 'undefined') {
            document.write('<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js" integrity="sha384-9nhczxUqK87bcKHh20fSQcTGD4qq5GhayNYSYWqwBkINBhOfQLg/P5HG5lF1urn4" crossorigin="anonymous"><\/script>');
        }
