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
 * A school's network can also let the site through and hold back the live
 * updates. The live lesson page listens to its lesson, and tells feed() whether
 * what it has comes from the server or only from this device's memory. Twenty
 * seconds of memory alone count as a connection that is gone.
 *
 * window.MARSVET_Connection.offlineSince is null, or the time of the last
 * answer, and backAt the time the connection last came back. Every change is
 * announced with the `marsvet-connection` event on document: the live lesson
 * page writes it in its header, and the "Needs attention" panel stops judging
 * teams it cannot hear from.
 *
 * And the database can refuse a page that reaches it: by its rules, or because
 * the free plan's reads of the day are used up. It ends a refused listener for
 * good, and the page kept its old picture, "Connected", until it was loaded
 * again. listen() asks anew by itself. refusedSince is null, or since when the
 * page has gone without news for that, refused(names) the same for the news
 * named, and limitReached whether the day's limit is the reason. The same event
 * announces a change.
 */
(function () {
    'use strict';
    var ASK_EVERY_MS = 30 * 1000;
    var ANSWER_WITHIN_MS = 8 * 1000;
    var ASK_AGAIN_MS = 2 * 1000;
    var FEED_SILENT_MS = 20 * 1000;
    // Each try counts as a read, also a refused one: the pause doubles from the
    // first to the second.
    var ASK_ANEW_MS = 60 * 1000;
    var ASK_ANEW_MAX_MS = 15 * 60 * 1000;
    var connection = window.MARSVET_Connection = { offlineSince: null, backAt: 0, check: check, feed: feed,
        refusedSince: null, limitReached: false, refused: refused, listen: listen };
    var refusals = [];   // { news, since, limit }: the listeners that wait for their next try
    var lastAnswer = Date.now();
    var newest = 0;
    var siteLost = null, feedLost = null, feedTimer = null;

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
            siteLost = reached ? null : (siteLost || lastAnswer);
            settle();
        });
    }

    /** The lesson's own record: live from the server, or (false) from this device's memory. */
    function feed(live) {
        if (live) {
            clearTimeout(feedTimer);
            feedTimer = feedLost = null;
            settle();
        } else if (!feedTimer && !feedLost) {
            var since = Date.now();
            feedTimer = setTimeout(function () { feedTimer = null; feedLost = since; settle(); }, FEED_SILENT_MS);
        }
    }

    /** Gone from the first of the two on; back when both are. */
    function settle() {
        var since = siteLost && feedLost ? Math.min(siteLost, feedLost) : (siteLost || feedLost);
        if (since === connection.offlineSince) return;
        var told = connection.offlineSince;
        connection.offlineSince = since;
        if (!since) connection.backAt = Date.now();
        else if (told) return;   // still gone: nothing new to say
        document.dispatchEvent(new CustomEvent('marsvet-connection'));
    }

    /** Since when the page has gone without any of this news (all of it: no names), or null. */
    function refused(names) {
        return refusals.reduce(function (since, one) {
            return (names && names.indexOf(one.news) === -1) || (since && since < one.since) ? since : one.since;
        }, null);
    }

    function settleRefusals() {
        var since = refused();
        var limit = refusals.some(function (one) { return one.limit; });
        if (since === connection.refusedSince && limit === connection.limitReached) return;
        connection.refusedSince = since;
        connection.limitReached = limit;
        document.dispatchEvent(new CustomEvent('marsvet-connection'));
    }

    // Signed out, a refusal is right, and the page is on its way to the sign-in.
    function signedOut() {
        try { return !window.firebase.auth().currentUser; } catch (_) { return false; }
    }

    /**
     * query.onSnapshot(next), asked again after a refusal. how.news names what
     * it brings (without a name a refusal is not told to the teacher),
     * how.options are onSnapshot's, how.refused gets each error. next's second
     * argument says that this is the first answer after a refusal: what went
     * away meanwhile is not reported. Returns what ends it.
     */
    function listen(query, next, how) {
        var stop = null, timer = null, over = false, pause = ASK_ANEW_MS, mine = null, again = false;
        function heard(snap) {
            if (over) return;
            // The device's own copy comes first, also to a listener that is
            // about to be refused.
            var back = again && !(snap.metadata && snap.metadata.fromCache);
            if (back) {
                again = false;
                pause = ASK_ANEW_MS;
                if (mine) {
                    refusals.splice(refusals.indexOf(mine), 1);
                    mine = null;
                    connection.backAt = Date.now();
                    settleRefusals();
                }
            }
            next(snap, back);
        }
        function failed(error) {
            if (over) return;
            if (how.refused) how.refused(error);
            again = true;
            if (how.news && !signedOut()) {
                if (!mine) refusals.push(mine = { news: how.news, since: Date.now() });
                mine.limit = !!error && error.code === 'resource-exhausted';
                settleRefusals();
            }
            timer = setTimeout(ask, pause);
            pause = Math.min(pause * 2, ASK_ANEW_MAX_MS);
        }
        function ask() {
            if (over) return;
            // Nobody reads a tab behind another one: it asks as it comes to the front.
            if (again && document.hidden) return document.addEventListener('visibilitychange', ask, { once: true });
            // With the metadata, or an answer that changes nothing would not be told.
            var options = again ? { includeMetadataChanges: true } : how.options;
            stop = options ? query.onSnapshot(options, heard, failed) : query.onSnapshot(heard, failed);
        }
        ask();
        return function () {
            over = true;
            clearTimeout(timer);
            if (stop) stop();
            if (!mine) return;
            refusals.splice(refusals.indexOf(mine), 1);
            settleRefusals();
        };
    }

    ['online', 'offline', 'focus'].forEach(function (signal) { window.addEventListener(signal, check); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
    setInterval(check, ASK_EVERY_MS);
    if (navigator.onLine === false) check();
})();
