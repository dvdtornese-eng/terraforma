/**
 * Distribuzione degli alberi sul terreno secondo le regole del pannello Vegetazione.
 * Lavora sulla mappa di elevazione in memoria: per 40.000 alberi bastano pochi millisecondi.
 */
import * as THREE from 'three';
import { creaSimplex, fbm, mulberry32 } from './rumore.js';

export function distribuisciAlberi(hCPU, v) {
  const vuoto = () => ({ n: 0, matrici: new Float32Array(0), colori: new Float32Array(0) });
  if (!hCPU || !v['veg.attiva'] || v['veg.numero'] <= 0) return { conifere: vuoto(), latifoglie: vuoto() };

  const { N, S, h, Hm } = hCPU;
  const totale = v['veg.numero'] | 0;
  const rnd = mulberry32((v['veg.seme'] | 0) * 977 + 11);
  const nGruppi = creaSimplex((v['veg.seme'] | 0) + 404);
  const mare = v['acqua.attiva'] ? v['acqua.livello'] : -1e9;
  const qmin = mare > -1e8 ? mare + v['veg.qmin'] : v['veg.qmin'];
  const qmax = mare > -1e8 ? mare + v['veg.qmax'] : v['veg.qmax'];
  const tanMax = Math.tan((v['veg.pmax'] * Math.PI) / 180);
  const gScala = v['veg.gruppi.scala'], gSoglia = v['veg.gruppi.soglia'];
  const aMin = v['veg.altezza.min'], aMax = Math.max(aMin, v['veg.altezza.max']);
  const quotaCon = v['veg.conifere'];
  const zona = v['veg.zona'];
  const cellaM = S / (N - 1);
  const cC = new THREE.Color(v['veg.colore.conifere']);
  const cL = new THREE.Color(v['veg.colore.latifoglie']);
  const varC = v['veg.variazione'];

  const quota = (u, w) => {
    const i = Math.min(N - 2, u | 0), j = Math.min(N - 2, w | 0), fu = u - i, fw = w - j;
    const a = h[j * N + i] * (1 - fu) + h[j * N + i + 1] * fu;
    const b = h[(j + 1) * N + i] * (1 - fu) + h[(j + 1) * N + i + 1] * fu;
    return (a * (1 - fw) + b * fw) * Hm;
  };

  const out = {
    conifere: { n: 0, matrici: new Float32Array(totale * 16), colori: new Float32Array(totale * 3) },
    latifoglie: { n: 0, matrici: new Float32Array(totale * 16), colori: new Float32Array(totale * 3) },
  };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), asse = new THREE.Vector3(0, 1, 0);
  const tentativi = totale * 6;
  let messi = 0;
  for (let t = 0; t < tentativi && messi < totale; t++) {
    const u = rnd() * (N - 1.001), w = rnd() * (N - 1.001);
    const z = quota(u, w);
    // quota con bordo sfumato casuale
    const marg = 60 * (rnd() - 0.5);
    if (z < qmin + marg * 0.3 || z > qmax + marg) continue;
    // pendenza
    const gx = (quota(Math.min(N - 1.001, u + 1), w) - quota(Math.max(0, u - 1), w)) / (2 * cellaM);
    const gz = (quota(u, Math.min(N - 1.001, w + 1)) - quota(u, Math.max(0, w - 1))) / (2 * cellaM);
    const pend = Math.hypot(gx, gz);
    if (pend > tanMax * (0.85 + rnd() * 0.3)) continue;
    const x = (u / (N - 1) - 0.5) * S, y = (w / (N - 1) - 0.5) * S;
    // raggruppamento in boschi e radure
    const g = 0.5 + 0.5 * fbm(nGruppi, x / gScala, y / gScala, 4) * 1.4;
    if (g < gSoglia + (rnd() - 0.5) * 0.12) continue;

    // conifere più probabili in quota
    let pc = quotaCon;
    if (zona) {
      const f = (z - qmin) / Math.max(1, qmax - qmin);
      pc = Math.min(1, Math.max(0, quotaCon + (f - 0.45) * 1.1));
    }
    const conifera = rnd() < pc;
    const dest = conifera ? out.conifere : out.latifoglie;
    const alt = aMin + (aMax - aMin) * Math.pow(rnd(), 1.3) * (0.75 + 0.25 * g);
    const larg = alt * (conifera ? 0.9 + rnd() * 0.25 : 1.0 + rnd() * 0.35);
    q.setFromAxisAngle(asse, rnd() * Math.PI * 2);
    s.set(larg, alt, larg);
    p.set(x, z - alt * 0.02, y);
    m.compose(p, q, s);
    m.toArray(dest.matrici, dest.n * 16);
    const base = conifera ? cC : cL;
    const k = 1 + (rnd() - 0.5) * varC;
    const tinta = (rnd() - 0.5) * varC * 0.3;
    dest.colori[dest.n * 3] = base.r * k * (1 + tinta);
    dest.colori[dest.n * 3 + 1] = base.g * k;
    dest.colori[dest.n * 3 + 2] = base.b * k * (1 - tinta);
    dest.n++;
    messi++;
  }
  return out;
}
