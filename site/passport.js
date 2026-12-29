/* Passport: the places you want to go and the ones you've been, with the sights you saved there.
   Kept in this browser (localStorage) and shareable as a link (#list=…). Loaded after app.js,
   whose globals (DEST, LAND, BORDERS, current, things, launch, fromCurated, esc, $) it uses. */

const Passport = (() => {
  const KEY = "wheretogo.list.v1";
  const MAX_SHARE = 60;
  let saved = load();          // [{ key, id, name, sub, kind, lat, lon, country, bbox, status, at, sights: [{ name, lat, lon, img, url }] }]
  let shared = null;           // a list opened from someone's link, until it's added or closed
  let tab = "want";
  let toastTimer = 0;

  /* ---------- Storage ---------- */
  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(v) ? v.map(clean).filter(Boolean) : [];
    } catch { return []; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {}
    refreshBadge();
  }

  // Everything read from storage or a link goes through here: strings capped, numbers checked.
  const str = (s, n = 120) => typeof s === "string" ? s.slice(0, n) : "";
  const num = (x, lo, hi) => typeof x === "number" && isFinite(x) && x >= lo && x <= hi;
  function clean(p) {
    if (!p || !str(p.name) || !num(p.lat, -90, 90) || !num(p.lon, -180, 180)) return null;
    const id = DEST_ID(p.id);
    const bb = Array.isArray(p.bbox) && p.bbox.length === 2 && p.bbox.flat().length === 4 && p.bbox.flat().every(x => num(x, -180, 180)) ? p.bbox : null;
    const sights = (Array.isArray(p.sights) ? p.sights : []).slice(0, 12).filter(s => s && str(s.name) && num(s.lat, -90, 90) && num(s.lon, -180, 180))
      .map(s => ({ name: str(s.name), lat: s.lat, lon: s.lon, img: safeUrl(s.img), url: safeUrl(s.url) }));
    return { key: str(p.key, 200) || keyOf(p), id, name: str(p.name), sub: str(p.sub), kind: str(p.kind, 30), lat: p.lat, lon: p.lon,
      country: str(p.country), bbox: bb, status: p.status === "been" ? "been" : "want", at: num(p.at, 0, 9e15) ? p.at : Date.now(), sights };
  }
  // Only links to Wikipedia / Wikimedia are kept, since they're the only ones this site makes.
  function safeUrl(u) {
    if (typeof u !== "string") return "";
    try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)(wikipedia|wikimedia)\.org$/.test(x.hostname) ? x.href : ""; } catch { return ""; }
  }
  // A curated id only counts if it's one of ours; DEST may not be loaded yet when storage is first read.
  function DEST_ID(id) { return typeof id === "string" && /^[a-z0-9-]{1,40}$/.test(id) ? id : null; }

  function keyOf(place) {
    if (place.curated) return "c:" + place.curated.id;
    if (place.id && DEST.some(d => d.id === place.id)) return "c:" + place.id;
    return "p:" + fold(place.name) + "@" + (+place.lat).toFixed(2) + "," + (+place.lon).toFixed(2);
  }
  const find = place => saved.find(p => p.key === keyOf(place));

  function entryFrom(place, status) {
    return { key: keyOf(place), id: place.curated ? place.curated.id : null, name: place.name, sub: place.sub || "", kind: place.kind || "",
      lat: +place.lat, lon: +place.lon, country: place.country || "", bbox: place.bbox || null, status, at: Date.now(), sights: [] };
  }
  // Back to something launch() takes. A curated id brings back its hand-picked sights.
  function placeOf(e) {
    const d = e.id && DEST.find(x => x.id === e.id);
    if (d) return fromCurated(d);
    return { name: e.name, sub: e.sub, kind: e.kind, lat: e.lat, lon: e.lon, country: e.country, bbox: e.bbox };
  }

  /* ---------- Marking the place you're looking at ---------- */
  function setStatus(place, status) {
    const e = find(place);
    if (e && e.status === status) {           // pressing the lit button again takes the place off
      const before = saved.slice();
      saved = saved.filter(p => p !== e);
      save(); syncExplore();
      toast(`Took ${place.name} out of your passport`, () => { saved = before; save(); syncExplore(); });
      return;
    }
    if (e) e.status = status; else saved.unshift(entryFrom(place, status));
    save(); syncExplore();
    toast(status === "been" ? `Stamped: you've been to ${place.name}` : `${place.name} is on your list`);
  }

  function toggleSight(i) {
    const t = things[i];
    if (!t || !current) return;
    let e = find(current);
    if (!e) { e = entryFrom(current, "want"); saved.unshift(e); }
    const at = e.sights.findIndex(s => s.name === t.name);
    if (at >= 0) e.sights.splice(at, 1);
    else e.sights.push({ name: t.name, lat: t.lat, lon: t.lon, img: safeUrl(t.img), url: safeUrl(t.url) });
    save(); syncExplore();
    toast(at >= 0 ? `Unsaved ${t.name}` : `Saved ${t.name}`);
  }

  // The title buttons, the "Visited" stamp and each card's star follow what's saved.
  function syncExplore() {
    if (!current) return;
    const e = find(current);
    document.querySelectorAll("#mark [data-status]").forEach(b => b.setAttribute("aria-pressed", String(!!e && e.status === b.dataset.status)));
    $("title").classList.toggle("visited", !!e && e.status === "been");
    document.querySelectorAll(".card[data-i] .save").forEach(b => {
      const t = things[+b.closest(".card").dataset.i];
      const on = !!(e && t && e.sights.some(s => s.name === t.name));
      b.setAttribute("aria-pressed", String(on));
      b.querySelector(".save-ico").textContent = on ? "★" : "☆";
      b.querySelector(".save-text").textContent = on ? "Saved" : "Save";
    });
  }

  /* ---------- The booklet ---------- */
  const dlg = $("passport");

  function open(mode) {
    if (mode !== "shared") shared = null;
    const list = shared || saved;              // open on a page that has something on it
    if (!list.some(p => p.status === tab) && list.length) tab = tab === "want" ? "been" : "want";
    dlg.hidden = false;
    requestAnimationFrame(() => dlg.classList.add("on"));
    renderBook();
    startGlobe();
    $("ppClose").focus();
  }
  function close() {
    dlg.classList.remove("on");
    dlg.hidden = true;
    stopGlobe();
    if (shared) { shared = null; if (location.hash.startsWith("#list=")) history.replaceState(null, "", location.pathname); }
    $("passportBtn").focus();
  }

  function renderBook() {
    const list = shared || saved;
    const want = list.filter(p => p.status === "want"), been = list.filter(p => p.status === "been");
    $("ppHead").textContent = shared ? "A list someone shared" : "My passport";
    $("ppCount").textContent = `${want.length} to go · ${been.length} visited`;
    $("ppTabs").innerHTML = [["want", "Want to go", want.length], ["been", "Been there", been.length]]
      .map(([k, label, n]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}">${label} <span>${n}</span></button>`).join("");
    const rows = tab === "want" ? want : been;
    $("ppList").innerHTML = rows.length ? rows.map(row).join("") : `<li class="pp-empty">${emptyNote()}</li>`;
    $("ppShare").hidden = !!shared || !saved.length;
    $("ppAddAll").hidden = !shared;
    $("ppLink").hidden = true;
    drawBookGlobe();
  }
  function emptyNote() {
    if (shared) return "Nothing on this page of their list.";
    return tab === "want" ? "Nowhere yet. Fly somewhere and tap <b>Want to go</b>." : "No stamps yet. Tap <b>Been there</b> on a place you've visited.";
  }
  function row(p) {
    const i = (shared || saved).indexOf(p);
    const sights = p.sights.length ? `<small class="pp-sights">★ ${p.sights.map(s => esc(s.name)).join(" · ")}</small>` : "";
    const tools = shared ? "" : `
        <button type="button" class="pp-mini" data-act="move" data-i="${i}">${p.status === "want" ? "Mark been ✓" : "Want to go again"}</button>
        <button type="button" class="pp-mini pp-x" data-act="remove" data-i="${i}" aria-label="Remove ${esc(p.name)}">✕</button>`;
    return `<li class="pp-row ${p.status}" data-i="${i}">
      <span class="pp-pin" aria-hidden="true"></span>
      <span class="pp-what"><b>${esc(p.name)}</b>${p.sub ? `<small>${esc(p.sub)}</small>` : ""}${sights}</span>
      <span class="pp-tools">
        <button type="button" class="pp-go" data-act="go" data-i="${i}">Fly ✈</button>${tools}
      </span>
    </li>`;
  }

  dlg.addEventListener("click", e => {
    if (e.target.closest("[data-close]")) return close();
    const tb = e.target.closest("[data-tab]");
    if (tb) { tab = tb.dataset.tab; renderBook(); return; }
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const list = shared || saved, p = list[+b.dataset.i];
    if (!p) return;
    if (b.dataset.act === "go") { close(); setTimeout(() => launch(placeOf(p)), 60); }
    if (b.dataset.act === "move") { p.status = p.status === "want" ? "been" : "want"; save(); renderBook(); toast(p.status === "been" ? `Stamped ${p.name}` : `${p.name} is back on your list`); }
    if (b.dataset.act === "remove") {
      const before = saved.slice();
      saved = saved.filter(x => x !== p); save(); renderBook();
      toast(`Removed ${p.name}`, () => { saved = before; save(); renderBook(); });
    }
  });
  dlg.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    if (e.key === "Tab") {                       // keep focus inside the booklet
      const f = [...dlg.querySelectorAll("button:not([hidden]), input:not([hidden])")].filter(x => x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  // Pointing at a place turns the little globe to it.
  dlg.addEventListener("pointerover", e => { const r = e.target.closest(".pp-row"); if (r) aimAt((shared || saved)[+r.dataset.i]); });
  dlg.addEventListener("focusin", e => { const r = e.target.closest(".pp-row"); if (r) aimAt((shared || saved)[+r.dataset.i]); });

  /* ---------- Sharing ---------- */
  function encode(list) {
    const p = list.slice(0, MAX_SHARE).map(e => [e.name, r4(e.lat), r4(e.lon), e.status === "been" ? 1 : 0, e.id || "", e.kind || "", e.country || "", e.sub || "",
      e.bbox ? e.bbox.flat().map(r4) : 0, e.sights.map(s => [s.name, r4(s.lat), r4(s.lon)])]);
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, p }));
    let bin = ""; bytes.forEach(b => bin += String.fromCharCode(b));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  const r4 = x => Math.round(x * 1e4) / 1e4;
  function decode(s) {
    try {
      const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
      const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
      if (!j || j.v !== 1 || !Array.isArray(j.p)) return null;
      return j.p.slice(0, MAX_SHARE).map(a => Array.isArray(a) && clean({
        name: a[0], lat: a[1], lon: a[2], status: a[3] === 1 ? "been" : "want", id: a[4] || null, kind: a[5], country: a[6], sub: a[7],
        bbox: Array.isArray(a[8]) && a[8].length === 4 ? [[a[8][0], a[8][1]], [a[8][2], a[8][3]]] : null,
        sights: Array.isArray(a[9]) ? a[9].map(x => Array.isArray(x) ? { name: x[0], lat: x[1], lon: x[2] } : null) : [],
      })).filter(Boolean).map(e => ({ ...e, id: e.id && DEST.some(d => d.id === e.id) ? e.id : null, key: keyOf(e) }));
    } catch { return null; }
  }

  $("ppShare").addEventListener("click", async () => {
    const url = location.origin + location.pathname + "#list=" + encode(saved);
    const box = $("ppLink");
    box.value = url; box.hidden = false;
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) { await navigator.share({ title: "My Where To Go passport", url }); return; }
      await navigator.clipboard.writeText(url);
      toast("Link copied. Anyone with it can see your list.");
    } catch { box.select(); toast("Copy the link below to share your list."); }
  });
  $("ppAddAll").addEventListener("click", () => {
    let added = 0;
    for (const p of shared) {
      const mine = saved.find(x => x.key === p.key);
      if (mine) { const names = new Set(mine.sights.map(s => s.name)); p.sights.forEach(s => names.has(s.name) || mine.sights.push(s)); }
      else { saved.push({ ...p, at: Date.now(), sights: p.sights.slice() }); added++; }
    }
    save();
    shared = null;
    history.replaceState(null, "", location.pathname);
    renderBook();
    toast(added ? `Added ${added} place${added === 1 ? "" : "s"} to your passport` : "You already had all of those");
  });

  /* ---------- The little globe in the booklet ---------- */
  const bc = $("ppGlobe"), bx = bc.getContext("2d");
  const bproj = d3.geoOrthographic().clipAngle(90).precision(.5);
  const bpath = d3.geoPath(bproj, bx);
  let rot = [96, -30], aim = null, spin = null, drag = null, lastT = 0;

  function sizeBook() {
    const dpr = Math.min(2, devicePixelRatio || 1), w = bc.clientWidth || 200;
    bc.width = w * dpr; bc.height = w * dpr;
    bx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bproj.scale(w / 2 - 6).translate([w / 2, w / 2]);
  }
  function drawBookGlobe() {
    if (!LAND || dlg.hidden) return;
    const w = bc.clientWidth || 200;
    bproj.rotate(rot);
    bx.clearRect(0, 0, w, w);
    const sea = bx.createRadialGradient(w * .35, w * .3, w * .05, w / 2, w / 2, w / 2);
    sea.addColorStop(0, "#4a958c"); sea.addColorStop(1, "#1f4d49");
    bx.fillStyle = sea; bx.beginPath(); bpath({ type: "Sphere" }); bx.fill();
    bx.fillStyle = "#f1e2c1"; bx.beginPath(); bpath(LAND); bx.fill();
    bx.strokeStyle = "rgba(43,33,24,.35)"; bx.lineWidth = .5; bx.beginPath(); bpath(BORDERS); bx.stroke();
    bx.strokeStyle = "#2b2118"; bx.lineWidth = .9; bx.beginPath(); bpath(LAND); bx.stroke();
    bx.lineWidth = 2.5; bx.strokeStyle = "#fbf1dc"; bx.beginPath(); bpath({ type: "Sphere" }); bx.stroke();
    pins(bx, bproj, rot, 5.5, shared || saved);
  }
  // Red for want to go, mustard with a ring for been there. Also used on the big globe in flight.
  function pins(g, proj, r, size, list = saved) {
    for (const p of list) {
      if (d3.geoDistance([p.lon, p.lat], [-r[0], -r[1]]) > Math.PI / 2 - .02) continue;
      const [x, y] = proj([p.lon, p.lat]);
      g.beginPath(); g.arc(x, y, size, 0, 7);
      g.fillStyle = p.status === "been" ? "#d9a03c" : "#c4462f"; g.fill();
      g.lineWidth = Math.max(1.5, size * .35); g.strokeStyle = "#fbf1dc"; g.stroke();
      if (p.status === "been") { g.beginPath(); g.arc(x, y, size + 3, 0, 7); g.lineWidth = 1.2; g.strokeStyle = "#2b2118"; g.stroke(); }
    }
  }
  const wrap = x => ((x % 360) + 540) % 360 - 180;
  function aimAt(p) { if (p) aim = [-p.lon, Math.max(-60, Math.min(60, -p.lat))]; }
  function startGlobe() {
    sizeBook();
    if (spin) spin.stop();
    lastT = 0;
    spin = d3.timer(t => {
      const dt = Math.min(64, t - lastT); lastT = t;
      if (drag) return;
      if (aim) {
        const dl = wrap(aim[0] - rot[0]);
        rot = [rot[0] + dl * .08, rot[1] + (aim[1] - rot[1]) * .08];
        if (Math.abs(dl) < .2 && Math.abs(aim[1] - rot[1]) < .2) aim = null;
      } else if (!reduced) rot = [wrap(rot[0] + dt * .006), rot[1]];
      drawBookGlobe();
    });
  }
  function stopGlobe() { if (spin) spin.stop(); spin = null; }
  bc.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, r: rot.slice() }; aim = null; bc.setPointerCapture(e.pointerId); });
  bc.addEventListener("pointermove", e => {
    if (!drag) return;
    rot = [drag.r[0] + (e.clientX - drag.x) * .5, Math.max(-75, Math.min(75, drag.r[1] - (e.clientY - drag.y) * .5))];
    drawBookGlobe();
  });
  bc.addEventListener("pointerup", () => { drag = null; });
  bc.addEventListener("pointercancel", () => { drag = null; });

  /* ---------- Bits ---------- */
  function refreshBadge() {
    const n = saved.length;
    $("passportCount").textContent = n ? `${n} place${n === 1 ? "" : "s"}` : "Start one";
  }
  function toast(msg, undo) {
    const t = $("toast");
    t.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button type="button">Undo</button>` : ""}`;
    t.hidden = false;
    requestAnimationFrame(() => t.classList.add("on"));
    if (undo) t.querySelector("button").onclick = () => { undo(); hideToast(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, undo ? 6000 : 2600);
  }
  function hideToast() { const t = $("toast"); t.classList.remove("on"); setTimeout(() => { if (!t.classList.contains("on")) t.hidden = true; }, 300); }

  $("passportBtn").addEventListener("click", () => open());
  $("mark").addEventListener("click", e => { const b = e.target.closest("[data-status]"); if (b && current) setStatus(current, b.dataset.status); });
  $("cards").addEventListener("click", e => { const b = e.target.closest(".save"); if (b) { e.stopPropagation(); toggleSight(+b.closest(".card").dataset.i); } }, true);
  addEventListener("resize", () => { if (!dlg.hidden) { sizeBook(); drawBookGlobe(); } });
  refreshBadge();

  return {
    // Called once the destinations and the atlas are in: re-key saved places now that DEST is known,
    // and open a shared list if the link carries one.
    ready() {
      saved = saved.map(e => ({ ...e, id: e.id && DEST.some(d => d.id === e.id) ? e.id : null }));
      if (location.hash.startsWith("#list=")) {
        const list = decode(location.hash.slice(6));
        if (list && list.length) { shared = list; open("shared"); }
        else history.replaceState(null, "", location.pathname);
      }
    },
    cardButton: () => `<button type="button" class="save" aria-pressed="false"><span class="save-ico" aria-hidden="true">☆</span> <span class="save-text">Save</span></button>`,
    syncExplore,
    pins,
  };
})();
