// TerraWatch — live Sentinel-2 change explorer with 3D terrain, land-cover report and climate context.
// Everything runs in the browser: Planetary Computer (imagery + stats), AWS terrain tiles, Open-Meteo (climate).
const PC = "https://planetarycomputer.microsoft.com/api";
const COL = "sentinel-2-l2a";
const $ = (id) => document.getElementById(id);
const status = (t) => ($("status").textContent = t);

// ---------- layers ----------
const COVER = [ // NDVI classes (approximate land cover)
  { key: "water", name: "Water", min: -1, max: 0, rgb: [43, 108, 196] },
  { key: "built", name: "Built-up / bare", min: 0, max: 0.2, rgb: [214, 112, 74] },
  { key: "sparse", name: "Crops / grass", min: 0.2, max: 0.5, rgb: [230, 200, 90] },
  { key: "dense", name: "Trees / dense green", min: 0.5, max: 1.01, rgb: [34, 139, 74] },
];
const LAYERS = {
  rgb: { explain: "Natural colour, like a photo from 700 km up. Clouds and haze show as white." },
  cover: { expr: "(B08-B04)/(B08+B04)", explain: "Every 10 m pixel classified from how much infrared light it reflects: water, built-up/bare ground, crops/grass, or dense trees.",
    colormap: JSON.stringify(COVER.map((c) => [[c.min, c.max], [...c.rgb, 255]])) },
  ndvi: { expr: "(B08-B04)/(B08+B04)", cmap: "rdylgn", range: [-0.2, 0.9], explain: "Greenery (NDVI). Healthy leaves reflect lots of near-infrared light that our eyes can't see. Dark green = lush, red = bare.",
    grad: "linear-gradient(90deg,#a50026,#f46d43,#fee08b,#a6d96a,#1a9850,#006837)", ends: ["bare", "lush"] },
  ndwi: { expr: "(B03-B08)/(B03+B08)", cmap: "rdbu", range: [-0.6, 0.6], explain: "Water (NDWI). Water absorbs infrared, so it lights up blue here — lakes, rivers, floods, wet fields.",
    grad: "linear-gradient(90deg,#67001f,#f4a582,#f7f7f7,#92c5de,#053061)", ends: ["dry land", "water"] },
  ndmi: { expr: "(B08-B11)/(B08+B11)", cmap: "brbg", range: [-0.5, 0.6], explain: "Dryness (NDMI) uses short-wave infrared to sense water inside leaves and soil. Brown = drought-stressed, teal = moist.",
    grad: "linear-gradient(90deg,#543005,#dfc27d,#f5f5f5,#80cdc1,#003c30)", ends: ["dry", "moist"] },
};
let layer = "rgb";
let scenes = null; // declared early: setLayer() reads it during init

// ---------- stories ----------
const STORIES = [
  { t: "🌳 Sundarbans", d: "World's largest mangrove forest — how stable is it?", c: [89.18, 21.95], z: 10.5, d1: "2019-02", d2: "2026-02", l: "cover",
    s: "The Sundarbans protects Kolkata and Bangladesh from cyclones. Watch how the river channels and mangrove cover compare across seven years." },
  { t: "✈ Navi Mumbai Airport", d: "Mangroves and hills flattened for a new airport", c: [73.065, 18.99], z: 12.5, d1: "2018-01", d2: "2026-01", l: "rgb",
    s: "A hill was levelled and rivers rerouted to build India's newest airport. Slide the time bar to see green land turn into runway." },
  { t: "🏙 Bengaluru sprawl", d: "How fast does a city eat farmland?", c: [77.70, 12.98], z: 11, d1: "2018-02", d2: "2026-02", l: "cover",
    s: "East Bengaluru (Whitefield, Varthur) grew rapidly with IT parks. Compare built-up area and lake health between the two dates." },
  { t: "🌾 Punjab harvest", d: "Same fields, two months apart", c: [75.85, 30.9], z: 10.5, d1: "2025-03", d2: "2025-05", l: "ndvi",
    s: "In March, wheat covers Punjab in green. By May it is harvested. This is seasonal change — not deforestation — and a reminder to compare the same month across years." },
  { t: "💧 Chennai water crisis", d: "The 2019 'Day Zero' reservoir", c: [80.165, 13.165], z: 12.5, d1: "2019-06", d2: "2021-12", l: "ndwi",
    s: "In June 2019 Chennai's Puzhal reservoir nearly ran dry. Compare it with December 2021 after strong monsoons refilled it." },
  { t: "🏔 Himalayan snow", d: "Winter snow vs autumn rock near Gangotri", c: [79.05, 30.92], z: 11, d1: "2025-03", d2: "2025-10", l: "rgb",
    s: "Turn on 3D and orbit. Snow-covered peaks in March, bare rock and glacier ice in October — the meltwater that feeds the Ganga." },
];

// ---------- map ----------
const map = new maplibregl.Map({
  container: "map",
  style: {
    version: 8,
    sources: {
      osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, attribution: "© OpenStreetMap" },
      dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], tileSize: 256, encoding: "terrarium", maxzoom: 14, attribution: "Terrain: Mapzen/AWS" },
    },
    layers: [
      { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -0.4, "raster-brightness-max": 0.85 } },
      { id: "hill", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.35 } },
    ],
  },
  center: [89.18, 21.95], zoom: 10, maxPitch: 75,
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
map.addControl(new maplibregl.ScaleControl(), "bottom-right");
let is3d = false;

function set3d(on) {
  is3d = on;
  $("btn3d").classList.toggle("on", on);
  if (on) { map.setTerrain({ source: "dem", exaggeration: 1.6 }); map.easeTo({ pitch: 62, bearing: map.getBearing() || -20, duration: 1200 }); }
  else { map.setTerrain(null); map.easeTo({ pitch: 0, bearing: 0, duration: 800 }); }
}
$("btn3d").onclick = () => set3d(!is3d);
let spinning = false;
function spinStep() { if (!spinning) return; map.easeTo({ bearing: map.getBearing() + 30, duration: 4000, easing: (t) => t }); }
map.on("moveend", () => spinning && spinStep());
$("spin").onclick = () => { spinning = !spinning; $("spin").classList.toggle("on", spinning); if (spinning) { if (!is3d) set3d(true); setTimeout(spinStep, 1300); } };
map.on("mousedown", () => { if (spinning) { spinning = false; $("spin").classList.remove("on"); } });

// ---------- UI wiring ----------
const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const now = new Date();
$("d2").max = $("d1").max = fmt(new Date(now.getFullYear(), now.getMonth() - 1, 1));
$("d2").value = fmt(new Date(now.getFullYear(), now.getMonth() - 2, 1));
$("d1").value = fmt(new Date(now.getFullYear() - 5, now.getMonth() - 2, 1));

function renderStories(el, full) {
  el.innerHTML = STORIES.map((s, i) => `<button class="story" data-i="${i}"><b>${s.t}</b><small>${s.d}</small></button>`).join("");
  el.querySelectorAll(".story").forEach((b) => (b.onclick = () => playStory(STORIES[b.dataset.i])));
}
renderStories($("introStories"), true); renderStories($("stories"));
$("skip").onclick = () => $("intro").classList.add("hide");

function setLayer(l) {
  layer = l;
  document.querySelectorAll("#layerSeg button").forEach((b) => b.classList.toggle("on", b.dataset.l === l));
  const L = LAYERS[l];
  $("layerExplain").textContent = L.explain;
  if (l === "cover") $("legend").innerHTML = COVER.map((c) => `<span><i class="sw" style="background:rgb(${c.rgb})"></i>${c.name}</span>`).join("");
  else if (L.grad) $("legend").innerHTML = `<div class="grad" style="background:${L.grad}"></div><div class="ends"><span>${L.ends[0]}</span><span>${L.ends[1]}</span></div>`;
  else $("legend").innerHTML = "";
  if (scenes) drawScenes();
}
document.querySelectorAll("#layerSeg button").forEach((b) => (b.onclick = () => setLayer(b.dataset.l)));
setLayer("rgb");

async function search() {
  const q = $("q").value.trim(); if (!q) return;
  status("Searching…");
  try {
    const j = await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`)).json();
    if (!j.length) return status("Place not found — try a bigger nearby town.");
    const b = j[0].boundingbox.map(Number);
    map.fitBounds([[b[2], b[0]], [b[3], b[1]]], { maxZoom: 12.5, duration: 1500 });
    status(`📍 ${j[0].display_name.split(",").slice(0, 3).join(",")} — press Analyse.`);
  } catch { status("Search failed — try again."); }
}
$("go").onclick = search;
$("q").addEventListener("keydown", (e) => e.key === "Enter" && search());
$("locate").onclick = () => {
  if (!navigator.geolocation) return status("Location not available in this browser.");
  status("Finding you…");
  navigator.geolocation.getCurrentPosition(
    (p) => { map.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 12.5, duration: 1800 }); status("📍 Your area — press Analyse to see how it has changed."); },
    () => status("Location permission denied — search your city instead."));
};

// ---------- data ----------
function monthWindow(v, pad = 0) {
  const [y, m] = v.split("-").map(Number);
  const s = new Date(y, m - 1 - pad, 1), e = new Date(y, m + pad, 0);
  return `${fmt(s)}-01T00:00:00Z/${fmt(e)}-${String(e.getDate()).padStart(2, "0")}T23:59:59Z`;
}
async function findScene(month, point) {
  for (const pad of [0, 1, 2]) {
    const r = await fetch(`${PC}/stac/v1/search`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collections: [COL], intersects: { type: "Point", coordinates: point }, datetime: monthWindow(month, pad),
        query: { "eo:cloud_cover": { lt: 30 } }, sortby: [{ field: "eo:cloud_cover", direction: "asc" }], limit: 1 }) });
    if (!r.ok) throw new Error(`Imagery search failed (${r.status})`);
    const j = await r.json();
    if (j.features?.length) return j.features[0];
  }
  return null;
}
function tileUrl(item, l) {
  const L = LAYERS[l], p = new URLSearchParams({ collection: COL, item: item.id, nodata: "0" });
  if (!L.expr) { p.set("assets", "visual"); p.set("asset_bidx", "visual|1,2,3"); }
  else {
    p.set("expression", L.expr); p.set("asset_as_band", "true");
    if (L.colormap) p.set("colormap", L.colormap);
    else { p.set("rescale", L.range.join(",")); p.set("colormap_name", L.cmap); }
  }
  return `${PC}/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@1x?${p}`;
}
async function stats(item, expr, box) {
  const p = new URLSearchParams({ collection: COL, item: item.id, expression: expr, asset_as_band: "true",
    histogram_bins: "40", histogram_range: "-1,1", max_size: "600", nodata: "0" });
  const [w, s, e, n] = box;
  const r = await fetch(`${PC}/data/v1/item/statistics?${p}`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } }) });
  if (!r.ok) throw new Error(`Statistics failed (${r.status})`);
  const j = await r.json();
  return Object.values(j.properties.statistics)[0];
}
function coverShares(st) {
  const [counts, edges] = st.histogram, total = counts.reduce((a, b) => a + b, 0) || 1;
  const out = {};
  COVER.forEach((c) => (out[c.key] = 0));
  counts.forEach((n, i) => { const mid = (edges[i] + edges[i + 1]) / 2; const c = COVER.find((c) => mid >= c.min && mid < c.max); if (c) out[c.key] += n; });
  for (const k in out) out[k] = (100 * out[k]) / total;
  return out;
}
async function climate(lat, lon, month) {
  const [y, m] = month.split("-").map(Number);
  const end = new Date(y, m, 0), start = new Date(y - 1, m, 1);
  const today = new Date(Date.now() - 7 * 864e5);
  const e = end > today ? today : end;
  const iso = (d) => d.toISOString().slice(0, 10);
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&start_date=${iso(start)}&end_date=${iso(e)}&daily=temperature_2m_mean,temperature_2m_max,precipitation_sum&timezone=auto`;
  const j = await (await fetch(url)).json();
  const d = j.daily; if (!d) return null;
  const avg = (a) => a.filter((x) => x != null).reduce((s, x) => s + x, 0) / a.filter((x) => x != null).length;
  return { temp: avg(d.temperature_2m_mean), rain: d.precipitation_sum.reduce((s, x) => s + (x || 0), 0),
    hot: d.temperature_2m_max.filter((x) => x >= 40).length };
}
async function elevation(lat, lon) {
  try { const j = await (await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`)).json(); return j.elevation?.[0]; } catch { return null; }
}

// analysis box = the visible area at zero pitch, capped at ~30 km wide
function analysisBox() {
  const c = map.getCenter(), z = map.getZoom(), el = map.getContainer();
  const degPerPx = 360 / (512 * 2 ** z);
  let hw = Math.min((el.clientWidth / 2) * degPerPx, 0.15), hh = Math.min((el.clientHeight / 2) * degPerPx * Math.cos((c.lat * Math.PI) / 180), 0.15);
  return [c.lng - hw, c.lat - hh, c.lng + hw, c.lat + hh];
}
function boxKm2([w, s, e, n]) { const lat = ((s + n) / 2) * Math.PI / 180; return (e - w) * 111.32 * Math.cos(lat) * (n - s) * 110.57; }

// ---------- drawing ----------
function drawScenes() {
  ["after", "before"].forEach((k) => { if (map.getLayer(k)) map.removeLayer(k); if (map.getSource(k)) map.removeSource(k); });
  ["before", "after"].forEach((k, i) => {
    map.addSource(k, { type: "raster", tiles: [tileUrl(scenes[i], layer)], tileSize: 256, attribution: "Copernicus Sentinel-2 · Planetary Computer" });
    map.addLayer({ id: k, type: "raster", source: k, paint: { "raster-opacity": k === "after" ? +$("slider").value / 100 : 1, "raster-fade-duration": 0 } }, map.getLayer("box") ? "box" : undefined);
  });
}
function drawBox(box) {
  const [w, s, e, n] = box, data = { type: "Feature", geometry: { type: "LineString", coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] } };
  if (map.getSource("box")) map.getSource("box").setData(data);
  else { map.addSource("box", { type: "geojson", data }); map.addLayer({ id: "box", type: "line", source: "box", paint: { "line-color": "#fff", "line-width": 1.5, "line-dasharray": [2, 2] } }); }
}
$("slider").oninput = () => { if (map.getLayer("after")) map.setPaintProperty("after", "raster-opacity", +$("slider").value / 100); };
let playing = null;
$("play").onclick = () => {
  if (playing) { clearInterval(playing); playing = null; $("play").textContent = "▶"; return; }
  $("play").textContent = "❚❚";
  playing = setInterval(() => { const v = +$("slider").value > 50 ? 0 : 100; $("slider").value = v; $("slider").oninput(); }, 1400);
};

// ---------- report ----------
const sign = (v, d = 1) => (v >= 0 ? "+" : "") + v.toFixed(d);
const cls = (v, goodUp = true) => (Math.abs(v) < 0.5 ? "neutral" : (v > 0) === goodUp ? "up" : "down");
function bars(a, b) {
  return `<div class="bars"><div class="row hdr"><span></span><span>Before</span><span>After</span></div>` +
    COVER.map((c) => `<div class="row"><span>${c.name}</span>` + [a, b].map((x) =>
      `<div class="bar"><i style="width:${x[c.key].toFixed(1)}%;background:rgb(${c.rgb})"></i><span>${x[c.key].toFixed(1)}%</span></div>`).join("") + `</div>`).join("") + `</div>`;
}
function explainChange(d, km2) {
  const items = COVER.map((c) => ({ ...c, pp: d[c.key], km: (d[c.key] / 100) * km2 })).sort((x, y) => Math.abs(y.pp) - Math.abs(x.pp));
  const top = items[0];
  if (Math.abs(top.pp) < 2) return { head: "This area has stayed broadly the same.", body: "No land-cover type changed by more than 2 percentage points. Stable places are useful baselines — try a growing city edge or a reservoir to see dramatic change." };
  const verb = top.pp > 0 ? "grew" : "shrank";
  const head = `${top.name} ${verb} by ${Math.abs(top.km).toFixed(1)} km² (${sign(top.pp)} pts).`;
  const why = {
    built: top.pp > 0 ? "Usually means new construction — housing, roads, industry — or cleared land. It also happens after harvest, when fields are bare soil." : "Bare ground turning green: new crops, regrowth, or plantations. Can also be a wetter season.",
    dense: top.pp > 0 ? "More tree canopy or lush crops. Could be plantations, a good monsoon, or forest recovery." : "Loss of dense green — possible tree felling, construction, drought stress, or simply a different crop season.",
    sparse: top.pp > 0 ? "More crops or grassland. Often seasonal: fields sprout after rain." : "Fewer crop/grass pixels — fields harvested, converted to buildings, or grown into dense green.",
    water: top.pp > 0 ? "More surface water — reservoirs filling, flooding, new ponds, or a wetter month." : "Less surface water — drying lakes, drought, water extraction, or encroachment on wetlands.",
  }[top.key];
  return { head, body: why };
}
const FACTS = [
  "Sentinel-2 is two satellites orbiting 786 km up. Together they image every spot on land roughly every 5 days at 10 m detail — one pixel ≈ a small house.",
  "Plants look green to us, but they reflect far more near-infrared light. That invisible glow is how NDVI spots healthy vegetation from space.",
  "Water absorbs almost all near-infrared light, which is why lakes look jet-black in infrared images and bright blue in the Water layer.",
  "The 3D terrain comes from elevation data first measured by the Space Shuttle in 2000 (SRTM). Mountains here are exaggerated 1.6× so you can see them.",
  "Clouds are the enemy of optical satellites. TerraWatch automatically picks the clearest photo of each month — during the monsoon, there may be none.",
];

function story(s) {
  return s ? `<div class="card"><h4>📖 Story</h4><p>${s}</p></div>` : "";
}

let currentStory = null;
async function run() {
  if (map.getZoom() < 8) return status("Zoom in a little (city or district level) first.");
  const box = analysisBox(), c = map.getCenter(), km2 = boxKm2(box);
  $("run").disabled = true; $("report").innerHTML = ""; drawBox(box);
  try {
    status("🛰 Searching the satellite archive for the clearest photos…");
    const [a, b] = await Promise.all([findScene($("d1").value, [c.lng, c.lat]), findScene($("d2").value, [c.lng, c.lat])]);
    if (!a || !b) { status("No clear (cloud-free) photo found near one of those months — try a dry-season month like Feb or Nov."); return; }
    scenes = [a, b]; drawScenes();
    const da = a.properties.datetime.slice(0, 10), db = b.properties.datetime.slice(0, 10);
    $("sceneInfo").textContent = `Before ${da} (☁ ${Math.round(a.properties["eo:cloud_cover"])}%)  ·  After ${db} (☁ ${Math.round(b.properties["eo:cloud_cover"])}%)`;
    $("tbBefore").textContent = da; $("tbAfter").textContent = db; $("timebar").style.display = "flex";
    status("📊 Measuring land cover, moisture and climate…");
    const NDVI = LAYERS.ndvi.expr, NDMI = LAYERS.ndmi.expr;
    const [va, vb, ma, mb, ca, cb, elev] = await Promise.all([
      stats(a, NDVI, box), stats(b, NDVI, box), stats(a, NDMI, box), stats(b, NDMI, box),
      climate(c.lat, c.lng, $("d1").value).catch(() => null), climate(c.lat, c.lng, $("d2").value).catch(() => null), elevation(c.lat, c.lng),
    ]);
    const sa = coverShares(va), sb = coverShares(vb), d = {};
    COVER.forEach((k) => (d[k.key] = sb[k.key] - sa[k.key]));
    const ex = explainChange(d, km2);
    const dGreen = vb.mean - va.mean, dMoist = mb.mean - ma.mean;
    let html = story(currentStory?.s);
    html += `<div class="card"><h4>🧭 What changed</h4><div class="headline">${ex.head}</div><p>${ex.body}</p>
      <p style="color:var(--muted);font-size:12px">Area analysed: ${km2.toFixed(0)} km² (dashed box) · centre elevation ${elev != null ? Math.round(elev) + " m" : "—"}</p></div>`;
    html += `<div class="card"><h4>🗺 Land cover</h4>${bars(sa, sb)}</div>`;
    html += `<div class="card"><h4>🌿 Health of the land</h4><div class="kpis">
      <div class="kpi"><small>Greenery (NDVI)</small><b class="${cls(dGreen * 100)}">${va.mean.toFixed(2)} → ${vb.mean.toFixed(2)}</b></div>
      <div class="kpi"><small>Moisture (NDMI)</small><b class="${cls(dMoist * 100)}">${ma.mean.toFixed(2)} → ${mb.mean.toFixed(2)}</b></div></div>
      <p>${dGreen > 0.03 ? "The area is noticeably greener." : dGreen < -0.03 ? "The area is noticeably less green." : "Overall greenness is similar."} ${dMoist < -0.03 ? "Plants and soil look drier." : dMoist > 0.03 ? "Plants and soil hold more moisture." : ""}</p></div>`;
    if (ca && cb) {
      const dT = cb.temp - ca.temp, dR = ((cb.rain - ca.rain) / Math.max(ca.rain, 1)) * 100;
      html += `<div class="card"><h4>🌦 Climate here (12 months before each date)</h4><div class="kpis">
        <div class="kpi"><small>Average temperature</small><b class="${cls(dT * 4, false)}">${ca.temp.toFixed(1)}° → ${cb.temp.toFixed(1)}°C</b></div>
        <div class="kpi"><small>Total rainfall</small><b class="${cls(dR / 10)}">${Math.round(ca.rain)} → ${Math.round(cb.rain)} mm</b></div>
        <div class="kpi"><small>Days ≥ 40 °C</small><b class="${cls(cb.hot - ca.hot, false)}">${ca.hot} → ${cb.hot}</b></div>
        <div class="kpi"><small>Rain change</small><b>${sign(dR, 0)}%</b></div></div>
        <p>${Math.abs(dR) > 20 ? `Rainfall changed a lot (${sign(dR, 0)}%) — that alone can explain greener or browner land and fuller or emptier lakes.` : "Rainfall was fairly similar, so land changes are more likely caused by people than by weather."}</p></div>`;
    }
    html += `<div class="card learn"><h4>💡 Did you know?</h4><p>${FACTS[Math.floor(Math.random() * FACTS.length)]}</p></div>`;
    html += `<div class="card"><h4>👉 Try next</h4><p>Drag the <b>time slider</b> at the bottom of the map, switch to <b>⛰ 3D</b> and <b>⟳ Orbit</b>, or flip layers above (Land cover, Water, Dryness) — the report stays the same, only the map view changes.</p></div>`;
    $("report").innerHTML = html;
    status("✅ Done. Scroll down for the report.");
  } catch (e) { console.error(e); status(`⚠ ${e.message}. The imagery service may be busy — try again.`); }
  finally { $("run").disabled = false; }
}
$("run").onclick = () => { currentStory = null; run(); };

function playStory(s) {
  $("intro").classList.add("hide");
  currentStory = s;
  $("d1").value = s.d1; $("d2").value = s.d2; setLayer(s.l);
  $("slider").value = 100;
  map.flyTo({ center: s.c, zoom: s.z, duration: 2200 });
  map.once("moveend", () => { run(); });
  status(`Flying to ${s.t.replace(/^\S+\s/, "")}…`);
}
