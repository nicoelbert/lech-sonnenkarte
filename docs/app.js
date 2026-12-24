import { sunPosition, localToUtc, nowInLech } from './sun.js';

const T0 = 7 * 60, T1 = 19 * 60, SLOT = 5;
const SLOTS = (T1 - T0) / SLOT;
const LECH = { lat: 47.2086, lon: 10.1417 };
const MONTHS = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
const $ = (s, el = document) => el.querySelector(s);

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (min) => `${Math.floor(min / 60)}:${pad(min % 60)}`;
const dur = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${pad(min % 60)}`);
const iso = (d) => `${d.y}-${pad(d.m)}-${pad(d.d)}`;
const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
const dayLabel = (d) => `${d.d}. ${MONTHS[d.m - 1]}`;
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const weekday = (d) => WEEKDAYS[new Date(Date.UTC(d.y, d.m - 1, d.d)).getUTCDay()];
const shift = (d, n) => {
  const t = new Date(Date.UTC(d.y, d.m - 1, d.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};

// ---------- Zustand ----------
const now = nowInLech();
const inSeason = now.m === 12 || now.m <= 4;
const seasonYear = (m) => (m >= 9 ? (now.m >= 5 ? now.y : now.y - 1) : (now.m >= 5 ? now.y + 1 : now.y));
const seasonDay = (m, d) => ({ y: seasonYear(m), m, d });

const state = {
  date: inSeason ? { y: now.y, m: now.m, d: now.d } : seasonDay(2, 15),
  minutes: now.minutes >= 8 * 60 && now.minutes <= 17 * 60 ? Math.round(now.minutes / 5) * 5 : 12 * 60 + 30,
  filter: 'fav',
  open: null,
  ortho: false,
  pisten: false,
  shadow: true,
};

let venues = [], loipe = null, favs = new Set();
const profiles = new Map();

// ---------- Sonne je Ort ----------
function sunOver(horizon, step, lat, lon, utc) {
  const s = sunPosition(utc, lat, lon);
  if (s.alt <= 0) return false;
  const f = s.az / step, i = Math.floor(f), n = horizon.length;
  const h = (horizon[i % n] + (horizon[(i + 1) % n] - horizon[i % n]) * (f - i)) / 10;
  return s.alt > h;
}

/** Tagesverlauf in 5-Minuten-Schritten: 1 = Sonne. Dazu Abschnitte und Summe. */
function profile(v, date) {
  const key = v.id + iso(date);
  let p = profiles.get(key);
  if (p) return p;
  const slots = new Uint8Array(SLOTS);
  for (let i = 0; i < SLOTS; i++) {
    const utc = localToUtc(date.y, date.m, date.d, T0 + i * SLOT + SLOT / 2);
    slots[i] = sunOver(v.horizon, v.step, v.lat, v.lon, utc) ? 1 : 0;
  }
  const segs = [];
  let start = -1, total = 0;
  for (let i = 0; i <= SLOTS; i++) {
    const on = i < SLOTS && slots[i];
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      segs.push([T0 + start * SLOT, T0 + i * SLOT]);
      total += (i - start) * SLOT;
      start = -1;
    }
  }
  p = { slots, segs, total };
  profiles.set(key, p);
  return p;
}

function loipeProfile(date) {
  const key = 'loipe' + iso(date);
  let p = profiles.get(key);
  if (p) return p;
  const share = new Float32Array(SLOTS);
  for (let i = 0; i < SLOTS; i++) {
    const utc = localToUtc(date.y, date.m, date.d, T0 + i * SLOT + SLOT / 2);
    let n = 0;
    for (const pt of loipe.points) if (sunOver(pt.horizon, 1, pt.lat, pt.lon, utc)) n++;
    share[i] = n / loipe.points.length;
  }
  let best = 0;
  for (const s of share) best = Math.max(best, s);
  p = { share, best };
  profiles.set(key, p);
  return p;
}

function statusAt(p, min) {
  for (const [a, b] of p.segs) if (min >= a && min < b) return { sun: true, text: `Sonne bis ${hhmm(b)}` };
  const next = p.segs.find(([a]) => a > min);
  if (next) return { sun: false, text: `Sonne ab ${hhmm(next[0])}` };
  if (p.segs.length) return { sun: false, text: `Sonne weg seit ${hhmm(p.segs[p.segs.length - 1][1])}` };
  return { sun: false, text: 'Den ganzen Tag Schatten' };
}

const pct = (min) => ((min - T0) / (T1 - T0)) * 100;
const barHtml = (p) => p.segs.map(([a, b]) => `<i class="seg" style="left:${pct(a)}%;width:${pct(b) - pct(a)}%"></i>`).join('');
const windowText = (p) => (p.segs.length ? p.segs.map(([a, b]) => `${hhmm(a)}–${hhmm(b)}`).join(' und ') : 'keine Sonne');

// ---------- Liste ----------
const list = $('#list');

function rowHtml(v) {
  const p = profile(v, state.date);
  const fav = favs.has(v.id);
  return `<li class="row" data-id="${v.id}">
    <div class="row-head">
      <button type="button" class="star" aria-pressed="${fav}" aria-label="${fav ? 'Aus Favoriten entfernen' : 'Als Favorit merken'}">${fav ? '★' : '☆'}</button>
      <button type="button" class="row-main" aria-expanded="${state.open === v.id}">
        <span class="name">${v.name}</span>
        <span class="area">${v.area}</span>
      </button>
      <div class="status"><span class="state"></span><span class="total">${p.total ? dur(p.total) + ' Sonne' : ''}</span></div>
    </div>
    <div class="bar">${barHtml(p)}<i class="cursor"></i></div>
    <div class="detail" ${state.open === v.id ? '' : 'hidden'}></div>
  </li>`;
}

function loipeRowHtml() {
  return `<li class="row loipe" data-id="loipe">
    <div class="row-head">
      <span class="star trail" aria-hidden="true"></span>
      <div class="row-main static">
        <span class="name">Loipe ins Zugertal</span>
        <span class="area">Lech, Zug, Älpele, Tannläger. Der Balken zeigt, wie viel der Strecke in der Sonne liegt.</span>
      </div>
      <div class="status"><span class="state"></span><span class="total"></span></div>
    </div>
    <div class="bar"><canvas width="${SLOTS}" height="1"></canvas><i class="cursor"></i></div>
  </li>`;
}

function paintShare(canvas, p) {
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < SLOTS; i++) {
    const s = p.share[i];
    ctx.fillStyle = s <= 0.02 ? '#e4ddec' : `color-mix(in srgb, #ff9a4d ${Math.round(s * 100)}%, #e4ddec)`;
    ctx.fillRect(i, 0, 1, 1);
  }
}

function sorted(arr) {
  return [...arr].sort((a, b) => profile(b, state.date).total - profile(a, state.date).total);
}

function renderList() {
  const shown = sorted(venues.filter((v) => state.filter === 'all' || favs.has(v.id)));
  let html = shown.map(rowHtml).join('');
  if (!shown.length) html = '<li class="empty">Noch keine Favoriten. Unter „Alle Terrassen“ den Stern antippen.</li>';
  html += loipeRowHtml();
  list.innerHTML = html;
  const lr = $('.row.loipe', list);
  paintShare(lr.querySelector('canvas'), loipeProfile(state.date));
  if (state.open) fillDetail(state.open);
  tick();
}

/** Alles, was sich mit der Uhrzeit ändert, ohne die Liste neu zu bauen. */
function tick() {
  const left = `${pct(state.minutes)}%`;
  for (const row of list.querySelectorAll('.row')) {
    row.querySelector('.cursor').style.left = left;
    const st = row.querySelector('.state');
    if (row.dataset.id === 'loipe') {
      const p = loipeProfile(state.date);
      const s = p.share[Math.min(SLOTS - 1, Math.floor((state.minutes - T0) / SLOT))];
      st.textContent = `${Math.round(s * 100)} % in der Sonne`;
      row.classList.toggle('sun', s >= 0.5);
      row.querySelector('.total').textContent = `am Tag bis ${Math.round(p.best * 100)} %`;
      continue;
    }
    const v = venues.find((x) => x.id === row.dataset.id);
    const s = statusAt(profile(v, state.date), state.minutes);
    st.textContent = s.text;
    row.classList.toggle('sun', s.sun);
  }
  $('#time-read').textContent = hhmm(state.minutes);
  const rows = list.querySelectorAll('.row:not(.loipe)');
  $('#summary').textContent = rows.length ? `${list.querySelectorAll('.row.sun:not(.loipe)').length} von ${rows.length} sonnig` : '';
  updateMap();
}

// ---------- Detail mit Saisonbild ----------
function fillDetail(id) {
  const v = venues.find((x) => x.id === id);
  const el = list.querySelector(`.row[data-id="${id}"] .detail`);
  if (!v || !el) return;
  const p = profile(v, state.date);
  el.innerHTML = `
    <dl class="facts">
      <div><dt>${dayLabel(state.date)}</dt><dd>${windowText(p)}</dd></div>
    </dl>
    <figure class="season">
      <figcaption>Sonne von Dezember bis April, nach Uhrzeit</figcaption>
      <canvas></canvas>
    </figure>
    <div class="actions">
      ${v.phone ? `<a class="call" href="tel:${v.phone.replace(/\s/g, '')}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6.6 3.5h3l1.5 4-2 1.4a12 12 0 0 0 6 6l1.400-2 4 1.500v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4.600 5.700a2 2 0 0 1 2-2.200z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>Anrufen ${v.phone}</a>` : ''}
      ${v.website ? `<a class="ghost" href="${v.website}" target="_blank" rel="noopener">Website</a>` : ''}
      <a class="ghost" href="https://www.google.com/maps/search/?api=1&query=${v.lat},${v.lon}" target="_blank" rel="noopener">Route</a>
    </div>
    <p class="meta">${v.kind}, ${v.ele} m${v.phone ? '' : '. Keine Telefonnummer gefunden'}</p>`;
  drawSeason(el.querySelector('canvas'), v);
}

function drawSeason(canvas, v) {
  const start = seasonDay(12, 1), days = 136;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = canvas.parentElement.clientWidth, Hh = 150, L = 26, B = 18;
  canvas.width = W * dpr; canvas.height = Hh * dpr;
  canvas.style.width = W + 'px'; canvas.style.height = Hh + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const pw = (W - L) / days, rows = (T1 - T0) / 10, ph = (Hh - B) / rows;
  ctx.fillStyle = '#e4ddec';
  ctx.fillRect(L, 0, W - L, Hh - B);
  ctx.fillStyle = '#ff9a4d';
  for (let i = 0; i < days; i++) {
    const d = shift(start, i);
    let run = -1;
    for (let r = 0; r <= rows; r++) {
      const on = r < rows && sunOver(v.horizon, v.step, v.lat, v.lon, localToUtc(d.y, d.m, d.d, T0 + r * 10 + 5));
      if (on && run < 0) run = r;
      if (!on && run >= 0) { ctx.fillRect(L + i * pw, run * ph, pw + 0.6, (r - run) * ph); run = -1; }
    }
  }
  ctx.font = '11px "Figtree", system-ui, sans-serif';
  ctx.fillStyle = '#76607a';
  ctx.textBaseline = 'middle';
  for (const hr of [9, 12, 15, 18]) {
    const y = ((hr * 60 - T0) / 10) * ph;
    ctx.fillText(String(hr), 4, y);
    ctx.fillStyle = 'rgba(43,30,46,.12)'; ctx.fillRect(L, y, W - L, 1); ctx.fillStyle = '#76607a';
  }
  ctx.textBaseline = 'alphabetic';
  for (let i = 0; i < days; i++) {
    const d = shift(start, i);
    if (d.d === 1) {
      ctx.fillStyle = 'rgba(43,30,46,.28)'; ctx.fillRect(L + i * pw, 0, 1, Hh - B + 4);
      ctx.fillStyle = '#76607a'; ctx.fillText(MONTHS[d.m - 1], L + i * pw + 3, Hh - 4);
    }
  }
  const mark = (d, color, dash) => {
    const i = Math.round((Date.UTC(d.y, d.m - 1, d.d) - Date.UTC(start.y, 11, 1)) / 86400000);
    if (i < 0 || i >= days) return;
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(L + (i + 0.5) * pw, 0); ctx.lineTo(L + (i + 0.5) * pw, Hh - B); ctx.stroke();
    ctx.setLineDash([]);
  };
  mark(state.date, '#2b1e2e', []);
}

// ---------- Blatt über der Karte (Handy) ----------
const panel = $('#panel');
const mobile = () => window.innerWidth < 960;
let detent = 1; // 0 = groß, 1 = halb, 2 = klein (nur Titel und Uhrzeit)
function detents() {
  const h = window.innerHeight;
  const peek = $('#sheet-head').offsetHeight + $('.clock').offsetHeight + 26;
  return [Math.round(h * 0.08), Math.round(h * 0.46), h - peek];
}
function mapPad() {
  if (!mobile()) return { top: 56, bottom: 28, left: 24, right: 96 };
  return { top: 64, left: 20, right: 90, bottom: window.innerHeight - detents()[Math.max(detent, 1)] + 12 };
}
function setDetent(i, animate = true) {
  detent = i;
  if (!mobile()) { panel.style.removeProperty('--sheet-top'); return; }
  panel.style.setProperty('--sheet-top', detents()[i] + 'px');
  placeSun();
}
function wireSheet() {
  const head = $('#sheet-head');
  let drag = null;
  head.addEventListener('pointerdown', (e) => {
    if (!mobile() || e.target.closest('.link')) return;
    drag = { y: e.clientY, top: panel.getBoundingClientRect().top, moved: false };
    try { head.setPointerCapture(e.pointerId); } catch (err) { /* ohne Capture weiter */ }
    panel.classList.add('dragging');
  });
  head.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 5) drag.moved = true;
    const d = detents();
    panel.style.setProperty('--sheet-top', Math.min(d[2], Math.max(d[0], drag.top + dy)) + 'px');
  });
  const end = () => {
    if (!drag) return;
    panel.classList.remove('dragging');
    if (!drag.moved) {
      setDetent(detent === 1 ? 0 : 1);
    } else {
      const top = panel.getBoundingClientRect().top, d = detents();
      setDetent(d.reduce((best, v, i) => (Math.abs(v - top) < Math.abs(d[best] - top) ? i : best), 0));
    }
    drag = null;
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
  $('#grab').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetent(detent === 1 ? 0 : 1); }
  });
  setDetent(1, false);
}

// ---------- Karte ----------
let map = null, markers = new Map(), worker = null, demMeta = null, shadowCanvas = null;
const TILE = 'https://mapsneu.wien.gv.at/basemap';

function favBounds() {
  const pts = venues.filter((v) => favs.has(v.id));
  const use = pts.length > 1 ? pts : venues;
  const lons = use.map((v) => v.lon), lats = use.map((v) => v.lat);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}

function initMap() {
  map = new maplibregl.Map({
    container: 'map',
    style: {
      version: 8,
      sources: {
        gelaende: { type: 'raster', tiles: [`${TILE}/bmapgelaende/grau/google3857/{z}/{y}/{x}.jpeg`], tileSize: 256, maxzoom: 17, attribution: '<a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a>, BEV (CC BY 4.0), © OpenStreetMap' },
        luftbild: { type: 'raster', tiles: [`${TILE}/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg`], tileSize: 256, maxzoom: 19 },
        namen: { type: 'raster', tiles: [`${TILE}/bmapoverlay/normal/google3857/{z}/{y}/{x}.png`], tileSize: 256, maxzoom: 19 },
      },
      layers: [
        { id: 'grund', type: 'background', paint: { 'background-color': '#f7e6d8' } },
        { id: 'gelaende', type: 'raster', source: 'gelaende', paint: { 'raster-opacity': 0.62, 'raster-contrast': 0.15 } },
        { id: 'luftbild', type: 'raster', source: 'luftbild', layout: { visibility: 'none' } },
        { id: 'namen', type: 'raster', source: 'namen', paint: { 'raster-opacity': 0.75 } },
      ],
    },
    bounds: favBounds(), fitBoundsOptions: { padding: mapPad() }, minZoom: 11, maxZoom: 18,
    maxBounds: [[10.021, mobile() ? 46.98 : 47.122], [10.21, 47.242]],
    attributionControl: false,
    pitchWithRotate: false, touchPitch: false, maxPitch: 0,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: false }), 'top-right');
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right');
  map.on('load', () => {
    map.fitBounds(favBounds(), { padding: mapPad(), duration: 0 });
    document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    document.querySelector('.maplibregl-ctrl-attrib')?.removeAttribute('open');
    map.addSource('loipe', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: loipe.lines }, properties: {} } });
    map.addLayer({ id: 'loipe-case', type: 'line', source: 'loipe', paint: { 'line-color': '#fff', 'line-width': 5, 'line-opacity': 0.9 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    map.addLayer({ id: 'loipe', type: 'line', source: 'loipe', paint: { 'line-color': '#8e84b0', 'line-width': 2.5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    map.addSource('pisten', { type: 'geojson', data: 'data/pisten.json' });
    const vis = { visibility: state.pisten ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' };
    const isLift = ['==', ['get', 'k'], 'lift'];
    map.addLayer({ id: 'pisten-case', type: 'line', source: 'pisten', filter: ['!', isLift], layout: vis, paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.4, 15, 6], 'line-opacity': 0.85 } }, 'loipe-case');
    map.addLayer({ id: 'pisten', type: 'line', source: 'pisten', filter: ['all', ['!', isLift], ['!=', ['get', 'k'], 'route']], layout: vis, paint: { 'line-color': ['match', ['get', 'k'], 'rot', '#d8362c', 'schwarz', '#1d1a22', '#2f6fd6'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 15, 3.4] } }, 'loipe-case');
    map.addLayer({ id: 'pisten-route', type: 'line', source: 'pisten', filter: ['==', ['get', 'k'], 'route'], layout: { ...vis, 'line-cap': 'butt' }, paint: { 'line-color': '#d8362c', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.1, 15, 2.6], 'line-dasharray': [2, 2] } }, 'loipe-case');
    map.addLayer({ id: 'lifte', type: 'line', source: 'pisten', filter: isLift, layout: vis, paint: { 'line-color': '#2b1e2e', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 15, 2.2], 'line-dasharray': [5, 1.5] } }, 'loipe-case');
    // Terrassenfläche: ein Kreis von rund 11 m um den gemessenen Punkt, wächst beim Zoomen mit der Karte.
    map.addSource('terrassen', { type: 'geojson', data: terracePoints() });
    map.addLayer({ id: 'terrassen', type: 'circle', source: 'terrassen', minzoom: 14.5, paint: {
      'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 14, 3.4, 20, 217],
      'circle-color': ['case', ['==', ['get', 'sun'], 1], '#ff9a4d', '#8e84b0'],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.3, 0.5],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5,
      'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.3, 1],
    } });
    map.addSource('loipe-pts', { type: 'geojson', data: loipePoints() });
    map.addLayer({ id: 'loipe-pts', type: 'circle', source: 'loipe-pts', filter: ['==', ['get', 'sun'], 1], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 15, 5], 'circle-color': '#ff9a4d', 'circle-stroke-color': '#fff', 'circle-stroke-width': 0.8 } });
    initShadow();
    updateMap();
  });
  let moveFrame = 0;
  map.on('move', () => { cancelAnimationFrame(moveFrame); moveFrame = requestAnimationFrame(() => { layoutPins(); placeSun(); }); });
  document.fonts?.ready.then(() => { textWidths.clear(); layoutPins(); });
  for (const v of venues) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'pin';
    el.innerHTML = `<i></i><span>${v.name}</span>`;
    el.addEventListener('click', (e) => { e.stopPropagation(); openVenue(v.id, true); });
    markers.set(v.id, { el, marker: new maplibregl.Marker({ element: el, anchor: 'left', offset: [-9, 0] }).setLngLat([v.lon, v.lat]).addTo(map) });
  }
}

// ---------- Schilder, die sich überdecken, zu einem zusammenlegen ----------
const groups = new Map();
const textWidths = new Map();
const measure = document.createElement('canvas').getContext('2d');
function textWidth(t) {
  let w = textWidths.get(t);
  if (w === undefined) {
    measure.font = '600 12.5px Figtree, system-ui, sans-serif';
    w = measure.measureText(t).width;
    textWidths.set(t, w);
  }
  return w;
}
const rank = (v) => (state.open === v.id ? 0 : favs.has(v.id) ? 1 : 2);
function groupText(g) {
  const [a, b] = g.members;
  if (g.members.length === 2 && a.name.length + b.name.length <= 22) return `${a.name} & ${b.name}`;
  return `${a.name} +${g.members.length - 1}`;
}
function boxOf(g) {
  const dot = g.members.length > 1 ? 20 : favs.has(g.members[0].id) ? 18 : 14;
  const text = g.members.length > 1 ? groupText(g) : g.members[0].name;
  const w = dot + (g.labelled ? 19 + textWidth(text) : 0);
  const h = g.labelled ? 24 : dot;
  return { x0: g.x - 9, x1: g.x - 9 + w, y0: g.y - h / 2, y1: g.y + h / 2 };
}
const GAP = 3;
const hit = (a, b) => a.x0 < b.x1 + GAP && b.x0 < a.x1 + GAP && a.y0 < b.y1 + GAP && b.y0 < a.y1 + GAP;

function layoutPins() {
  if (!map || !markers.size) return;
  const showAll = map.getZoom() >= 14.2;
  let gs = venues.map((v) => {
    const p = map.project([v.lon, v.lat]);
    const g = { members: [v], x: p.x, y: p.y, labelled: showAll || favs.has(v.id) || state.open === v.id };
    g.box = boxOf(g);
    return g;
  });
  for (let again = true; again;) {
    again = false;
    search: for (let i = 0; i < gs.length; i++) {
      for (let j = i + 1; j < gs.length; j++) {
        if (!hit(gs[i].box, gs[j].box)) continue;
        const a = gs[i], b = gs[j], n = a.members.length + b.members.length;
        const g = {
          members: [...a.members, ...b.members].sort((p, q) => rank(p) - rank(q) || p.name.localeCompare(q.name)),
          x: (a.x * a.members.length + b.x * b.members.length) / n,
          y: (a.y * a.members.length + b.y * b.members.length) / n,
          labelled: a.labelled || b.labelled,
        };
        g.box = boxOf(g);
        gs[i] = g; gs.splice(j, 1);
        again = true;
        break search;
      }
    }
  }
  const live = new Set();
  for (const g of gs) {
    const many = g.members.length > 1;
    for (const v of g.members) {
      const m = markers.get(v.id);
      m.el.classList.toggle('merged', many);
      m.el.classList.toggle('label', g.labelled);
    }
    if (!many) continue;
    const key = g.members.map((v) => v.id).sort().join('|');
    live.add(key);
    let e = groups.get(key);
    if (!e) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pin group';
      el.innerHTML = '<i></i><span></span>';
      const entry = e = { el, members: g.members, marker: new maplibregl.Marker({ element: el, anchor: 'left', offset: [-9, 0] }) };
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const lons = entry.members.map((v) => v.lon), lats = entry.members.map((v) => v.lat);
        if (map.getZoom() >= 17) { openVenue(entry.members[0].id, true); return; }
        map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { ...mapPad(), right: 170 }, maxZoom: 17.5, bearing: map.getBearing(), duration: 700 });
      });
      groups.set(key, e);
      e.marker.setLngLat(map.unproject([g.x, g.y])).addTo(map);
    }
    e.members = g.members;
    e.marker.setLngLat(map.unproject([g.x, g.y]));
    const sunny = g.members.filter((v) => markers.get(v.id).sun).length;
    e.el.style.setProperty('--p', Math.round((sunny / g.members.length) * 100));
    e.el.classList.toggle('label', g.labelled);
    e.el.classList.toggle('open', g.members.some((v) => v.id === state.open));
    const text = groupText(g);
    e.el.lastChild.textContent = text;
    e.el.setAttribute('aria-label', `${g.members.map((v) => v.name).join(', ')}: ${sunny} von ${g.members.length} in der Sonne. Antippen zum Heranzoomen.`);
  }
  for (const [key, e] of groups) if (!live.has(key)) { e.marker.remove(); groups.delete(key); }
}

// ---------- Woher die Sonne kommt: eine Sonne am Kartenrand, die sanft hereinscheint ----------
function placeSun() {
  const el = $('#sun-dir');
  if (!map) return;
  const s = sunPosition(localToUtc(state.date.y, state.date.m, state.date.d, state.minutes), LECH.lat, LECH.lon);
  el.hidden = s.alt <= 0;
  if (s.alt <= 0) return;
  const wrap = $('.map-wrap');
  const W = wrap.clientWidth, bottom = mobile() ? detents()[detent] : wrap.clientHeight;
  const m = 26, cx = W / 2, cy = bottom / 2;
  const th = (s.az - map.getBearing()) * Math.PI / 180;
  const sx = Math.sin(th), sy = -Math.cos(th);
  const k = Math.min((cx - m) / Math.max(Math.abs(sx), 1e-6), Math.max(20, cy - m) / Math.max(Math.abs(sy), 1e-6));
  el.style.transform = `translate(${cx + sx * k}px, ${cy + sy * k}px)`;
  el.querySelector('b').textContent = `${Math.round(s.alt)}°`;
  el.setAttribute('aria-label', `Die Sonne steht ${Math.round(s.alt)} Grad hoch`);
}

function terracePoints() {
  return {
    type: 'FeatureCollection',
    features: venues.map((v) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [v.lon, v.lat] }, properties: { sun: markers.get(v.id)?.sun ? 1 : 0 } })),
  };
}

function loipePoints() {
  const utc = localToUtc(state.date.y, state.date.m, state.date.d, state.minutes);
  return {
    type: 'FeatureCollection',
    features: loipe.points.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { sun: sunOver(p.horizon, 1, p.lat, p.lon, utc) ? 1 : 0 } })),
  };
}

let mapFrame = 0;
function updateMap() {
  if (!map) return;
  cancelAnimationFrame(mapFrame);
  mapFrame = requestAnimationFrame(() => {
    for (const v of venues) {
      const m = markers.get(v.id);
      m.sun = statusAt(profile(v, state.date), state.minutes).sun;
      m.el.classList.toggle('sun', m.sun);
      m.el.classList.toggle('fav', favs.has(v.id));
      m.el.classList.toggle('open', state.open === v.id);
    }
    layoutPins();
    const src = map.getSource('loipe-pts');
    if (src) src.setData(loipePoints());
    map.getSource('terrassen')?.setData(terracePoints());
    placeSun();
    requestShadow();
  });
}

async function loadHeights(url, width, height) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const px = ctx.getImageData(0, 0, width, height).data;
  const heights = new Float32Array(width * height);
  for (let i = 0; i < heights.length; i++) heights[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / 10;
  return heights;
}

async function initShadow() {
  demMeta = await (await fetch('data/dem.json')).json();
  const heights = await loadHeights('data/dem.png', demMeta.width, demMeta.height);
  worker = new Worker('shadow-worker.js?v=4');
  worker.postMessage({ type: 'init', heights, w: demMeta.width, h: demMeta.height, cell: demMeta.cell, conv: demMeta.convergence, maxZ: demMeta.max }, [heights.buffer]);
  worker.onmessage = (e) => { shadowBusy = false; paintShadow(e.data); pumpShadow(); };
  shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = Math.ceil(demMeta.width / 2); shadowCanvas.height = Math.ceil(demMeta.height / 2);
  map.addSource('shadow', { type: 'canvas', canvas: shadowCanvas, coordinates: demMeta.corners, animate: true });
  map.addLayer({ id: 'shadow', type: 'raster', source: 'shadow', paint: { 'raster-opacity': 0.46, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'namen');
  map.getSource('shadow').pause();
  fineMeta = await (await fetch('data/fine.json')).json();
  map.on('moveend', checkFine);
  checkFine();
  requestShadow();
}

// Feines Raster mit Häusern und Bäumen: wird erst geladen, wenn man nah genug an Lech, Oberlech oder Zug ist.
let fineMeta = null, fineCanvas = null, fineState = 'off', fineOn = false;
function fineWanted() {
  if (!fineMeta || map.getZoom() < 13.6) return false;
  const b = map.getBounds(), c = fineMeta.corners;
  return b.getWest() < c[1][0] && b.getEast() > c[0][0] && b.getSouth() < c[0][1] && b.getNorth() > c[2][1];
}
async function checkFine() {
  const want = fineWanted();
  if (want && fineState === 'off') {
    fineState = 'loading';
    try {
      const heights = await loadHeights('data/fine.png', fineMeta.width, fineMeta.height);
      worker.postMessage({ type: 'fine', heights, w: fineMeta.width, h: fineMeta.height, k: fineMeta.k, c0: fineMeta.c0, r0: fineMeta.r0, max: fineMeta.max }, [heights.buffer]);
      fineCanvas = document.createElement('canvas');
      fineCanvas.width = fineMeta.width / 2; fineCanvas.height = fineMeta.height / 2;
      map.addSource('shadow-fine', { type: 'canvas', canvas: fineCanvas, coordinates: fineMeta.corners, animate: true });
      map.addLayer({ id: 'shadow-fine', type: 'raster', source: 'shadow-fine', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.46, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'namen');
      fineState = 'ready';
    } catch (err) { fineState = 'failed'; return; }
  }
  const on = fineState === 'ready' && fineWanted();
  if (on !== fineOn || on) { fineOn = on; requestShadow(true); }
}

/** Sichtbarer Kartenausschnitt in feinen Zellen, mit etwas Rand; scharf gerechnet wird nur dieser. */
function fineWindow() {
  const f = fineMeta, c = f.corners, b = map.getBounds(), S = 2;
  const fx = (lon) => ((lon - c[0][0]) / (c[1][0] - c[0][0])) * f.width;
  const fy = (lat) => ((c[0][1] - lat) / (c[0][1] - c[2][1])) * f.height;
  let x0 = fx(b.getWest()), x1 = fx(b.getEast()), y0 = fy(b.getNorth()), y1 = fy(b.getSouth());
  const mx = (x1 - x0) * 0.12, my = (y1 - y0) * 0.12;
  const snap = (v, max) => Math.min(max, Math.max(0, Math.round(v / 8) * 8));
  x0 = snap(x0 - mx, f.width); x1 = snap(x1 + mx, f.width); y0 = snap(y0 - my, f.height); y1 = snap(y1 + my, f.height);
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1, s: S } : null;
}

// Beim Schieben rechnet immer nur ein Auftrag; der neueste Sonnenstand wartet, ältere entfallen.
let shadowBusy = false, shadowWant = null, shadowFine = 0, shadowPause = 0;
function requestShadow(still = false) {
  if (!worker || !state.shadow) return;
  const s = sunPosition(localToUtc(state.date.y, state.date.m, state.date.d, state.minutes), LECH.lat, LECH.lon);
  const sharp = () => { shadowWant = { az: s.az, alt: s.alt, stride: 2, fineStride: fineOn ? 8 : 0, win: fineOn ? fineWindow() : null }; pumpShadow(); };
  clearTimeout(shadowFine);
  if (still) { sharp(); return; } // nur der Ausschnitt hat sich geändert, die Sonne steht
  shadowWant = { az: s.az, alt: s.alt, stride: 6, fineStride: fineOn ? 8 : 0 };
  pumpShadow();
  shadowFine = setTimeout(sharp, 160);
}
function pumpShadow() {
  if (shadowBusy || !shadowWant) return;
  shadowBusy = true;
  worker.postMessage({ type: 'render', ...shadowWant });
  shadowWant = null;
}

const tmp = document.createElement('canvas');
/** Malt ein Ergebnis in ein Rechteck der Zielfläche (ohne Angabe: die ganze Fläche). */
function paintInto(canvas, { ow, oh, out }, x = 0, y = 0, w = canvas.width, h = canvas.height) {
  tmp.width = ow; tmp.height = oh;
  const tctx = tmp.getContext('2d');
  const img = tctx.createImageData(ow, oh);
  for (let i = 0; i < out.length; i++) {
    if (out[i]) { img.data[i * 4] = 70; img.data[i * 4 + 1] = 54; img.data[i * 4 + 2] = 112; img.data[i * 4 + 3] = out[i] === 2 ? 255 : 235; }
  }
  tctx.putImageData(img, 0, 0);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(x, y, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(tmp, x, y, w, h);
  return ctx;
}
let coarseLast = null;
function paintShadow(res) {
  if (res.coarse) coarseLast = res.coarse;
  if (!coarseLast) return;
  const ctx = paintInto(shadowCanvas, coarseLast);
  const useFine = !!res.fine && fineOn;
  if (useFine) {
    // Im feinen Ausschnitt zeigt nur die feine Ebene den Schatten. Am Rand blenden beide ineinander.
    const f = fineMeta, q = fineCanvas.width / f.width;
    ctx.clearRect(f.c0 / 2 + 1, f.r0 / 2 + 1, f.width / f.k / 2 - 2, f.height / f.k / 2 - 2);
    const fctx = paintInto(fineCanvas, res.fine);
    if (res.win) {
      const w = res.win;
      paintInto(fineCanvas, w, w.x0 * q, w.y0 * q, w.ow * w.s * q, w.oh * w.s * q);
    }
    const W = fineCanvas.width, Hh = fineCanvas.height, band = 6;
    fctx.globalCompositeOperation = 'destination-out';
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, band, 0, 0, 0, band, Hh], [W, 0, W - band, 0, W - band, 0, band, Hh], [0, 0, 0, band, 0, 0, W, band], [0, Hh, 0, Hh - band, 0, Hh - band, W, band]]) {
      const g = fctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.33, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      fctx.fillStyle = g; fctx.fillRect(rx, ry, rw, rh);
    }
    fctx.globalCompositeOperation = 'source-over';
  }
  if (map.getLayer('shadow-fine')) map.setLayoutProperty('shadow-fine', 'visibility', useFine && state.shadow ? 'visible' : 'none');
  const srcs = [map.getSource('shadow'), useFine && map.getSource('shadow-fine')].filter(Boolean);
  for (const src of srcs) src.play();
  clearTimeout(shadowPause);
  shadowPause = setTimeout(() => { for (const src of srcs) src.pause(); }, 300);
}

// ---------- Bedienung ----------
function openVenue(id, fromMap) {
  const v = venues.find((x) => x.id === id);
  if (fromMap && state.filter === 'fav' && !favs.has(id)) setFilter('all', false);
  state.open = state.open === id && !fromMap ? null : id;
  renderList();
  if (state.open) {
    const row = list.querySelector(`.row[data-id="${id}"]`);
    if (fromMap && mobile() && detent === 2) setDetent(1);
    if (fromMap && row) row.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (!fromMap && map) {
      if (mobile() && detent === 0) setDetent(1);
      const p = mapPad();
      map.easeTo({ center: [v.lon, v.lat], zoom: Math.max(map.getZoom(), 14.5), offset: [(p.left - p.right) / 2, (p.top - p.bottom) / 2], duration: 600 });
    }
  }
}

function setFilter(f, render = true) {
  state.filter = f;
  for (const b of document.querySelectorAll('.filter button')) b.setAttribute('aria-selected', b.dataset.filter === f);
  if (render) renderList();
}

function setDate(d) {
  state.date = d;
  $('#date').value = iso(d);
  $('#date-read').textContent = dayLabel(d);
  $('#btn-date').setAttribute('aria-label', `Tag wählen, gewählt ist ${weekday(d)}, ${dayLabel(d)}`);
  $('#date-hint').textContent = `${weekday(d)}, ${d.d}. ${MONTHS[d.m - 1]} ${d.y}`;
  for (const c of document.querySelectorAll('#chips button')) c.setAttribute('aria-pressed', c.dataset.date === iso(d));
  renderList();
}

function wire() {
  const time = $('#time');
  time.value = state.minutes;
  time.addEventListener('input', () => { state.minutes = Number(time.value); tick(); });
  $('#btn-now').addEventListener('click', () => {
    const n = nowInLech();
    state.minutes = Math.min(T1, Math.max(T0, Math.round(n.minutes / 5) * 5));
    time.value = state.minutes;
    setDate({ y: n.y, m: n.m, d: n.d });
  });
  $('#date').addEventListener('change', (e) => e.target.value && setDate(fromIso(e.target.value)));
  $('#day-prev').addEventListener('click', () => setDate(shift(state.date, -1)));
  $('#day-next').addEventListener('click', () => setDate(shift(state.date, 1)));

  const chipDays = [[12, 24, 'Weihnachten'], [1, 15], [2, 1], [2, 15], [3, 1], [3, 15], [4, 1]];
  $('#chips').insertAdjacentHTML('afterbegin', chipDays.map(([m, d, label]) => {
    const day = seasonDay(m, d);
    return `<button type="button" data-date="${iso(day)}" aria-pressed="false">${label || dayLabel(day)}</button>`;
  }).join(''));
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setDate(fromIso(b.dataset.date));
    else if (e.target.closest('.pick')) { try { $('#date').showPicker(); } catch (err) { /* der Browser öffnet die Auswahl selbst */ } }
  });
  $('#btn-date').addEventListener('click', () => {
    const drawer = $('#date-drawer');
    drawer.hidden = !drawer.hidden;
    $('#btn-date').setAttribute('aria-expanded', !drawer.hidden);
    if (!drawer.hidden) $('#chips button[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    setDetent(detent);
  });

  for (const b of document.querySelectorAll('.filter button')) b.addEventListener('click', () => setFilter(b.dataset.filter));

  list.addEventListener('click', (e) => {
    const row = e.target.closest('.row');
    if (!row || row.dataset.id === 'loipe') return;
    if (e.target.closest('.star')) {
      const id = row.dataset.id;
      favs.has(id) ? favs.delete(id) : favs.add(id);
      localStorage.setItem('lech-favs', JSON.stringify([...favs]));
      renderList();
    } else if (e.target.closest('.row-main') || e.target.closest('.bar')) {
      openVenue(row.dataset.id, false);
    }
  });

  $('#btn-base').addEventListener('click', (e) => {
    state.ortho = !state.ortho;
    map.setLayoutProperty('luftbild', 'visibility', state.ortho ? 'visible' : 'none');
    e.target.textContent = state.ortho ? 'Karte' : 'Luftbild';
  });
  $('#btn-pisten').addEventListener('click', (e) => {
    state.pisten = !state.pisten;
    e.target.setAttribute('aria-pressed', state.pisten);
    for (const id of ['pisten-case', 'pisten', 'pisten-route', 'lifte']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', state.pisten ? 'visible' : 'none');
    $('#legend').hidden = !state.pisten;
  });
  $('#btn-shadow').addEventListener('click', (e) => {
    state.shadow = !state.shadow;
    e.target.setAttribute('aria-pressed', state.shadow);
    if (map.getLayer('shadow')) map.setLayoutProperty('shadow', 'visibility', state.shadow ? 'visible' : 'none');
    if (!state.shadow && map.getLayer('shadow-fine')) map.setLayoutProperty('shadow-fine', 'visibility', 'none');
    if (state.shadow) requestShadow();
  });
  $('#btn-info').addEventListener('click', () => $('#info').showModal());
  $('#btn-gift').addEventListener('click', () => { $('#info').close(); window.showGift(); });
  $('#info').addEventListener('click', (e) => { if (e.target.id === 'info' || e.target.closest('.close')) $('#info').close(); });
  wireSheet();
  window.addEventListener('resize', () => { setDetent(detent, false); if (state.open) fillDetail(state.open); });
}

async function start() {
  try {
    const [vj, lj] = await Promise.all([fetch('data/venues.json').then((r) => r.json()), fetch('data/loipe.json').then((r) => r.json())]);
    venues = vj.venues.map((v) => ({ ...v, step: vj.step }));
    loipe = lj;
  } catch (err) {
    list.innerHTML = '<li class="empty">Die Daten konnten nicht geladen werden. Verbindung prüfen und die Seite neu laden.</li>';
    return;
  }
  const saved = JSON.parse(localStorage.getItem('lech-favs') || 'null');
  favs = new Set(saved || venues.filter((v) => v.fav).map((v) => v.id));
  wire();
  setDate(state.date);
  try { initMap(); } catch (err) {
    const n = $('#map-note'); n.hidden = false; n.textContent = 'Die Karte braucht WebGL und lässt sich hier nicht anzeigen. Die Liste funktioniert trotzdem.';
  }
}
start();
