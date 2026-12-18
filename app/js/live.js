/* ============================================================
   live.js: Live TV, in the style of the Apple TV app's live channels.
   The channel you are on plays FULL SCREEN behind the interface. Its
   programme is written in large at the top left (logo, title, time left,
   what comes next, plot). At the bottom, on clear glass: the categories
   (Favorites, Recent, All, then yours, your language first) and the
   channel cards, with what comes next on the channel below them.
   - ◀ ▶ channels, ▲ categories. Staying on a channel switches the picture
     behind to it; OK: full screen (the same stream, nothing restarts).
   - OK held: favorites, multiview, quality. Number keys: a channel number.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var FULL = (TV.player && TV.player.FULL) || [0, 0, 1920, 1080];     // the page's size (a computer's window, a phone upright)
    // (2.0) a phone held upright: the channel plays at the top under the tabs, as in a phone app; its programme, the
    // categories and the channels under it (css/tv2.css .is-portrait .lv__…)
    // (iPhone 08/12) upright, the channel at the very top, under the status bar (the tabs went to the bottom)
    /* (iPhone 08/12) the phone layout: upright, the channel across the top under the status bar; sideways (TV.WIDE), at the
       left, 56 % of the room between the island and the home bar's side (css/tv2.css --lvw) */
    /* Live TV as a list (Settings > Display > Live TV Layout > List): the categories in a column at the left, the
       channels one under the other in the middle, the channel in a picture at the right with what is on under it.
       The TV's layout only (a phone held upright keeps its own). PV: where that picture plays, in page pixels
       (css/tv2.css .lv--list .lv__pv) */
    var PV = [1236, 150, 624, 351];
    function listMode() { return !TV.PORTRAIT && TV.pref("liveLayout") === "list"; }
    function rectNow() {
        if (phone()) return pCorner();
        if (!TV.PORTRAIT) return listMode() ? PV.slice() : FULL;
        // (2.1) under the page's top (Channels | Guide | Sports and your picture: js/app.js paintHead)
        var top = TV.safe.top + (TV.headRoom ? TV.headRoom() : 0);
        if (TV.WIDE) { var vw = Math.round((TV.PW - TV.safe.left - TV.safe.right) * 0.56); return [TV.safe.left, top, vw, Math.round(vw * 9 / 16)]; }
        return [0, top, TV.PW, Math.round(TV.PW * 9 / 16)];
    }
    var root, stage, hero, wait, chipStrip, cardsBox, nextBox, hint, cards, chipEls = [], cats = [], catIndex = 0, chipScroll = 0, lens = false, lensEl = null;
    var zone = "cards", playing = null, playOpts = null, visible = false, built = false, previewTimer = null, chipTimer = null;
    var pv, side, sideLens, sideSort, sideList, shownCat = null;      // the List layout: the picture's place, the categories' column
    var sortF = false;                                       // the List layout: the Sort By button focused (under the search)

    function build() {
        root = TV.$("v-live");
        root.innerHTML = "";
        root.appendChild(el("div", "lv__scrim"));
        // the List layout: the page's background around the picture (four pieces), and the picture's shaded edges
        root.appendChild(el("div", "lv__frame", "<i></i><i></i><i></i><i></i>"));
        pv = el("div", "lv__pv");
        root.appendChild(pv);
        stage = el("div", "lv__stage");          // (iPhone 08/12) upright, nothing playing yet: the channel's logo where its picture goes
        root.appendChild(stage);
        wait = el("div", "lv__wait is-hidden", "<div class='osd__spin'></div>");
        root.appendChild(wait);
        hero = el("div", "lv__hero");
        root.appendChild(hero);
        var chips = el("div", "lv__chips" + (TV.NATIVE ? " nat-x" : ""));   // (2.1) a phone: the row scrolls itself
        chipStrip = el("div", "lv__chipstrip");
        chips.appendChild(chipStrip);
        root.appendChild(chips);
        cardsBox = el("div", "lv__cards");
        var inner = el("div", "lv__cardin");
        cardsBox.appendChild(inner);
        root.appendChild(cardsBox);
        nextBox = el("div", "lv__next");
        root.appendChild(nextBox);
        hint = el("div", "lv__hint", esc(T("OK: full screen · Hold OK: favorites, multiview")));
        root.appendChild(hint);
        cards = new TV.HList({ clip: cardsBox, inner: inner, step: 336, viewW: 1728, render: renderCard, onFocus: onCardFocus,
            onWindow: function (a, b) { for (var i = a; i < b; i++) { var c = cards.items[i]; if (c) TV.prefetchLogo(c.logo); } } });
        // List layout: the search, then every category one under the other
        side = el("div", "lv__side glass");
        sideLens = el("div", "lvs__lens", TV.icon("search", 26) + "<span>" + esc(T("Search Categories")) + "</span>");
        side.appendChild(sideLens);
        sideSort = el("div", "lvs__head");
        side.appendChild(sideSort);
        var sideClip = el("div", "lvs__clip"), sideIn = el("div", "lvs__in");
        sideClip.appendChild(sideIn);
        side.appendChild(sideClip);
        root.appendChild(side);
        sideList = new TV.HList({ clip: sideClip, inner: sideIn, step: 66, viewW: 800, vert: true, render: renderSide, onFocus: onSideFocus });
        if (TV.PHONE_APP) pBuild();
        built = true;
    }
    function lit(name) {           // (test build) what you typed, lit in the category's name
        var f = fold(name), on = [], words = fold(catQ).split(/\s+/).filter(Boolean), i, k, out = "";
        words.forEach(function (w) { var p = f.indexOf(w); if (p >= 0) for (k = p; k < p + w.length; k++) on[k] = 1; });
        for (i = 0; i < name.length; i++) out += (on[i] && !on[i - 1] ? "<mark class='lvs__hit'>" : "") + esc(name.charAt(i)) + (on[i] && !on[i + 1] ? "</mark>" : "");
        return out;
    }
    function renderSide(c, j) {
        if (!c) return el("div", "lvs__row");
        if (c.acc) {
            var ini = String(c.name || "?").replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join("").toUpperCase() || "?";
            return el("div", "lvs__row lvs__acc" + (c.open ? " is-open" : "") + (j === catIndex ? " is-current" : ""),
                "<span class='lvs__av'>" + esc(ini) + "</span><span class='lvs__accn'><b>" + esc(c.name) + "</b><small>" +
                esc(T("{n} categories", { n: c.count }) + " · " + T("{n} channels", { n: c.chans })) + "</small></span><span class='lvs__chev'>" + (c.open ? "▾" : "▸") + "</span>");
        }
        var icon = c.id === "fav" ? TV.icon("star", 22) : c.mine ? TV.icon("tv", 22) : isPinned(c) ? TV.icon("pin", 22) : "";
        var r = el("div", "lvs__row" + (j === catIndex ? " is-current" : "") + (c.sub || subSet[c.id] ? " is-sub" : ""),
            (icon ? "<span class='lvs__icon'>" + icon + "</span>" : "") + "<span class='lvs__name'>" + (c.tag ? "<span class='lrow__flag'>" + esc(c.tag) + "</span>" : "") + (catQ && !c.none ? lit(c.name) : esc(c.name)) + "</span>" +
            (c.count ? "<span class='lvs__n'>" + c.count + "</span>" : ""));
        return r;
    }
    /* a category reached in the column (a finger on a phone or a tablet; the arrows go through paintChips): its channels
       a moment later, as the chips do */
    function onSideFocus(i) {
        if (i === catIndex) return;
        catIndex = i; lens = false; sortF = false; zone = "chips"; cards.setActive(false); paintChips();
        clearTimeout(chipTimer);
        chipTimer = setTimeout(function () { loadCategory(); }, 380);
    }
    function idOf(id) { for (var i = 0; i < cats.length; i++) if (cats[i].id === id) return i; return -1; }
    /* the categories made again for the layout in use (the List has no "Categories" entry: they are all in its column) */
    function recat() {
        var id = cats[catIndex] && cats[catIndex].id;
        cats = categories();
        var at = idOf(id);
        catIndex = at >= 0 ? at : Math.max(0, Math.min(catIndex, cats.length - 1));
        buildChips(); paintChips();
    }
    /* (2.0, iPhone 08/12) a phone held upright: the channels one under the other down to the tabs, as phone apps list
       them (css/tv2.css .is-portrait .lcard), the remote's Up and Down moving in them; sideways, the row of cards */
    function shapeCards() {
        var lst = listMode(), tall = TV.PORTRAIT || lst;
        root.classList.toggle("lv--list", lst);
        cardsBox.classList.toggle("glass", lst);           // the list's panel follows Appearance > Glass
        cardsBox.classList.toggle("is-down", tall);
        var h = cardsBox.clientHeight;
        var step = lst ? 92 : tall ? 128 : 336, view = lst ? Math.max(276, (h || 880) - 24) : tall ? Math.max(256, (h || 700) - 20) : 1728;
        if (lst) sideList.viewW = Math.max(200, sideList.clip.clientHeight || 800);
        if (cards.vert === tall && cards.step === step && cards.viewW === view) return false;
        cards.vert = tall; cards.step = step; cards.viewW = view;
        return true;
    }

    /* ---------- categories ---------- */
    function categories() {
        var cat = D.catalog(), adult = TV.pref("showAdult");
        var list = [
            { id: "fav", name: T("Favorites"), count: D.favIds().length },
            { id: "recent", name: T("Recent"), count: (TV.load("recent", []) || []).length },
            { id: "all", name: T("All Channels"), count: 0 }
        ];
        D.chanGroups().forEach(function (g) { list.push({ id: "grp:" + g.id, name: g.name, count: g.ids.length, mine: true }); });   // your own groups
        // (2.0, #48) the categories you pinned come first, in the order you pinned them
        var pins = pinned(), shown = (cat ? cat.live.cats : []).filter(function (c) { return (adult || !c.adult) && !c.off; }), byId = {};
        shown.forEach(function (c) { byId[c.id] = c; list[2].count += c.count; });
        pins.forEach(function (id) { if (byId[id]) list.push(byId[id]); });
        var rest = shown.filter(function (c) { return pins.indexOf(c.id) < 0; });
        if (listMode()) { rest = sortCats(rest); realCats = shown.length; }      // (the List layout: its Sort By)
        /* (List layout) two accounts or more: each one a line of its own, closed, as TiviMate shows them; OK opens its
           categories under it (its All Channels first), OK again closes them. Kept open or closed for next time. */
        var accs = listMode() ? accountsOf(rest) : null;
        subSet = {};
        if (accs) accs.forEach(function (a) {
            var open = !!accOpen()[a.src];
            list.push({ id: "acc:" + a.src, acc: a.src, name: a.name, count: a.cats.length, chans: a.chans, open: open });
            if (!open) return;
            list.push({ id: "accall:" + a.src, name: T("All Channels"), count: a.chans, sub: true });
            a.cats.forEach(function (c) { list.push(c); subSet[c.id] = 1; });
        });
        else rest.forEach(function (c) { list.push(c); });
        // first: every category in a list (a big account has hundreds: too many to scroll through here)
        // (the List layout: none, its column has them all)
        if (!listMode()) list.unshift({ id: "pick", name: T("Categories"), count: 0 });
        // (test build 18/12) the column's search: the categories whose name has what you typed, of every account
        if (listMode() && catQ) {
            var words = fold(catQ).split(/\s+/).filter(Boolean);
            var hits = shown.filter(function (c) { var n = fold((c.tag ? c.tag + " " : "") + c.name); return words.every(function (w) { return n.indexOf(w) >= 0; }); });
            hits = sortCats(hits);
            catHits = hits.length;
            return hits.length ? hits : [{ id: "none", name: T("No category with “{q}”", { q: catQ }), count: 0, none: true }];
        }
        return list;
    }
    /* (test build 18/12) ▶ on a channel (the List layout): its versions, 4K, Full HD, HD, HEVC... (the player's Quality,
       js/osd.js variantsOf: its merged versions and the channels of the same name in your other categories). OK: full screen. */
    function qualityMenu(c) {
        if (!c) { TV.sound.edge(); return; }
        var vs = TV.osdVersions ? TV.osdVersions(c) : [];
        if (vs.length < 2) { TV.sound.edge(); TV.toast(T("Only one quality")); return; }
        TV.sound.tick();
        var on = playing && playing.id;
        TV.menu(T("Quality") + " · " + (c.cname || c.name), vs.map(function (v) {
            var cat = D.catOf ? D.catOf(v) : null;
            var tag = !v.q && String(v.raw || v.name).match(/\b(HEVC|H\.?265|RAW|UHD|SD|\d{2,3}\s?FPS|BACKUP)\b/i);
            return { label: v.q || (tag ? tag[1].toUpperCase() : T("Standard")), sub: (v.raw || v.name) + (cat && cat.name && v.cat !== c.cat ? " · " + cat.name : ""), check: v.id === on, focus: v.id === (on || c.id),
                     run: function () { fullScreen(v); } };
        }));
    }
    /* (test build 18/12) the search above the column: categories only, as you type (Search, the tab, for channels) */
    var catQ = "", catHits = 0;
    function fold(s) { s = String(s || "").toLowerCase(); try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {} return s; }
    function lensLabel(typing) {
        sideLens.classList.toggle("has-q", !!catQ);
        sideLens.classList.toggle("is-typing", !!typing);
        sideLens.innerHTML = TV.icon("search", 26) + (catQ || typing ? "<span class='lvs__q'>" + esc(catQ) + "</span>" + (catQ && !typing ? "<span class='lvs__x'>✕</span>" : "")
            : "<span>" + esc(T("Search Categories")) + "</span>");
    }
    function setCatQ(q) {
        q = String(q || "").replace(/^\s+/, "");
        if (q === catQ) return;
        catQ = q; catIndex = 0;
        cats = categories(); buildChips(); paintChips();
    }
    function catSearch() {
        var before = catQ;
        lensLabel(true);
        TV.editText({ value: catQ, onInput: function (v) { setCatQ(v); lensLabel(true); },
            onDone: function (v) { setCatQ(String(v || "").trim()); lensLabel(false); if (catQ && cats.length && !cats[0].none) { lens = false; catIndex = 0; paintChips(); } },
            onCancel: function () { setCatQ(before); lensLabel(false); } });
    }
    /* the accounts of the categories shown, in the order of Settings' playlists; null: one account only */
    var subSet = {};                                       // the categories shown under their account's line
    function srcOfCat(c) { return c.src || String(c.id).split(":")[0]; }
    function accountsOf(catsShown) {
        var by = {}, order = [];
        catsShown.forEach(function (c) {
            var k = srcOfCat(c);
            if (!by[k]) { by[k] = { src: k, cats: [], chans: 0 }; order.push(k); }
            by[k].cats.push(c); by[k].chans += c.count || 0;
        });
        if (order.length < 2) return null;
        var srcs = D.sources(), rank = {};
        srcs.forEach(function (x, i) { rank[x.id] = i; });
        order.sort(function (a, b) { return (rank[a] === undefined ? 99 : rank[a]) - (rank[b] === undefined ? 99 : rank[b]); });
        return order.map(function (k) { var x = D.sourceOf({ src: k }); by[k].name = (x && x.name) || T("My playlist"); return by[k]; });
    }
    function accOpen() { return TV.load("liveAccOpen", {}) || {}; }
    function toggleAcc(src) {
        var o = accOpen(), copy = {}, k;
        for (k in o) copy[k] = o[k];
        if (copy[src]) delete copy[src]; else copy[src] = true;
        TV.save("liveAccOpen", copy);
        TV.sound.select();
        recat();
    }
    /* the List layout's Sort By: the playlist's order (with the moves you made), A to Z, or the most channels first */
    var realCats = 0;
    // (test build 18/12) TiviHome Phone: A to Z until you choose another order
    function catSort() { var v = TV.pref("liveCatSort"); if (v == null && TV.PHONE_APP) v = "az"; return v === "az" || v === "count" ? v : "playlist"; }
    function azKey(c) { return fold((c.tag ? c.tag + " " : "") + c.name).replace(/^[^a-z0-9]+/, ""); }
    function sortCats(list) {
        var how = catSort();
        if (how === "playlist") return list;
        var withAt = list.map(function (c, i) { return [c, i]; });
        withAt.sort(function (a, b) {
            if (how === "count") return (b[0].count - a[0].count) || a[1] - b[1];
            // (test build 18/12) by the letters themselves: "|PPV| Events" under P, not before A; accents as their letter, 2 before 10
            var x = azKey(a[0]), y = azKey(b[0]), r = x.localeCompare(y, undefined, { numeric: true });
            return r || a[1] - b[1];
        });
        return withAt.map(function (r) { return r[0]; });
    }
    function sortLabel() { var how = catSort(); return how === "az" ? T("A to Z") : how === "count" ? T("Most Channels") : T("Playlist Order"); }
    function sortMenu() {
        var cur = catSort();
        TV.menu(T("Sort By"), [["playlist", T("Playlist Order")], ["az", T("A to Z")], ["count", T("Most Channels")]].map(function (o) {
            return { label: o[1], check: cur === o[0], focus: cur === o[0], run: function () { TV.setPref("liveCatSort", o[0]); recat(); } };
        }));
    }
    /* Move Up / Down (OK held on a category, the playlist's order): next to the category above or below it in the
       column, kept as your order of the categories (the one Edit on Your Phone sets: the TV and the phone share it) */
    function canMove(c, dir) {
        var nb = cats[catIndex + dir];
        return listMode() && catSort() === "playlist" && cats[catIndex] === c && !!c.kind && !isPinned(c) && !!nb && !!nb.kind && !nb.mine && !isPinned(nb);
    }
    function moveCat(c, dir) {
        var cat = D.catalog();
        if (!cat || !canMove(c, dir)) return false;
        var nb = cats[catIndex + dir], all = cat.live.cats.slice(), a = all.indexOf(c);
        if (a < 0 || all.indexOf(nb) < 0) return false;
        all.splice(a, 1);
        var at = all.indexOf(nb);
        all.splice(dir < 0 ? at : at + 1, 0, c);
        var ord = TV.pref("catOrder") || {}, copy = {}, k;
        for (k in ord) copy[k] = ord[k];
        copy.live = all.map(D.catKey);
        TV.setPref("catOrder", copy);
        D.rebuild();
        return true;
    }
    function pinned() { var p = TV.pref("pinnedCats"); return Array.isArray(p) ? p : []; }
    function isPinned(c) { return !!c && pinned().indexOf(c.id) >= 0; }
    function setPinned(c, on) {
        var p = pinned().filter(function (id) { return id !== c.id; });
        if (on) p.push(c.id);
        TV.setPref("pinnedCats", p);
    }
    /* Every category of your channels in a vertical list, by country or region when there are many.
       Used by Live TV (its first chip), the Guide, and Movies and Series (kindKey "movies" or "series", after their
       genres). top: entries first (Favorites…); onPick(category) */
    function pickCategory(currentId, onPick, top, kindKey, title) {
        var cat = D.catalog(), adult = TV.pref("showAdult"), S = TV.smart, k = kindKey || "live";
        var all = (cat ? cat[k].cats : []).filter(function (c) { return (adult || !c.adult) && !c.off && (k === "live" || !D.catNameHidden(c.name)); });
        // (test build 18/12) TiviHome Phone: every category in a sheet of its own, with a search and A to Z
        if (TV.PHONE_APP && TV.PORTRAIT) { catSheet(currentId, onPick, top || [], all, title); return; }
        function item(c) {
            return { label: (c.tag ? c.tag + " · " : "") + c.name + (c.count ? "  ·  " + c.count : ""), check: c.id === currentId, focus: c.id === currentId,
                     run: function () { onPick(c); } };
        }
        top = top || [];
        /* (test build 18/12) Tidy the Names off: your playlist's own categories, every one in the list (by the order of
           Sort By), not grouped by the countries APL TV reads in their names */
        if (all.length <= 40 || TV.pref("tidyNames") === false) { TV.menu(title || T("Category"), top.concat(TV.pref("tidyNames") === false ? sortCats(all) : all).map(item)); return; }
        var groups = [], by = {}, curGroup = null;
        all.forEach(function (c) {
            var g = c.grp || "";
            if (!by[g]) { by[g] = { id: g, name: D.groupLabel ? D.groupLabel(g) : g && S && S.groupName ? S.groupName(g) : T("Other Categories"), cats: [] }; groups.push(by[g]); }
            by[g].cats.push(c);
            if (c.id === currentId) curGroup = g;
        });
        var other = by[""];
        if (other) { groups.splice(groups.indexOf(other), 1); groups.push(other); }    // the categories of no country last
        TV.menu(title || T("Category"), top.map(item).concat(groups.map(function (g) {
            return { label: g.name + "  ·  " + g.cats.length, check: g.id === curGroup, focus: g.id === curGroup && top.every(function (t) { return t.id !== currentId; }),
                     run: function () { TV.menu(g.name, g.cats.map(item)); } };
        })));
    }
    /* (test build 18/12) TiviHome Phone: the categories on a sheet over the whole screen, as a phone app's: a search at the
       top (as you type, the categories with those letters, lit), Sort By under it (A to Z first), then every category,
       your playlist's names as they are when Tidy the Names is off. A tap picks one; Done or Back closes it. */
    var sheet = null;
    function catSheet(currentId, onPick, top, all, title) {
        if (sheet) sheet.close();
        var box = el("div", "csheet"), panel = el("div", "csheet__in");
        box.appendChild(panel);
        var head = el("div", "csheet__head"), countEl = el("span", "csheet__n"), done = el("div", "csheet__done", esc(T("Done")));
        head.appendChild(el("div", "csheet__title", esc(title || T("Categories"))));
        head.appendChild(countEl);
        head.appendChild(done);
        panel.appendChild(head);
        var q = "";
        var tf = TV.textField({ kind: "search", icon: "search", placeholder: T("Search Categories"), cls: "tf--csheet", keepOpen: true,
            onInput: function (v) { q = String(v || "").trim(); fill(); list.scrollTop = 0; },
            onDone: function () { tf.blur(); } });
        panel.appendChild(tf.el);
        var sorts = el("div", "csheet__sorts nat-x");
        panel.appendChild(sorts);
        var list = el("div", "csheet__list nat-y");
        panel.appendChild(list);
        var SORTS = [["az", T("A to Z")], ["playlist", T("Playlist Order")], ["count", T("Most Channels")]], sortEls = [];
        SORTS.forEach(function (o) { var e = el("div", "csheet__sort", esc(o[1])); e._sort = o[0]; sorts.appendChild(e); sortEls.push(e); });
        function label(c) { return (c.tag ? c.tag + " | " : "") + c.name; }
        function lit(text) {
            if (!q) return esc(text);
            var f = fold(text), words = fold(q).split(/\s+/).filter(Boolean), marks = new Array(text.length + 1).join("0").split("");
            words.forEach(function (w) { var at = 0, i; while ((i = f.indexOf(w, at)) >= 0) { for (var j = i; j < i + w.length; j++) marks[j] = "1"; at = i + w.length; } });
            var out = "", on = false;
            for (var i = 0; i < text.length; i++) {
                var m = marks[i] === "1" && f.length === text.length;
                if (m !== on) { out += m ? "<b>" : "</b>"; on = m; }
                out += esc(text.charAt(i));
            }
            return out + (on ? "</b>" : "");
        }
        var nav = { tiles: [], index: -1, rows: [] };
        function fill() {
            var how = catSort();
            sortEls.forEach(function (e) { e.classList.toggle("is-on", e._sort === how); });
            var words = fold(q).split(/\s+/).filter(Boolean);
            function hit(c) { var n = fold(label(c)); return words.every(function (w) { return n.indexOf(w) >= 0; }); }
            var rest = sortCats(all.slice()), shown = (q ? [] : top).concat(q ? rest.filter(hit) : rest);
            countEl.textContent = q ? T("{n} found", { n: shown.length }) : String(all.length);
            list.innerHTML = "";
            nav.rows = shown;
            nav.tiles = [done].concat(sortEls);
            shown.forEach(function (c) {
                var r = el("div", "csheet__row" + (c.id === currentId ? " is-current" : ""),
                    "<span class='csheet__name'>" + (c.id === "fav" ? TV.icon("star", 26) : "") + "<span class='csheet__txt'>" + lit(label(c)) + "</span></span>" +
                    (c.count ? "<span class='csheet__c'>" + c.count + "</span>" : "") + (c.id === currentId ? "<span class='csheet__ok'>" + TV.icon("check", 28) + "</span>" : ""));
                r._cat = c;
                list.appendChild(r);
                nav.tiles.push(r);
            });
            if (!shown.length) list.appendChild(el("div", "csheet__none", esc(T("No category with “{q}”", { q: q }))));
            paint();
        }
        function paint() { nav.tiles.forEach(function (t, i) { t.classList.toggle("is-focused", i === nav.index); }); }
        function pick(t) {
            if (!t) return;
            if (t === done) { close(); return; }
            if (t._sort) { TV.setPref("liveCatSort", t._sort); TV.sound.tick(); fill(); list.scrollTop = 0; return; }
            if (t._cat) { var c = t._cat; close(); onPick(c); }
        }
        nav.focus = function (i) { nav.index = i; paint(); var t = nav.tiles[i]; if (t && t.parentNode === list) { var top2 = t.offsetTop, h = t.offsetHeight; if (top2 < list.scrollTop) list.scrollTop = top2; else if (top2 + h > list.scrollTop + list.clientHeight) list.scrollTop = top2 + h - list.clientHeight; } };
        nav.ok = function () { pick(nav.tiles[nav.index]); };
        nav.endTyping = function () { tf.blur(); };
        nav.key = function (code) {
            var K = TV.KEY;
            if (TV.isBack(code)) { close(); return true; }
            if (code === K.DOWN || code === K.RIGHT) { nav.focus(Math.min(nav.tiles.length - 1, nav.index + 1)); return true; }
            if (code === K.UP || code === K.LEFT) { nav.focus(Math.max(0, nav.index - 1)); return true; }
            if (code === K.ENTER) { nav.ok(); return true; }
            return true;
        };
        function close() {
            if (!sheet) return;
            sheet = null;
            document.documentElement.classList.remove("has-csheet");
            tf.blur();
            TV.popNav(nav);
            box.classList.remove("is-on");
            setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 260);
        }
        sheet = { close: close };
        document.documentElement.classList.add("has-csheet");
        document.body.appendChild(box);
        fill();
        TV.pushNav(nav);
        // the current category in view
        var cur = list.querySelector(".csheet__row.is-current");
        if (cur) list.scrollTop = Math.max(0, cur.offsetTop - list.clientHeight / 2 + cur.offsetHeight / 2);
        requestAnimationFrame(function () { box.classList.add("is-on"); });
    }
    /* (2.0) The chips made again only when what they show changed (coming back to Live TV made them all again) */
    var chipsSig = "";
    function buildChips() {
        var sig = (listMode() ? "L|" + catSort() + "|" : "") + cats.map(function (c) { return c.id + ":" + c.count + ":" + c.name + (isPinned(c) ? ":p" : ""); }).join("|");
        if (sig === chipsSig && (chipEls.length || sideList.items.length)) return;
        chipsSig = sig;
        if (listMode()) {                    // the List layout: the column, no chips
            chipStrip.innerHTML = ""; chipEls = []; lensEl = null; lens = false;
            sideSort.innerHTML = "<span class='lvs__title'>" + esc(T("Categories")) + " · " + (catQ ? catHits + " / " + realCats : realCats) + "</span><span class='lvs__sort'>" + TV.icon("sort", 22) + "<span>" + esc(sortLabel()) + "</span></span>";
            sideList.set(cats, catIndex);
            return;
        }
        sideList.set([], 0);
        chipStrip.innerHTML = "";
        // the magnifier, left of the categories: opens the quick search (the one of the Search tab) from here
        lensEl = el("div", "chip chip--lens", TV.icon("search", 24));
        chipStrip.appendChild(lensEl);
        lens = false;
        chipEls = cats.map(function (c) {
            var icon = c.id === "fav" ? TV.icon("star", 22) + "&nbsp;&nbsp;" : c.id === "pick" ? TV.icon("list", 22) + "&nbsp;&nbsp;" : c.mine ? TV.icon("tv", 22) + "&nbsp;&nbsp;" :
                       isPinned(c) ? TV.icon("pin", 22) + "&nbsp;&nbsp;" : "";
            var e = el("div", "chip" + (TV.PHONE_APP && c.id === "pick" ? " chip--pick" : TV.PHONE_APP && c.id === "fav" ? " chip--fav" : ""),
                icon + (c.tag ? "<span class='lrow__flag'>" + esc(c.tag) + "</span>" : "") + esc(c.name) + (c.count ? "<span class='chip__n'>" + c.count + "</span>" : ""));
            chipStrip.appendChild(e);
            return e;
        });
        pickLabel = "";
    }
    /* (test build 18/12) TiviHome Phone: the bar under the channel says which category you are in; a tap on it opens them all */
    var pickLabel = "";
    function paintPick() {
        if (!TV.PHONE_APP || listMode()) return;
        var at = idOf(TV.pref("liveCat")), c = at >= 0 ? cats[at] : null, pe = chipEls[idOf("pick")];
        if (!pe) return;
        var txt = c && c.id !== "pick" ? (c.tag ? c.tag + " | " : "") + c.name : T("Categories"), n = c && c.count ? c.count : "";
        var key = txt + "|" + n;
        if (key === pickLabel) return;
        pickLabel = key;
        pe.innerHTML = "<span class='chip__cur'>" + esc(txt) + (n ? "<small>" + n + "</small>" : "") + "</span><span class='chip__down'>" + TV.icon("chevron", 30) + "</span>";
    }
    function paintChips() {
        var focusOn = zone === "chips" && TV.shell.focusOn() === "view";
        if (listMode()) {
            if (lens) sortF = false;
            sideLens.classList.toggle("is-focused", focusOn && lens);
            sideSort.classList.toggle("is-focused", focusOn && sortF);
            if (sideList.index !== catIndex) sideList.focus(catIndex, true);
            sideList.setActive(focusOn && !lens && !sortF);
            for (var k in sideList.cards) sideList.cards[k].classList.toggle("is-current", +k === catIndex);
            if (focusOn && lens) TV.lift(sideLens);
            if (focusOn && sortF) TV.lift(sideSort);
            return;
        }
        if (lensEl) lensEl.classList.toggle("is-focused", focusOn && lens);
        chipEls.forEach(function (e, i) {
            e.classList.toggle("is-focused", focusOn && !lens && i === catIndex);
            e.classList.toggle("is-current", i === catIndex);
        });
        if (TV.PHONE_APP) { var fe = chipEls[idOf("fav")]; if (fe) fe.classList.toggle("is-current", TV.pref("liveCat") === "fav"); paintPick(); }
        var c = lens ? lensEl : chipEls[catIndex];
        if (c) TV.lift(c);
        if (c) {
            var x = c.offsetLeft, w = c.offsetWidth;
            if (x - chipScroll + w > 1650) chipScroll = x + w - 1650;
            if (x - chipScroll < 0) chipScroll = Math.max(0, x - 30);
            chipStrip.style.transform = "translateX(" + (-chipScroll) + "px)";
        }
    }
    function loadCategory(keepId) {
        var c = cats[catIndex];
        if (!c || c.id === "pick" || c.acc || c.none) return;
        shownCat = c.id;
        TV.setPref("liveCat", c.id);
        var items = D.channelsIn(c.id), idx = 0;
        if (phone()) items = pSort(items);
        var want = keepId || (playing && playing.id);
        if (want) for (var i = 0; i < items.length; i++) if (items[i].id === want || (items[i].variants && items[i].variants.some(function (v) { return v.id === want; }))) { idx = i; break; }
        // (2.0) the same channels as on screen (back to Live TV): the cards stay, only the focus moves
        var had = cards.items, same = had.length === items.length && had.length > 0;
        for (var k = 0; same && k < items.length; k++) if (had[k] !== items[k]) same = false;
        if (same) cards.focus(idx, true); else cards.set(items, idx);
        cards.setActive(zone === "cards" && TV.shell.focusOn() === "view");
        var old = cardsBox.querySelector(".lv__empty");
        if (old) old.parentNode.removeChild(old);
        if (!items.length) cardsBox.appendChild(el("div", "lv__empty", esc(c.id === "fav" ? T("No favorites yet: hold OK on a channel to add it.") : T("No channels here."))));
        TV.epg.ensure(items.slice(Math.max(0, idx - 3), idx + 8));
        showInfo(cards.current());
        infoFor = cards.current();          // so the header follows when the guide arrives after (view.refresh)
        schedulePreview(cards.current());
    }

    /* ---------- channel cards ---------- */
    function renderCard(ch) {
        if (!ch) return el("div", "lcard");          // a row asked while the list was changing (a report: live.js:130)
        if (TV.mark) TV.mark("card");
        var c = el("div", "lcard" + (playing && playing.id === ch.id ? " is-playing" : "")), art = el("div", "lcard__art"), logo = el("div", "lcard__logo");
        TV.logoBox(logo, ch);
        art.appendChild(el("span", "lcard__num", String(ch.num)));
        if (ch.q && ch.q !== "SD") art.appendChild(el("span", "lcard__q", esc(ch.q)));
        art.appendChild(logo);
        var n = TV.epg.now(ch), cur = n && n.cur;
        var b = el("div", "lcard__bar"); b.innerHTML = "<i style='width:" + Math.round(TV.epg.progress(cur) * 100) + "%'></i>";
        if (!cur) b.style.display = "none";
        art.appendChild(b);
        if (D.isFav(ch.id)) art.appendChild(el("div", "lcard__fav", TV.icon("star", 22)));
        if (listMode()) c.appendChild(el("span", "lcard__no", String(ch.num)));      // the List layout: the number before the logo
        c.appendChild(art);
        c.appendChild(el("div", "lcard__t", esc(ch.name)));
        var p = el("div", "lcard__p", cur ? esc(cur[2]) : "&nbsp;");
        c.appendChild(p);
        c._pt = cur ? cur[2] : "";
        // (test build 18/12) TiviHome Phone: the programme's times at the right of the line, its progress under them
        var tm = null;
        if (TV.PHONE_APP) { tm = el("div", "lcard__tm"); c.appendChild(tm); }
        function times(x) { if (tm) tm.innerHTML = x ? "<span>" + TV.hhmm(x[0]) + " – " + TV.hhmm(x[1]) + "</span><i><b style='width:" + Math.round(TV.epg.progress(x) * 100) + "%'></b></i>" : ""; }
        times(cur);
        // New guide data or a minute later: only the programme line and its bar change, the card stays
        c._update = function () {
            var n2 = TV.epg.now(ch), cur2 = n2 && n2.cur, t = cur2 ? cur2[2] : "";
            if (t !== c._pt) { c._pt = t; p.innerHTML = t ? esc(t) : "&nbsp;"; }
            b.style.display = cur2 ? "" : "none";
            if (cur2) b.firstChild.style.width = Math.round(TV.epg.progress(cur2) * 100) + "%";
            times(cur2);
        };
        return c;
    }
    var infoTimer = null, infoFor = null, refreshJob = null;
    function onCardFocus(i, ch) {
        TV.uncalm(infoTimer);
        if (infoFor !== ch) { hero.classList.add("is-out"); nextBox.classList.add("is-out"); }
        infoTimer = TV.calm(function () {
            showInfo(ch);
            infoFor = ch;
            hero.classList.remove("is-out"); nextBox.classList.remove("is-out");
            TV.epg.ensure(cards.items.slice(Math.max(0, i - 3), i + 8));
        }, 260);
        schedulePreview(ch);
    }

    /* ---------- the programme, at the top left ---------- */
    function showInfo(ch) {
        if (TV.mark) TV.mark("info");
        if (!ch) { hero.innerHTML = ""; nextBox.innerHTML = ""; return; }
        var n = TV.epg.now(ch), cur = n && n.cur, now = Date.now();
        var logo = el("div", "lv__logo");
        TV.logoBox(logo, ch);
        hero.innerHTML = "";
        if (stage && (TV.PORTRAIT || listMode())) {
            stage.innerHTML = "";
            var big = el("div", "lv__stagelogo");
            TV.logoBox(big, ch);
            stage.appendChild(big);
            stage.appendChild(el("div", "lv__stageplay", TV.icon("play", 44)));
        }
        var brand = el("div", "lv__brand");
        brand.appendChild(logo);
        brand.appendChild(el("span", "badge badge--live", esc(T("LIVE"))));
        brand.appendChild(el("span", "badge", String(ch.num)));
        if (D.isFav(ch.id)) brand.appendChild(el("span", "", "<span style='color:#ffd60a;display:flex'>" + TV.icon("star", 28) + "</span>"));
        hero.appendChild(brand);
        hero.appendChild(el("div", "lv__title", esc(cur ? cur[2] : ch.name)));
        if (cur) hero.appendChild(el("div", "lv__meta", "<span>" + TV.hhmm(cur[0]) + " – " + TV.hhmm(cur[1]) + "</span><div class='bar'><i style='width:" + Math.round(TV.epg.progress(cur) * 100) + "%'></i></div><span>" +
            esc(T("{n} min left", { n: Math.max(1, Math.round((cur[1] - now) / 60000)) })) + "</span>"));
        else hero.appendChild(el("div", "lv__meta", "<span>" + esc(ch.name) + "</span>"));
        if (cur && cur[3]) hero.appendChild(el("div", "lv__desc", esc(cur[3])));
        // What comes next on this channel
        nextBox.innerHTML = "";
        TV.epg.range(ch, now, now + 8 * 3600000).filter(function (p) { return p[0] > now; }).slice(0, listMode() ? 3 : 4).forEach(function (p) {
            nextBox.appendChild(el("div", "lv__nextitem", "<b>" + TV.hhmm(p[0]) + "</b><span>" + esc(p[2]) + "</span>"));
        });
    }

    /* ---------- the picture behind ---------- */
    function schedulePreview(ch) {
        clearTimeout(previewTimer);
        // (2.0) a video in the corner (picture in picture) goes on while you look through the channels: no preview meanwhile
        if (!ch || !visible || !TV.pref("autoPreview") || (playing && playing.id === ch.id) || (TV.osd.pip && TV.osd.pip.on())) return;
        /* (2.1.3) a phone: nothing plays by itself. A category tapped put the focus on its first channel, and 0.8 s later
           that channel played at the top, its sound too, the page changing under the finger (12/12); a tap plays one */
        /* The List layout on a tablet held sideways: its picture has its own place at the right, nothing moves under the
           finger, so it plays there by itself as on a TV. The List layout: a little sooner (a held arrow repeats faster,
           so nothing starts while you scroll) */
        if (TV.PHONE && !listMode()) return;
        previewTimer = setTimeout(function () { if (visible) playChannel(ch, rectNow()); }, listMode() ? 550 : 800);
    }
    function markPlaying() {
        if (root) root.classList.toggle("has-play", !!playing);
        if (P) setTimeout(pMini, 0);
        if (!cards) return;
        for (var k in cards.cards) { var it = cards.items[k]; cards.cards[k].classList.toggle("is-playing", !!(playing && it && it.id === playing.id)); }
    }
    /* url: another address for the channel (timeshift: the helper's copy of it); more: callbacks of the caller too */
    /* (2.0) The last picture of the channels you watch, for their cards on Home (Recently Watched Channels): taken
       12 s after the picture comes, then every 90 s, and when you leave for another channel; kept for the last 30
       channels. Not in a Private Session. Android (and LG when the stream allows it): Samsung can't read its video. */
    var shotTimer = null, shotMem = {};
    TV.shots = {
        take: function (ch) {
            if (!ch || TV.privateSession || !TV.player.snapshot) return;
            TV.player.snapshot(function (img) { if (img) TV.shots.keep(ch.id, img); });
        },
        keep: function (id, img) {
            shotMem[id] = img;
            TV.idb.set("shot:" + id, { at: Date.now(), img: img });
            var ids = (TV.load("shotIds", []) || []).filter(function (x) { return x !== id; });
            ids.unshift(id);
            ids.slice(30).forEach(function (x) { TV.idb.del("shot:" + x); delete shotMem[x]; });
            TV.save("shotIds", ids.slice(0, 30));
        },
        get: function (id) {
            if (shotMem[id]) return Promise.resolve(shotMem[id]);
            if ((TV.load("shotIds", []) || []).indexOf(id) < 0) return Promise.resolve(null);
            return TV.idb.get("shot:" + id).then(function (x) { if (x && x.img) { shotMem[id] = x.img; return x.img; } return null; }, function () { return null; });
        }
    };
    /* (2.0) A backup channel (n°144): a channel that cuts out or does not start is taken over by the same channel
       (its key: name and language, and the same country) from another of your playlists, else another copy of it in
       the same one, the closest quality first (no 4K where it does not play). Each copy once, until you choose a
       channel again; a toast says it. */
    var backup = { tried: {} };
    function backupOf(ch) {
        var cat = D.catalog(), k = ch.key || "", kn = k.replace(/^[^:]*:/, ""), kl = k.replace(/:.*$/, "");
        if (!cat || kn.length < 2) return null;
        var S = TV.smart, r = S.qualityRank(ch.q), uhd = !TV.canUhd || TV.canUhd(), cc = D.catOf(ch).ctag || "", best = null, top = -1e9;
        cat.live.chans.forEach(function (x) {
            if (backup.tried[x.id]) return;
            // one playlist says the language ("FR| ARTE"), the other not ("Arte HD" under France): the same name in the same country
            var xk = x.key || "", loose = xk !== k;
            if (loose && (xk.replace(/^[^:]*:/, "") !== kn || (kl && xk.replace(/:.*$/, "")) || !cc)) return;
            var ct = D.catOf(x), q = S.qualityRank(x.q);
            if (loose && ct.ctag !== cc) return;
            if ((ct.adult && !TV.pref("showAdult")) || (q === 4 && !uhd)) return;
            if (cc && ct.ctag && ct.ctag !== cc) return;                // the same name in another country: another channel
            var score = (x.src !== ch.src ? 100 : 0) - Math.abs(q - r) * 2 - (q > r ? 1 : 0);
            if (score > top) { top = score; best = x; }
        });
        return best;
    }
    // (2.1) a channel started again (its backup, MPEG-TS for HLS): at the size its picture has now, not the one it began with
    function rectAgain(rect) { return TV.osd && TV.osd.isOpen() ? FULL : visible && (TV.PORTRAIT || listMode()) && !(TV.multiview && TV.multiview.isOpen()) ? rectNow() : rect; }
    function takeOver(ch, rect, more) {
        var next = backupOf(ch);
        if (!next) return false;
        var s = next.src !== ch.src && D.sources().filter(function (x) { return x.id === next.src; })[0];
        TV.log("channel " + ch.name + " cut out: " + next.name + " " + (next.q || "") + " from " + (s ? s.name : "the same playlist") + " takes over");
        TV.toast(s ? T("{name} cut out: the same channel from {source} takes over", { name: ch.name, source: s.name }) : T("{name} cut out: another copy of it takes over", { name: ch.name }), true);
        // (a tick later: the player that failed has finished telling it before the next one starts)
        // (2.1) at the size the picture has now: full screen since (a phone's copy came back in the small picture of the page)
        setTimeout(function () {
            if (playing !== ch) return;
            playChannel(next, rectAgain(rect), null, { onError: more.onError, onTime: more.onTime, backup: true });
        }, 0);
        return true;
    }
    /* (test build 18/12) Live Buffer (Settings > Playback, Stream Info): the buffer the player keeps before the picture
       starts. Automatic: Fast, and Steady for a channel that hitched (4 in a minute, Player.java), kept 14 days. */
    function chBufs() { var m = TV.load("chBuffer", {}); return m && typeof m === "object" ? m : {}; }
    function bufFor(ch) {
        var m = TV.pref("liveBuffer") || "auto";
        if (m !== "auto") return m;
        var r = ch && chBufs()[ch.id];
        return r && Date.now() - r < 14 * 86400000 ? "steady" : "fast";
    }
    function setBuf(ch) { try { if (global.APLAndroid && global.APLAndroid.bufferMode) global.APLAndroid.bufferMode(bufFor(ch)); } catch (e) {} }
    function onHitches(n) {
        var ch = current();
        if (!ch || (TV.pref("liveBuffer") || "auto") !== "auto" || bufFor(ch) !== "fast") return;
        var m = chBufs(), keys; m[ch.id] = Date.now(); keys = Object.keys(m);
        if (keys.length > 300) keys.sort(function (a, b) { return m[a] - m[b]; }).slice(0, keys.length - 300).forEach(function (k) { delete m[k]; });
        TV.save("chBuffer", m);
        TV.log("hitches on " + ch.name + " (" + n + " in a minute): Steady buffer");
        TV.toast(T("The picture hitches: this channel now plays a few seconds behind live, smoother"));
        var cur = TV.player.current();
        playChannel(ch, (cur && cur.opts && cur.opts.rect) || FULL);
    }
    function restartNow() {
        var ch = current(), cur = TV.player.current();
        if (ch) playChannel(ch, (cur && cur.opts && cur.opts.rect) || FULL);
    }
    function playChannel(ch, rect, url, more) {
        if (!built) build();
        setBuf(ch);
        if (playing && playing.id !== ch.id && TV.player.state() === "PLAYING") TV.shots.take(playing);
        playing = ch;
        markPlaying();
        wait.classList.remove("is-hidden");
        D.pushRecent(ch.id);
        if (!TV.privateSession) TV.setPref("lastChannel", ch.id);
        more = more || {};
        if (!more.backup) backup = { tried: {} };          // (a channel chosen by you: every copy of it may take over again)
        backup.tried[ch.id] = 1;
        var addr = String(url || D.streamUrl(ch)), seen = false, srvTried = more.srvTried || {};
        /* (2.1.3) a playlist with backup servers: the same channel from the next one, before another copy of it */
        function fromBackup() {
            var again = playing === ch && D.urlAgain && D.urlAgain(ch, addr, srvTried);
            if (!again) return false;
            TV.toast(T("{name}: its server doesn't answer, a backup server is tried", { name: (D.sourceOf(ch) || {}).name || ch.name }), true);
            setTimeout(function () {
                if (playing !== ch) return;
                playChannel(ch, rectAgain(rect), again, { onError: more.onError, onTime: more.onTime, backup: true, srv: true, srvTried: srvTried });
            }, 0);
            return true;
        }
        /* An Xtream channel in HLS that never started (a provider without HLS): the same channel in MPEG-TS after two
           tries, not the player's five (20 s). When it plays, the account's channels go back to MPEG-TS, unless you
           chose HLS yourself in Settings. */
        function tryTs(later) {
            var src = D.sourceOf(ch);
            if (url || seen || !src || src.type !== "xtream" || !/\.m3u8(\?|$)/i.test(addr) || TV.pref("liveFormatMine")) return false;
            var go = function () {
                if (playing !== ch || seen) return;
                TV.log("channel " + ch.name + ": HLS failed, MPEG-TS tried");
                var back = false;
                playChannel(ch, rectAgain(rect), addr.replace(/\.m3u8(\?|$)/i, ".ts$1"), { onError: more.onError, backup: true, ts: true, onTime: function (ms) {
                    if (!back) D.setChFormat(ch.id, "ts", 1);       // (Automatic: this channel in MPEG-TS from now on)
                    if (!back && TV.pref("liveFormat") === "m3u8") { TV.setPref("liveFormat", "ts"); TV.setPref("noAutoHls", 1); TV.toast(T("HLS does not play with this provider: back to MPEG-TS"), true); }
                    back = true;
                    if (more.onTime) more.onTime(ms);
                } });
            };
            // from onReconnect: after the player has closed the stream that failed (js/player.js reconnect)
            if (later) setTimeout(go, 0); else go();
            return true;
        }
        TV.player.play(addr, playOpts = {
            live: true, rect: rect || FULL, uhd: ch.q === "4K",
            onBuffering: function (b) { if (TV.osd.playing()) TV.osd.buffering(b); else wait.classList.toggle("is-hidden", !b); },
            onPlaying: function () { wait.classList.add("is-hidden"); if (TV.osd.playing()) TV.osd.buffering(false); },
            // the picture moves: no spinner left, in Live TV or full screen
            onTime: function (ms) { seen = true; if (!wait.classList.contains("is-hidden")) wait.classList.add("is-hidden"); if (TV.osd.playing()) TV.osd.buffering(false); if (more.onTime) more.onTime(ms); },
            onReconnect: function (n) {
                if (n >= 2 && tryTs(true)) return;
                if (n >= 2 && fromBackup()) return;
                if (n >= 2 && (!url || more.ts || more.srv) && playing === ch && takeOver(ch, rect, more)) return;           // (2.0) n°144
                if (TV.osd.playing()) TV.osd.buffering(true); else wait.classList.remove("is-hidden");
            },
            onError: function (e) {
                TV.log("channel " + ch.name + " failed: " + e);
                if (more.onError && more.onError(e) === true) return;
                if (tryTs()) return;
                if (!/^HTTP 401/.test(String(e)) && fromBackup()) return;
                if ((!url || more.ts || more.srv) && playing === ch && takeOver(ch, rect, more)) return;      // (2.0) n°144
                wait.classList.add("is-hidden");
                // (2.1.2) no more "your provider still counts the video you just left" for a channel (js/player.js LEFT_DELAYS)
                // (2.1.3, #97) a computer without the decoder for this channel's format: said so (js/player.js codecInfo)
                var ck = TV.player.codecInfo && TV.player.codecInfo(e), hint = ck ? TV.osd.codecHint(ck) : undefined;
                var msg = ck ? T("This channel can't play on a computer.") : /^HTTP 401/.test(String(e)) ? T("Your provider refuses this channel: your subscription may have ended.") : T("This channel is not available right now.");
                if (TV.osd.playing()) TV.osd.error(msg, String(e), hint);          // (in the corner too: it says it and closes)
                else TV.toast(hint ? msg + " " + hint : msg, true);
            }
        });
        var mine = TV.player.current();
        clearTimeout(shotTimer);
        shotTimer = setTimeout(function tick() {
            if (TV.player.current() !== mine || playing !== ch) return;
            if (seen && TV.player.state() === "PLAYING" && !TV.player.isBuffering()) TV.shots.take(ch);
            shotTimer = setTimeout(tick, 90000);
        }, 12000);
    }

    function fullScreen(ch, ctx) {
        if (!built) build();
        // the same channel opened again after it was stopped (from Home, the Guide…): it starts again
        if (!playing || playing.id !== ch.id || TV.player.state() === "NONE") playChannel(ch, FULL);
        else TV.player.setRect(FULL);
        if (!ctx) ctx = visible && cards.items.length ? cards.items : (D.isFav(ch.id) ? D.favChannels() : D.channelsIn(ch.cat));
        TV.osd.live(ch, ctx, function onClose(last) {
            // Back from full screen: the interface comes back over the same picture
            if (last) { playing = last; select(last.id); markPlaying(); }
            /* (2.1) back to the TV Guide it was opened from: the channel goes on behind the grid when the Guide keeps one
               (Keep the Channel in the Guide, or Automatic Preview). It stopped, and only Settings and back brought it (Reddit). */
            var toGuide = !visible && last && document.body.classList.contains("in-guide") && (TV.pref("guideKeep") || TV.pref("autoPreview"));
            if (toGuide) { TV.player.setRect(FULL); if (TV.views.guide && TV.views.guide.playing) TV.views.guide.playing(last.id); }
            else if (!visible) { TV.player.stop(); playing = null; markPlaying(); }
            else if (phone() && TV.pref("cornerPreview") === false) { TV.player.stop(); playing = null; markPlaying(); }     // (TiviHome Phone: no picture in the corner)
            else if (TV.PORTRAIT || listMode()) { TV.player.setRect(rectNow()); if (P) pMini(); }     // (the List layout: back in its picture; TiviHome Phone: in the corner)
        }, function onZap(c) { playing = c; });
    }
    function select(id) {
        for (var i = 0; i < cards.items.length; i++) if (cards.items[i].id === id) { cards.focus(i, true); showInfo(cards.items[i]); return; }
    }

    /* ---------- menus ---------- */
    /* A channel renamed from its menu ("": the provider's name again): the chips, the cards and the header follow */
    function renamed(ch, v) {
        var id = ch.id, had = !!ch.orig;
        if (!v && !had) return;
        D.renameChannel(ch.variants ? ch.variants.map(function (x) { return x.id; }) : id, v);
        var now = D.channel(id);
        TV.toast(now && now.orig ? T("Now “{name}”", { name: now.name }) : T("The provider's name is back"));
        cats = categories(); buildChips(); paintChips(); loadCategory(id);
        if (TV.pushShelf) TV.pushShelf();                    // APL Launcher's Last Channel and channel row
    }
    function channelMenu(ch) {
        var fav = D.isFav(ch.id), inFav = cats[catIndex] && cats[catIndex].id === "fav";
        var items = [
            { label: fav ? T("Remove from Favorites") : T("Add to Favorites"), icon: fav ? "starLine" : "star", run: function () {
                var on = D.toggleFav(ch.id);
                TV.toast(on ? T("“{name}” added to Favorites", { name: ch.name }) : T("“{name}” removed from Favorites", { name: ch.name }));
                cats = categories(); buildChips(); paintChips();
                if (inFav) loadCategory(); else { cards.refresh(); showInfo(cards.current()); }
            } },
            { label: T("Full Screen"), icon: "tv", run: function () { fullScreen(ch); } }
        ].concat(TV.multiview.items(ch)).concat(TV.rec ? TV.rec.items(ch, null) : []);      // (2.0, #80) record it
        items.splice(1, 0, { label: T("Add to a Group"), icon: "plus", run: function () { groupMenu(ch); } },
                              { label: T("TV Guide for This Channel"), icon: "list", run: function () { guideMenu(ch); } },
                              // your own name for it, everywhere (issue #6); the provider's typed back: no name of yours
                              { label: T("Rename"), icon: "pencil", run: function () {
                                  TV.prompt({ title: T("Rename"), value: ch.name, placeholder: ch.orig || ch.name, onDone: function (v) {
                                      renamed(ch, v === (ch.orig || ch.name) ? "" : v);
                                  } });
                              } });
        if (ch.orig) items.splice(4, 0, { label: T("Provider's Name: {name}", { name: ch.orig }), icon: "restart", run: function () { renamed(ch, ""); } });
        var az = TV.pref("chanOrder") === "az";            // A to Z: no order of yours to change
        if (inFav && fav && !az) {
            items.push({ label: T("Move Up"), icon: "chevron", run: function () { if (D.moveFav(ch.id, -1)) loadCategory(ch.id); } });
            items.push({ label: T("Move Down"), icon: "chevron", run: function () { if (D.moveFav(ch.id, 1)) loadCategory(ch.id); } });
        }
        var curCat = cats[catIndex];
        if (curCat && curCat.mine) {
            var gid = curCat.id.replace(/^grp:/, "");
            items.push({ label: T("Remove from “{group}”", { group: curCat.name }), icon: "trash", run: function () { D.toggleChanGroup(gid, ch.id); afterGroups(); } });
            if (!az) {
                items.push({ label: T("Move Up"), icon: "chevron", run: function () { if (D.moveInChanGroup(gid, ch.id, -1)) loadCategory(ch.id); } });
                items.push({ label: T("Move Down"), icon: "chevron", run: function () { if (D.moveInChanGroup(gid, ch.id, 1)) loadCategory(ch.id); } });
            }
        }
        // hidden: the card goes, the next one takes its place (in Favorites or a group of yours it stays, with Show Again)
        items.push(TV.channelHideItem(ch, function () {
            var list = cards.items, i = list.indexOf(ch), next = list[i + 1] || list[i - 1];
            cats = categories(); buildChips(); paintChips();
            loadCategory(inFav || (curCat && curCat.mine) ? ch.id : next && next.id);
        }));
        if (ch.variants && ch.variants.length > 1) items.push({ label: T("Quality"), icon: "quality", run: function () {
            TV.menu(T("Quality"), ch.variants.map(function (v) {
                return { label: (v.q || T("Standard")) + "  ·  " + (v.raw || v.name), check: playing && playing.id === v.id, run: function () { fullScreen(v); } };
            }));
        } });
        TV.menu(ch.num + "  " + ch.name, items);
    }
    /* The channel's TV guide: automatic, a channel of the provider's guide, or another channel's programmes */
    function guideMenu(ch) {
        var cur = TV.epg.chosen(ch), S = TV.smart;
        function done(msg) { TV.toast(msg); if (cards) { cards.refresh(); showInfo(cards.current()); } }
        var items = [{ label: T("Automatic"), check: !cur, run: function () { TV.epg.setChannelGuide(ch, null); done(T("TV guide: automatic")); } }];
        if (TV.epg.hasGuideList()) items.push({ label: T("Find It in the Guide"), icon: "search", check: !!(cur && cur.id), run: function () {
            TV.prompt({ title: T("Find It in the Guide"), value: ch.name, onDone: function (q) {
                var found = TV.epg.guideSearch(q);
                if (!found.length) { TV.toast(T("Nothing in the guide for “{q}”", { q: q })); return; }
                TV.menu(T("TV Guide for This Channel"), found.map(function (g) {
                    return { label: g.name + (g.name !== g.id ? "  ·  " + g.id : ""), check: !!(cur && cur.id === g.id), run: function () {
                        TV.epg.setChannelGuide(ch, { src: g.src, id: g.id });
                        TV.toast(T("Updating the TV guide…"));
                        TV.epg.loadAll(true).then(function () { done(T("TV guide updated")); });
                    } };
                }));
            } });
        } });
        items.push({ label: T("Same as Another Channel"), icon: "tv", check: !!(cur && cur.ch), run: function () {
            // channels with programmes whose name looks like this one (the HD version of a 4K channel…)
            var me = S.fold(ch.name).replace(/\b(uhd|fhd|hd|sd|4k|hevc|backup|raw)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim(), first = me.split(" ")[0] || me, list = [];
            (D.catalog() ? D.catalog().live.chans : []).forEach(function (c) {
                if (c.id === ch.id || list.length >= 200 || !TV.epg.has(c)) return;
                var f = S.fold(c.name);
                if (first && f.indexOf(first) >= 0) list.push(c);
            });
            list.sort(function (a, b) { return Math.abs(a.name.length - ch.name.length) - Math.abs(b.name.length - ch.name.length); });
            if (!list.length) { TV.toast(T("No channel with a guide has a name like this one.")); return; }
            TV.menu(T("Same as Another Channel"), list.slice(0, 40).map(function (c) {
                var p = TV.epg.now(c);
                return { label: c.name + (p && p.cur ? "  ·  " + p.cur[2] : ""), check: !!(cur && cur.ch === c.id), run: function () { TV.epg.setChannelGuide(ch, { ch: c.id }); done(T("TV guide: the one of {name}", { name: c.name })); } };
            }));
        } });
        TV.menu(T("TV Guide for This Channel"), items);
    }
    /* Your groups: add the channel to one, or to a new one */
    function groupMenu(ch) {
        var items = D.chanGroups().map(function (g) {
            var on = g.ids.indexOf(ch.id) >= 0;
            return { label: g.name, check: on, run: function () {
                var now = D.toggleChanGroup(g.id, ch.id);
                TV.toast(now ? T("“{name}” added to {group}", { name: ch.name, group: g.name }) : T("“{name}” removed from {group}", { name: ch.name, group: g.name }));
                afterGroups(ch.id);
            } };
        });
        items.push({ label: T("New Group"), icon: "plus", run: function () {
            TV.prompt({ title: T("New Group"), placeholder: T("Sport, Kids, News…"), onDone: function (v) {
                var id = D.addChanGroup(v);
                D.toggleChanGroup(id, ch.id);
                TV.toast(T("“{name}” added to {group}", { name: ch.name, group: v }));
                afterGroups(ch.id);
            } });
        } });
        TV.menu(T("Add to a Group"), items);
    }
    function groupChipMenu(c) {
        var gid = c.id.replace(/^grp:/, "");
        TV.menu(c.name, [
            { label: T("Rename"), icon: "keyboard", run: function () { TV.prompt({ title: T("Rename"), value: c.name, onDone: function (v) { D.renameChanGroup(gid, v); afterGroups(); } }); } },
            { label: T("Delete the Group"), icon: "trash", danger: true, run: function () {
                TV.alert({ title: T("Delete “{group}”?", { group: c.name }), message: T("Its channels stay in their categories."), buttons: [
                    { label: T("Cancel") }, { label: T("Delete"), danger: true, run: function () { D.deleteChanGroup(gid); afterGroups(); } }] });
            } }
        ]);
    }
    function afterGroups(keepId) {
        var cur = cats[catIndex] && cats[catIndex].id;
        cats = categories();
        var found = -1;
        for (var i = 0; i < cats.length; i++) if (cats[i].id === cur) { found = i; break; }
        if (found < 0) { catIndex = Math.min(catIndex, cats.length - 1); buildChips(); paintChips(); loadCategory(); return; }
        catIndex = found; buildChips(); paintChips();
        if (String(cur).indexOf("grp:") === 0) loadCategory(keepId); else { cards.refresh(); showInfo(cards.current()); }
    }
    /* A typed number: the channel with it in the playlist being watched first (two playlists both have a 3), then in any */
    function findNumber(n, src) {
        var cat = D.catalog(), l = cat ? cat.live.chans : [], any = null;
        for (var i = 0; i < l.length; i++) if (l[i].num === n) { if (!src || l[i].src === src) return l[i]; any = any || l[i]; }
        return any;
    }

    /* ---------- the List layout's keys ----------
       The column of categories: ▲ ▼ through them (their channels come a moment later), ▲ at the top: Sort By, then the
       search, ◀ all the way up, ▶ to the channels. The channels: ▲ ▼ through them, ◀ back to the categories, ▲ at the first one: the tabs. */
    function toList() {
        clearTimeout(chipTimer);
        if (cats[catIndex] && shownCat !== cats[catIndex].id) loadCategory();
        if (!cards.items.length) { TV.sound.edge(); return; }
        lens = false; sortF = false; zone = "cards"; cards.setActive(true); paintChips(); TV.sound.tick();
    }
    /* a category in the column, its channels a moment later */
    function toCat(i) {
        lens = false; sortF = false; catIndex = i; TV.sound.tick(); paintChips();
        clearTimeout(chipTimer);
        chipTimer = setTimeout(function () { loadCategory(); }, 380);
    }
    /* an arrow held in the List layout's column: 1 category at each repeat, 2 after a second and a half, 4 after three
       seconds (700 categories), the last one reached exactly. Only the column: a category's channels go one by one (each
       line drawn on the way, its logo too: farther jumps made a weak TV's list stutter, measured with the CPU 6x slower) */
    function stride() { var ms = TV.heldMs ? TV.heldMs() : 0; return ms > 3000 ? 4 : ms > 1500 ? 2 : 1; }
    function listKey(code) {
        var K = TV.KEY;
        if (zone === "chips") {
            if (lens) {                                     // the search
                if (code === K.DOWN) { lens = false; sortF = true; TV.sound.tick(); paintChips(); return true; }
                if (code === K.RIGHT) { toList(); return true; }
                if (code === K.UP) return false;
                if (code === K.LEFT) TV.sound.edge();
                return code === K.LEFT;
            }
            if (sortF) {                                    // Sort By
                if (code === K.UP) { sortF = false; lens = true; TV.sound.tick(); paintChips(); return true; }
                if (code === K.DOWN) { if (cats.length) { sortF = false; TV.sound.tick(); paintChips(); } else TV.sound.edge(); return true; }
                if (code === K.RIGHT) { toList(); return true; }
                if (code === K.LEFT) TV.sound.edge();
                return code === K.LEFT;
            }
            if (code === K.UP || code === K.DOWN) {
                if (code === K.UP && catIndex === 0) { sortF = true; TV.sound.tick(); paintChips(); return true; }      // (its channels still come)
                var n = Math.max(0, Math.min(cats.length - 1, catIndex + (code === K.UP ? -1 : 1) * stride()));
                if (n === catIndex) { TV.sound.edge(); return true; }
                toCat(n);
                return true;
            }
            if (code === K.RIGHT) { toList(); return true; }
            // ◀ in the column: all the way up to its first category; there, to the search
            if (code === K.LEFT) {
                if (catIndex > 0) toCat(0);
                else { lens = true; TV.sound.tick(); paintChips(); }
                return true;
            }
            return false;
        }
        switch (code) {
            case K.UP: return cards.move(-1);                // the first channel: up to the tabs
            case K.DOWN: if (!cards.move(1)) TV.sound.edge(); return true;
            case K.LEFT: lens = false; sortF = false; zone = "chips"; cards.setActive(false); paintChips(); TV.sound.tick(); return true;
            case K.RIGHT: qualityMenu(cards.current()); return true;          // (test build 18/12) ▶: its versions
            case K.PLAY: case K.PLAYPAUSE: if (cards.current()) fullScreen(cards.current()); return true;
        }
        return false;
    }

    /* ---------- (test build 18/12) TiviHome Phone: Live TV as a phone app has it ----------
       First every category one under the other (your playlist at the top, the channels you watched last, All channels,
       Favorites, History), a tap opens one on a page of its own: its channels one under the other with what is on, its
       times and progress. A channel touched plays full screen; back from it, it goes on in a small picture in the corner
       (Settings > Appearance > Channel Preview in the Corner), above the tabs, over whichever page of Live TV you are on;
       touched: full screen again, ✕: it stops. */
    var P = null;
    function phone() { return !!P && TV.PHONE_APP && TV.PORTRAIT && !TV.WIDE; }
    function pBuild() {
        P = { step: "home", pend: null };
        P.root = el("div", "plv");
        P.home = el("div", "plv__home nat-y");
        P.head = el("div", "plv__head");
        P.root.appendChild(P.home); P.root.appendChild(P.head);
        root.appendChild(P.root);
        P.mini = el("div", "plv__mini");
        P.mini.innerHTML = "<div class='plv__minibox'></div><div class='plv__minibar'><span class='plv__minilive'>" + esc(T("LIVE")) + "</span><span class='plv__mininame'></span>" +
            "<span class='plv__minix plv__act' data-act='stop'>" + TV.icon("close", 24) + "</span></div>";
        root.appendChild(P.mini);
    }
    function pSrc() { var v = TV.pref("phoneLiveSrc"); return v && D.sources().some(function (x) { return x.id === v && !x.off; }) ? v : ""; }
    function pSources() { return D.sources().filter(function (x) { return !x.off && x.type !== "free" && x.type !== "stremio" && !(D.isMedia && D.isMedia(x)); }); }
    function pCats() {
        var cat = D.catalog(), adult = TV.pref("showAdult"), sid = pSrc();
        return sortCats((cat ? cat.live.cats : []).filter(function (c) { return (adult || !c.adult) && !c.off && (!sid || srcOfCat(c) === sid); }));
    }
    function pName(c) { return (c.tag ? c.tag + " | " : "") + c.name; }
    function pRow(act, icon, name, n) {
        return "<div class='plv__row plv__act' data-act='" + esc(act) + "'>" + (icon ? "<span class='plv__ric'>" + icon + "</span>" : "") +
            "<span class='plv__rn'>" + esc(name) + "</span>" + (n ? "<span class='plv__rc'>" + n + "</span>" : "") + "<span class='plv__chev'>" + TV.icon("chevron", 26) + "</span></div>";
    }
    function pHome() {
        var h = P.home, srcs = pSources(), sid = pSrc(), cur = sid ? D.sourceOf({ src: sid }) : null;
        var title = cur ? cur.name : srcs.length === 1 ? srcs[0].name : T("All Playlists");
        var html = "<div class='plv__top'><span class='plv__circ plv__act' data-act='search'>" + TV.icon("search", 30) + "</span></div>" +
            "<div class='plv__pl" + (srcs.length > 1 ? " plv__act" : "") + "' data-act='src'><span>" + esc(title) + "</span>" + (srcs.length > 1 ? "<span class='plv__plv'>" + TV.icon("chevron", 26) + "</span>" : "") + "</div>";
        var rec = D.recentChannels().slice(0, 12);
        if (rec.length) html += "<div class='plv__h'>" + esc(T("Recently Watched")) + "</div><div class='plv__recent nat-x'><div class='plv__recin'></div></div>";
        var all = 0, cats = pCats();
        cats.forEach(function (c) { all += c.count || 0; });
        html += "<div class='plv__list'>" + pRow(sid ? "cat:accall:" + sid : "cat:all", TV.icon("tv", 28), T("All Channels"), all) +
            pRow("cat:fav", TV.icon("star", 28), T("Favorites"), D.favIds().length) + pRow("cat:recent", TV.icon("clock", 28), T("History"), "") +
            D.chanGroups().map(function (g) { return pRow("cat:grp:" + g.id, TV.icon("tv", 28), g.name, g.ids.length); }).join("") +
            cats.map(function (c) { return pRow("cat:" + c.id, "", pName(c), c.count); }).join("") + "</div>";
        var keep = h.scrollTop;
        h.innerHTML = html;
        var rin = h.querySelector(".plv__recin");
        if (rin) rec.forEach(function (ch) {
            var card = el("div", "plv__rec plv__act"), lg = el("div", "plv__reclogo"), n = TV.epg.now(ch), cu = n && n.cur;
            card.setAttribute("data-act", "play:" + ch.id);
            TV.logoBox(lg, ch);
            var pic = el("div", "plv__recpic"); pic.appendChild(lg);
            if (cu) pic.appendChild(el("i", "plv__recbar", "<b style='width:" + Math.round(TV.epg.progress(cu) * 100) + "%'></b>"));
            card.appendChild(pic);
            card.appendChild(el("div", "plv__recn", esc(ch.name)));
            card.appendChild(el("div", "plv__recp", esc(cu ? cu[2] : T("Live"))));
            rin.appendChild(card);
        });
        h.scrollTop = keep;
    }
    function pHead(c) {
        var guide = TV.shell && TV.shell.hasTab && TV.shell.hasTab("guide");
        P.head.innerHTML = "<div class='plv__ctop'><span class='plv__circ plv__act' data-act='back'>" + TV.icon("back", 30) + "</span><span class='plv__ctitle'>" + esc(c ? pName(c) : "") + "</span>" +
            "<span class='plv__circ plv__act' data-act='search'>" + TV.icon("search", 30) + "</span></div>" +
            "<div class='plv__tools'>" + (guide ? "<div class='plv__seg'><span class='is-on'>" + esc(T("Channels")) + "</span><span class='plv__act' data-act='guide'>" + esc(T("Guide")) + "</span></div>" : "<div class='plv__count'>" + esc(T("{n} channels", { n: cards.items.length })) + "</div>") +
            "<span class='plv__pill plv__act' data-act='sort'>" + TV.icon("sort", 28) + "<span>" + esc(pSortName()) + "</span></span></div>";
    }
    var P_SORT = [["list", "Provider Order"], ["az", "Name"], ["num", "Number"]];
    function pSortId() { var v = TV.pref("phoneChSort"); return v === "az" || v === "num" ? v : "list"; }
    function pSortName() { var id = pSortId(); return T(P_SORT.filter(function (x) { return x[0] === id; })[0][1]); }
    function pSort(items) {
        var how = pSortId();
        if (how === "list") return items;
        return items.slice().sort(function (a, b) { return how === "num" ? (+a.num || 1e9) - (+b.num || 1e9) : fold(a.name).localeCompare(fold(b.name), undefined, { numeric: true }); });
    }
    function pOpen(id) {
        var at = idOf(id);
        if (at < 0) {
            var c = null;
            if (id.indexOf("accall:") === 0) c = { id: id, name: T("All Channels"), count: 0 };
            else { var cat = D.catalog(); (cat ? cat.live.cats : []).forEach(function (x) { if (x.id === id) c = x; }); }
            if (!c) return;
            cats.push(c); at = cats.length - 1;
        }
        catIndex = at; zone = "cards";
        loadCategory();
        cards.setActive(false);
        pHead(cats[catIndex]);
        pStep("cat");
    }
    function pStep(s) {
        P.step = s;
        root.classList.toggle("plv-cat", s === "cat");
        root.classList.toggle("plv-home", s !== "cat");
        if (s !== "cat") pHome();
        pMini();
    }
    function pShow() {
        if (!phone()) { root.classList.remove("plv-cat", "plv-home", "is-plv"); return; }
        root.classList.add("is-plv");
        pStep(P.step === "cat" && cats[catIndex] ? "cat" : "home");
        if (P.step === "cat") pHead(cats[catIndex]);
    }
    function pCorner() {
        var w = Math.round(TV.PW * 0.47), h = Math.round(w * 9 / 16), H = global.innerHeight || 1500;
        return [TV.PW - 26 - w, H - TV.barRoom() - 18 - 66 - h, w, h];
    }
    function pMini() {
        if (!P) return;
        var on = phone() && visible && !!current() && !TV.osd.isOpen() && !(TV.multiview && TV.multiview.isOpen()) && TV.pref("cornerPreview") !== false;
        P.mini.classList.toggle("is-on", on);
        var r = on ? pCorner() : null;
        if (on) {
            var b = root.getBoundingClientRect();
            P.mini.style.left = (r[0] - b.left) + "px"; P.mini.style.top = (r[1] - b.top) + "px"; P.mini.style.width = r[2] + "px";
            P.mini.querySelector(".plv__minibox").style.height = r[3] + "px";
            P.mini.querySelector(".plv__mininame").textContent = playing ? playing.name : "";
        }
        // the page has a hole there, where the channel shows (it plays under the page)
        [root.querySelector(".lv__scrim"), P.root, cardsBox].forEach(function (e) {
            if (!e) return;
            if (!r) { e.style.webkitClipPath = e.style.clipPath = ""; return; }
            var bb = e.getBoundingClientRect(), x1 = r[0] - bb.left, y1 = r[1] - bb.top, x2 = x1 + r[2], y2 = y1 + r[3], px = function (x, y) { return x + "px " + y + "px"; };
            var poly = "polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, " + [px(x1, y1), px(x1, y2), px(x2, y2), px(x2, y1), px(x1, y1)].join(", ") + ", 0 0)";
            e.style.webkitClipPath = e.style.clipPath = poly;
        });
    }
    function pAct(a) {
        var act = a.getAttribute("data-act") || "";
        if (act === "search") { TV.openSearch(); return; }
        if (act === "back") { pStep("home"); return; }
        if (act === "stop") { TV.player.stop(); playing = null; markPlaying(); pMini(); return; }
        if (act === "guide") { if (TV.shell && TV.shell.openTab) TV.shell.openTab("guide"); return; }
        if (act === "sort") {
            var cur = pSortId();
            TV.menu(T("Sort By"), P_SORT.map(function (o) {
                return { label: T(o[1]), check: o[0] === cur, focus: o[0] === cur, run: function () { TV.setPref("phoneChSort", o[0]); loadCategory(); cards.setActive(false); pHead(cats[catIndex]); } };
            }));
            return;
        }
        if (act === "src") {
            var sid = pSrc();
            TV.menu(T("Playlists"), [{ id: "", name: T("All Playlists") }].concat(pSources()).map(function (x) {
                return { label: x.name, check: x.id === sid, focus: x.id === sid, run: function () { TV.setPref("phoneLiveSrc", x.id); P.home.scrollTop = 0; pHome(); } };
            }));
            return;
        }
        if (act.indexOf("cat:") === 0) { pOpen(act.slice(4)); return; }
        if (act.indexOf("play:") === 0) { var ch = D.channel(act.slice(5)); if (ch) fullScreen(ch, D.recentChannels()); return; }
    }

    /* ---------- the screen ---------- */
    var view = {
        show: function () {
            if (!built) build();
            visible = true;
            document.body.classList.add("in-live");
            var reshaped = shapeCards();             // (first: the List layout or the cards, which the categories follow)
            cats = categories();
            var want = TV.pref("liveCat");
            if (want === "fav" && !D.favIds().length) want = null;
            // Favorites, or your first category (after Categories, Favorites, Recent and All Channels)
            catIndex = D.favIds().length ? idOf("fav") : Math.min(idOf("all") + 1, cats.length - 1);
            for (var i = 0; i < cats.length; i++) if (cats[i].id === want) { catIndex = i; break; }
            buildChips();
            zone = "cards";
            paintChips();
            if (reshaped) cards.refresh();
            loadCategory(TV.pref("lastChannel"));
            // the List layout: a channel still playing (back from the Guide, a video in the corner) goes into its picture
            if (listMode() && current() && !TV.osd.isOpen() && !TV.multiview.isOpen()) TV.player.setRect(rectNow());
            if (P) pShow();
            this.blur();
        },
        hide: function (next) {
            visible = false;
            clearTimeout(previewTimer);
            document.body.classList.remove("in-live");
            // To the TV Guide: the channel goes on behind it, without stopping (js/guide.js takes it over)
            if (next === "guide" && current()) return;
            if (!TV.osd.playing() && !TV.multiview.isOpen()) { TV.player.stop(); playing = null; markPlaying(); }     // (a channel in the corner goes on)
        },
        enter: function () { lens = false; zone = cards.items.length ? "cards" : "chips"; cards.setActive(zone === "cards"); paintChips(); schedulePreview(cards.current()); },
        blur: function () { cards.setActive(false); paintChips(); },
        /* (2.1.2) a tap (js/touch.js byTile): the focus straight to the category or the channel it touches. It walked
           there with the arrows, one channel at a time up the list, at most 60: from a channel far down, a tap on a
           category did nothing, and it took several taps (an iPhone); each channel on the way was also asked for */
        pointAt: function (el) {
            if (!built) return false;
            if (P && phone()) { var act = el.closest && el.closest(".plv__act"); if (act && root.contains(act)) { P.pend = act; return true; } P.pend = null; }
            if (listMode()) {
                if (sideLens.contains(el)) { if (zone !== "chips" || !lens) { clearTimeout(chipTimer); zone = "chips"; lens = true; sortF = false; cards.setActive(false); paintChips(); } return true; }
                if (sideSort.contains(el)) { if (zone !== "chips" || !sortF) { zone = "chips"; lens = false; sortF = true; cards.setActive(false); paintChips(); } return true; }
                for (var s in sideList.cards) if (sideList.cards[s] && sideList.cards[s].contains(el)) {
                    if (zone !== "chips" || lens || sortF || catIndex !== +s) { clearTimeout(chipTimer); zone = "chips"; lens = false; sortF = false; catIndex = +s; cards.setActive(false); paintChips(); }
                    return true;
                }
            }
            for (var i = 0; i < chipEls.length; i++) if (chipEls[i] && chipEls[i].contains(el)) {
                if (zone !== "chips" || catIndex !== i) { clearTimeout(chipTimer); zone = "chips"; catIndex = i; cards.setActive(false); paintChips(); }
                return true;
            }
            if (!cardsBox.contains(el)) return false;
            var at = -1;
            for (var k in cards.cards) if (cards.cards[k] && cards.cards[k].contains(el)) { at = +k; break; }
            if (at < 0) return false;
            if (zone !== "cards") { zone = "cards"; cards.setActive(true); paintChips(); }
            if (at !== cards.index) cards.focus(at);
            return true;
        },
        key: function (code) {
            var K = TV.KEY, d = TV.digit(code);
            if (d >= 0) { TV.osd.number(d, function (num) { var at = cards && cards.current && cards.current(), ch = findNumber(num, at && at.src); if (ch) { select(ch.id); fullScreen(ch); } else TV.toast(T("No channel {n}", { n: num })); }); return true; }
            if (code === K.CH_UP || code === K.CH_DOWN) { lens = false; zone = "cards"; cards.setActive(true); paintChips(); if (!cards.move(code === K.CH_UP ? -1 : 1)) TV.sound.edge(); return true; }
            if (listMode()) return listKey(code);
            if (zone === "chips") {
                if (code === K.LEFT || code === K.RIGHT) {
                    if (lens) { if (code === K.LEFT) TV.sound.edge(); else { lens = false; TV.sound.tick(); paintChips(); } return true; }
                    var n = catIndex + (code === K.LEFT ? -1 : 1);
                    if (n < 0 && lensEl) { lens = true; clearTimeout(chipTimer); TV.sound.tick(); paintChips(); return true; }
                    if (n < 0 || n >= cats.length) { TV.sound.edge(); return true; }
                    catIndex = n; TV.sound.tick(); paintChips();
                    clearTimeout(chipTimer);
                    chipTimer = setTimeout(function () { loadCategory(); }, 380);
                    return true;
                }
                if (code === K.DOWN) { if (cards.items.length) { lens = false; zone = "cards"; cards.setActive(true); paintChips(); TV.sound.tick(); } else TV.sound.edge(); return true; }
                if (code === K.UP) return false;
                return true;
            }
            if (cards.vert && (code === K.UP || code === K.DOWN || code === K.LEFT || code === K.RIGHT)) {     // the channels one under the other
                if (code === K.DOWN) { if (!cards.move(1)) TV.sound.edge(); return true; }
                if (code === K.UP) { if (!cards.move(-1)) { zone = "chips"; cards.setActive(false); paintChips(); TV.sound.tick(); } return true; }
                TV.sound.edge(); return true;
            }
            switch (code) {
                case K.LEFT: if (!cards.move(-1)) TV.sound.edge(); return true;
                case K.RIGHT: if (!cards.move(1)) TV.sound.edge(); return true;
                case K.UP: zone = "chips"; cards.setActive(false); paintChips(); TV.sound.tick(); return true;
                case K.DOWN: TV.sound.edge(); return true;
                case K.PLAY: case K.PLAYPAUSE: if (cards.current()) fullScreen(cards.current()); return true;
            }
            return false;
        },
        ok: function () {
            if (P && P.pend) { var pa = P.pend; P.pend = null; pAct(pa); return; }
            if (phone() && zone === "cards" && cards.current()) { fullScreen(cards.current()); return; }      // (TiviHome Phone: a tap, full screen)
            if (listMode() && zone === "chips" && sortF) { sortMenu(); return; }
            if (zone === "chips" && lens) { if (listMode()) catSearch(); else TV.openSearch(); return; }
            if (zone === "chips" && cats[catIndex] && cats[catIndex].id === "pick") {
                var cur = TV.pref("liveCat");
                pickCategory(cur, function (c) {
                    for (var i = 0; i < cats.length; i++) if (cats[i].id === c.id) { catIndex = i; break; }
                    loadCategory();
                    zone = cards.items.length ? "cards" : "chips"; cards.setActive(zone === "cards"); paintChips();
                }, cats.filter(function (x) { return x.id === "fav" || x.id === "recent" || x.id === "all" || x.mine || isPinned(x); }));
                return;
            }
            if (zone === "chips" && cats[catIndex] && cats[catIndex].acc) { toggleAcc(cats[catIndex].acc); return; }
            if (zone === "chips") { clearTimeout(chipTimer); loadCategory(); if (cards.items.length) { zone = "cards"; cards.setActive(true); paintChips(); } return; }
            var ch = cards.current();
            // (iPhone 08/12) upright: a channel plays first in the picture at the top, as phone apps do; the same one again: full screen
            // (the List layout on a tablet too: a tap plays it in the picture at the right, a second one full screen)
            // (test build 17/12) Automatic Preview off: OK plays it in the preview first, OK again full screen
            if (ch && (TV.PORTRAIT || (listMode() && TV.PHONE) || !TV.pref("autoPreview")) && !(playing && playing.id === ch.id && TV.player.state() !== "NONE")) { clearTimeout(previewTimer); playChannel(ch, rectNow()); return; }
            if (ch) fullScreen(ch);
        },
        canHold: function () { return zone === "cards" ? !!cards.current() : zone === "chips" && !lens && !sortF && !!(cats[catIndex] && (cats[catIndex].kind || cats[catIndex].mine)); },
        longOk: function () {
            if (zone === "chips" && !lens && cats[catIndex] && cats[catIndex].mine) { groupChipMenu(cats[catIndex]); return; }
            if (zone === "chips" && !lens) {                 // OK held on a category: pin it to the front (#48), hide it, or its whole country
                var hc = cats[catIndex];
                TV.categoryMenu(hc, function () {
                    var keep = hc && hc.id;
                    cats = categories();
                    catIndex = Math.min(catIndex, cats.length - 1);
                    for (var i = 0; i < cats.length; i++) if (cats[i].id === keep) { catIndex = i; break; }
                    buildChips(); paintChips(); loadCategory();
                }, [{ label: isPinned(hc) ? T("Unpin") : T("Pin to the Front"), icon: "pin", run: function (done) {
                    var on = !isPinned(hc);
                    setPinned(hc, on);
                    TV.toast(on ? T("“{name}” is pinned to the front", { name: hc.name }) : T("“{name}” is no longer pinned", { name: hc.name }));
                    done();
                } }].concat(canMove(hc, -1) ? [{ label: T("Move Up"), icon: "sort", run: function (done) { if (moveCat(hc, -1)) done(); } }] : [],
                            canMove(hc, 1) ? [{ label: T("Move Down"), icon: "sort", run: function (done) { if (moveCat(hc, 1)) done(); } }] : []));
                return;
            }
            var ch = cards.current(); if (ch) channelMenu(ch);
        },
        refresh: function () {
            if (!visible || TV.osd.isOpen() || TV.multiview.isOpen() || !cards) return;
            TV.uncalm(refreshJob);
            refreshJob = TV.calm(function () {
                if (!visible || TV.osd.isOpen() || TV.multiview.isOpen()) return;
                if (TV.mark) TV.mark("refresh");
                for (var k in cards.cards) if (cards.cards[k]._update) cards.cards[k]._update();
                if (infoFor === cards.current()) showInfo(cards.current());
            }, 500);
        },
        /* Back (#47, as in TiviMate): deep in a list, to its first channel; there, to All Channels; then out as before */
        backHandled: function () {
            if (P && phone() && P.step === "cat") { pStep("home"); TV.sound.back(); return true; }     // (TiviHome Phone: back to the categories)
            if (P && phone()) return false;
            if (catQ && zone === "chips") { setCatQ(""); lensLabel(false); TV.sound.tick(); return true; }      // (test build) Back: the search away first
            if (zone === "chips") { zone = "cards"; cards.setActive(true); paintChips(); return true; }
            if (cards.items.length && cards.index > 0) { cards.focus(0); TV.sound.tick(); return true; }
            var all = -1;
            for (var i = 0; i < cats.length; i++) if (cats[i].id === "all") { all = i; break; }
            if (all >= 0 && catIndex !== all) {
                catIndex = all; clearTimeout(chipTimer); paintChips(); loadCategory();
                zone = cards.items.length ? "cards" : "chips"; cards.setActive(zone === "cards"); paintChips(); TV.sound.tick();
                return true;
            }
            return false;
        },
        playChannel: function (ch) { fullScreen(ch); }
    };

    TV.epg.onUpdate(function () { view.refresh(); });
    setInterval(function () { view.refresh(); }, 60000);
    TV.views = TV.views || {};
    TV.views.live = view;
    /* ---------- the provider's replay (catch-up): a past programme played from the provider's archive ----------
       Only for the channels the provider marks (Xtream's tv_archive, an M3U's catchup-days or catchup), within their
       days. Xtream: /timeshift/user/pass/{minutes}/{YYYY-MM-DD:HH-MM}/{id}.ts, in the server's own time. An M3U: its
       catchup type (default with catchup-source and its {utc} {start} {duration}… marks, append, shift, xc,
       flussonic), else an Xtream-like address guessed from the channel's (issue #10). */
    function pad2(n) { return (n < 10 ? "0" : "") + n; }
    function localOff(ms) { return -new Date(ms || Date.now()).getTimezoneOffset() * 60000; }
    function stamp(ms, off) { var d = new Date(ms + off); return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()) + ":" + pad2(d.getUTCHours()) + "-" + pad2(d.getUTCMinutes()); }
    function fill(tpl, start, end) {
        var now = Date.now(), sec = Math.floor(start / 1000), esec = Math.floor(end / 1000), dur = Math.max(60, esec - sec), d = new Date(start), e = new Date(end);
        function fmt(dt, f) {
            return f.replace(/Y/g, dt.getFullYear()).replace(/m/g, pad2(dt.getMonth() + 1)).replace(/d/g, pad2(dt.getDate()))
                    .replace(/H/g, pad2(dt.getHours())).replace(/M/g, pad2(dt.getMinutes())).replace(/S/g, pad2(dt.getSeconds()));
        }
        return String(tpl)
            .replace(/\{(utc|start|utcend|end):([^}]+)\}/g, function (x, k, f) { return fmt(/end/.test(k) ? e : d, f); })
            .replace(/\$\{start\}|\{utc\}|\{start\}/g, sec).replace(/\$\{end\}|\{utcend\}|\{end\}/g, esec)
            .replace(/\$\{now\}|\$\{timestamp\}|\{lutc\}|\{now\}/g, Math.floor(now / 1000))
            .replace(/\{duration:(\d+)\}/g, function (x, k) { return Math.round(dur / (+k || 1)); }).replace(/\$\{duration\}|\{duration\}/g, dur)
            .replace(/\{offset:(\d+)\}/g, function (x, k) { return Math.round((now / 1000 - sec) / (+k || 1)); }).replace(/\$\{offset\}|\{offset\}/g, Math.round(now / 1000 - sec))
            .replace(/\{Y\}/g, d.getFullYear()).replace(/\{m\}/g, pad2(d.getMonth() + 1)).replace(/\{d\}/g, pad2(d.getDate()))
            .replace(/\{H\}/g, pad2(d.getHours())).replace(/\{M\}/g, pad2(d.getMinutes())).replace(/\{S\}/g, pad2(d.getSeconds()));
    }
    /* An Xtream server's replay has two addresses: /timeshift/<user>/<pass>/<min>/<start>/<id>.ts and
       /streaming/timeshift.php?... Some servers answer only one (Reddit: the replay never started; the provider closed
       the first and played the second). The one that played is kept for the playlist (tsFmt), the other is tried at
       once when the first is refused (playCatchup). */
    /* A channel shown as one row for its qualities (HD, FHD, 4K): the replay is often on one of them only (seen: 9665
       with 3 days, its FHD 9666 in the row without any). The version that has it plays the replay. */
    function archOf(ch) {
        if (!ch || ch.arch || !ch.variants) return ch;
        for (var i = 0; i < ch.variants.length; i++) if (ch.variants[i].arch) return ch.variants[i];
        return ch;
    }
    function catchupUrl(ch, start, end, fmt) {
        ch = archOf(ch);
        var src = D.sourceOf(ch), mins = Math.max(1, Math.round((end - start) / 60000));
        if (!src || !ch.arch) return "";
        if (src.type === "xtream" && ch.sid) {
            var off = src.account && typeof src.account.tzOff === "number" ? src.account.tzOff : localOff(start), when = stamp(start, off);
            if ((fmt || src.tsFmt) === "php")
                return src.server + "/streaming/timeshift.php?username=" + encodeURIComponent(src.user) + "&password=" + encodeURIComponent(src.pass) +
                       "&stream=" + ch.sid + "&start=" + when + "&duration=" + mins;
            return src.server + "/timeshift/" + encodeURIComponent(src.user) + "/" + encodeURIComponent(src.pass) + "/" + mins + "/" + when + "/" + ch.sid + ".ts";
        }
        var u = ch.url || "", t = String(ch.cx || "").toLowerCase(), cs = ch.cs || "", sec = Math.floor(start / 1000);
        if (!/^https?:\/\//i.test(u) || t === "none") return "";
        if (t === "shift") return u + (u.indexOf("?") >= 0 ? "&" : "?") + "utc=" + sec + "&lutc=" + Math.floor(Date.now() / 1000);
        if (t === "append") return cs ? u + fill(cs, start, end) : "";
        if (/^(flussonic|fs|flussonic-hls|flussonic-ts)$/.test(t)) {
            var dsec = Math.max(60, Math.floor((end - start) / 1000));
            if (/\/[^\/]+\.m3u8(\?|$)/i.test(u)) return u.replace(/\/([^\/]+)\.m3u8(\?|$)/i, "/$1-" + sec + "-" + dsec + ".m3u8$2");
            return u.replace(/\/(mpegts|[^\/]+\.ts)(\?|$)/i, "/timeshift_abs-" + sec + ".ts$2");
        }
        if (cs) return /^https?:\/\//i.test(cs) ? fill(cs, start, end) : u + fill(cs, start, end);
        // an Xtream panel's M3U (catchup="xc", or nothing said): the address it would have
        var x = /^(https?:\/\/[^\/]+)\/(?:live\/)?([^\/]+)\/([^\/]+)\/(\d+)(?:\.\w+)?(\?.*)?$/i.exec(u);
        return x ? x[1] + "/timeshift/" + x[2] + "/" + x[3] + "/" + mins + "/" + stamp(start, localOff(start)) + "/" + x[4] + ".ts" : "";
    }
    function canCatchup(ch, start) {
        ch = archOf(ch);
        var days = ch && ch.arch ? Math.min(30, ch.arch) : 0, now = Date.now();
        return !!days && start < now - 30000 && start > now - days * 86400000 && !!catchupUrl(ch, start, start + 3600000);
    }
    // p: [start, end, title]; played like a movie (seeking, pause), from its start
    function playCatchup(ch, p, onClose) {
        var url = catchupUrl(ch, p[0], p[1]);
        if (!url) { TV.toast(T("This channel has no replay.")); return; }
        TV.log("replay: " + ch.name + " from " + new Date(p[0]).toISOString());
        var day = new Date(p[0]).toLocaleDateString(TV.locale, { weekday: "long", day: "numeric", month: "long" });
        // an Xtream server's other replay address, tried at once if this one is refused; the one that plays is kept
        var ac = archOf(ch), src = D.sourceOf(ac), alts = [];
        if (src && src.type === "xtream" && ac.sid) {
            var other = src.tsFmt === "php" ? "path" : "php";
            alts.push({ url: catchupUrl(ch, p[0], p[1], other), fmt: other });
        }
        TV.osd.vod({ url: url, item: { id: "replay:" + ch.id, name: p[2] || ch.name, kind: "replay" }, title: p[2] || ch.name, sub: ch.name + " · " + day + " · " + TV.hhmm(p[0]),
                     start: 0, noResume: true, onClose: onClose || function () {}, alts: alts,
                     onAlt: function (a) { TV.log("replay: " + (a.fmt === "php" ? "/streaming/timeshift.php" : "/timeshift/") + " tried, the other address was refused"); },
                     onAltPlays: function (a) { if (src && src.tsFmt !== (a.fmt === "php" ? "php" : undefined)) { D.updateSource(src.id, { tsFmt: a.fmt === "php" ? "php" : "" }); TV.log("replay: this server's address kept"); } } });
    }
    TV.catchup = { url: catchupUrl, can: canCatchup, play: playCatchup, archOf: archOf };

    /* Android: the sound goes on but the picture stays still (Player.java says it after 5 s).
       - The first time on a channel, or just after the box woke up: the channel starts again as it is. Each standby
         of a KickPi box froze the picture once and turned the account to HLS, which its provider does not have.
       - Frozen again within 2 minutes, on an Xtream account's MPEG-TS: HLS for the account's channels (a Fire TV froze
         MPEG-TS channels that were fine in HLS), unless you chose the format yourself in Settings, the account says it
         has no HLS, or HLS already failed with this provider (js/live.js playChannel goes back to MPEG-TS then).
       - Still frozen, or already HLS (a 4K stream a Fire TV Stick cannot keep up with): the channel's next lower
         quality, and 4K no longer comes first on this device. */
    var frozeAt = {};
    TV.player.onVideoStall = function (dropped) {
        var ch = playing;
        TV.log("picture frozen" + (ch ? " on " + ch.name + " " + (ch.q || "") : "") + " (" + dropped + " frames dropped)");
        if (!ch) return;
        var cur = TV.player.current(), rect = (cur && cur.opts && cur.opts.rect) || FULL, now = Date.now();
        var again = frozeAt[ch.id] && now - frozeAt[ch.id] < 120000;
        frozeAt[ch.id] = now;
        if (!again || now - TV.player.backAt() < 60000) { TV.log("picture frozen: " + ch.name + " starts again"); playChannel(ch, rect); return; }
        var src = D.sources().filter(function (s) { return s.id === ch.src; })[0];
        var formats = (src && src.account && src.account.formats) || [];
        // (Automatic) this channel only goes to HLS, the others stay as they are: kept for it (js/data.js chFormats)
        var curUrl = String((cur && cur.url) || "");
        if (src && src.type === "xtream" && !/\.m3u8(\?|$)/i.test(curUrl) && !TV.pref("liveFormatMine") && !TV.pref("noAutoHls") && !D.chNoHls(ch.id) && (!formats.length || formats.indexOf("m3u8") >= 0)) {
            D.setChFormat(ch.id, "m3u8");
            TV.toast(T("Picture frozen: switching to {quality}", { quality: "HLS" }));
            playChannel(ch, rect);
            return;
        }
        var group = null;
        D.channelsIn(ch.cat).forEach(function (x) { if (x.id === ch.id || (x.variants && x.variants.some(function (v) { return v.id === ch.id; }))) group = x; });
        var S = TV.smart, all = (group && group.variants) || [], r = S.qualityRank(ch.q), next = null;
        all.forEach(function (v) { if (!next && v.id !== ch.id && S.qualityRank(v.q) < r) next = v; });
        if (ch.q === "4K" && TV.noUhd) { TV.noUhd(); D.regroup(); }
        if (!next) { takeOver(ch, rect, {}); return; }                                    // (2.0) n°144
        TV.toast(T("Picture frozen: switching to {quality}", { quality: next.q || T("Standard") }));
        playChannel(next, rect);
    };
    /* The channel the player is on right now, opened here (not a replay, a movie or another stream since) */
    function current() { var c = TV.player.current(); return playing && c && c.opts === playOpts ? playing : null; }
    /* (2.1) a phone: a tap on the channel's picture at the top of the page plays it full screen, as YouTube's (it did
       nothing: only OK on its line did) */
    function stageTap(x, y) {
        if (!visible || !(TV.PORTRAIT || listMode())) return false;
        if (phone() && !(current() && P && P.mini.classList.contains("is-on"))) return false;
        var r = rectNow();
        if (x < r[0] || x > r[0] + r[2] || y < r[1] || y > r[1] + r[3]) return false;
        var ch = playing || (cards && cards.current());
        if (!ch) return false;
        TV.sound.select(); TV.haptic("select");
        fullScreen(ch);
        return true;
    }
    /* ---------- Account in use (Settings > Playback) ----------
       A live channel playing from an Xtream account: 10 s after it starts, then again and again, the account says how
       many screens watch with it (every 2 minutes). More than this one (and its picture in the corner): a card at the top right for 9 s,
       asked again 25 s later first, since a channel just left may still count for a moment at the provider. The same
       count is not shown again for 10 minutes; a new screen is. Nothing is asked while nothing plays. */
    var inUse = { ch: null, since: 0, next: 0, shownN: 0, shownAt: 0, busy: false, box: null, hide: null };
    /* (test build 18/12) the account a channel plays from: an Xtream one, or an M3U one whose channels are an Xtream
       panel's (http://server/live/user/pass/123.ts, or /user/pass/123): the notice said nothing for those */
    function accountOf(ch) {
        var src = D.sourceOf(ch);
        if (!src) return null;
        if (src.type === "xtream") return src;
        if (src.type !== "m3u") return null;
        var m = String(ch.url || "").match(/^(https?:\/\/[^\/?#]+)\/(?:live\/)?([^\/?#]+)\/([^\/?#]+)\/\d+(?:\.\w+)?(?:[?#].*)?$/i);
        return m && m[2] !== "live" ? { type: "xtream", id: src.id, name: src.name, server: m[1], user: decodeURIComponent(m[2]), pass: decodeURIComponent(m[3]) } : null;
    }
    function ownScreens() { return 1 + (TV.osd.pip && TV.osd.pip.on() ? 1 : 0); }
    function useTick() {
        var now = Date.now();
        if (!playing || TV.pref("accountWatch") === false || TV.player.state() !== "PLAYING" || (TV.multiview && TV.multiview.isOpen())) { inUse.ch = null; return; }
        if (inUse.ch !== playing) { inUse.ch = playing; inUse.since = now; inUse.next = Math.max(inUse.next, now + 10000); return; }
        if (inUse.busy || now < inUse.next) return;
        var src = accountOf(playing);
        if (!src || !D.accountUse) { inUse.next = now + 180000; inUse.last = { none: "type" }; return; }
        inUse.busy = true;
        D.accountUse(src).then(function (u) {
            inUse.busy = false;
            var own = ownScreens();
            inUse.last = u ? { active: u.active, max: u.max, at: Date.now() } : { none: "provider", at: Date.now() };
            if (!u) { inUse.fails = (inUse.fails || 0) + 1; inUse.next = Date.now() + (inUse.fails > 2 ? 600000 : 60000); return; }
            inUse.fails = 0;
            if (u.active <= own) { inUse.next = Date.now() + 60000; inUse.sure = 0; inUse.shownN = 0; return; }
            if (!inUse.sure) { inUse.sure = 1; inUse.next = Date.now() + 15000; return; }          // asked again first
            inUse.sure = 0; inUse.next = Date.now() + 60000;
            if (u.active <= inUse.shownN && Date.now() - inUse.shownAt < 600000) return;
            inUse.shownN = u.active; inUse.shownAt = Date.now();
            showInUse(src, u);
        });
    }
    function showInUse(src, u) {
        var b = inUse.box;
        if (!b) { b = inUse.box = el("div", "inuse"); document.body.appendChild(b); }
        var full = u.max && u.active >= u.max, bars = "";
        for (var i = 0; i < Math.min(u.max || u.active, 6); i++) bars += "<i" + (i < u.active ? "" : " class='is-off'") + "></i>";
        b.className = "inuse" + (full ? " is-full" : "");
        b.innerHTML = "<div class='inuse__ico'><svg width='36' height='36' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'>" +
            "<rect x='2' y='4' width='14' height='10' rx='2'/><rect x='8' y='10' width='14' height='10' rx='2' class='inuse__front'/></svg></div>" +
            "<div class='inuse__txt'><div class='inuse__t'>" + esc(T("This account is in use")) + "</div>" +
            "<div class='inuse__d'>" + T("Another screen is watching with {name} right now. If both play, the picture may stop.", { name: "<b>" + esc(src.name || "") + "</b>" }) + "</div>" +
            "<div class='inuse__n'>" + bars + "<span>" + esc(u.max ? T("{n} of {max} connections", { n: u.active, max: u.max }) : T("{n} connections", { n: u.active })) + "</span></div></div>" +
            "<div class='inuse__bar'></div>";
        void b.offsetWidth;
        b.classList.add("is-visible");
        clearTimeout(inUse.hide);
        inUse.hide = setTimeout(function () { b.classList.remove("is-visible"); }, 9000);
    }
    setInterval(useTick, 5000);

    TV.live = { onHitches: onHitches, restartNow: restartNow, accountNow: function () { return inUse.last || null; }, stageTap: stageTap, current: current, playingNow: function () { return playing; }, play: function (ch, ctx) { fullScreen(ch, ctx); }, findNumber: findNumber, playChannel: function (ch, rect, url, more) { playChannel(ch, rect, url, more); }, pickCategory: pickCategory, guideMenu: guideMenu, listMode: listMode };
    // a phone turned while Live TV shows: the picture at the top (upright) or behind everything (sideways)
    if (TV.turned) TV.turned(function () {
        if (visible && playing && !TV.osd.isOpen() && !(TV.multiview && TV.multiview.isOpen())) TV.player.setRect(rectNow());
        if (built && shapeCards()) cards.refresh();
        if (built && visible) recat();              // (the List layout is the TV's only: a phone turned changes it)
    });
})(window);
