/**
 * Versione JavaScript dell'atmosfera dello shader (stesse costanti): serve a calcolare una volta
 * il colore del sole che arriva al suolo, la luce del cielo e i colori dell'orizzonte per la foschia.
 */
const RT = 6371e3, RA = 6471e3, HR = 8e3, HM = 1.2e3;

function sfera(o, d, r) {
  const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
  const c = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - r * r;
  let h = b * b - c;
  if (h < 0) return [1e9, -1e9];
  h = Math.sqrt(h);
  return [-b - h, -b + h];
}

export function direzioneSole(elevazioneGradi, azimutGradi) {
  // azimut: 0 = nord (-z), 90 = est (+x), 180 = sud (+z)
  const e = (elevazioneGradi * Math.PI) / 180, a = (azimutGradi * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/** Radianza del cielo nella direzione r (stessa formula di GLSL_ATMOSFERA). */
export function atmosfera(r, o, L, p) {
  const bR = [5.5e-6 * p.rayleigh, 13e-6 * p.rayleigh, 22.4e-6 * p.rayleigh];
  const bM = 21e-6 * p.mie;
  const pa = sfera(o, r, RA);
  if (pa[0] > pa[1]) return [0, 0, 0];
  const pt = sfera(o, r, RT);
  let fine = pa[1];
  if (pt[0] > 0) fine = Math.min(fine, pt[0]);
  const t0 = Math.max(pa[0], 0);
  const np = 16, ns = 8;
  const ds = (fine - t0) / np;
  let t = t0, oR = 0, oM = 0;
  const tR = [0, 0, 0], tM = [0, 0, 0];
  const mu = r[0] * L[0] + r[1] * L[1] + r[2] * L[2], mumu = mu * mu, g = p.mieg, gg = g * g;
  const fR = (3 / (16 * Math.PI)) * (1 + mumu);
  const fM = ((3 / (8 * Math.PI)) * ((1 - gg) * (mumu + 1))) / (Math.pow(1 + gg - 2 * mu * g, 1.5) * (2 + gg));
  for (let i = 0; i < np; i++) {
    const x = [o[0] + r[0] * (t + ds * 0.5), o[1] + r[1] * (t + ds * 0.5), o[2] + r[2] * (t + ds * 0.5)];
    const hh = Math.hypot(x[0], x[1], x[2]) - RT;
    const dR = Math.exp(-hh / HR) * ds, dM = Math.exp(-hh / HM) * ds;
    oR += dR; oM += dM;
    const dsL = sfera(x, L, RA)[1] / ns;
    let tL = 0, oRL = 0, oML = 0;
    for (let j = 0; j < ns; j++) {
      const y = [x[0] + L[0] * (tL + dsL * 0.5), x[1] + L[1] * (tL + dsL * 0.5), x[2] + L[2] * (tL + dsL * 0.5)];
      const hL = Math.hypot(y[0], y[1], y[2]) - RT;
      oRL += Math.exp(-hL / HR) * dsL; oML += Math.exp(-hL / HM) * dsL;
      tL += dsL;
    }
    for (let c = 0; c < 3; c++) {
      const att = Math.exp(-(bR[c] * (oR + oRL) + bM * 1.1 * (oM + oML)));
      tR[c] += dR * att; tM[c] += dM * att;
    }
    t += ds;
  }
  const c = [0, 1, 2].map((k) => p.soleI * (fR * bR[k] * tR[k] + fM * bM * tM[k]));
  // stessa approssimazione della diffusione multipla dello shader
  const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const u = Math.min(1, Math.max(0, (0.2 - r[1]) / 0.2));
  const k = u * u * (3 - 2 * u) * 0.5;
  const tinta = [0.9, 1, 1.14];
  return c.map((x, i) => x + (l * tinta[i] - x) * k);
}

/** Trasmittanza dall'osservatore verso il sole (colore della luce diretta). */
function trasmittanza(o, L, p) {
  const bR = [5.5e-6 * p.rayleigh, 13e-6 * p.rayleigh, 22.4e-6 * p.rayleigh];
  const bM = 21e-6 * p.mie;
  const pt = sfera(o, L, RT);
  if (pt[0] > 0) return [0, 0, 0]; // il sole è sotto l'orizzonte
  const fine = sfera(o, L, RA)[1];
  const n = 32, ds = fine / n;
  let oR = 0, oM = 0;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) * ds;
    const hh = Math.hypot(o[0] + L[0] * t, o[1] + L[1] * t, o[2] + L[2] * t) - RT;
    oR += Math.exp(-hh / HR) * ds; oM += Math.exp(-hh / HM) * ds;
  }
  return [0, 1, 2].map((c) => Math.exp(-(bR[c] * oR + bM * 1.1 * oM)));
}

/**
 * Calcola tutte le grandezze di luce per una quota dell'osservatore.
 * p = { rayleigh, mie, mieg, soleI (intensità del sole, default 22), cieloI }
 */
export function luceScena(elev, azim, quota, p) {
  const L = direzioneSole(elev, azim);
  const o = [0, RT + Math.max(quota, 1), 0];
  // il sole appena sotto l'orizzonte illumina ancora il cielo: la trasmittanza cala dolcemente
  const Ls = [L[0], Math.max(L[1], -0.02), L[2]];
  const Tr = trasmittanza(o, Ls[1] < 0.003 ? norm([Ls[0], 0.003, Ls[2]]) : Ls, p);
  const sfuma = smooth(-0.035, 0.01, L[1]);
  const sole = Tr.map((t) => t * p.soleI * sfuma);

  // irradianza del cielo su una normale verso l'alto e su una orizzontale (media sugli azimut)
  const su = [0, 0, 0], or = [0, 0, 0];
  let wSu = 0, wOr = 0;
  const NE = 6, NA = 12;
  for (let i = 0; i < NE; i++) {
    const el = ((i + 0.5) / NE) * (Math.PI / 2);
    for (let k = 0; k < NA; k++) {
      const az = (k / NA) * Math.PI * 2;
      const d = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
      const c = atmosfera(d, o, L, p);
      const dw = Math.cos(el); // angolo solido per elemento ~ cos(el)
      const cu = d[1] * dw;
      for (let j = 0; j < 3; j++) su[j] += c[j] * cu;
      wSu += cu;
      const co = Math.max(0, d[0]) * dw + Math.max(0, d[1]) * dw * 0.5;
      for (let j = 0; j < 3; j++) or[j] += c[j] * co;
      wOr += co;
    }
  }
  // media pesata → radianza equivalente; moltiplico per 0.5 e 0.55 per tener conto dell'emisfero
  const cieloSu = su.map((x) => (x / wSu) * p.cieloI);
  const cieloOr = or.map((x) => (x / wOr) * p.cieloI * 0.75);

  const az = Math.atan2(L[2], L[0]);
  const vs = [Math.cos(az), 0.03, Math.sin(az)];
  const op = [-Math.cos(az), 0.03, -Math.sin(az)];
  const orVerso = atmosfera(norm(vs), o, L, p).map((x) => x * p.cieloI);
  const orOpp = atmosfera(norm(op), o, L, p).map((x) => x * p.cieloI);
  return { L, sole, cieloSu, cieloOr, orVerso, orOpp };
}

function norm(v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/** 16 colori dell'orizzonte (elevazione ~0.6°) dal lato opposto al sole (indice 0) fino al sole (15), alla quota data. */
export function lutOrizzonte(elev, azim, quota, p) {
  const L = direzioneSole(elev, azim);
  const o = [0, RT + Math.max(quota, 1), 0];
  const az = Math.atan2(L[2], L[0]);
  const out = [];
  for (let i = 0; i < 16; i++) {
    const c = (i / 15) * 2 - 1; // coseno dell'angolo orizzontale dal sole
    const a = az + Math.acos(c);
    const d = norm([Math.cos(a), 0.01, Math.sin(a)]);
    out.push(atmosfera(d, o, L, p).map((x) => x * p.cieloI));
  }
  return out;
}
