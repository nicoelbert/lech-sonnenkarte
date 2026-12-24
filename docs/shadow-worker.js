// Rechnet für einen Sonnenstand, welche Geländezellen im Schatten liegen.
let H = null, w = 0, h = 0, cell = 8, conv = 0, maxZ = 3000;

onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    ({ w, h, cell, conv, maxZ } = m);
    H = m.heights;
    return;
  }
  if (m.type === 'render' && H) {
    const s = m.stride;
    const ow = Math.ceil(w / s), oh = Math.ceil(h / s);
    const out = new Uint8Array(ow * oh);
    if (m.alt <= 0) {
      out.fill(2);
    } else {
      const a = (m.az + conv) * Math.PI / 180;
      const dx = Math.sin(a), dy = -Math.cos(a);
      const rise = Math.tan(m.alt * Math.PI / 180) * cell;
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
    }
    postMessage({ id: m.id, ow, oh, out }, [out.buffer]);
  }
};
