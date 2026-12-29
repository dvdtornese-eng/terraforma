/**
 * Esportazioni: mappa di elevazione PNG 16 bit e RAW float32, mesh OBJ/GLB, mappe di colore/normali/flussi.
 * Il PNG a 16 bit è codificato a mano (i canvas del browser arrivano solo a 8 bit).
 */
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

// ---------------------------------------------------------------- PNG
const TAB_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(byte) {
  let c = 0xffffffff;
  for (let i = 0; i < byte.length; i++) c = TAB_CRC[(c ^ byte[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function blocco(tipo, dati) {
  const b = new Uint8Array(12 + dati.length);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, dati.length);
  for (let i = 0; i < 4; i++) b[4 + i] = tipo.charCodeAt(i);
  b.set(dati, 8);
  dv.setUint32(8 + dati.length, crc32(b.subarray(4, 8 + dati.length)));
  return b;
}
async function comprimi(dati) {
  // "deflate" di CompressionStream produce lo stream zlib richiesto dai PNG
  const s = new Blob([dati]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** PNG in scala di grigi a 16 bit da valori 0–1. */
export async function png16(valori, w, h) {
  const riga = w * 2 + 1;
  const grezzo = new Uint8Array(riga * h);
  for (let y = 0; y < h; y++) {
    grezzo[y * riga] = 0;
    for (let x = 0; x < w; x++) {
      const v = Math.round(Math.min(1, Math.max(0, valori[y * w + x])) * 65535);
      grezzo[y * riga + 1 + x * 2] = v >> 8;
      grezzo[y * riga + 2 + x * 2] = v & 255;
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h);
  ihdr[8] = 16; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = await comprimi(grezzo);
  const firma = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  return new Blob([firma, blocco('IHDR', ihdr), blocco('IDAT', idat), blocco('IEND', new Uint8Array(0))], { type: 'image/png' });
}

/** Decodifica un PNG in scala di grigi (8 o 16 bit, anche RGB: usa il primo canale). Restituisce {w, h, dati 0–1} o null. */
export async function leggiPNG(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] !== 137 || b[1] !== 80) return null;
  const dv = new DataView(buffer);
  let p = 8, w = 0, h = 0, prof = 0, tipo = 0, interl = 0;
  const parti = [];
  while (p < b.length) {
    const len = dv.getUint32(p), t = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    const d = b.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); prof = b[p + 16]; tipo = b[p + 17]; interl = b[p + 20]; }
    else if (t === 'IDAT') parti.push(d);
    else if (t === 'IEND') break;
    p += 12 + len;
  }
  if (interl || ![8, 16].includes(prof) || ![0, 2, 4, 6].includes(tipo)) return null; // le altre varianti passano dal canvas
  const canali = { 0: 1, 2: 3, 4: 2, 6: 4 }[tipo];
  const bpp = canali * (prof / 8);
  const s = new Blob(parti).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(s).arrayBuffer());
  const riga = w * bpp;
  const out = new Uint8Array(riga * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (riga + 1)];
    const src = raw.subarray(y * (riga + 1) + 1, (y + 1) * (riga + 1));
    const o = y * riga;
    for (let x = 0; x < riga; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0;
      const up = y > 0 ? out[o - riga + x] : 0;
      const c = x >= bpp && y > 0 ? out[o - riga + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      out[o + x] = v & 255;
    }
  }
  const dati = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * bpp;
    dati[i] = prof === 16 ? ((out[o] << 8) | out[o + 1]) / 65535 : out[o] / 255;
  }
  return { w, h, dati };
}

/** Qualsiasi immagine (JPG, PNG, WebP) letta con un canvas: luminanza a 8 bit. */
export async function leggiImmagine(file) {
  const bmp = await createImageBitmap(file);
  const lato = Math.min(2048, Math.max(bmp.width, bmp.height));
  const k = lato / Math.max(bmp.width, bmp.height);
  const w = Math.max(2, Math.round(bmp.width * k)), h = Math.max(2, Math.round(bmp.height * k));
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext('2d');
  x.drawImage(bmp, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const dati = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) dati[i] = (d[i * 4] * 0.2126 + d[i * 4 + 1] * 0.7152 + d[i * 4 + 2] * 0.0722) / 255;
  return { w, h, dati };
}

/** Porta una mappa importata a una griglia quadrata (massimo 1024) e normalizza 0–1. */
export function preparaImportata(m) {
  const L = Math.min(1024, Math.max(m.w, m.h));
  const out = new Float32Array(L * L);
  let min = Infinity, max = -Infinity;
  for (const v of m.dati) { if (v < min) min = v; if (v > max) max = v; }
  const k = 1 / Math.max(1e-6, max - min);
  for (let j = 0; j < L; j++) {
    const y = (j / (L - 1)) * (m.h - 1), iy = Math.min(m.h - 2, y | 0), fy = y - iy;
    for (let i = 0; i < L; i++) {
      const x = (i / (L - 1)) * (m.w - 1), ix = Math.min(m.w - 2, x | 0), fx = x - ix;
      const a = m.dati[iy * m.w + ix] * (1 - fx) + m.dati[iy * m.w + ix + 1] * fx;
      const b = m.dati[(iy + 1) * m.w + ix] * (1 - fx) + m.dati[(iy + 1) * m.w + ix + 1] * fx;
      out[j * L + i] = ((a * (1 - fy) + b * fy) - min) * k;
    }
  }
  return { w: L, h: L, dati: out };
}

// mappa importata ↔ testo (per salvarla nel progetto): 16 bit in base64, massimo 512 × 512
export function importataATesto(m) {
  const L = Math.min(512, m.w);
  const r = L === m.w ? m.dati : ridimensiona(m.dati, m.w, L);
  const u = new Uint16Array(L * L);
  for (let i = 0; i < u.length; i++) u[i] = Math.round(Math.min(1, Math.max(0, r[i])) * 65535);
  const b = new Uint8Array(u.buffer);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return { lato: L, b64: btoa(s) };
}
export function testoAImportata(t) {
  if (!t || !t.b64 || !t.lato) return null;
  const s = atob(t.b64);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  const u = new Uint16Array(b.buffer);
  if (u.length !== t.lato * t.lato) return null;
  return { w: t.lato, h: t.lato, dati: Float32Array.from(u, (x) => x / 65535) };
}
function ridimensiona(src, Ns, Nd) {
  const out = new Float32Array(Nd * Nd);
  const k = (Ns - 1) / (Nd - 1);
  for (let j = 0; j < Nd; j++) for (let i = 0; i < Nd; i++) {
    const x = i * k, y = j * k, ix = Math.min(Ns - 2, x | 0), iy = Math.min(Ns - 2, y | 0), fx = x - ix, fy = y - iy;
    const a = src[iy * Ns + ix] * (1 - fx) + src[iy * Ns + ix + 1] * fx;
    const b = src[(iy + 1) * Ns + ix] * (1 - fx) + src[(iy + 1) * Ns + ix + 1] * fx;
    out[j * Nd + i] = a * (1 - fy) + b * fy;
  }
  return out;
}

// ---------------------------------------------------------------- download
export function scarica(blob, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export function nomeFile(base) {
  return (base || 'terraforma').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'terraforma';
}

// ---------------------------------------------------------------- mappe
export async function esportaAltezze16(hCPU) {
  const { N, h } = hCPU;
  let min = Infinity, max = -Infinity;
  for (const v of h) { if (v < min) min = v; if (v > max) max = v; }
  const norm = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) norm[i] = (h[i] - min) / Math.max(1e-9, max - min);
  // la riga 0 della mappa è il bordo nord (z negativo): nell'immagine il nord resta in alto
  return { blob: await png16(norm, N, N), minM: min * hCPU.Hm, maxM: max * hCPU.Hm };
}

export function esportaRaw(hCPU) {
  const m = new Float32Array(hCPU.h.length);
  for (let i = 0; i < m.length; i++) m[i] = hCPU.h[i] * hCPU.Hm;
  return new Blob([m.buffer], { type: 'application/octet-stream' });
}

/** Mappa 8 bit da un canale di mappe RGBA float. */
export async function esportaCanale(mappe, N, canale) {
  const c = new OffscreenCanvas(N, N);
  const x = c.getContext('2d');
  const img = x.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const v = Math.round(Math.min(1, Math.max(0, mappe[i * 4 + canale])) * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}

// ---------------------------------------------------------------- mesh
function geometriaMesh(hCPU, passo) {
  const { N, S, h, Hm } = hCPU;
  const n = Math.floor((N - 1) / passo) + 1;
  const g = new THREE.PlaneGeometry(S, S, n - 1, n - 1).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const u = Math.round((x / S + 0.5) * (N - 1)), w = Math.round((z / S + 0.5) * (N - 1));
    p.setY(i, h[Math.min(N - 1, w) * N + Math.min(N - 1, u)] * Hm);
    // uv con origine in alto a sinistra (convenzione glTF): v = 0 al bordo nord, come nelle mappe esportate
    g.attributes.uv.setXY(i, x / S + 0.5, z / S + 0.5);
  }
  g.computeVertexNormals();
  return g;
}

export function esportaOBJ(hCPU, passo) {
  const g = geometriaMesh(hCPU, passo);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, idx = g.index.array;
  const righe = ['# Terraforma — mesh del terreno (metri, Y in alto)', 'o terreno'];
  for (let i = 0; i < p.count; i++) righe.push(`v ${p.getX(i).toFixed(2)} ${p.getY(i).toFixed(2)} ${p.getZ(i).toFixed(2)}`);
  for (let i = 0; i < uv.count; i++) righe.push(`vt ${uv.getX(i).toFixed(5)} ${(1 - uv.getY(i)).toFixed(5)}`); // OBJ: origine in basso
  for (let i = 0; i < n.count; i++) righe.push(`vn ${n.getX(i).toFixed(4)} ${n.getY(i).toFixed(4)} ${n.getZ(i).toFixed(4)}`);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] + 1, b = idx[i + 1] + 1, c = idx[i + 2] + 1;
    righe.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
  }
  g.dispose();
  return new Blob([righe.join('\n')], { type: 'text/plain' });
}

export async function esportaGLB(hCPU, passo, texturaColore) {
  const g = geometriaMesh(hCPU, passo);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  if (texturaColore) {
    const bmp = await createImageBitmap(texturaColore);
    const t = new THREE.Texture(bmp);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.needsUpdate = true;
    mat.map = t;
  }
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'terreno';
  const esportatore = new GLTFExporter();
  const ab = await esportatore.parseAsync(mesh, { binary: true });
  g.dispose();
  return new Blob([ab], { type: 'model/gltf-binary' });
}
