/* Where To Go: search a destination, blast off, land on a map of the top things to do. */

const PHOTON = "https://photon.komoot.io/api/";
const WIKI = "https://en.wikipedia.org/w/api.php";
const FEATURED = ["croatia", "kyoto", "new-york", "iceland", "peru", "paris", "bali", "italy"];
// Photon / OSM country names that differ from the world atlas.
const ATLAS_ALIAS = { "United States": "United States of America", "Czech Republic": "Czechia", "Türkiye": "Turkey",
  "Bosnia and Herzegovina": "Bosnia and Herz.", "Dominican Republic": "Dominican Rep.", "Democratic Republic of the Congo": "Dem. Rep. Congo",
  "Central African Republic": "Central African Rep.", "South Sudan": "S. Sudan", "Solomon Islands": "Solomon Is.", "North Macedonia": "Macedonia",
  "Eswatini": "eSwatini", "The Netherlands": "Netherlands", "Republic of Ireland": "Ireland" };
// Wikipedia pages that are rarely what a visitor wants to see.
const NOT_A_SIGHT = /\b(station|stop|school|university|college|district|neighbou?rhood|commune|municipality|village|town in|city in|capital of|street|road|avenue|highway|motorway|airport|company|hospital|electoral|constituency|football|club|human settlement|census|county|province|region of|department of|arrondissement|ward of|suburb|disambiguation|metro|railway|bus|embassy|ministry|newspaper|band|album|film|politician|footballer|person)\b/i;

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fold = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

let DEST = [], WORLD = null, BORDERS = null, LAND = null;
let busy = false, current = null;

/* ---------- Boot ---------- */
setViewportVars();
addEventListener("resize", () => { if (!busy) setViewportVars(); drawStars(); sizeGlobe(); });
drawStars();

Promise.all([
  fetch("data/destinations.json").then(r => r.json()),
  fetch("data/countries-110m.json").then(r => r.json()),
]).then(([dest, atlas]) => {
  DEST = dest;
  WORLD = topojson.feature(atlas, atlas.objects.countries).features;
  BORDERS = topojson.mesh(atlas, atlas.objects.countries, (a, b) => a !== b);
  LAND = topojson.feature(atlas, atlas.objects.land || atlas.objects.countries);
  renderTags();
  Passport.ready();
  const id = location.hash.slice(1);
  const d = DEST.find(x => x.id === id);
  if (d) setTimeout(() => launch(fromCurated(d)), 400);
});

function setViewportVars() {
  document.documentElement.style.setProperty("--h", innerHeight + "px");
  const stage = $("stage");
  stage.style.height = innerHeight * 3 + "px";
  [...stage.children].forEach(s => s.style.height = innerHeight + "px");
  if (!stage.dataset.up) stage.style.transform = `translateY(${-2 * innerHeight}px)`;
}

/* ---------- Search ---------- */
const input = $("q"), list = $("results");
let options = [], active = -1, photonCtl = null, photonTimer = null;

function renderTags() {
  $("tags").innerHTML = FEATURED.map(id => DEST.find(d => d.id === id)).filter(Boolean)
    .map(d => `<button type="button" class="tag" data-id="${d.id}">${esc(d.name)}</button>`).join("");
  $("tags").addEventListener("click", e => {
    const b = e.target.closest("[data-id]");
    if (b) launch(fromCurated(DEST.find(d => d.id === b.dataset.id)));
  });
}

function fromCurated(d) {
  return { name: d.name, sub: d.tagline, kind: d.kind, lat: d.lat, lon: d.lon, country: d.country, curated: d, bbox: boundsOf(d.things.map(t => [t.lat, t.lon]).concat([[d.lat, d.lon]])) };
}

function curatedMatches(q) {
  const f = fold(q);
  if (!f) return [];
  return DEST.map(d => {
    const names = [d.name, ...d.aliases].map(fold);
    const score = names.some(n => n.startsWith(f)) ? 0 : names.some(n => n.includes(f)) ? 1 : 9;
    return { d, score };
  }).filter(x => x.score < 9).sort((a, b) => a.score - b.score || a.d.name.localeCompare(b.d.name)).slice(0, 6)
    .map(x => ({ type: "curated", place: fromCurated(x.d), label: x.d.name, sub: x.d.kind === "city" ? `City · ${x.d.country || ""}` : x.d.tagline }));
}

input.addEventListener("input", () => {
  const q = input.value.trim();
  options = curatedMatches(q);
  render();
  clearTimeout(photonTimer);
  if (photonCtl) photonCtl.abort();
  if (q.length < 3) return;
  photonTimer = setTimeout(() => searchAnywhere(q), 320);
});

async function searchAnywhere(q) {
  photonCtl = new AbortController();
  const ctl = photonCtl;
  setTimeout(() => ctl.abort(), 6000);
  const url = `${PHOTON}?q=${encodeURIComponent(q)}&limit=8&lang=en` + ["city", "state", "country", "county", "locality", "other"].map(l => `&layer=${l}`).join("");
  try {
    const j = await (await fetch(url, { signal: photonCtl.signal })).json();
    const taken = new Set(options.map(o => fold(o.label)));
    const extra = [];
    for (const f of j.features || []) {
      const p = f.properties, name = p.name;
      if (!name || taken.has(fold(name))) continue;
      taken.add(fold(name));
      const [lon, lat] = f.geometry.coordinates;
      const ext = p.extent; // [minLon, maxLat, maxLon, minLat]
      const sub = [p.state !== name ? p.state : null, p.country !== name ? p.country : null].filter(Boolean).join(", ");
      extra.push({ type: "anywhere", label: name, sub: sub || p.type || "",
        place: { name, sub, kind: p.type, lat, lon, country: p.type === "country" ? name : p.country,
                 bbox: ext ? [[ext[3], ext[0]], [ext[1], ext[2]]] : null } });
      if (extra.length >= 5) break;
    }
    if (input.value.trim() !== q) return;
    options = options.concat(extra);
    render(extra.length ? null : options.length ? null : "No places found. Try another spelling.");
  } catch (e) {
    if (input.value.trim() === q && !options.length) render("Press Launch to search everywhere for “" + q + "”.");
  }
}

function render(note) {
  active = options.length ? 0 : -1;
  if (!options.length && !note) { list.hidden = true; input.setAttribute("aria-expanded", "false"); return; }
  list.innerHTML = options.map((o, i) => `
    <li role="option" id="opt-${i}" data-i="${i}" aria-selected="${i === active}">
      <span class="r-ico ${o.type === "anywhere" ? "any" : ""}">${o.type === "anywhere" ? "📍" : esc(o.label[0])}</span>
      <span><b>${esc(o.label)}</b><small>${esc(o.sub)}</small></span>
      <span class="r-kind">${o.type === "anywhere" ? "Anywhere" : "Top pick"}</span>
    </li>`).join("") + (note ? `<li class="r-note">${esc(note)}</li>` : "");
  list.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

function highlight(i) {
  active = (i + options.length) % options.length;
  list.querySelectorAll("[data-i]").forEach(li => li.setAttribute("aria-selected", +li.dataset.i === active));
  const el = $("opt-" + active);
  if (el) { el.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", el.id); }
}

input.addEventListener("keydown", e => {
  if (list.hidden || !options.length) return;
  if (e.key === "ArrowDown") { e.preventDefault(); highlight(active + 1); }
  if (e.key === "ArrowUp") { e.preventDefault(); highlight(active - 1); }
  if (e.key === "Escape") { list.hidden = true; }
});
list.addEventListener("mousedown", e => e.preventDefault());
list.addEventListener("click", e => {
  const li = e.target.closest("[data-i]");
  if (li) launch(options[+li.dataset.i].place);
});
$("searchForm").addEventListener("submit", e => {
  e.preventDefault();
  if (options[active]) launch(options[active].place);
  else if (input.value.trim()) { clearTimeout(photonTimer); lookUp(input.value.trim()); }
});
// A single geocode for a typed name (Nominatim allows one-off searches, just not autocomplete).
async function lookUp(q) {
  render("Searching for “" + q + "”…");
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=1&accept-language=en&addressdetails=1`;
    const [r] = await (await fetch(url)).json();
    if (!r) { render("Couldn't find “" + q + "”. Try another spelling."); return; }
    const [s, n, w, e] = r.boundingbox.map(Number);
    const name = r.name || r.display_name.split(",")[0];
    launch({ name, sub: [r.address && r.address.state, r.address && r.address.country].filter(x => x && x !== name).join(", "),
      kind: r.addresstype, lat: +r.lat, lon: +r.lon, country: r.addresstype === "country" ? name : r.address && r.address.country, bbox: [[s, w], [n, e]] });
  } catch (e) {
    render("Search is offline right now. Try a featured destination.");
  }
}

input.addEventListener("blur", () => setTimeout(() => { list.hidden = true; }, 150));
input.addEventListener("focus", () => { if (options.length) list.hidden = false; });

/* ---------- The journey ---------- */
async function launch(place) {
  if (busy || !WORLD) return;
  busy = true;
  current = place;
  list.hidden = true;
  input.blur();
  if (place.curated) history.replaceState(null, "", "#" + place.curated.id);
  const thingsP = place.curated ? Promise.resolve(place.curated.things) : fetchSights(place);
  thingsP.catch(() => {}); // handled when the map opens; don't flag it as unhandled mid-flight

  if (reduced) {
    await showExplore(place, thingsP);
    busy = false;
    return;
  }

  const H = innerHeight, stage = $("stage"), rocket = $("rocket");
  document.body.classList.add("launching", "firing");
  rocket.animate([{ transform: "translate(0,0) rotate(0)" }, { transform: "translate(-2px,1px) rotate(-1deg)" }, { transform: "translate(2px,-1px) rotate(1deg)" }, { transform: "translate(0,0)" }],
    { duration: 90, iterations: 9 });
  const smoke = puffs(rocket, 1500);
  await sleep(750);

  stage.dataset.up = "1";
  const climb = rocket.animate([{ transform: "translateY(0)" }, { transform: `translateY(${-1.35 * H}px)` }],
    { duration: 2300, easing: "cubic-bezier(.55,0,.7,.2)", fill: "forwards" });
  const rise = stage.animate([{ transform: `translateY(${-2 * H}px)` }, { transform: "translateY(0)" }],
    { duration: 2700, delay: 250, easing: "cubic-bezier(.6,0,.3,1)", fill: "forwards" });
  setTimeout(() => document.body.classList.add("warp"), 1400);
  await sleep(2400);
  clearInterval(smoke);

  // Globe
  const sky = $("sky");
  sky.hidden = false; sky.style.opacity = 1;
  sizeGlobe();
  $("ticker").textContent = `Now approaching · ${place.name}`;
  requestAnimationFrame(() => sky.classList.add("on"));
  document.body.classList.remove("warp");
  await rise.finished;
  climb.cancel();
  rocket.style.visibility = "hidden";
  document.body.classList.remove("firing");

  await flyGlobe(place, () => showExplore(place, thingsP));
  sky.style.opacity = 0;
  await sleep(600);
  sky.hidden = true; sky.classList.remove("on");
  busy = false;
}

function puffs(rocket, ms) {
  const layer = $("smoke"), end = Date.now() + ms;
  return setInterval(() => {
    if (Date.now() > end) return;
    const g = layer.getBoundingClientRect(), b = rocket.getBoundingClientRect();
    const r = { left: b.left - g.left, width: b.width, bottom: b.bottom - g.top };
    const p = document.createElement("span");
    p.className = "puff";
    p.style.left = r.left + r.width / 2 + (Math.random() - .5) * 20 + "px";
    p.style.top = r.bottom - 4 + "px";
    p.style.setProperty("--dx", (Math.random() - .5) * 160 + "px");
    p.style.setProperty("--dy", 30 + Math.random() * 70 + "px");
    layer.appendChild(p);
    setTimeout(() => p.remove(), 1700);
  }, 55);
}

$("back").addEventListener("click", goHome);
addEventListener("keydown", e => { if (e.key === "Escape" && !$("explore").hidden && !busy) goHome(); });

async function goHome() {
  if (busy) return;
  busy = true;
  history.replaceState(null, "", location.pathname);
  const ex = $("explore"), H = innerHeight, stage = $("stage"), rocket = $("rocket");
  ex.classList.remove("on");
  await sleep(reduced ? 0 : 500);
  ex.hidden = true;
  if (!reduced) {
    rocket.style.visibility = "visible";
    document.body.classList.add("firing");
    const fall = stage.animate([{ transform: "translateY(0)" }, { transform: `translateY(${-2 * H}px)` }],
      { duration: 2000, easing: "cubic-bezier(.45,0,.2,1)", fill: "forwards" });
    rocket.animate([{ transform: `translateY(${-1.3 * H}px)` }, { transform: "translateY(0)" }],
      { duration: 2000, easing: "cubic-bezier(.2,.7,.3,1)" });
    await fall.finished;
    stage.style.transform = `translateY(${-2 * H}px)`;
    fall.cancel();
    document.body.classList.remove("firing");
  } else {
    rocket.style.visibility = "visible";
    stage.style.transform = `translateY(${-2 * H}px)`;
  }
  delete stage.dataset.up;
  stage.getAnimations().forEach(a => a.cancel());
  setViewportVars();
  document.body.classList.remove("launching");
  input.value = ""; options = []; render();
  busy = false;
}

/* ---------- Stars ---------- */
function drawStars() {
  const c = $("stars"), dpr = Math.min(2, devicePixelRatio || 1);
  const w = innerWidth, h = innerHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext("2d");
  g.scale(dpr, dpr);
  const rnd = d3.randomLcg(7);
  for (let i = 0; i < w * h / 2600; i++) {
    const x = rnd() * w, y = rnd() * h, r = rnd() ** 3 * 1.8 + .3;
    g.fillStyle = rnd() > .85 ? "#e7b453" : "#fbf1dc";
    g.globalAlpha = .4 + rnd() * .6;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  g.globalAlpha = .9; g.fillStyle = "#fbf1dc";
  for (let i = 0; i < 14; i++) { // four-point sparkles
    const x = rnd() * w, y = rnd() * h, s = 3 + rnd() * 6;
    g.beginPath(); g.moveTo(x, y - s); g.quadraticCurveTo(x, y, x + s, y); g.quadraticCurveTo(x, y, x, y + s);
    g.quadraticCurveTo(x, y, x - s, y); g.quadraticCurveTo(x, y, x, y - s); g.fill();
  }
}

/* ---------- Globe ---------- */
const gc = $("globe"), gx = gc.getContext("2d");
const proj = d3.geoOrthographic().clipAngle(90).precision(.4);
const gpath = d3.geoPath(proj, gx);
const grat = d3.geoGraticule10();
let GW = 0, GH = 0;

function sizeGlobe() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  GW = innerWidth; GH = innerHeight;
  gc.width = GW * dpr; gc.height = GH * dpr;
  gx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function countryFeature(name) {
  if (!name || !WORLD) return null;
  const n = ATLAS_ALIAS[name] || name;
  return WORLD.find(f => f.properties.name === n) || null;
}

function drawGlobe(rot, scale, place, t, ring) {
  const cx = GW / 2, cy = GH / 2;
  proj.rotate(rot).scale(scale).translate([cx, cy]);
  gx.clearRect(0, 0, GW, GH);

  // Orbit ring behind (fades out as we zoom in)
  if (ring > 0) {
    gx.save(); gx.globalAlpha = .55 * ring; gx.strokeStyle = "#fbf1dc"; gx.lineWidth = 1.5; gx.setLineDash([2, 9]);
    gx.beginPath(); gx.ellipse(cx, cy, scale * 1.45, scale * .42, -.32, Math.PI, Math.PI * 2); gx.stroke(); gx.restore();
  }
  // Glow
  const glow = gx.createRadialGradient(cx, cy, scale * .9, cx, cy, scale * 1.25);
  glow.addColorStop(0, "rgba(251,241,220,.35)"); glow.addColorStop(1, "rgba(251,241,220,0)");
  gx.fillStyle = glow; gx.beginPath(); gx.arc(cx, cy, scale * 1.25, 0, 7); gx.fill();
  // Ocean
  const sea = gx.createRadialGradient(cx - scale * .35, cy - scale * .4, scale * .1, cx, cy, scale);
  sea.addColorStop(0, "#4a958c"); sea.addColorStop(1, "#1f4d49");
  gx.fillStyle = sea; gx.beginPath(); gpath({ type: "Sphere" }); gx.fill();
  // Graticule
  gx.strokeStyle = "rgba(251,241,220,.18)"; gx.lineWidth = .8; gx.beginPath(); gpath(grat); gx.stroke();
  // Land
  gx.fillStyle = "#f1e2c1"; gx.beginPath(); gpath(LAND); gx.fill();
  const hit = countryFeature(place.country);
  if (hit) { gx.fillStyle = "#d9a03c"; gx.beginPath(); gpath(hit); gx.fill(); }
  gx.strokeStyle = "rgba(43,33,24,.4)"; gx.lineWidth = .6; gx.beginPath(); gpath(BORDERS); gx.stroke();
  gx.strokeStyle = "#2b2118"; gx.lineWidth = 1.1; gx.beginPath(); gpath(LAND); gx.stroke();
  // Night-side shading + rim
  const shade = gx.createRadialGradient(cx - scale * .3, cy - scale * .35, scale * .3, cx, cy, scale * 1.02);
  shade.addColorStop(0, "rgba(23,38,58,0)"); shade.addColorStop(1, "rgba(23,38,58,.5)");
  gx.fillStyle = shade; gx.beginPath(); gpath({ type: "Sphere" }); gx.fill();
  gx.lineWidth = 3; gx.strokeStyle = "#fbf1dc"; gx.beginPath(); gpath({ type: "Sphere" }); gx.stroke();
  // Orbit ring in front
  if (ring > 0) {
    gx.save(); gx.globalAlpha = .55 * ring; gx.strokeStyle = "#fbf1dc"; gx.lineWidth = 1.5; gx.setLineDash([2, 9]);
    gx.beginPath(); gx.ellipse(cx, cy, scale * 1.45, scale * .42, -.32, 0, Math.PI); gx.stroke(); gx.restore();
  }
  // Places in your passport, then the destination on top
  Passport.pins(gx, proj, rot, 4);
  const visible = d3.geoDistance([place.lon, place.lat], [-rot[0], -rot[1]]) < Math.PI / 2;
  if (visible) {
    const [px, py] = proj([place.lon, place.lat]);
    for (let k = 0; k < 2; k++) {
      const p = ((t / 900 + k / 2) % 1);
      gx.strokeStyle = `rgba(196,70,47,${1 - p})`; gx.lineWidth = 2.5;
      gx.beginPath(); gx.arc(px, py, 6 + p * 30, 0, 7); gx.stroke();
    }
    gx.fillStyle = "#c4462f"; gx.strokeStyle = "#fbf1dc"; gx.lineWidth = 2.5;
    gx.beginPath(); gx.arc(px, py, 7, 0, 7); gx.fill(); gx.stroke();
  }
}

function zoomFactor(place, base) {
  if (!place.bbox) return place.kind === "country" ? 4 : 10;
  const [[s, w], [n, e]] = place.bbox;
  const span = Math.max(n - s, (e - w) * Math.cos(place.lat * Math.PI / 180), .05);
  const want = .7 * Math.min(GW, GH) / (span * Math.PI / 180);
  return Math.max(2.4, Math.min(16, want / base));
}

function flyGlobe(place, onArrive) {
  return new Promise(resolve => {
    const base = Math.min(GW, GH) * .36;
    const k = zoomFactor(place, base);
    const from = [-place.lon + 150, 12], to = [-place.lon, -place.lat];
    const A = 2000, B = 1600;
    let arrived = false;
    const timer = d3.timer(el => {
      if (el < A) {
        const t = d3.easeCubicInOut(el / A);
        const rot = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
        const s = base * (.18 + .82 * d3.easeBackOut.overshoot(1.1)(Math.min(1, el / (A * .7))));
        drawGlobe(rot, s, place, el, 1);
      } else {
        const u = Math.min(1, (el - A) / B), t = d3.easeCubicIn(u);
        drawGlobe(to, base * Math.pow(k, t), place, el, 1 - u * 2);
        if (u > .55 && !arrived) { arrived = true; onArrive(); }
        if (u >= 1) { timer.stop(); resolve(); }
      }
    });
  });
}

/* ---------- Map + postcards ---------- */
let map = null, markerLayer = null, markers = [], things = [];

function ensureMap() {
  if (map) return;
  map = L.map("map", { zoomControl: false, attributionControl: false, zoomSnap: .25, worldCopyJump: true, minZoom: 2 });
  if (matchMedia("(min-width: 900px)").matches) L.control.zoom({ position: "topright" }).addTo(map);
  // National Geographic's atlas style while zoomed out; it stops at z12, so World Topo takes over closer in.
  const esri = s => `https://server.arcgisonline.com/ArcGIS/rest/services/${s}/MapServer/tile/{z}/{y}/{x}`;
  L.tileLayer(esri("NatGeo_World_Map"), { maxZoom: 12 }).addTo(map);
  L.tileLayer(esri("World_Topo_Map"), { minZoom: 12.25, maxZoom: 19, maxNativeZoom: 19 }).addTo(map);
  markerLayer = L.layerGroup().addTo(map);
}

function boundsOf(pts) {
  const lats = pts.map(p => p[0]), lons = pts.map(p => p[1]);
  return [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]];
}

function padding() {
  const top = ($("title").offsetHeight || 120) + 30;
  // Cards render after the map moves, so reserve their height up front.
  const bottom = Math.max($("cards").offsetHeight, innerWidth < 600 ? 250 : 290) + 10;
  return { paddingTopLeft: [40, top], paddingBottomRight: [60, bottom] };
}

async function showExplore(place, thingsP) {
  const ex = $("explore");
  ex.hidden = false;
  ensureMap();
  map.invalidateSize();
  $("placeName").textContent = place.name;
  $("placeTag").textContent = place.sub || "";
  $("cards").innerHTML = "";
  things = [];
  Passport.syncExplore();
  markerLayer.clearLayers(); markers = [];
  if (place.bbox) map.fitBounds(place.bbox, { ...padding(), animate: false, maxZoom: place.curated ? 15 : 13 });
  else map.setView([place.lat, place.lon], place.kind === "country" ? 5 : 11, { animate: false });
  requestAnimationFrame(() => ex.classList.add("on"));

  let offline = false;
  things = await thingsP.catch(() => { offline = true; return []; });
  if (current !== place) return;
  if (things.length) {
    map.flyToBounds(boundsOf(things.map(t => [t.lat, t.lon])), { ...padding(), maxZoom: 15, duration: 1.2 });
  }
  renderCards(place, offline);
}

function renderCards(place, offline) {
  const box = $("cards");
  if (!things.length) {
    box.innerHTML = `<article class="card empty in" style="--r:-1deg"><div class="photo"><div class="fallback">✦</div></div>
      <h3>${offline ? "Lost the signal" : "Uncharted territory"}</h3>
      <p>${offline ? "Couldn't reach Wikipedia for sights just now. Explore the map, or try again in a minute." : "No famous sights turned up nearby. Explore the map, or try a bigger city."}</p></article>`;
    return;
  }
  box.innerHTML = things.map((t, i) => `
    <article class="card" style="--r:${i % 2 ? 1.6 : -1.8}deg" data-i="${i}" tabindex="0" aria-label="${esc(t.name)}">
      <span class="num">${i + 1}</span>
      <div class="photo">
        <div class="fallback">${esc(t.name[0])}</div>
        ${t.img ? `<img src="${esc(t.img)}" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="this.remove()">` : ""}
      </div>
      <span class="stamp">Par<br>avion<br>★</span>
      <h3>${esc(t.name)}</h3>
      <p>${esc(t.blurb)}</p>
      <div class="card-foot">
        ${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">Read more ↗</a>` : "<span></span>"}
        ${Passport.cardButton()}
      </div>
    </article>`).join("");
  Passport.syncExplore();
  box.querySelectorAll(".card").forEach((c, i) => setTimeout(() => c.classList.add("in"), 500 + i * 140));

  things.forEach((t, i) => {
    const m = L.marker([t.lat, t.lon], {
      icon: L.divIcon({ className: "", html: `<div class="marker-wrap" style="animation-delay:${.6 + i * .14}s"><div class="marker">${i + 1}</div></div>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
      title: t.name, riseOnHover: true,
    }).addTo(markerLayer).on("click", () => focusThing(i, true));
    markers.push(m);
  });
}

$("cards").addEventListener("click", e => {
  if (e.target.closest("a, .save")) return;
  const c = e.target.closest(".card[data-i]");
  if (c) focusThing(+c.dataset.i, false);
});
$("cards").addEventListener("keydown", e => {
  const c = e.target.closest(".card[data-i]");
  if (c && e.target === c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); focusThing(+c.dataset.i, false); }
});

function focusThing(i, fromMap) {
  const t = things[i];
  document.querySelectorAll(".card").forEach(c => c.classList.toggle("active", +c.dataset.i === i));
  markers.forEach((m, j) => { const el = m.getElement()?.querySelector(".marker"); if (el) el.classList.toggle("active", j === i); m.setZIndexOffset(j === i ? 1000 : 0); });
  // Centre the sight in the part of the map not covered by the title and cards.
  const zoom = Math.max(map.getZoom(), current && current.kind === "city" ? 15 : 11);
  const p = map.project([t.lat, t.lon], zoom);
  const pad = padding();
  const shift = (pad.paddingBottomRight[1] - pad.paddingTopLeft[1]) / 2;
  map.flyTo(map.unproject(p.add([0, shift]), zoom), zoom, { duration: 1 });
  if (fromMap) document.querySelector(`.card[data-i="${i}"]`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
}

/* ---------- Sights for anywhere, from Wikipedia ---------- */
async function wikiQuery(params) {
  const q = new URLSearchParams({ action: "query", format: "json", formatversion: "2", origin: "*",
    prop: "pageimages|description|coordinates|pageviews", piprop: "thumbnail", pithumbsize: "640", pilimit: "max", colimit: "max", pvipdays: "30", ...params });
  const j = await (await fetch(`${WIKI}?${q}`)).json();
  return (j.query && j.query.pages) || [];
}

async function fetchSights(place) {
  const span = place.bbox ? Math.max(place.bbox[1][0] - place.bbox[0][0], place.bbox[1][1] - place.bbox[0][1]) : 0;
  const reqs = [wikiQuery({ generator: "geosearch", ggscoord: `${place.lat}|${place.lon}`, ggsradius: "10000", ggslimit: "50" })];
  if (span > .4) reqs.push(wikiQuery({ generator: "search", gsrsearch: `${place.name} tourist attraction landmark`, gsrlimit: "50" }));
  const settled = await Promise.allSettled(reqs);
  if (settled.every(r => r.status === "rejected")) throw new Error("wikipedia unreachable");
  const pages = settled.flatMap(r => r.status === "fulfilled" ? r.value : []);
  const inBox = (lat, lon) => {
    if (!place.bbox) return true;
    const [[s, w], [n, e]] = place.bbox, ps = (n - s) * .1, pw = (e - w) * .1;
    return lat >= s - ps && lat <= n + ps && lon >= w - pw && lon <= e + pw;
  };
  const seen = new Set();
  return pages.filter(p => {
    if (seen.has(p.pageid)) return false;
    seen.add(p.pageid);
    const c = p.coordinates && p.coordinates[0];
    return c && p.thumbnail && inBox(c.lat, c.lon) && fold(p.title) !== fold(place.name)
      && !/^list of/i.test(p.title) && !NOT_A_SIGHT.test(p.description || "");
  }).map(p => ({ p, views: Object.values(p.pageviews || {}).reduce((s, v) => s + (v || 0), 0) }))
    .sort((a, b) => b.views - a.views).slice(0, 6)
    .map(({ p }) => ({ name: p.title, blurb: p.description ? p.description[0].toUpperCase() + p.description.slice(1) : "",
      lat: p.coordinates[0].lat, lon: p.coordinates[0].lon, img: p.thumbnail.source, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}` }));
}
