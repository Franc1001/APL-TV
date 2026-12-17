/* ============================================================
   boot.js: APL TV's start-up and automatic updates (the same system as
   APL Launcher).

   APL TV updates itself ON ITS OWN: updater.js downloads the newest
   version of the app's code, styles and page from GitHub and keeps it on
   the screen. At start-up, this file runs:
     - the downloaded version if it is newer than the installed one,
     - otherwise the installed version (the one in the .wgt).
   Safety: if the downloaded version fails or shows nothing within 20 s,
   it is set aside and the installed version starts again right away.

   This file, config.xml and the helper service never change through an
   automatic update: a version that needs them asks once for APL Launcher
   Setup (version.json: "loader", "reinstall").
   ============================================================ */
(function (global) {
    "use strict";
    /* (the personal test build) the opening: 3.4 s over the start, which goes on loading under it; any key or a touch
       ends it at once (that key does nothing else); Settings > Appearance > Opening Animation off: never */
    (function intro() {
        var doc = global.document, el = doc.getElementById("intro"), done = false;
        if (!el) return;
        var off = false;
        try { off = (JSON.parse(global.localStorage.getItem("apltv.prefs") || "{}") || {}).intro === false; } catch (e) {}
        function end(now) {
            if (done) return;
            done = true;
            doc.removeEventListener("keydown", skip, true); doc.removeEventListener("touchstart", skip, true); doc.removeEventListener("mousedown", skip, true);
            el.classList.add("is-done");
            setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, now ? 520 : 600);
        }
        function skip(e) { e.stopPropagation(); if (e.cancelable && e.type === "keydown") e.preventDefault(); end(true); }
        if (off) { el.parentNode.removeChild(el); return; }
        doc.addEventListener("keydown", skip, true); doc.addEventListener("touchstart", skip, true); doc.addEventListener("mousedown", skip, true);
        // (17/12) not before the app is ready under it (the boot screen never shows between the two): at most 9 s
        var t0 = Date.now();
        (function wait() {
            if (done) return;
            var ready = global.TV_BOOT_OK || (doc.body && !doc.body.classList.contains("is-booting"));
            if ((ready && Date.now() - t0 >= 3300) || Date.now() - t0 > 9000) { doc.documentElement.classList.add("intro-out"); setTimeout(function () { doc.documentElement.classList.remove("intro-out"); }, 1200); end(false); return; }
            setTimeout(wait, 120);
        })();
    })();

    var LOADER = 1;
    var REPO = "Knikt/APL-TV";
    var BRANCH = "main";
    var BUILD = global.TV_BUILD || { version: "0", scripts: [], styles: [] };
    var RAW = "https://raw.githubusercontent.com/" + REPO + "/" + BRANCH + "/app/";
    var BETA = "https://raw.githubusercontent.com/" + REPO + "/beta/app/";     // (2.0) Settings > Update Channel > Beta: the "beta" branch
    var KEY = "apltv.bundle";

    function cmp(a, b) {
        a = String(a || "0").split("."); b = String(b || "0").split(".");
        for (var i = 0; i < Math.max(a.length, b.length); i++) {
            var x = parseInt(a[i] || 0, 10), y = parseInt(b[i] || 0, 10);
            if (x !== y) return x > y ? 1 : -1;
        }
        return 0;
    }
    function readBundle() {
        try { return JSON.parse(global.localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
    }
    // (2.0.3) why it was set aside, kept with it: the app writes it in its log at the next start (updater.js)
    function markBad(b, why) {
        try { b.bad = true; b.badWhy = String(why || "").slice(0, 300); b.badAt = Date.now(); global.localStorage.setItem(KEY, JSON.stringify(b)); }
        catch (e) { try { global.localStorage.removeItem(KEY); } catch (x) {} }
    }

    // Updates only on the screen, Samsung, LG or Android (the PC preview always runs the local files)
    var onTv = !!(global.tizen || global.PalmSystem || global.PalmServiceBridge || global.webOSSystem || global.APLAndroid);
    /* (the personal test build, Franc1001's tablet-test) never Knikt's downloaded versions: they replaced this build's own
       changes on the TV and the tablet (16/12). Always the installed code; the one downloaded before is thrown away. */
    var TEST_BUILD = true;
    if (TEST_BUILD) { onTv = false; try { global.localStorage.removeItem(KEY); } catch (e) {} }
    var bundle = onTv ? readBundle() : null;
    var useBundle = !!(bundle && !bundle.bad && bundle.files && (bundle.loader || 1) <= LOADER &&
                       cmp(bundle.version, BUILD.version) > 0);

    global.TV_UPDATE = {
        LOADER: LOADER, REPO: REPO, BRANCH: BRANCH, RAW: RAW, BETA: BETA, KEY: KEY, cmp: cmp, off: TEST_BUILD,
        installed: BUILD.version,
        running: useBundle ? bundle.version : BUILD.version,
        fromBundle: useBundle,
        channel: useBundle && bundle.channel === "beta" ? "beta" : "stable"
    };

    var failed = false;
    function fallBack(why) {
        if (failed || !useBundle) return;
        failed = true;
        markBad(bundle, why);
        try { console.error("APL TV: version " + bundle.version + " set aside (" + why + "), back to the installed version"); } catch (e) {}
        global.location.reload();
    }

    if (useBundle) {
        // An error while the downloaded version starts, or nothing on screen: the installed version
        global.addEventListener("error", function (e) {
            if (global.TV_BOOT_OK) return;
            // the error itself and where (a file's name and line, never an address with a login)
            var f = String(e && e.filename || "").replace(/[?#].*$/, "").split("/").pop() || "";
            fallBack("error: " + String(e && e.message || "?").replace(/[a-z]+:\/\/\S+/gi, "<address>") + (f ? " (" + f + ":" + (e.lineno || 0) + ")" : ""));
        });
        setTimeout(function () { if (!global.TV_BOOT_OK) fallBack("nothing displayed"); }, 20000);
        // The new version's page and styles
        if (bundle.body) {
            var tail = document.getElementById("tv-boot");
            var holder = document.createElement("div");
            holder.innerHTML = bundle.body;
            while (document.body.firstChild && document.body.firstChild !== tail) document.body.removeChild(document.body.firstChild);
            while (holder.firstChild) document.body.insertBefore(holder.firstChild, tail);
        }
        var links = document.querySelectorAll("link[data-app-css]");
        (bundle.styles || []).forEach(function (path) {
            if (bundle.files[path] === undefined) return;
            for (var k = 0; k < links.length; k++) if (links[k].getAttribute("href") === path) links[k].disabled = true;
            var st = document.createElement("style");
            st.textContent = bundle.files[path];
            document.head.appendChild(st);
        });
    }

    /* Scripts in order: the update's (kept text) or the screen's files. */
    var list = useBundle ? bundle.scripts : BUILD.scripts;
    var i = 0;
    (function next() {
        if (i >= list.length) return;
        var path = list[i++], s = document.createElement("script");
        if (useBundle && bundle.files[path] !== undefined) {
            s.text = bundle.files[path] + "\n//# sourceURL=" + path;
            document.body.appendChild(s);
            next();
        } else {
            s.src = path;
            s.onload = s.onerror = next;
            document.body.appendChild(s);
        }
    })();
})(window);
