/* ============================================================
   look.js: (2.0) Settings > Display > Appearance.

   The colours of APL TV: a theme for the background, an accent colour
   (ticks, progress bars, the cursor of the keyboard) and, if you like,
   the selection in that colour instead of white. How strong the glass
   of the panels is. Posters or landscape pictures for movies and series
   in the rows. The top bar in words, in icons, or both. A slow animated
   background behind the pages.

   Each profile can have its own theme and colours (core.js PER_PREF).
   The animated background is the screen's own choice (account.js
   DEVICE_PREFS): it never runs under a video, nor with Reduce Motion or
   Light Mode, and it moves only with the graphics chip (transform), so a
   slow TV pays nothing for it while it is hidden.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;

    // the background: three shades, light at the top left to dark at the bottom (Night is tv2.css's own .bg)
    var THEMES = [
        ["night", T("Night"), ["#2a3550", "#161c2b", "#0d1018"]],
        ["graphite", T("Graphite"), ["#3a3b40", "#1d1e22", "#0e0e10"]],
        ["ocean", T("Ocean"), ["#114a66", "#0a2536", "#06121a"]],
        ["violet", T("Violet"), ["#3f2d66", "#1f1734", "#0f0b19"]],
        ["forest", T("Forest"), ["#1f4a3a", "#10261e", "#08120e"]],
        ["wine", T("Wine"), ["#52202f", "#28101a", "#13080c"]],
        ["amber", T("Amber"), ["#4d3a1f", "#261c10", "#120d08"]],
        // (test build 18/12) more: colours only, nothing more to draw
        ["midnight", T("Midnight Blue"), ["#1e2f6b", "#101a3d", "#080d1f"]],
        ["teal", T("Teal"), ["#0f5552", "#082c2b", "#041615"]],
        ["rose", T("Rose"), ["#5c2a48", "#2e1524", "#170a12"]],
        ["sunset", T("Sunset"), ["#5e3016", "#2f180b", "#170c06"]],
        ["steel", T("Steel"), ["#33404d", "#1a2028", "#0d1014"]],
        ["black", T("Pure Black"), ["#121212", "#070707", "#000000"]]
    ];
    // Apple's colours (dark mode); fg: the text on a selection in that colour
    var ACCENTS = [
        ["blue", T("Blue"), "#0a84ff", "#fff"],
        ["indigo", T("Indigo"), "#5e5ce6", "#fff"],
        ["purple", T("Purple"), "#bf5af2", "#fff"],
        ["pink", T("Pink"), "#ff375f", "#fff"],
        ["red", T("Red"), "#ff453a", "#fff"],
        ["orange", T("Orange"), "#ff9f0a", "#1c1c1e"],
        ["yellow", T("Yellow"), "#ffd60a", "#1c1c1e"],
        ["green", T("Green"), "#30d158", "#1c1c1e"],
        ["mint", T("Mint"), "#63e6e2", "#1c1c1e"],
        ["graphite", T("Graphite"), "#98989d", "#1c1c1e"],
        ["mango", T("Mango"), "#ff8a1f", "#1c1c1e"],
        ["teal", T("Teal"), "#2ec4b6", "#1c1c1e"],
        ["gold", T("Gold"), "#e8b33d", "#1c1c1e"],
        ["cyan", T("Cyan"), "#22d3ee", "#1c1c1e"]
    ];
    var GLASS = [["clear", T("See-Through")], ["normal", T("Standard")], ["frosted", T("Frosted")], ["solid", T("Solid")], ["dark", T("Dark Glass")], ["light", T("Light Glass")], ["tinted", T("Tinted Edge")]];
    // the letters (css/tv.css html.font-*): Inter, APL TV's own, or one of five open-licence fonts in app/fonts
    // (Home) the featured titles: cards side by side, or the title over the whole screen
    var BANNER = [["cards", "Cards"], ["full", "Full Screen"]];
    var SPEED = [["5", "Every 5 Seconds"], ["8", "Every 8 Seconds"], ["10", "Every 10 Seconds"], ["15", "Every 15 Seconds"], ["off", "Off"]];
    var DESC = [["2", "2 Lines"], ["3", "3 Lines"], ["off", "Hidden"]];
    var FONTS = [["inter", "Inter"], ["roboto", "Roboto"], ["poppins", "Poppins"], ["montserrat", "Montserrat"], ["dmsans", "DM Sans"], ["firasans", "Fira Sans"], ["opensans", "Open Sans"], ["sourcesans", "Source Sans"]];
    var CARDS = [["poster", T("Posters")], ["landscape", T("Landscape")]];
    var BAR = [["words", T("Words")], ["icons", T("Icons")], ["both", T("Icons and Words")]];
    var ANIM = [["off", T("Off")], ["aurora", T("Aurora")], ["stars", T("Stars")], ["bokeh", T("Bokeh")], ["waves", T("Waves")], ["snow", T("Snow")], ["nebula", T("Nebula")]];

    /* (test build 22/12) Glass 1 and Glass 2: eight settings on top of the Glass style (css/tv2.css "glass effects").
       The first choice of each is APL TV as before: no class on the page */
    var GFX = [
        ["glassStrength", "gs", [["3", T("3 · As the Style")], ["1", T("1 · Clear")], ["2", "2"], ["4", "4"], ["5", T("5 · Solid")]]],
        ["glassTint", "gt", [["neutral", T("Neutral")], ["theme", T("The Theme's Colour")], ["accent", T("The Accent Color")], ["cool", T("Cool Blue")], ["warm", T("Warm Gold")]]],
        ["glassEdge", "ge", [["thin", T("Thin")], ["off", T("Off")], ["bright", T("Bright Rim")], ["accent", T("Accent Rim")], ["grad", T("Gradient Rim")]]],
        ["glassCorners", "gc", [["round", T("Round")], ["square", T("Square")], ["soft", T("Soft")], ["xround", T("Extra Round")], ["pill", T("Pill Rows")]]],
        ["glassLight", "gl", [["top", T("Top Light")], ["off", T("Off")], ["diag", T("Diagonal Streak")], ["corner", T("Corner Glow")], ["move", T("Moving Shine")]]],
        ["glassTexture", "gx", [["smooth", T("Smooth")], ["grain", T("Fine Grain")], ["liquid", T("Liquid")], ["ice", T("Ice")], ["smoked", T("Smoked")]]],
        ["glassDepth", "gd", [["flat", T("Flat")], ["shadow", T("Soft Shadow")], ["float", T("Floating")], ["glow", T("Glow")], ["inner", T("Inner Light")]]],
        ["glassFocus", "gf", [["white", T("White")], ["glass", T("Glass Pill")], ["accent", T("Accent")], ["edge", T("Glowing Edge")], ["line", T("Underline")]]]
    ];
    function gfx(key) { for (var i = 0; i < GFX.length; i++) if (GFX[i][0] === key) return GFX[i]; return null; }
    function gval(key) { var g = gfx(key); return find(g[2], TV.pref(key))[0]; }
    function rgba(hex, a) {
        var h = String(hex || "#000").replace("#", "");
        if (h.length === 3) h = h.replace(/./g, "$&$&");
        var n = parseInt(h, 16) || 0;
        return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
    }
    function applyGfx(h, th, ac) {
        GFX.forEach(function (g) {
            var v = gval(g[0]);
            g[2].forEach(function (o, i) { h.classList.toggle(g[1] + "-" + o[0], o[0] === v && i > 0); });
        });
        var tint = gval("glassTint");
        h.style.setProperty("--g-tint", tint === "theme" ? rgba(th[2][0], 0.55) : tint === "accent" ? rgba(ac[2], 0.3)
            : tint === "cool" ? "rgba(30,80,170,0.34)" : tint === "warm" ? "rgba(160,106,28,0.32)" : "rgba(0,0,0,0)");
        // the layer over the glass (tint, sheen, grain, Strength 4, Ice, Smoked, Liquid, Inner Light): only when one is on
        h.classList.toggle("g-ov", tint !== "neutral" || gval("glassStrength") === "4" || gval("glassLight") !== "top" && gval("glassLight") !== "off" ||
            gval("glassTexture") !== "smooth" || gval("glassDepth") === "inner");
        // the panel's own shadow, made again from the Edge and the Depth
        h.classList.toggle("g-sh", gval("glassEdge") !== "thin" || (gval("glassDepth") !== "flat" && gval("glassDepth") !== "inner"));
        // a focused row not in white: the small words in it follow its colour (as html.focus-accent)
        h.classList.toggle("g-fo", gval("glassFocus") !== "white");
    }
    function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i][0] === id) return list[i]; return list[0]; }
    function theme() { return find(THEMES, TV.pref("theme")); }
    function accent() { return find(ACCENTS, TV.pref("accent")); }
    function glass() { return find(GLASS, TV.pref("glass") || "normal")[0]; }
    function anim() { return find(ANIM, TV.pref("animBg"))[0]; }
    // the animated background stays off where it would cost: Reduce Motion, Light Mode (js/core.js TV.SMALL)
    // (test build 18/12) Light Mode too: its lighter one (css/tv2.css html.lite .bg__anim: 2 layers, slower); off with Reduce Motion
    function animOn() { return anim() !== "off" && !TV.pref("reduceMotion"); }

    var layer = null;
    function animLayer() {
        var bg = document.querySelector(".bg");
        if (!bg) return;
        var want = animOn() ? anim() : "";
        if (!want) { if (layer) { layer.parentNode && layer.parentNode.removeChild(layer); layer = null; } return; }
        if (!layer) {
            layer = el("div", "bg__anim");
            layer.innerHTML = "<i></i><i></i><i></i><i></i>";
            bg.appendChild(layer);       // last, under the pictures all the same (z-index -1): tv2.css hides it when one shows
        }
        layer.className = "bg__anim bg__anim--" + want;
    }

    function apply() {
        var h = document.documentElement, th = theme(), ac = accent(), g = glass();
        THEMES.forEach(function (t) { h.classList.toggle("theme-" + t[0], t[0] === th[0] && t[0] !== "night"); });
        if (th[0] !== "night") {
            h.style.setProperty("--theme-a", th[2][0]); h.style.setProperty("--theme-b", th[2][1]); h.style.setProperty("--theme-c", th[2][2]);
        }
        h.style.setProperty("--blue", ac[2]);
        h.style.setProperty("--accent-fg", ac[3]);
        h.classList.toggle("has-accent", ac[0] !== "blue");            // the progress bars in the colour (white with the default blue)
        h.classList.toggle("focus-accent", !!TV.pref("focusAccent"));
        applyGfx(h, th, ac);
        GLASS.forEach(function (x) { h.classList.toggle("glass-" + x[0], x[0] === g && g !== "normal"); });
        var fo = find(FONTS, TV.pref("font"))[0];
        FONTS.forEach(function (x) { h.classList.toggle("font-" + x[0], x[0] === fo && fo !== "inter"); });
        var bar = find(BAR, TV.pref("topBar"))[0];
        h.classList.toggle("bar-icons", bar === "icons");
        // (Sports) the match cards' size: Large 4 across, Medium 5, Small 6 (js/sports.js CARD_SIZE)
        var hcs = TV.pref("homeCards") || "medium";
        h.classList.toggle("hc-small", hcs === "small"); h.classList.toggle("hc-large", hcs === "large");
        var mc = TV.pref("matchCards") || "large";
        h.classList.toggle("mc-medium", mc === "medium"); h.classList.toggle("mc-small", mc === "small");
        h.classList.toggle("bar-both", bar === "both");
        h.classList.toggle("has-anim", animOn());          // (test build) css/tv2.css: Live TV's frame away while nothing plays
        animLayer();
    }

    var KEYS = { theme: 1, accent: 1, focusAccent: 1, glass: 1, font: 1, topBar: 1, animBg: 1, reduceMotion: 1,
                 glassStrength: 1, glassTint: 1, glassEdge: 1, glassCorners: 1, glassLight: 1, glassTexture: 1, glassDepth: 1, glassFocus: 1 };
    TV.onPref(function (k) {
        // the cards: Home made again the next time it shows, Movies and Series too
        if (k === "homeCards") { apply(); var hv = TV.views && TV.views.home; if (hv && hv.invalidate) hv.invalidate(); if (hv && hv.later) hv.later(); return; }
        if (k === "matchCards") { apply(); if (TV.views && TV.views.sports && TV.views.sports.redraw) TV.views.sports.redraw(); return; }
        if (k === "cardShape" || k === "homeBanner" || k === "bannerSpeed" || k === "bannerDesc" || k === "bannerSides" || k === "bannerGlow") { ["home", "movies", "series"].forEach(function (v) { var x = TV.views && TV.views[v]; if (x && x.later) x.later(); else if (x && x.invalidate) x.invalidate(); }); return; }
        if (!KEYS[k]) return;
        apply();
        if (k === "topBar" && TV.shell && TV.shell.retab) TV.shell.retab();
    });
    // .bg is in the page from the start (index.html); the profile is known before the first drawing (js/app.js)
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();

    /* ---------- Settings > Display > Appearance (js/settings.js pushes it) ---------- */
    function preview() {
        var th = theme(), land = TV.pref("cardShape") === "landscape", bar = find(BAR, TV.pref("topBar"))[0];
        var bgc = "radial-gradient(120% 100% at 20% 0%, " + th[2][0] + " 0%, " + th[2][1] + " 48%, " + th[2][2] + " 100%)";
        var tabs = bar === "words" ? "<span class='lookprev__w'></span><span class='lookprev__w'></span><span class='lookprev__w'></span>"
                 : ["tv", "film", "calendar"].map(function (n) { return TV.icon(n, 22) + (bar === "both" ? "<span class='lookprev__w lookprev__w--s'></span>" : ""); }).join("");
        var cards = "";
        for (var i = 0; i < (land ? 2 : 3); i++) cards += "<i class='lookprev__card" + (land ? " is-land" : "") + (i === 0 ? " is-focused" : "") + "'></i>";
        return "<div class='lookprev' style='background:" + bgc + "'>" +
            (animOn() ? "<div class='bg__anim bg__anim--" + anim() + "'><i></i><i></i><i></i></div>" : "") +
            "<div class='lookprev__bar glass'>" + tabs + "</div>" +
            "<div class='lookprev__row'>" + esc(T("Selected")) + "</div>" +
            "<div class='lookprev__cards'>" + cards + "</div>" +
            "<div class='lookprev__prog'><i></i></div></div>";
    }
    var GDESC = {
        glassStrength: T("How much shows through the panels, from almost clear to solid. 3: as the Glass style in Appearance."),
        glassTint: T("The colour of the glass: none, your theme's, your accent colour, a cool blue or a warm gold."),
        glassEdge: T("The line around the panels: thin as before, none, a bright rim, a rim in your accent colour or a shining gradient."),
        glassCorners: T("How round the panels and the rows in them are. Pill Rows: round rows in round panels."),
        glassLight: T("A sheen across the glass. Moving Shine: a light goes across a panel when it opens."),
        glassTexture: T("The surface of the glass: smooth, a fine grain, liquid with lit edges, icy or smoked."),
        glassDepth: T("How the panels sit over what is behind: flat as before, a soft shadow, floating, a glow in your accent colour or a light inside."),
        glassFocus: T("The row, button or tab you are on: white, glass, your accent colour, a glowing edge or a line under it.")
    };
    var GNAME = { glassStrength: T("Glass Strength"), glassTint: T("Glass Tint"), glassEdge: T("Edge Shine"), glassCorners: T("Corners"),
                  glassLight: T("Light Reflection"), glassTexture: T("Texture"), glassDepth: T("Depth"), glassFocus: T("Focused Row") };
    function glassPage(n, push, choose, redraw) {
        var keys = n === 1 ? ["glassStrength", "glassTint", "glassEdge", "glassCorners"] : ["glassLight", "glassTexture", "glassDepth", "glassFocus"];
        var rows = keys.map(function (k) {
            var g = gfx(k);
            return { label: GNAME[k], value: find(g[2], TV.pref(k))[1], acc: "chevron", desc: GDESC[k],
                run: function () { choose(GNAME[k], k, g[2].map(function (o) { return [o[0], o[1]]; })); } };
        });
        rows.push({ section: "" });
        rows.push({ label: T("Back to How It Was"), desc: T("These four as APL TV has them."),
            run: function () { keys.forEach(function (k) { TV.setPref(k, gfx(k)[2][0][0]); }); redraw(); } });
        return { title: n === 1 ? T("Glass 1") : T("Glass 2"), icon: "star", desc: n === 1 ? T("Strength, Tint, Edges, Corners") : T("Light, Texture, Depth, Focus"),
                 preview: preview, rebuild: function () { return glassPage(n, push, choose, redraw); }, rows: rows };
    }
    function page(push, choose, redraw) {
        function row(label, key, list, desc, def) {
            var cur = TV.pref(key) == null ? def : TV.pref(key);
            return { label: label, value: find(list, cur)[1], acc: "chevron", desc: desc,
                run: function () { choose(label, key, list.map(function (o) { return [o[0], o[1]]; })); } };
        }
        var rows = [
            row(T("Theme"), "theme", THEMES, T("The colour of the background behind the pages. Each profile can have its own."), "night"),
            row(T("Accent Color"), "accent", ACCENTS, T("Ticks, progress bars, the keyboard's cursor and, if you like, the selection."), "blue"),
            { label: T("Selection in the Accent Color"), value: TV.pref("focusAccent") ? T("On") : T("Off"),
              desc: T("The row, button or tab you are on in your accent colour instead of white."),
              run: function () { TV.setPref("focusAccent", !TV.pref("focusAccent")); redraw(); } },
            row(T("Font"), "font", FONTS, T("The letters of APL TV. Each profile can have its own."), "inter"),
            row(T("Glass"), "glass", GLASS, T("How much of what is behind shows through the panels. Solid: no glass at all, the easiest to read."), "normal"),
            // (test build 22/12) Glass 1 and Glass 2: a page each
            { label: T("Glass 1"), value: T("Strength, Tint, Edges, Corners"), acc: "chevron", desc: T("More of the glass: how much shows through, its colour, the line around the panels and how round they are."),
              run: function () { push(glassPage(1, push, choose, redraw)); } },
            { label: T("Glass 2"), value: T("Light, Texture, Depth, Focus"), acc: "chevron", desc: T("A sheen across the glass, its surface, the shadow under the panels and how the row you are on shows."),
              run: function () { push(glassPage(2, push, choose, redraw)); } },
            row(T("Home Banner"), "homeBanner", BANNER.map(function (b) { return [b[0], T(b[1])]; }), T("Home's featured titles: on cards side by side, going to the next one every 5 seconds, or over the whole screen."), "full"),
            row(T("Banner Speed"), "bannerSpeed", SPEED.map(function (b) { return [b[0], T(b[1])]; }), T("How often Home's banner goes to the next title by itself. Off: only when you go to it."), TV.pref("homeBanner") === "cards" ? "5" : "10"),
            row(T("Banner Description"), "bannerDesc", DESC.map(function (b) { return [b[0], T(b[1])]; }), T("The few words about the title under its name on Home's banner."), TV.pref("homeBanner") === "cards" ? "2" : "3"),
            { label: T("Cards at the Sides"), value: TV.pref("bannerSides") === false ? T("Off") : T("On"),
              desc: T("With the cards: the next and previous titles showing beside the big one. Off: the big card is wider."),
              run: function () { TV.setPref("bannerSides", TV.pref("bannerSides") === false); redraw(); } },
            row(T("Home Card Size"), "homeCards", [["large", T("Large")], ["medium", T("Medium")], ["small", T("Small")]], T("Home's covers: Large, 6 across; Medium, 7; Small, 8."), "medium"),
            row(T("Match Card Size"), "matchCards", [["large", T("Large")], ["medium", T("Medium")], ["small", T("Small")]], T("Sports' match cards: Large, 4 across; Medium, 5; Small, 6."), "large"),
            { label: T("Opening Animation"), value: TV.pref("intro") === false ? T("Off") : T("On"),
              desc: T("The few seconds with the APL TV icon when the app opens. Any button skips them."),
              run: function () { TV.setPref("intro", TV.pref("intro") === false); redraw(); } },
            { label: T("Background from the Movie"), value: TV.pref("bannerGlow") === false ? T("Off") : T("On"),
              desc: T("With the cards: the background behind Home glows in the colours of the movie on the big card, changing with it."),
              run: function () { TV.setPref("bannerGlow", TV.pref("bannerGlow") === false); redraw(); } },
            row(T("Movie and Series Cards"), "cardShape", CARDS, T("In the rows of Home, Movies and Series: the poster, or a wide picture of the movie with its title. Light Mode keeps the posters."), "poster"),
            // (test build 20/12) the channel's player full screen (js/osd.js drawTm)
            row(T("Player Style"), "playerStyle", [["apl", "APL TV"], ["apple", "Apple TV"]],
                T("A channel full screen: OK shows its bar with TV Guide, History and your last channels, ▼ the controls, ◀ the channel list and, again, the categories. APL TV: the bar as before."), "apple"),
            row(T("Player Colours"), "playerColors", [["own", T("The Style's Own")], ["theme", T("The Theme's")]], T("The player's colours: the style's own, or your theme and accent colour."), "own"),
            row(T("Player Background"), "playerBg", [["frosted", T("Frosted")], ["glass", T("Glass")], ["dim", T("Dimmed")], ["dark", T("Dark")], ["solid", T("Solid")]],
                T("Behind the player's bar, controls, channel list and categories: glass as APL TV's own bar, or darker to read them over a bright picture."), "frosted"),
            row(T("Player Size"), "playerSize", [["s", T("Small")], ["m", T("Medium")], ["l", T("Large")]], T("How big the player's bar, tiles and controls are."), "m"),
            row(T("Top Bar"), "topBar", BAR, T("The tabs at the top in words, in icons (the name shows on the tab you are on), or both."), "words"),
            row(T("Animated Background"), "animBg", ANIM, TV.pref("reduceMotion")
                ? T("A slow movement behind the pages, never under a video. Off for now: Reduce Motion is on.")
                : TV.SMALL ? T("A slow movement behind the pages, never under a video: a lighter one in Light Mode. Only on this screen.")
                : T("A slow movement behind the pages, never under a video. Only on this screen."), "off")
        ];
        return { title: T("Appearance"), icon: "star", desc: T("The colours of APL TV, its glass, its cards and its top bar."), preview: preview, rebuild: function () { return page(push, choose, redraw); }, rows: rows };
    }

    TV.look = { apply: apply, page: page, accent: function () { return accent()[2]; } };
})(window);
