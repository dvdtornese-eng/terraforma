/**
 * Scena 3D: terreno (interno + orizzonte), cielo con nuvole, acqua, alberi e catena di post-produzione.
 * L'anteprima accumula fotogrammi leggermente spostati quando la camera è ferma (anti-aliasing progressivo)
 * e smette di disegnare quando l'immagine è "assestata", per non scaldare la GPU inutilmente.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  TERRENO_VERT, TERRENO_FRAG, CIELO_VERT, CIELO_FRAG, ACQUA_VERT, ACQUA_FRAG, ALBERO_VERT, ALBERO_FRAG,
  POST_VERT, POST_FRAG, ACCUMULA_FRAG, SOGLIA_FRAG, SFOCA_FRAG,
} from './shader.js';
import { luceScena, lutOrizzonte } from './atmosfera.js';
import { N_SUPERFICI } from './parametri.js';
import { FATTORE_ESTERNO } from './nucleoGenerazione.js';

const MAX_ACCUMULO = 24;

function halton(i, b) {
  let f = 1, r = 0;
  while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
  return r;
}

function texFloat(dati, w, h, formato) {
  const t = new THREE.DataTexture(dati, w, h, formato, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

const col = (hex) => new THREE.Color(hex); // da sRGB a lineare (ColorManagement attivo)
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

export class Scena {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance', preserveDrawingBuffer: true,
    });
    this.renderer.autoClear = true;
    this.renderer.setClearColor(0x000000, 1);
    this.gl = this.renderer.getContext();
    this.floatRT = this.renderer.extensions.has('EXT_color_buffer_float');
    if (!this.floatRT) throw new Error('Il browser non supporta i render target in virgola mobile (EXT_color_buffer_float).');

    this.scena = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 4e6);
    this.camera.position.set(0, 2300, 5400);
    this.controlli = new OrbitControls(this.camera, canvas);
    this.controlli.enableDamping = true;
    this.controlli.dampingFactor = 0.12;
    this.controlli.target.set(500, 1000, -2000);
    this.controlli.maxPolarAngle = Math.PI * 0.495;
    this.controlli.zoomSpeed = 1.2;
    this.controlli.screenSpacePanning = false;
    this.controlli.addEventListener('change', () => this.segnaCambio());

    this.qualita = Math.min(window.devicePixelRatio || 1, 1.5);
    this.k = 0; // fotogrammi accumulati
    this.vista = 0;
    this.anima = false;
    this.tempo = 0;
    this.minimoSuolo = 2;
    this.hCPU = null;
    this.attivo = true;

    this._creaUniform();
    this._creaOggetti();
    this._creaPost();
  }

  // ---------------------------------------------------------------- uniform condivisi
  _creaUniform() {
    const vuota = texFloat(new Float32Array(4), 2, 2, THREE.RedFormat);
    const vuota4 = texFloat(new Float32Array([0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0]), 2, 2, THREE.RGBAFormat);
    const U = (x) => ({ value: x });
    this.u = {
      uAltezze: U(vuota), uAltezzeE: U(vuota), uMappe: U(vuota4),
      uN: U(2), uNE: U(2), uLato: U(12000), uLatoE: U(60000), uHm: U(2600), uOrizzonte: U(1),
      uSoleDir: U(new THREE.Vector3(0, 1, 0)), uSoleCol: U(new THREE.Vector3(10, 10, 10)),
      uCieloSu: U(new THREE.Vector3(1, 1, 1)), uCieloOr: U(new THREE.Vector3(1, 1, 1)),
      uOrVersoSole: U(new THREE.Vector3(1, 1, 1)), uOrOpposto: U(new THREE.Vector3(1, 1, 1)),
      uOrizz: U(Array.from({ length: 16 }, () => new THREE.Vector3(1, 1, 1))),
      uMorbOmbra: U(10), uPassiOmbra: U(48),
      uFoschiaD: U(1), uFoschiaH: U(1400), uFoschiaSole: U(1), uFoschiaAuto: U(1), uFoschiaCol: U(new THREE.Color()),
      uNebbia: U(0), uNebbiaQ: U(400), uNebbiaS: U(150), uNebbiaD: U(0.1), uNebbiaCol: U(new THREE.Color()),
      uMare: U(0),
      uNuvole: U(1), uNuvOmbre: U(0.7), uNuvCop: U(0.4), uNuvQuota: U(3500), uNuvSpess: U(1500), uNuvScala: U(6000),
      uNuvMorb: U(0.12), uNuvDens: U(1), uNuvOff: U(new THREE.Vector2()),
      uVista: U(0),
      uRocciaA: U(new THREE.Color()), uRocciaB: U(new THREE.Color()), uRocciaVarScala: U(120), uRocciaMix: U(0.5),
      uStrati: U(0.3), uStratiPasso: U(28), uStratiDist: U(40), uDettaglio: U(0.7), uDettScala: U(18), uRocciaLuc: U(0.08), uAOForza: U(1),
      uSupA: U(Array.from({ length: N_SUPERFICI }, () => new THREE.Color())),
      uSupB: U(Array.from({ length: N_SUPERFICI }, () => new THREE.Color())),
      uSupQ: U(Array.from({ length: N_SUPERFICI }, () => new THREE.Vector4())),
      uSupP: U(Array.from({ length: N_SUPERFICI }, () => new THREE.Vector4())),
      uSupR: U(Array.from({ length: N_SUPERFICI }, () => new THREE.Vector4())),
      uSupF: U(Array.from({ length: N_SUPERFICI }, () => new THREE.Vector4())),
      uUmido: U(0.3), uUmidoRiva: U(0.5), uRimbalzo: U(0.35), uAcquaAttiva: U(1), uBosco: U(0),
      // atmosfera
      uRayleigh: U(1), uMie: U(1), uMieG: U(0.76), uCieloI: U(1), uSoleI: U(22), uPassiAtm: U(16), uDisco: U(0.0047),
      uPassiNuv: U(18), uNuvDett: U(0.5), uNuvAss: U(1), uNuvArg: U(0.5), uNuvAmb: U(0.8), uSeme: U(0),
      // acqua
      uProfondo: U(new THREE.Color()), uBasso: U(new THREE.Color()), uLimp: U(9), uRiflessi: U(1), uSoleRifl: U(1.4),
      uOndeScala: U(38), uOndeForza: U(0.35), uTempo: U(0), uSchiumaL: U(3.5), uSchiumaF: U(0.6),
    };
  }

  _materiale(vert, frag, extra = {}) {
    return new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: this.u, ...extra });
  }

  _creaOggetti() {
    // cielo
    const geoCielo = new THREE.SphereGeometry(1000, 48, 24);
    this.cielo = new THREE.Mesh(geoCielo, this._materiale(CIELO_VERT, CIELO_FRAG, { side: THREE.BackSide, depthWrite: false, depthTest: false }));
    this.cielo.frustumCulled = false;
    this.cielo.renderOrder = -10;
    this.cielo.onBeforeRender = (r, s, cam) => { this.cielo.position.copy(cam.position); this.cielo.updateMatrixWorld(); };
    this.scena.add(this.cielo);

    this.matTerreno = this._materiale(TERRENO_VERT, TERRENO_FRAG);
    this.matEsterno = this._materiale(TERRENO_VERT, TERRENO_FRAG, { defines: { ESTERNO: 1 } });
    this.matEsterno.uniforms = { ...this.u, uBuco: { value: 6000 } };

    this.terreno = new THREE.Mesh(new THREE.BufferGeometry(), this.matTerreno);
    this.terreno.frustumCulled = false;
    this.gonna = new THREE.Mesh(new THREE.BufferGeometry(), this.matTerreno);
    this.gonna.frustumCulled = false;
    this.esterno = new THREE.Mesh(new THREE.BufferGeometry(), this.matEsterno);
    this.esterno.frustumCulled = false;
    this.scena.add(this.terreno, this.gonna, this.esterno);

    this.acqua = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this._materiale(ACQUA_VERT, ACQUA_FRAG, { transparent: true, depthWrite: false }));
    this.acqua.frustumCulled = false;
    this.acqua.renderOrder = 5;
    this.scena.add(this.acqua);

    // alberi: due InstancedMesh (conifere, latifoglie) che condividono il materiale
    this.matAlbero = this._materiale(ALBERO_VERT, ALBERO_FRAG);
    this.conifere = new THREE.InstancedMesh(geometriaConifera(), this.matAlbero, 150000);
    this.latifoglie = new THREE.InstancedMesh(geometriaLatifoglia(), this.matAlbero, 150000);
    for (const m of [this.conifere, this.latifoglie]) {
      m.count = 0;
      m.frustumCulled = false;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(150000 * 3), 3);
      this.scena.add(m);
    }
  }

  _creaPost() {
    const opz = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rtScena = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.accA = new THREE.WebGLRenderTarget(4, 4, { ...opz, type: THREE.FloatType });
    this.accB = new THREE.WebGLRenderTarget(4, 4, { ...opz, type: THREE.FloatType });
    this.rtB1 = new THREE.WebGLRenderTarget(4, 4, opz);
    this.rtB2 = new THREE.WebGLRenderTarget(4, 4, opz);
    this.camQuad = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = (frag, uniforms) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: POST_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false }));
      const s = new THREE.Scene(); s.add(m); return { m, s, u: uniforms };
    };
    this.pAcc = quad(ACCUMULA_FRAG, { uNuovo: { value: null }, uPrima: { value: null }, uPeso: { value: 1 } });
    this.pSoglia = quad(SOGLIA_FRAG, { uSorg: { value: null }, uMolt: { value: 1 } });
    this.pSfoca = quad(SFOCA_FRAG, { uSorg: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.pPost = quad(POST_FRAG, {
      uSorg: { value: null }, uBloom: { value: null }, uEsposizione: { value: 1 }, uContrasto: { value: 1 }, uSaturazione: { value: 1 },
      uTemperatura: { value: 0 }, uTinta: { value: 0 }, uOmbre: { value: 0 }, uLuci: { value: 1 }, uVignetta: { value: 0.3 },
      uGrana: { value: 0.01 }, uAberrazione: { value: 0 }, uBagliore: { value: 0.2 }, uSemeGrana: { value: 0 },
      uCurva: { value: 0 }, uDiretto: { value: 0 }, uRiquadro: { value: new THREE.Vector4(0, 0, 1, 1) }, uRisoluzione: { value: new THREE.Vector2(1, 1) },
    });
  }

  // ---------------------------------------------------------------- dimensioni
  ridimensiona() {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(this.qualita);
    this.renderer.setSize(w, h, false);
    const pw = Math.round(w * this.qualita), ph = Math.round(h * this.qualita);
    this.pw = pw; this.ph = ph;
    this.rtScena.setSize(pw, ph);
    this.accA.setSize(pw, ph);
    this.accB.setSize(pw, ph);
    this.rtB1.setSize(Math.max(1, pw >> 2), Math.max(1, ph >> 2));
    this.rtB2.setSize(Math.max(1, pw >> 2), Math.max(1, ph >> 2));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.segnaCambio();
  }

  segnaCambio() { this.k = 0; }

  // ---------------------------------------------------------------- dati del terreno
  impostaTerreno(ris, v) {
    const S = v['mondo.dimensione'] * 1000;
    const N = ris.N;
    const vecchia = this.u.uAltezze.value;
    this.u.uAltezze.value = texFloat(ris.altezze, N, N, THREE.RedFormat);
    if (vecchia.image.width > 2) vecchia.dispose();
    const vm = this.u.uMappe.value;
    this.u.uMappe.value = texFloat(ris.mappe, N, N, THREE.RGBAFormat);
    if (vm.image.width > 2) vm.dispose();
    this.u.uN.value = N;
    this.u.uLato.value = S;
    this.u.uHm.value = v['mondo.altezza'];
    this.hCPU = { N, S, h: ris.altezze, Hm: v['mondo.altezza'] };

    if (ris.esterno) {
      const ve = this.u.uAltezzeE.value;
      this.u.uAltezzeE.value = texFloat(ris.esterno.altezze, ris.esterno.N, ris.esterno.N, THREE.RedFormat);
      if (ve.image.width > 2) ve.dispose();
      this.u.uNE.value = ris.esterno.N;
      this.u.uLatoE.value = S * FATTORE_ESTERNO;
      this.u.uOrizzonte.value = 1;
      this.hCPU.e = { N: ris.esterno.N, S: S * FATTORE_ESTERNO, h: ris.esterno.altezze };
    } else {
      this.u.uOrizzonte.value = 0;
    }
    this.matEsterno.uniforms.uBuco.value = S * 0.5 - (S * FATTORE_ESTERNO) / (this.u.uNE.value - 1) * 0.25;
    this.esterno.visible = !!ris.esterno;
    this._geometrie(N, S, ris.esterno ? ris.esterno.N : 0, this.divAnteprima || 1);
    this.acqua.scale.set(S * FATTORE_ESTERNO * 8, 1, S * FATTORE_ESTERNO * 8);
    this.segnaCambio();
  }

  /** (Ri)costruisce le mesh; div = 1 un vertice per punto della mappa, 2 = metà. */
  _geometrie(N, S, NE, div) {
    const chiave = `${N}|${S}|${NE}|${div}`;
    if (this._chiaveGeo === chiave) return;
    this._chiaveGeo = chiave;
    const seg = Math.max(8, Math.round((N - 1) / div));
    const g = new THREE.PlaneGeometry(S, S, seg, seg).rotateX(-Math.PI / 2);
    g.setAttribute('aGonna', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
    this.terreno.geometry.dispose();
    this.terreno.geometry = g;
    this.gonna.geometry.dispose();
    this.gonna.geometry = geometriaGonna(S, seg);
    if (NE) {
      const ge = new THREE.PlaneGeometry(S * FATTORE_ESTERNO, S * FATTORE_ESTERNO, NE - 1, NE - 1).rotateX(-Math.PI / 2);
      ge.setAttribute('aGonna', new THREE.BufferAttribute(new Float32Array(ge.attributes.position.count), 1));
      this.esterno.geometry.dispose();
      this.esterno.geometry = ge;
    }
  }

  /** Quota del suolo (m) letta dalla mappa in memoria; null fuori dai dati. */
  quotaCPU(x, z) {
    const d = this.hCPU;
    if (!d) return 0;
    const leggi = (N, S, h) => {
      const u = (x / S + 0.5) * (N - 1), w = (z / S + 0.5) * (N - 1);
      if (u < 0 || w < 0 || u > N - 1 || w > N - 1) return null;
      const i = Math.min(N - 2, u | 0), j = Math.min(N - 2, w | 0), fu = u - i, fw = w - j;
      const a = h[j * N + i] * (1 - fu) + h[j * N + i + 1] * fu;
      const b = h[(j + 1) * N + i] * (1 - fu) + h[(j + 1) * N + i + 1] * fu;
      return (a * (1 - fw) + b * fw) * d.Hm;
    };
    const q = leggi(d.N, d.S, d.h);
    if (q !== null) return q;
    if (d.e && this.u.uOrizzonte.value > 0.5) return leggi(d.e.N, d.e.S, d.e.h);
    return null;
  }

  /** Distanza dal centro dell'inquadratura al suolo lungo il raggio di vista. */
  distanzaAlCentro() {
    const o = this.camera.position.clone();
    const d = new THREE.Vector3();
    this.camera.getWorldDirection(d);
    let t = 1;
    const max = (this.hCPU ? this.hCPU.S : 10000) * 3;
    while (t < max) {
      const p = o.clone().addScaledVector(d, t);
      const q = this.quotaCPU(p.x, p.z);
      const mare = this.u.uAcquaAttiva.value > 0.5 ? this.u.uMare.value : -1e9;
      if ((q !== null && p.y <= q) || p.y <= mare) return t;
      t += Math.max(0.5, t * 0.01);
    }
    return max;
  }

  // ---------------------------------------------------------------- alberi
  impostaAlberi(conifere, latifoglie) {
    const metti = (mesh, dati) => {
      const n = dati.n;
      mesh.count = n;
      mesh.instanceMatrix.array.set(dati.matrici.subarray(0, n * 16));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceColor.array.set(dati.colori.subarray(0, n * 3));
      mesh.instanceColor.needsUpdate = true;
    };
    metti(this.conifere, conifere);
    metti(this.latifoglie, latifoglie);
    this.segnaCambio();
  }

  // ---------------------------------------------------------------- parametri visivi
  applicaValori(v) {
    const u = this.u;
    u.uRocciaA.value.set(v['roccia.a']); u.uRocciaB.value.set(v['roccia.b']);
    u.uRocciaVarScala.value = v['roccia.variazione']; u.uRocciaMix.value = v['roccia.mix'];
    u.uStrati.value = v['roccia.strati']; u.uStratiPasso.value = v['roccia.strati.passo']; u.uStratiDist.value = v['roccia.strati.distorsione'];
    u.uDettaglio.value = v['roccia.dettaglio']; u.uDettScala.value = v['roccia.dettaglio.scala']; u.uRocciaLuc.value = v['roccia.lucentezza'];
    u.uAOForza.value = v['ao.forza'];
    for (let i = 0; i < N_SUPERFICI; i++) {
      const k = `sup.${i}.`;
      u.uSupA.value[i].set(v[k + 'a']); u.uSupB.value[i].set(v[k + 'b']);
      u.uSupQ.value[i].set(v[k + 'qmin'], v[k + 'qmax'], v[k + 'qm'], v[k + 'attivo'] ? 1 : 0);
      u.uSupP.value[i].set(v[k + 'pmin'], v[k + 'pmax'], v[k + 'pm'], v[k + 'relmare'] ? 1 : 0);
      u.uSupR.value[i].set(v[k + 'cop'], v[k + 'rum'], v[k + 'rscala'], v[k + 'nord']);
      u.uSupF.value[i].set(v[k + 'flusso'], v[k + 'deposito'], v[k + 'luc'], 0);
    }
    u.uUmido.value = v['umido.forza']; u.uUmidoRiva.value = v['umido.riva']; u.uRimbalzo.value = v['cielo.rimbalzo'];
    // acqua
    const acqua = v['acqua.attiva'];
    this.acqua.visible = acqua;
    u.uAcquaAttiva.value = acqua ? 1 : 0;
    u.uMare.value = acqua ? v['acqua.livello'] : 0;
    this.acqua.position.y = v['acqua.livello'];
    u.uProfondo.value.set(v['acqua.profondo']); u.uBasso.value.set(v['acqua.basso']);
    u.uLimp.value = v['acqua.limpidezza']; u.uRiflessi.value = v['acqua.riflessi']; u.uSoleRifl.value = v['acqua.sole'];
    u.uOndeScala.value = v['acqua.onde.scala']; u.uOndeForza.value = v['acqua.onde.forza'];
    u.uSchiumaL.value = v['acqua.schiuma.larghezza']; u.uSchiumaF.value = v['acqua.schiuma.forza'];
    this.velOnde = v['acqua.onde.velocita'];
    // sole e cielo
    u.uMorbOmbra.value = v['sole.morbidezza'];
    u.uDisco.value = 0.0047 * v['sole.disco'];
    u.uRayleigh.value = v['cielo.rayleigh']; u.uMie.value = v['cielo.mie']; u.uMieG.value = v['cielo.mieg'];
    u.uCieloI.value = v['cielo.intensita'];
    u.uSoleI.value = 22 * v['sole.intensita'];
    u.uFoschiaD.value = v['foschia.densita']; u.uFoschiaH.value = v['foschia.altezza']; u.uFoschiaSole.value = v['foschia.sole'];
    u.uFoschiaAuto.value = v['foschia.auto'] ? 1 : 0; u.uFoschiaCol.value.set(v['foschia.colore']);
    u.uNebbia.value = v['nebbia.attiva'] ? 1 : 0; u.uNebbiaQ.value = v['nebbia.quota']; u.uNebbiaS.value = v['nebbia.spessore'];
    u.uNebbiaD.value = v['nebbia.densita']; u.uNebbiaCol.value.set(v['nebbia.colore']);
    // nuvole
    u.uNuvole.value = v['nuvole.attive'] ? 1 : 0; u.uNuvCop.value = v['nuvole.copertura']; u.uNuvDens.value = v['nuvole.densita'];
    u.uNuvQuota.value = v['nuvole.quota']; u.uNuvSpess.value = v['nuvole.spessore']; u.uNuvScala.value = v['nuvole.scala'] * 1000;
    u.uNuvDett.value = v['nuvole.dettaglio']; u.uNuvMorb.value = v['nuvole.morbidezza'];
    u.uNuvOff.value.set(v['nuvole.x'] * 1000, v['nuvole.y'] * 1000);
    u.uNuvAss.value = v['nuvole.assorbimento']; u.uNuvArg.value = v['nuvole.argento']; u.uNuvAmb.value = v['nuvole.ambiente'];
    u.uNuvOmbre.value = v['nuvole.ombre'] ? v['nuvole.ombre.forza'] : 0;
    this.passiNuvAnteprima = v['nuvole.passi'];
    // camera e post
    const focale = v['cam.focale'];
    this.camera.fov = (2 * Math.atan(12 / focale) * 180) / Math.PI; // sensore 36×24: metà altezza 12 mm
    this.camera.updateProjectionMatrix();
    this.minimoSuolo = v['cam.minimo'];
    const p = this.pPost.u;
    p.uEsposizione.value = 0.18 * Math.pow(2, v['cam.esposizione']);
    p.uContrasto.value = v['post.contrasto']; p.uSaturazione.value = v['post.saturazione'];
    p.uTemperatura.value = v['post.temperatura']; p.uTinta.value = v['post.tinta'];
    p.uOmbre.value = v['post.ombre']; p.uLuci.value = v['post.luci'];
    p.uVignetta.value = v['post.vignetta']; p.uGrana.value = v['post.grana'];
    p.uAberrazione.value = v['post.aberrazione']; p.uBagliore.value = v['post.bagliore'];
    p.uCurva.value = { aces: 0, agx: 1, reinhard: 2, lineare: 3 }[v['post.tonemap']] ?? 0;

    // la luce si ricalcola solo se cambiano sole o cielo (costa qualche millisecondo)
    const chiaveLuce = ['sole.elevazione', 'sole.azimut', 'sole.intensita', 'cielo.rayleigh', 'cielo.mie', 'cielo.mieg', 'cielo.intensita', 'cielo.ambiente', 'cielo.rimbalzo']
      .map((k) => v[k]).join('|') + '|' + u.uMare.value;
    if (chiaveLuce !== this._chiaveLuce) {
      this._chiaveLuce = chiaveLuce;
      const l = luceScena(v['sole.elevazione'], v['sole.azimut'], 300, {
        rayleigh: v['cielo.rayleigh'], mie: v['cielo.mie'], mieg: v['cielo.mieg'], soleI: 22 * v['sole.intensita'], cieloI: v['cielo.intensita'],
      });
      u.uSoleDir.value.copy(v3(l.L));
      u.uSoleCol.value.copy(v3(l.sole));
      const amb = v['cielo.ambiente'];
      u.uCieloSu.value.copy(v3(l.cieloSu)).multiplyScalar(amb);
      u.uCieloOr.value.copy(v3(l.cieloOr)).multiplyScalar(amb);
      u.uOrVersoSole.value.copy(v3(l.orVerso));
      u.uOrOpposto.value.copy(v3(l.orOpp));
      this.luce = l;
      this._paramAtm = {
        elev: v['sole.elevazione'], azim: v['sole.azimut'],
        p: { rayleigh: v['cielo.rayleigh'], mie: v['cielo.mie'], mieg: v['cielo.mieg'], soleI: 22 * v['sole.intensita'], cieloI: v['cielo.intensita'] },
      };
      this._quotaLut = null;
    }
    this.segnaCambio();
  }

  /**
   * Mappa vista dall'alto (ortografica, nord in alto) del terreno interno: 6 = colore, 5 = normali.
   * Restituisce un Blob PNG di lato × lato pixel.
   */
  async renderMappa(vista, lato) {
    const S = this.u.uLato.value, Hm = this.u.uHm.value;
    const cam = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 1, Hm * 4 + 20000);
    cam.position.set(0, Hm * 2 + 10000, 0);
    cam.up.set(0, 0, -1);
    cam.lookAt(0, 0, 0);
    const nascosti = [this.cielo, this.acqua, this.conifere, this.latifoglie, this.esterno, this.gonna].filter((o) => o.visible);
    nascosti.forEach((o) => { o.visible = false; });
    const vistaPrima = this.u.uVista.value;
    this.u.uVista.value = vista;
    const rt = new THREE.WebGLRenderTarget(lato, lato, { type: THREE.HalfFloatType, samples: 4 });
    const ldr = new THREE.WebGLRenderTarget(lato, lato, { type: THREE.UnsignedByteType, depthBuffer: false });
    try {
      this.renderer.setRenderTarget(rt);
      this.renderer.render(this.scena, cam);
      const p = this.pPost.u;
      p.uSorg.value = rt.texture;
      p.uDiretto.value = vista === 5 ? 2 : 1;
      this.passoQuad(this.pPost, ldr);
      const px = new Uint8Array(lato * lato * 4);
      this.renderer.readRenderTargetPixels(ldr, 0, 0, lato, lato, px);
      const c = new OffscreenCanvas(lato, lato);
      const x = c.getContext('2d');
      const img = x.createImageData(lato, lato);
      for (let y = 0; y < lato; y++) img.data.set(px.subarray((lato - 1 - y) * lato * 4, (lato - y) * lato * 4), y * lato * 4);
      x.putImageData(img, 0, 0);
      return await c.convertToBlob({ type: 'image/png' });
    } finally {
      rt.dispose(); ldr.dispose();
      nascosti.forEach((o) => { o.visible = true; });
      this.u.uVista.value = vistaPrima;
      this.renderer.setRenderTarget(null);
      this.segnaCambio();
    }
  }

  impostaVista(n) { this.vista = n; this.u.uVista.value = n; this.segnaCambio(); }

  // ---------------------------------------------------------------- disegno
  /** Ricalcola i colori dell'orizzonte quando la quota della camera cambia in modo apprezzabile. */
  _aggiornaOrizzonte() {
    if (!this._paramAtm) return;
    const alt = Math.max(1, this.camera.position.y - this.u.uMare.value);
    const fascia = Math.round(Math.log2(alt / 50) * 3);
    if (fascia === this._quotaLut) return;
    this._quotaLut = fascia;
    const a = this._paramAtm;
    const lut = lutOrizzonte(a.elev, a.azim, alt, a.p);
    lut.forEach((c, i) => this.u.uOrizz.value[i].set(c[0], c[1], c[2]));
    this.segnaCambio();
  }

  /** Tiene la camera sopra il suolo. */
  _vincolaCamera() {
    const c = this.camera.position;
    const q = this.quotaCPU(c.x, c.z);
    const mare = this.u.uAcquaAttiva.value > 0.5 ? this.u.uMare.value : -1e9;
    const minimo = Math.max(q ?? -1e9, mare) + this.minimoSuolo;
    if (c.y < minimo) { c.y = minimo; return true; }
    return false;
  }

  /** Disegna la scena nel render target indicato con le impostazioni di qualità date. */
  disegnaScena(rt, qualita) {
    this.u.uPassiOmbra.value = qualita.ombre;
    this.u.uPassiNuv.value = qualita.nuvole;
    this.u.uPassiAtm.value = qualita.atmosfera;
    this.renderer.setRenderTarget(rt);
    this.renderer.render(this.scena, this.camera);
  }

  passoQuad(p, rt) { this.renderer.setRenderTarget(rt); this.renderer.render(p.s, this.camQuad); }

  /** Bagliore: soglia a 1/4 di risoluzione + sfocatura gaussiana separabile (due giri). */
  bagliore(sorg, b1, b2) {
    this.pSoglia.u.uSorg.value = sorg.texture;
    this.pSoglia.u.uMolt.value = this.pPost.u.uEsposizione.value * 4;
    this.passoQuad(this.pSoglia, b1);
    for (let i = 0; i < 2; i++) {
      this.pSfoca.u.uSorg.value = b1.texture; this.pSfoca.u.uDir.value.set((1 + i) / b1.width, 0); this.passoQuad(this.pSfoca, b2);
      this.pSfoca.u.uSorg.value = b2.texture; this.pSfoca.u.uDir.value.set(0, (1 + i) / b1.height); this.passoQuad(this.pSfoca, b1);
    }
  }

  /** Un fotogramma dell'anteprima. Restituisce true se ha disegnato. */
  fotogramma(dt) {
    if (!this.attivo) return false;
    const mossa = this.controlli.update(dt);
    if (this._vincolaCamera()) this.segnaCambio();
    this._aggiornaOrizzonte();
    if (this.anima) {
      this.tempo += dt * this.velOnde;
      this.u.uTempo.value = this.tempo;
      this.segnaCambio();
    }
    if (mossa) this.segnaCambio();
    if (this.k >= MAX_ACCUMULO) return false;

    const W = this.pw, H = this.ph;
    // spostamento sub-pixel (sequenza di Halton) per l'anti-aliasing progressivo
    if (this.k > 0) {
      const jx = halton(this.k + 1, 2) - 0.5, jy = halton(this.k + 1, 3) - 0.5;
      this.camera.setViewOffset(W, H, jx, jy, W, H);
    } else this.camera.clearViewOffset();
    this.u.uSeme.value = this.k * 0.618;
    const q = this.k === 0 ? { ombre: 40, nuvole: this.passiNuvAnteprima, atmosfera: 12 } : { ombre: 72, nuvole: this.passiNuvAnteprima + 6, atmosfera: 16 };
    this.disegnaScena(this.rtScena, q);
    this.camera.clearViewOffset();

    this.pAcc.u.uNuovo.value = this.rtScena.texture;
    this.pAcc.u.uPrima.value = this.accA.texture;
    this.pAcc.u.uPeso.value = 1 / (this.k + 1);
    this.passoQuad(this.pAcc, this.accB);
    [this.accA, this.accB] = [this.accB, this.accA];

    const diretto = this.vista >= 2;
    if (!diretto) this.bagliore(this.accA, this.rtB1, this.rtB2);
    const p = this.pPost.u;
    p.uSorg.value = this.accA.texture;
    p.uBloom.value = this.rtB1.texture;
    p.uDiretto.value = diretto ? 1 : 0;
    p.uRiquadro.value.set(0, 0, 1, 1);
    p.uRisoluzione.value.set(W, H);
    p.uSemeGrana.value = this.k;
    this.passoQuad(this.pPost, null);
    this.k++;
    return true;
  }
}

// ------------------------------------------------------------------ geometrie
function geometriaGonna(S, seg) {
  // quattro strisce verticali lungo i bordi: in alto seguono il terreno, in basso scendono (aGonna = 1)
  const pos = [], gon = [], idx = [];
  const lati = [
    (t) => [-S / 2 + t * S, -S / 2], (t) => [S / 2, -S / 2 + t * S], (t) => [S / 2 - t * S, S / 2], (t) => [-S / 2, S / 2 - t * S],
  ];
  let base = 0;
  for (const f of lati) {
    for (let i = 0; i <= seg; i++) {
      const [x, z] = f(i / seg);
      pos.push(x, 0, z, x, 0, z);
      gon.push(0, 1);
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    base += (seg + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aGonna', new THREE.Float32BufferAttribute(gon, 1));
  g.setIndex(idx);
  return g;
}

function conAltezzaRel(g) {
  g.computeBoundingBox();
  const p = g.attributes.position;
  const a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) a[i] = Math.min(1, Math.max(0, p.getY(i)));
  g.setAttribute('aAltezzaRel', new THREE.BufferAttribute(a, 1));
  return g;
}

function geometriaConifera() {
  const parti = [];
  const tronco = new THREE.CylinderGeometry(0.025, 0.035, 0.2, 5, 1, true).translate(0, 0.1, 0);
  parti.push(tronco);
  const livelli = [[0.3, 0.42, 0.12], [0.24, 0.38, 0.34], [0.17, 0.34, 0.54], [0.1, 0.26, 0.74]];
  for (const [r, h, y] of livelli) parti.push(new THREE.ConeGeometry(r, h, 7, 1, false).translate(0, y + h / 2, 0));
  const g = mergeGeometries(parti.map((p) => (p.index ? p.toNonIndexed() : p)));
  g.computeVertexNormals();
  // normali un po' "sferiche" per una chioma più morbida alla luce
  const n = g.attributes.normal, p = g.attributes.position;
  for (let i = 0; i < n.count; i++) {
    const v = new THREE.Vector3(p.getX(i), (p.getY(i) - 0.55) * 0.6, p.getZ(i)).normalize();
    const m = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).lerp(v, 0.5).normalize();
    n.setXYZ(i, m.x, m.y, m.z);
  }
  return conAltezzaRel(g);
}

function geometriaLatifoglia() {
  const tronco = new THREE.CylinderGeometry(0.03, 0.045, 0.4, 5, 1, true).translate(0, 0.2, 0);
  const chioma = new THREE.IcosahedronGeometry(0.36, 2);
  const p = chioma.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.18 * Math.sin(x * 17 + y * 5) * Math.cos(z * 13 - y * 7);
    p.setXYZ(i, x * k, y * k * 0.85, z * k);
  }
  chioma.translate(0, 0.62, 0);
  const g = mergeGeometries([tronco, chioma].map((p) => (p.index ? p.toNonIndexed() : p)));
  g.computeVertexNormals();
  const n = g.attributes.normal, q = g.attributes.position;
  for (let i = 0; i < n.count; i++) {
    const v = new THREE.Vector3(q.getX(i), q.getY(i) - 0.62, q.getZ(i)).normalize();
    const m = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).lerp(v, 0.6).normalize();
    n.setXYZ(i, m.x, m.y, m.z);
  }
  return conAltezzaRel(g);
}
