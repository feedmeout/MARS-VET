/**
 * Whether a teacher's page still reaches the platform.
 *
 * The browser's own online and offline signals come at once, but they can be
 * wrong (a VPN, a laptop that slept) or missing (a router that has lost the
 * internet). So the site itself is asked: at every signal, when the page comes
 * back to the front, and twice a minute. /version.json never comes from a cache
 * (sw.js leaves it alone). A question without an answer is asked once more
 * before the page says that the connection is gone.
 *
 * window.MARSVET_Connection.offlineSince is null, or the time of the last
 * answer, and backAt the time the connection last came back. Every change is
 * announced with the `marsvet-connection` event on document: the live lesson
 * page writes it in its header, and the "Needs attention" panel stops judging
 * teams it cannot hear from.
 */
(function () {
    'use strict';
    var ASK_EVERY_MS = 30 * 1000;
    var ANSWER_WITHIN_MS = 8 * 1000;
    var ASK_AGAIN_MS = 2 * 1000;
    var connection = window.MARSVET_Connection = { offlineSince: null, backAt: 0, check: check };
    var lastAnswer = Date.now();
    var newest = 0;

    /** The site answers. A page of the school's network in its place (a sign-in page) does not count. */
    function ask() {
        var stop = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = setTimeout(function () { if (stop) stop.abort(); }, ANSWER_WITHIN_MS);
        return fetch('/version.json?connectivity-probe=' + Date.now(), { cache: 'no-store', signal: stop ? stop.signal : undefined })
            .then(function (answer) { return answer.ok ? answer.json() : null; })
            .then(function () { return true; }, function () { return false; })
            .then(function (reached) { clearTimeout(timer); return reached; });
    }

    /** Asks now. Of several questions under way, the newest one counts. */
    function check() {
        var mine = ++newest;
        return ask().then(function (reached) {
            if (reached || mine !== newest) return reached;
            return new Promise(function (resolve) { setTimeout(resolve, ASK_AGAIN_MS); }).then(ask);
        }).then(function (reached) {
            if (mine !== newest) return;
            if (reached) lastAnswer = Date.now();
            var since = reached ? null : (connection.offlineSince || lastAnswer);
            if (since === connection.offlineSince) return;
            connection.offlineSince = since;
            if (!since) connection.backAt = Date.now();
            document.dispatchEvent(new CustomEvent('marsvet-connection'));
        });
    }

    ['online', 'offline', 'focus'].forEach(function (signal) { window.addEventListener(signal, check); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
    setInterval(check, ASK_EVERY_MS);
    if (navigator.onLine === false) check();
})();
