// Rechnet für einen Sonnenstand, welche Zellen im Schatten liegen.
// Grob: Gelände in 8 m für das ganze Gebiet. Fein: Oberfläche mit Häusern und Bäumen in 2 m
// für Lech, Oberlech und Zug; der Strahl läuft erst durch das feine, dann durch das grobe Raster.
let H = null, w = 0, h = 0, cell = 8, conv = 0, maxZ = 3000;
let F = null, fw = 0, fh = 0, K = 4, c0 = 0, r0 = 0, fmax = 0;
const NEAR = 220; // feine Zellen, danach zählt nur noch das Gelände

function coarse(az, alt, s) {
  const ow = Math.ceil(w / s), oh = Math.ceil(h / s);
  const out = new Uint8Array(ow * oh);
  if (alt <= 0) { out.fill(2); return { ow, oh, out }; }
  const a = (az + conv) * Math.PI / 180;
  const dx = Math.sin(a), dy = -Math.cos(a);
  const rise = Math.tan(alt * Math.PI / 180) * cell;
  for (let oy = 0; oy < oh; oy++) {
    const y = oy * s;
    for (let ox = 0; ox < ow; ox++) {
      const x = ox * s;
      const z = H[y * w + x] + 2;
      let t = 1.5, shade = 0;
      for (;;) {
        const px = x + dx * t, py = y + dy * t;
        if (px < 0 || py < 0 || px >= w || py >= h) break;
        const zr = z + t * rise;
        if (zr > maxZ) break;
        if (H[(py | 0) * w + (px | 0)] > zr) { shade = 1; break; }
        t += 1 + t * 0.03;
      }
      out[oy * ow + ox] = shade;
    }
  }
  return { ow, oh, out };
}

/** Fenster x0..x1, y0..y1 in feinen Zellen; die Ecken müssen Vielfache von s sein. */
function fine(az, alt, s, x0 = 0, y0 = 0, x1 = fw, y1 = fh) {
  const ow = Math.ceil((x1 - x0) / s), oh = Math.ceil((y1 - y0) / s);
  const out = new Uint8Array(ow * oh);
  if (alt <= 0) { out.fill(2); return { ow, oh, out, x0, y0, s }; }
  const a = (az + conv) * Math.PI / 180;
  const dx = Math.sin(a), dy = -Math.cos(a);
  const rise = Math.tan(alt * Math.PI / 180) * cell;
  const riseF = rise / K;
  for (let oy = 0; oy < oh; oy++) {
    const y = y0 + oy * s;
    for (let ox = 0; ox < ow; ox++) {
      const x = x0 + ox * s;
      const z = F[y * fw + x] + 1.2;
      let t = 1.5, shade = 0;
      for (;;) {
        if (t > NEAR) break;
        const px = x + dx * t, py = y + dy * t;
        if (px < 0 || py < 0 || px >= fw || py >= fh) break;
        const zr = z + t * riseF;
        if (zr > fmax) break;
        if (F[(py | 0) * fw + (px | 0)] > zr) { shade = 1; break; }
        t += 1 + t * 0.03;
      }
      if (!shade) {
        const X = c0 + x / K, Y = r0 + y / K;
        let tc = Math.max(t / K, 1.5);
        for (;;) {
          const px = X + dx * tc, py = Y + dy * tc;
          if (px < 0 || py < 0 || px >= w || py >= h) break;
          const zr = z + tc * rise + 1.5;
          if (zr > maxZ) break;
          if (H[(py | 0) * w + (px | 0)] > zr) { shade = 1; break; }
          tc += 1 + tc * 0.03;
        }
      }
      out[oy * ow + ox] = shade;
    }
  }
  return { ow, oh, out, x0, y0, s };
}

let lastCoarse = '';
onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    ({ w, h, cell, conv, maxZ } = m);
    H = m.heights;
  } else if (m.type === 'fine') {
    F = m.heights; fw = m.w; fh = m.h; K = m.k; c0 = m.c0; r0 = m.r0; fmax = m.max;
  } else if (m.type === 'render' && H) {
    const t0 = performance.now();
    // Ändert sich nur der Kartenausschnitt, bleibt das grobe Bild stehen.
    const key = `${m.az}|${m.alt}|${m.stride}`;
    const c = key === lastCoarse ? null : coarse(m.az, m.alt, m.stride);
    lastCoarse = key;
    const on = m.fineStride && F;
    const f = on ? fine(m.az, m.alt, m.fineStride) : null;
    const win = on && m.win ? fine(m.az, m.alt, m.win.s, m.win.x0, m.win.y0, m.win.x1, m.win.y1) : null;
    postMessage({ coarse: c, fine: f, win, ms: performance.now() - t0 }, [c, f, win].filter(Boolean).map((r) => r.out.buffer));
  }
};
