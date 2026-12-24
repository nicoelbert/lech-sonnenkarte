// Sonnenstand und Ortszeit für Lech. Formeln nach dem bekannten Näherungsverfahren
// (Astronomy Answers / SunCalc), Genauigkeit deutlich besser als 0,1°.

const RAD = Math.PI / 180;
const DAY_MS = 86400000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;

/** Sonnenstand: az in Grad ab Nord im Uhrzeigersinn, alt in Grad über dem mathematischen Horizont. */
export function sunPosition(utcMs, lat, lon) {
  const lw = RAD * -lon;
  const phi = RAD * lat;
  const d = utcMs / DAY_MS - 0.5 + J1970 - J2000;
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(OBLIQUITY) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(OBLIQUITY), Math.cos(L));
  const H = RAD * (280.16 + 360.9856235 * d) - lw - ra;
  let alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)) / RAD;
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) / RAD;
  if (alt > -1) alt += 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * RAD) / 60; // Lichtbrechung
  return { az: (((az + 180) % 360) + 360) % 360, alt };
}

function lastSunday(year, monthIndex) {
  const d = new Date(Date.UTC(year, monthIndex + 1, 0));
  return d.getUTCDate() - d.getUTCDay();
}

/** Gilt zu diesem UTC-Zeitpunkt in Österreich Sommerzeit? */
export function isSummerTime(utcMs) {
  const y = new Date(utcMs).getUTCFullYear();
  const start = Date.UTC(y, 2, lastSunday(y, 2), 1);
  const end = Date.UTC(y, 9, lastSunday(y, 9), 1);
  return utcMs >= start && utcMs < end;
}

/** Ortszeit in Lech (Jahr, Monat 1–12, Tag, Minuten seit Mitternacht) als UTC-Millisekunden. */
export function localToUtc(y, m, d, minutes) {
  const guess = Date.UTC(y, m - 1, d, 0, minutes) - 3600000;
  return isSummerTime(guess - 3600000) ? guess - 3600000 : guess;
}

/** Heutiges Datum und Uhrzeit in Lech, egal wo das Gerät steht. */
export function nowInLech() {
  const t = Date.now();
  const local = new Date(t + (isSummerTime(t) ? 2 : 1) * 3600000);
  return {
    y: local.getUTCFullYear(),
    m: local.getUTCMonth() + 1,
    d: local.getUTCDate(),
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
}
