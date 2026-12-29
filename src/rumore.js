/**
 * Rumori procedurali con seme (usati dal worker di generazione).
 * Tutto è scritto per la velocità: niente oggetti creati nei cicli caldi.
 */

export function mulberry32(seme) {
  let a = seme >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GX = new Float32Array([1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0]);
const GY = new Float32Array([1, 1, -1, -1, 0, 0, 0, 0, 1, -1, 1, -1]);

/** Simplex 2D (Gustavson) con tabella di permutazione derivata dal seme. Valori circa in [-1, 1]. */
export function creaSimplex(seme) {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  const r = mulberry32(seme * 9301 + 49297);
  for (let i = 255; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  const perm = new Uint8Array(512);
  const pm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; pm[i] = perm[i] % 12; }

  return function simplex(xin, yin) {
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);
    let i1, j1;
    if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) { const g = pm[ii + perm[jj]]; t0 *= t0; n += t0 * t0 * (GX[g] * x0 + GY[g] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) { const g = pm[ii + i1 + perm[jj + j1]]; t1 *= t1; n += t1 * t1 * (GX[g] * x1 + GY[g] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) { const g = pm[ii + 1 + perm[jj + 1]]; t2 *= t2; n += t2 * t2 * (GX[g] * x2 + GY[g] * y2); }
    return 70 * n;
  };
}

/** Hash intero → [0,1) */
export function hash2(ix, iy, seme) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seme, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Worley 2D: scrive F1, F2 e il valore casuale della cella più vicina in W. */
export const W = { f1: 0, f2: 0, id: 0 };
export function worley(x, y, seme, jitter = 0.9) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = xi + ox, cy = yi + oy;
      const px = cx + 0.5 + (hash2(cx, cy, seme) - 0.5) * jitter;
      const py = cy + 0.5 + (hash2(cx, cy, seme + 17) - 0.5) * jitter;
      const dx = px - x, dy = py - y;
      const d = dx * dx + dy * dy;
      if (d < f1) { f2 = f1; f1 = d; id = hash2(cx, cy, seme + 31); } else if (d < f2) f2 = d;
    }
  }
  W.f1 = Math.sqrt(f1); W.f2 = Math.sqrt(f2); W.id = id;
  return W;
}

const ROT_C = Math.cos(0.6435), ROT_S = Math.sin(0.6435); // ~36.87°, decorrela le ottave

/** fBm semplice in [-1,1] */
export function fbm(n, x, y, ottave, lac = 2, pers = 0.5) {
  let somma = 0, amp = 1, norma = 0;
  for (let o = 0; o < ottave; o++) {
    somma += amp * n(x, y);
    norma += amp;
    const nx = (x * ROT_C - y * ROT_S) * lac + 13.7;
    y = (x * ROT_S + y * ROT_C) * lac + 7.3;
    x = nx;
    amp *= pers;
  }
  return somma / norma;
}

/**
 * Valuta un tipo di strato in coordinate di rumore (già scalate). Restituisce circa [0,1].
 * L = { tipo, ottave, lac, pers, nitidezza, seme }
 */
export function valutaStrato(n, L, x, y) {
  const ott = L.ottave, lac = L.lac, pers = L.pers;
  switch (L.tipo) {
    case 'creste': {
      // multifrattale a creste (Musgrave): le ottave fini compaiono soprattutto sulle creste
      let somma = 0, amp = 1, peso = 1, norma = 0;
      for (let o = 0; o < ott; o++) {
        let v = 1 - Math.abs(n(x, y));
        v = Math.pow(v, L.nitidezza);
        v *= peso;
        peso = Math.min(1, Math.max(0, v * 1.6));
        somma += v * amp;
        norma += amp;
        const nx = (x * ROT_C - y * ROT_S) * lac + 13.7;
        y = (x * ROT_S + y * ROT_C) * lac + 7.3;
        x = nx;
        amp *= pers;
      }
      return somma / norma;
    }
    case 'alpino': {
      // fBm smorzato dalle derivate (alla Quilez): i pendii ripidi perdono dettaglio, come dopo l'erosione
      let somma = 0, amp = 1, norma = 0, dx = 0, dy = 0;
      const e = 0.01, k = L.nitidezza;
      for (let o = 0; o < ott; o++) {
        const v = n(x, y);
        const gx = (n(x + e, y) - v) / e;
        const gy = (n(x, y + e) - v) / e;
        dx += gx * 0.35; dy += gy * 0.35;
        somma += amp * v / (1 + k * (dx * dx + dy * dy));
        norma += amp;
        const nx = (x * ROT_C - y * ROT_S) * lac + 13.7;
        y = (x * ROT_S + y * ROT_C) * lac + 7.3;
        x = nx;
        amp *= pers;
      }
      return 0.5 + 0.5 * (somma / norma) * 1.4;
    }
    case 'dossi': {
      let somma = 0, amp = 1, norma = 0;
      for (let o = 0; o < ott; o++) {
        somma += amp * Math.abs(n(x, y));
        norma += amp;
        const nx = (x * ROT_C - y * ROT_S) * lac + 13.7;
        y = (x * ROT_S + y * ROT_C) * lac + 7.3;
        x = nx;
        amp *= pers;
      }
      return Math.min(1, (somma / norma) * 1.8);
    }
    case 'celle': {
      let somma = 0, amp = 1, norma = 0;
      for (let o = 0; o < Math.min(ott, 6); o++) {
        const w = worley(x, y, L.seme + o * 101);
        let v = Math.max(0, 1 - w.f1 * 1.15);
        v = Math.pow(v, L.nitidezza) * (0.55 + 0.45 * w.id);
        somma += v * amp;
        norma += amp;
        x = x * lac + 5.1; y = y * lac + 3.3;
        amp *= pers;
      }
      return somma / norma;
    }
    case 'fratture': {
      let somma = 0, amp = 1, norma = 0;
      for (let o = 0; o < Math.min(ott, 6); o++) {
        const w = worley(x + 0.3 * n(x * 0.7, y * 0.7), y, L.seme + o * 101);
        let v = Math.min(1, (w.f2 - w.f1) * 1.6);
        v = Math.pow(v, 1 / Math.max(0.2, L.nitidezza));
        somma += v * amp;
        norma += amp;
        x = x * lac + 5.1; y = y * lac + 3.3;
        amp *= pers;
      }
      return somma / norma;
    }
    case 'dune': {
      // creste trasversali asimmetriche (sopravento dolce, sottovento ripido) piegate dal rumore
      let somma = 0, amp = 1, norma = 0;
      const k = 0.72;
      for (let o = 0; o < Math.min(ott, 4); o++) {
        const u = x + 0.45 * n(x * 0.23, y * 0.23) + 0.15 * n(x * 0.9 + 4, y * 0.9);
        const f = u - Math.floor(u);
        let v = f < k ? f / k : (1 - f) / (1 - k);
        v = v * v * (3 - 2 * v);
        v = Math.pow(v, L.nitidezza) * (0.65 + 0.35 * (0.5 + 0.5 * n(x * 0.15 + 9, y * 0.4)));
        somma += v * amp;
        norma += amp;
        const nx = x * lac * 1.3 + y * 0.35 + 3.1;
        y = y * lac * 1.3 - x * 0.35 + 1.7;
        x = nx;
        amp *= pers;
      }
      return somma / norma;
    }
    case 'crateri': {
      let somma = 0, amp = 1, norma = 0;
      for (let o = 0; o < Math.min(ott, 5); o++) {
        const w = worley(x, y, L.seme + o * 101, 0.75);
        const r = 0.18 + 0.32 * w.id; // raggio del cratere della cella
        const d = w.f1 / r;
        let v;
        if (d < 1) v = d * d * 0.9 - 0.55 + 0.25 * Math.exp(-((d - 1) * (d - 1)) * 30);
        else v = 0.35 * Math.exp(-(d - 1) * L.nitidezza * 2.5);
        // non tutte le celle hanno un cratere
        if (w.id < 0.25) v *= 0.15;
        somma += v * amp;
        norma += amp;
        x = x * lac + 5.1; y = y * lac + 3.3;
        amp *= pers;
      }
      return 0.5 + 0.5 * somma / norma;
    }
    default: { // fbm
      return 0.5 + 0.5 * fbm(n, x, y, ott, lac, pers) * 1.35;
    }
  }
}
