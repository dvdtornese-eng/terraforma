/**
 * Cuore della generazione del terreno (funzioni pure, provabili anche in Node).
 *
 * Unità: le coordinate del rumore sono in km; le altezze escono normalizzate (circa 0–1)
 * e lo shader le moltiplica per il dislivello massimo in metri.
 */
import { creaSimplex, fbm, valutaStrato, mulberry32 } from './rumore.js';

const N_STRATI = 4;
export const FATTORE_ESTERNO = 8; // l'orizzonte copre 8 × 8 volte il terreno principale

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1e-9)));
  return t * t * (3 - 2 * t);
};
const smax = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};
const smin = (a, b, k) => -smax(-a, -b, k);

/** Prepara una funzione campo(x, y) → altezza grezza, con tutti i rumori già istanziati. */
function preparaCampo(v, importata) {
  const seme = v['mondo.seme'] | 0;
  const S = v['mondo.dimensione'];
  const nWarp = creaSimplex(seme + 1000);
  const warpF = v['mondo.warp.forza'];
  const warpS = v['mondo.warp.scala'];
  const warpO = v['mondo.warp.ottave'] | 0;

  const strati = [];
  for (let i = 0; i < N_STRATI; i++) {
    const k = `strato.${i}.`;
    if (!v[k + 'attivo']) continue;
    const a = (v[k + 'rot'] * Math.PI) / 180;
    const semeStrato = seme * 31 + (v[k + 'seme'] | 0) * 7919 + i * 104729;
    strati.push({
      tipo: v[k + 'tipo'], fusione: v[k + 'fusione'], ampiezza: v[k + 'ampiezza'], scala: v[k + 'scala'],
      ottave: v[k + 'ottave'] | 0, lac: v[k + 'lac'], pers: v[k + 'pers'], nitidezza: v[k + 'nitidezza'],
      potenza: v[k + 'potenza'], offset: v[k + 'offset'], dist: v[k + 'distorsione'],
      c: Math.cos(a), s: Math.sin(a), x: v[k + 'x'], y: v[k + 'y'], seme: semeStrato & 0x7fffffff,
      n: creaSimplex(semeStrato), maschera: v[k + 'maschera'], mscala: v[k + 'mscala'],
      msoglia: v[k + 'msoglia'], mmorb: v[k + 'mmorb'], nm: creaSimplex(semeStrato + 5003),
    });
  }

  const imp = importata && v['import.attiva'] ? importata : null;
  const impPeso = v['import.peso'];
  const impModo = v['import.modo'];
  const impInv = v['import.inverti'];
  function campioneImport(x, y) {
    // (x, y) in km → uv della mappa importata (bordi estesi)
    const u = Math.min(1, Math.max(0, x / S + 0.5)) * (imp.w - 1);
    const w = Math.min(1, Math.max(0, y / S + 0.5)) * (imp.h - 1);
    const i = Math.min(imp.w - 2, u | 0), j = Math.min(imp.h - 2, w | 0);
    const fu = u - i, fw = w - j, d = imp.dati, W = imp.w;
    const a = d[j * W + i] * (1 - fu) + d[j * W + i + 1] * fu;
    const b = d[(j + 1) * W + i] * (1 - fu) + d[(j + 1) * W + i + 1] * fu;
    const r = a * (1 - fw) + b * fw;
    return impInv ? 1 - r : r;
  }

  return function campo(x, y) {
    let qx = 0, qy = 0;
    if (warpF > 0) {
      qx = fbm(nWarp, x / warpS + 5.2, y / warpS + 1.3, warpO) * warpF;
      qy = fbm(nWarp, x / warpS + 9.1, y / warpS + 4.7, warpO) * warpF;
    }
    let h = 0;
    let base = 0;
    if (imp) {
      base = campioneImport(x, y) * impPeso;
      if (impModo === 'sostituisci') return base;
      if (impModo === 'somma') h = base;
    }
    for (let i = 0; i < strati.length; i++) {
      const L = strati[i];
      const px = x + qx * L.dist + L.x, py = y + qy * L.dist + L.y;
      const rx = px * L.c - py * L.s, ry = px * L.s + py * L.c;
      let val = valutaStrato(L.n, L, rx / L.scala, ry / L.scala);
      val = Math.pow(Math.max(0, val), L.potenza) + L.offset;
      let nuovo;
      switch (L.fusione) {
        case 'massimo': nuovo = Math.max(h, val * L.ampiezza); break;
        case 'minimo': nuovo = i === 0 ? val * L.ampiezza : Math.min(h, val * L.ampiezza); break;
        case 'moltiplica': nuovo = h * (1 - L.ampiezza + L.ampiezza * val * 2); break;
        case 'sottrai': nuovo = h - val * L.ampiezza; break;
        default: nuovo = h + val * L.ampiezza;
      }
      let m = 1;
      if (L.maschera === 'rumore') {
        const r = 0.5 + 0.5 * fbm(L.nm, px / L.mscala, py / L.mscala, 3) * 1.3;
        m = smoothstep(L.msoglia - L.mmorb * 0.5, L.msoglia + L.mmorb * 0.5, r);
      } else if (L.maschera === 'radiale' || L.maschera === 'radiale-inv') {
        const d = Math.hypot(x, y) / (S * 0.5);
        m = 1 - smoothstep(L.msoglia - L.mmorb * 0.5, L.msoglia + L.mmorb * 0.5, d);
        if (L.maschera === 'radiale-inv') m = 1 - m;
      }
      h = m >= 1 ? nuovo : h + (nuovo - h) * m;
    }
    if (imp && impModo === 'moltiplica') h *= base;
    return h;
  };
}

/** Operazioni puntuali dopo la normalizzazione: forma, curva, pianure, altipiani, terrazze. */
function preparaPost(v) {
  const S = v['mondo.dimensione'];
  const seme = v['mondo.seme'] | 0;
  const nf = creaSimplex(seme + 7777);
  const tipo = v['forma.tipo'];
  const raggio = v['forma.raggio'], morb = v['forma.morbidezza'], forza = v['forma.forza'], fondo = v['forma.fondo'];
  const esp = v['forma.esponente'], base = v['forma.base'];
  const pL = v['forma.pianure.livello'], pF = v['forma.pianure.forza'];
  const aL = v['forma.altopiano.livello'], aF = v['forma.altopiano.forza'];
  const tP = v['forma.terrazze.passi'] | 0, tF = v['forma.terrazze.forza'], tA = v['forma.terrazze.alzata'], tR = v['forma.terrazze.rumore'];

  return function post(h, x, y) {
    const ux = x / (S * 0.5), uy = y / (S * 0.5);
    if (tipo !== 'nessuna' && forza > 0) {
      // il bordo della forma viene increspato dal rumore, così non sembra un compasso
      const incr = fbm(nf, x / (S * 0.18), y / (S * 0.18), 4) * 0.22;
      let m = 1, extra = 0;
      if (tipo === 'isola') {
        const d = Math.hypot(ux, uy) + incr;
        m = 1 - smoothstep(raggio - morb * 0.5, raggio + morb * 0.5, d);
      } else if (tipo === 'arcipelago') {
        const d = Math.hypot(ux, uy) + incr * 0.5;
        const isole = 0.5 + 0.5 * fbm(nf, x / (S * 0.12) + 31, y / (S * 0.12) - 17, 4) * 1.4;
        m = smoothstep(0.62 - raggio * 0.3 - morb * 0.2, 0.62 - raggio * 0.3 + morb * 0.2, isole);
        m *= 1 - smoothstep(1.0 - morb * 0.3, 1.25, d);
      } else if (tipo === 'cratere') {
        const d = Math.hypot(ux, uy) + incr * 0.4;
        const orlo = Math.exp(-(((d - raggio) / Math.max(0.03, morb * 0.5)) ** 2));
        const conca = d < raggio ? 1 - (d / raggio) ** 2 : 0;
        extra = orlo * 0.45 - conca * fondo * 1.4;
        m = 1;
      } else if (tipo === 'valle') {
        const d = Math.abs(uy + incr * 0.8);
        m = 0.12 + 0.88 * smoothstep(raggio * 0.25 - morb * 0.2, raggio * 0.25 + morb * 0.6, d);
        extra = -(1 - smoothstep(0, raggio * 0.25 + morb * 0.3, d)) * fondo * 0.3;
      } else if (tipo === 'cresta') {
        const d = Math.abs(uy + incr * 0.8);
        const c = 1 - smoothstep(0, raggio * 0.6 + morb * 0.3, d);
        m = 0.3 + 0.7 * c;
        extra = c * 0.25 - (1 - c) * fondo * 0.4;
      } else if (tipo === 'costa') {
        const t = uy + incr * 1.4;
        const t0 = raggio * 2 - 1.2;
        m = 1 - smoothstep(t0 - morb * 0.5, t0 + morb * 0.5, t);
      }
      const formato = h * m - fondo * (1 - m) + extra;
      h = h + (formato - h) * forza;
    }
    if (h > 0 && esp !== 1) h = Math.pow(h, esp);
    h += base;
    if (pL > 0 && pF > 0) h = h + (smax(h, pL, 0.06) - h) * pF;
    if (aL < 1 && aF > 0) h = h + (smin(h, aL + (h - aL) * 0.12, 0.04) - h) * aF;
    if (tP > 0 && tF > 0) {
      const sp = tR > 0 ? fbm(nf, x / (S * 0.07) + 3, y / (S * 0.07) + 8, 3) * tR * 0.6 : 0;
      const t = h * tP + sp;
      const f = Math.floor(t);
      const s = smoothstep(1 - tA, 1, t - f);
      const ht = (f + s - sp) / tP;
      h = h + (ht - h) * tF;
    }
    return h;
  };
}

/** Ricampiona una griglia quadrata (punti agli estremi inclusi) con interpolazione bilineare. */
export function ricampiona(src, Ns, Nd) {
  if (Ns === Nd) return new Float32Array(src);
  const out = new Float32Array(Nd * Nd);
  const k = (Ns - 1) / (Nd - 1);
  for (let j = 0; j < Nd; j++) {
    const y = j * k, iy = Math.min(Ns - 2, y | 0), fy = y - iy;
    for (let i = 0; i < Nd; i++) {
      const x = i * k, ix = Math.min(Ns - 2, x | 0), fx = x - ix;
      const p = iy * Ns + ix;
      const a = src[p] * (1 - fx) + src[p + 1] * fx;
      const b = src[p + Ns] * (1 - fx) + src[p + Ns + 1] * fx;
      out[j * Nd + i] = a * (1 - fy) + b * fy;
    }
  }
  return out;
}

function sfoca(h, N, passaggi, pesoBordo) {
  const tmp = new Float32Array(N * N);
  for (let p = 0; p < passaggi; p++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const x0 = x > 0 ? x - 1 : x, x1 = x < N - 1 ? x + 1 : x;
        const r = y * N;
        tmp[r + x] = (h[r + x0] + 2 * h[r + x] + h[r + x1]) * 0.25;
      }
    }
    for (let y = 0; y < N; y++) {
      const y0 = (y > 0 ? y - 1 : y) * N, y1 = (y < N - 1 ? y + 1 : y) * N, r = y * N;
      for (let x = 0; x < N; x++) {
        const s = (tmp[y0 + x] + 2 * tmp[r + x] + tmp[y1 + x]) * 0.25;
        const w = pesoBordo ? pesoBordo[r + x] : 1;
        h[r + x] += (s - h[r + x]) * w;
      }
    }
  }
}

/** Maschera 0 ai bordi → 1 all'interno: l'erosione sfuma, così il terreno si raccorda all'orizzonte. */
function mascheraBordo(N, larghezza) {
  const m = new Float32Array(N * N);
  if (larghezza <= 0) return m.fill(1);
  for (let y = 0; y < N; y++) {
    const dy = Math.min(y, N - 1 - y) / (N - 1);
    for (let x = 0; x < N; x++) {
      const dx = Math.min(x, N - 1 - x) / (N - 1);
      m[y * N + x] = smoothstep(0, larghezza, Math.min(dx, dy));
    }
  }
  return m;
}

/**
 * Erosione idraulica a gocce (sul modello di H. Kristof / S. Lague), in unità "di cella":
 * le altezze vengono riscalate in base al rapporto reale dislivello / lato, così il risultato
 * dipende dalla pendenza vera e non dalla risoluzione.
 */
function erosioneIdraulica(h, N, v, avanza) {
  const Hm = v['mondo.altezza'];
  const cella = (v['mondo.dimensione'] * 1000) / (N - 1);
  const scalaH = Hm / cella / 127.5;
  const H = new Float32Array(N * N);
  for (let i = 0; i < H.length; i++) H[i] = h[i] * scalaH;

  const f = (N - 1) / 511;
  const raggio = Math.max(1, v['ero.raggio'] * Math.sqrt(f));
  const durata = Math.max(4, Math.round(v['ero.durata'] * Math.sqrt(f)));
  const gocce = Math.round(v['ero.gocce'] * 0.5 * 512 * 512 * Math.pow(f, 1.5));
  const inerzia = v['ero.inerzia'], capacita = v['ero.capacita'], capMin = v['ero.capmin'];
  const kE = v['ero.erodi'], kD = v['ero.deposita'], evap = v['ero.evapora'], grav = v['ero.gravita'];

  // pennello di erosione: offset e pesi normalizzati
  const R = Math.ceil(raggio);
  const ox = [], oy = [], ow = [];
  let somma = 0;
  for (let y = -R; y <= R; y++) {
    for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x, y);
      if (d <= raggio) { ox.push(x); oy.push(y); const w = 1 - d / raggio; ow.push(w); somma += w; }
    }
  }
  const nb = ox.length;
  const BX = Int32Array.from(ox), BY = Int32Array.from(oy), BW = Float32Array.from(ow, (w) => w / somma);

  const flusso = new Float32Array(N * N);
  const deposito = new Float32Array(N * N);
  const rnd = mulberry32((v['mondo.seme'] | 0) * 7 + 3);
  const lim = N - 1;
  const passoAvanz = Math.max(1, Math.floor(gocce / 40));

  for (let g = 0; g < gocce; g++) {
    if (g % passoAvanz === 0) avanza('Erosione idraulica', g / gocce);
    let x = rnd() * (lim - 1), y = rnd() * (lim - 1);
    let dx = 0, dy = 0, vel = 1, acqua = 1, sed = 0;
    for (let vita = 0; vita < durata; vita++) {
      const ix = x | 0, iy = y | 0;
      const cx = x - ix, cy = y - iy;
      const idx = iy * N + ix;
      const hNW = H[idx], hNE = H[idx + 1], hSW = H[idx + N], hSE = H[idx + N + 1];
      const gx = (hNE - hNW) * (1 - cy) + (hSE - hSW) * cy;
      const gy = (hSW - hNW) * (1 - cx) + (hSE - hNE) * cx;
      const hVec = hNW * (1 - cx) * (1 - cy) + hNE * cx * (1 - cy) + hSW * (1 - cx) * cy + hSE * cx * cy;
      dx = dx * inerzia - gx * (1 - inerzia);
      dy = dy * inerzia - gy * (1 - inerzia);
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1e-10) break;
      dx /= len; dy /= len;
      x += dx; y += dy;
      flusso[idx] += acqua;
      if (x < 0 || x >= lim || y < 0 || y >= lim) break;

      const jx = x | 0, jy = y | 0, ex = x - jx, ey = y - jy, jdx = jy * N + jx;
      const hNuova = H[jdx] * (1 - ex) * (1 - ey) + H[jdx + 1] * ex * (1 - ey) + H[jdx + N] * (1 - ex) * ey + H[jdx + N + 1] * ex * ey;
      const dh = hNuova - hVec;
      const cap = Math.max(-dh * vel * acqua * capacita, capMin);

      if (sed > cap || dh > 0) {
        const q = dh > 0 ? Math.min(dh, sed) : (sed - cap) * kD;
        sed -= q;
        H[idx] += q * (1 - cx) * (1 - cy);
        H[idx + 1] += q * cx * (1 - cy);
        H[idx + N] += q * (1 - cx) * cy;
        H[idx + N + 1] += q * cx * cy;
        deposito[idx] += q;
      } else {
        const q = Math.min((cap - sed) * kE, -dh);
        for (let b = 0; b < nb; b++) {
          const px = ix + BX[b], py = iy + BY[b];
          if (px < 0 || py < 0 || px > lim || py > lim) continue;
          const w = q * BW[b];
          H[py * N + px] -= w;
          sed += w;
        }
      }
      vel = Math.sqrt(Math.max(0, vel * vel - dh * grav));
      if (vel > 12) vel = 12;
      acqua *= 1 - evap;
    }
  }
  const out = new Float32Array(N * N);
  for (let i = 0; i < out.length; i++) out[i] = H[i] / scalaH;
  // il deposito è in unità di cella: riportalo in altezza normalizzata
  for (let i = 0; i < deposito.length; i++) deposito[i] /= scalaH;
  return { h: out, flusso, deposito };
}

function erosioneTermica(h, N, v, accumulo, avanza) {
  const cella = (v['mondo.dimensione'] * 1000) / (N - 1);
  const talus = (Math.tan((v['termica.angolo'] * Math.PI) / 180) * cella) / v['mondo.altezza'];
  const tD = talus * Math.SQRT2;
  const k = v['termica.forza'] * 0.25;
  const it = v['termica.iterazioni'] | 0;
  const d = new Float32Array(N * N);
  for (let n = 0; n < it; n++) {
    avanza('Erosione termica', n / it);
    d.fill(0);
    for (let y = 0; y < N - 1; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x, hi = h[i];
        // destra
        if (x < N - 1) { const j = i + 1, s = hi - h[j]; if (s > talus) { const m = (s - talus) * k; d[i] -= m; d[j] += m; accumulo[j] += m; } else if (-s > talus) { const m = (-s - talus) * k; d[j] -= m; d[i] += m; accumulo[i] += m; } }
        // sotto
        { const j = i + N, s = hi - h[j]; if (s > talus) { const m = (s - talus) * k; d[i] -= m; d[j] += m; accumulo[j] += m; } else if (-s > talus) { const m = (-s - talus) * k; d[j] -= m; d[i] += m; accumulo[i] += m; } }
        // diagonali
        if (x < N - 1) { const j = i + N + 1, s = hi - h[j]; if (s > tD) { const m = (s - tD) * k * 0.7; d[i] -= m; d[j] += m; accumulo[j] += m; } else if (-s > tD) { const m = (-s - tD) * k * 0.7; d[j] -= m; d[i] += m; accumulo[i] += m; } }
        if (x > 0) { const j = i + N - 1, s = hi - h[j]; if (s > tD) { const m = (s - tD) * k * 0.7; d[i] -= m; d[j] += m; accumulo[j] += m; } else if (-s > tD) { const m = (-s - tD) * k * 0.7; d[j] -= m; d[i] += m; accumulo[i] += m; } }
      }
    }
    for (let i = 0; i < h.length; i++) h[i] += d[i];
  }
}

/** Occlusione ambientale per orizzonte (12 direzioni, passi esponenziali). Restituisce 0 (buio) – 1. */
function occlusione(h, N, v, avanza) {
  const Hm = v['mondo.altezza'];
  const cella = (v['mondo.dimensione'] * 1000) / (N - 1);
  const R = Math.max(2, (v['ao.raggio'] * (N - 1)) / 511);
  const dist = [];
  for (let t = 1; t <= R; t *= 1.45) dist.push(t);
  const ND = 12;
  const DX = [], DY = [];
  for (let k = 0; k < ND; k++) { DX.push(Math.cos((k / ND) * Math.PI * 2)); DY.push(Math.sin((k / ND) * Math.PI * 2)); }
  const ao = new Float32Array(N * N);
  const lim = N - 1;
  for (let y = 0; y < N; y++) {
    if (y % 32 === 0) avanza('Occlusione ambientale', y / N);
    for (let x = 0; x < N; x++) {
      const h0 = h[y * N + x] * Hm;
      let somma = 0;
      for (let k = 0; k < ND; k++) {
        let mx = 0;
        for (let s = 0; s < dist.length; s++) {
          const t = dist[s];
          let px = Math.round(x + DX[k] * t), py = Math.round(y + DY[k] * t);
          if (px < 0) px = 0; else if (px > lim) px = lim;
          if (py < 0) py = 0; else if (py > lim) py = lim;
          const p = (h[py * N + px] * Hm - h0) / (t * cella);
          if (p > mx) mx = p;
        }
        somma += mx / Math.sqrt(1 + mx * mx);
      }
      ao[y * N + x] = 1 - somma / ND;
    }
  }
  return ao;
}

function normalizzaMappa(a, scala) {
  // porta una mappa di accumulo in 0–1 con curva logaritmica, robusta ai pochi valori estremi
  let somma = 0, n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] > 0) { somma += a[i]; n++; }
  if (!n) return a;
  const media = somma / n;
  const k = 1 / (media * scala);
  for (let i = 0; i < a.length; i++) a[i] = 1 - Math.exp(-a[i] * k);
  return a;
}

/** Punto d'ingresso: genera tutto. */
export function generaMappa(m, avanza = () => {}) {
  const v = m.v;
  const N = m.N | 0;
  const S = v['mondo.dimensione'];
  const campo = preparaCampo(v, m.importata);
  const post = preparaPost(v);

  // 1. campo grezzo
  const h = new Float32Array(N * N);
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < N; j++) {
    if (j % 16 === 0) avanza('Rilievo', j / N);
    const y = (j / (N - 1) - 0.5) * S;
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1) - 0.5) * S;
      const z = campo(x, y);
      h[j * N + i] = z;
      if (z < min) min = z;
      if (z > max) max = z;
    }
  }
  // 2. normalizzazione e operazioni puntuali
  const norm = v['forma.normalizza'];
  const k = norm ? 1 / Math.max(1e-6, max - min) : 1;
  const o = norm ? min : 0;
  for (let j = 0; j < N; j++) {
    const y = (j / (N - 1) - 0.5) * S;
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1) - 0.5) * S;
      const p = j * N + i;
      h[p] = post((h[p] - o) * k, x, y);
    }
  }
  const bordo = mascheraBordo(N, v['ero.bordo']);
  if (v['forma.levigatura'] > 0) sfoca(h, N, v['forma.levigatura'] | 0, v['mondo.orizzonte'] ? bordo : null);

  // 3. erosione (al massimo a 1024: oltre, si erode in piccolo e si riporta la differenza)
  let flusso = new Float32Array(N * N), deposito = new Float32Array(N * N);
  if (v['ero.attiva'] || v['termica.attiva']) {
    const Ne = Math.min(N, 1024);
    const base = Ne === N ? h : ricampiona(h, N, Ne);
    let lavoro = new Float32Array(base);
    let fl = new Float32Array(Ne * Ne), dp = new Float32Array(Ne * Ne);
    if (v['ero.attiva']) {
      const r = erosioneIdraulica(lavoro, Ne, v, avanza);
      lavoro = r.h; fl = r.flusso; dp = r.deposito;
    }
    if (v['termica.attiva']) {
      const frane = new Float32Array(Ne * Ne);
      erosioneTermica(lavoro, Ne, v, frane, avanza);
      for (let i = 0; i < dp.length; i++) dp[i] += frane[i] * 0.15; // i ghiaioni contano poco come "depositi"
    }
    // differenza sfumata ai bordi
    const bE = Ne === N ? bordo : mascheraBordo(Ne, v['ero.bordo']);
    const delta = new Float32Array(Ne * Ne);
    for (let i = 0; i < delta.length; i++) delta[i] = (lavoro[i] - base[i]) * (v['mondo.orizzonte'] ? bE[i] : 1);
    const dN = Ne === N ? delta : ricampiona(delta, Ne, N);
    for (let i = 0; i < h.length; i++) h[i] += dN[i];
    normalizzaMappa(fl, 6);
    normalizzaMappa(dp, 4);
    sfoca(fl, Ne, 1, null);
    flusso = Ne === N ? fl : ricampiona(fl, Ne, N);
    deposito = Ne === N ? dp : ricampiona(dp, Ne, N);
  }

  // 4. occlusione ambientale (fino a 512, poi ricampionata)
  const Na = Math.min(N, 512);
  const hA = Na === N ? h : ricampiona(h, N, Na);
  const aoA = occlusione(hA, Na, v, avanza);
  const ao = Na === N ? aoA : ricampiona(aoA, Na, N);

  const mappe = new Float32Array(N * N * 4);
  let hMin = Infinity, hMax = -Infinity;
  for (let i = 0; i < N * N; i++) {
    mappe[i * 4] = flusso[i];
    mappe[i * 4 + 1] = deposito[i];
    mappe[i * 4 + 2] = ao[i];
    mappe[i * 4 + 3] = 0;
    if (h[i] < hMin) hMin = h[i];
    if (h[i] > hMax) hMax = h[i];
  }

  // 5. orizzonte: stesso campo, area 5× più grande, risoluzione ridotta, senza erosione
  let esterno = null;
  if (v['mondo.orizzonte']) {
    const No = m.anteprima ? 192 : 512;
    const So = S * FATTORE_ESTERNO;
    const he = new Float32Array(No * No);
    for (let j = 0; j < No; j++) {
      if (j % 32 === 0) avanza('Orizzonte', j / No);
      const y = (j / (No - 1) - 0.5) * So;
      for (let i = 0; i < No; i++) {
        const x = (i / (No - 1) - 0.5) * So;
        he[j * No + i] = post((campo(x, y) - o) * k, x, y);
      }
    }
    esterno = { N: No, altezze: he };
  }

  const Hm = v['mondo.altezza'];
  return { N, altezze: h, mappe, esterno, stat: { min: hMin * Hm, max: hMax * Hm } };
}
