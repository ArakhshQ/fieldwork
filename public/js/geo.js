// geo.js: owned by the atlas builder; keep the exports.
// One projection for every map on the site (browser and server import this same file):
// Albers equal-area for the lower 48 states, with Alaska, Hawaii and Puerto Rico as insets,
// all inside a 1000 x 620 box. project(lon, lat) returns [x, y] in that box, or null.

export const US_BOX = Object.freeze({ w: 1000, h: 620 });

const RAD = Math.PI / 180;

function albers(lat1, lat2, lat0, lon0) {
  const p1 = lat1 * RAD, p2 = lat2 * RAD;
  const n = (Math.sin(p1) + Math.sin(p2)) / 2;
  const c = Math.cos(p1) ** 2 + 2 * n * Math.sin(p1);
  const r0 = Math.sqrt(c - 2 * n * Math.sin(lat0 * RAD)) / n;
  const f = (lon, lat) => {
    const t = n * (lon - lon0) * RAD;
    const r = Math.sqrt(c - 2 * n * Math.sin(lat * RAD)) / n;
    return [r * Math.sin(t), r0 - r * Math.cos(t)];
  };
  // The inverse: projected [x, y] back to [lon, lat].
  f.inverse = (x, y) => {
    const r = Math.hypot(x, r0 - y);
    const s = (c - (r * n) ** 2) / (2 * n);
    if (Math.abs(s) > 1) return null;
    return [lon0 + Math.atan2(x, r0 - y) / n / RAD, Math.asin(s) / RAD];
  };
  return f;
}

// Each region: a projection, the bounds of its projected land, and where it sits in the box.
const L48 = { f: albers(29.5, 45.5, 37.5, -96), x0: -0.3684, y1: 0.2455, k: 1250, ox: 49, oy: 22 };
const AK = { f: albers(55, 65, 50, -154), x0: -0.2344, y1: 0.3711, k: 400, ox: 24, oy: 462 };
const HI = { f: albers(8, 18, 13, -157), x0: -0.1585, y1: 0.161, k: 720, ox: 236, oy: 548 };

// Rough boxes that decide which region a point belongs to.
const inAlaska = (lon, lat) => lat > 51 && (lon < -129.9 || lon > 170);
const inHawaii = (lon, lat) => lat > 18 && lat < 23 && lon < -154 && lon > -161;
const inPuertoRico = (lon, lat) => lat > 17.5 && lat < 18.7 && lon > -67.5 && lon < -65.1;
const inLower48 = (lon, lat) => lat >= 24 && lat <= 49.6 && lon >= -125.2 && lon <= -66.5;

function place(region, lon, lat) {
  const [x, y] = region.f(lon, lat);
  return [region.ox + (x - region.x0) * region.k, region.oy + (region.y1 - y) * region.k];
}

/** Which part of the map a point falls in: 'L48' | 'AK' | 'HI' | 'PR' | null. */
export function region(lon, lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  if (inAlaska(lon, lat)) return 'AK';
  if (inHawaii(lon, lat)) return 'HI';
  if (inPuertoRico(lon, lat)) return 'PR';
  if (inLower48(lon, lat)) return 'L48';
  return null;
}

/** Longitude/latitude to [x, y] in the 1000 x 620 box; null when outside the map. */
export function project(lon, lat) {
  lon = Number(lon); lat = Number(lat);
  switch (region(lon, lat)) {
    case 'L48': return place(L48, lon, lat);
    case 'AK': return place(AK, lon > 0 ? lon - 360 : lon, lat);
    case 'HI': return place(HI, lon, lat);
    case 'PR': {
      // A small equirectangular inset off Florida's east coast.
      const k = 40;
      return [880 + (lon + 67.4) * k * Math.cos(18.2 * RAD), 566 + (18.6 - lat) * k];
    }
    default: return null;
  }
}

/**
 * [x, y] in the 1000 x 620 box back to [lon, lat] for the lower 48 states; null outside them
 * (the insets and the sea). Used to say where a tap on the map landed.
 */
export function unproject(x, y) {
  x = Number(x); y = Number(y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const ll = L48.f.inverse((x - L48.ox) / L48.k + L48.x0, L48.y1 - (y - L48.oy) / L48.k);
  return ll && region(ll[0], ll[1]) === 'L48' ? ll : null;
}

/** Miles between two [lon, lat] points (great circle). */
export function miles(a, b) {
  const h = Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The inset frames, for drawing a hairline box around them. */
export const INSETS = Object.freeze({
  AK: Object.freeze({ x: 16, y: 454, w: 204, h: 140 }),
  HI: Object.freeze({ x: 228, y: 540, w: 156, h: 54 }),
  PR: Object.freeze({ x: 872, y: 556, w: 96, h: 40 }),
});
