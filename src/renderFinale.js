/**
 * Render finale: immagine ad alta risoluzione, divisa in tasselli, con N campioni per pixel.
 * Ogni campione sposta di poco la camera (anti-aliasing) e, se attiva, l'apertura dell'obiettivo
 * (profondità di campo vera). Il bagliore è calcolato con un margine attorno al tassello per non lasciare cuciture.
 */
import * as THREE from 'three';

function halton(i, b) {
  let f = 1, r = 0;
  while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
  return r;
}
const pausa = () => new Promise((r) => setTimeout(r, 0));

export function dimensioniRender(v, scena) {
  const f = v['render.formato'];
  if (f === 'vista') return [Math.round(scena.canvas.clientWidth * 2), Math.round(scena.canvas.clientHeight * 2)];
  const [w, h] = f.split('x').map(Number);
  return [w, h];
}

/**
 * @returns {Promise<HTMLCanvasElement|null>} null se annullato
 */
export async function renderFinale(scena, v, { progresso, annullato, anteprima }) {
  const [W, H] = dimensioniRender(v, scena);
  const tassello = Math.min(v['render.tassello'], 2048);
  const campioni = v['render.campioni'];
  const MARGINE = 48;
  const renderer = scena.renderer;
  const cam = scena.camera;
  const u = scena.u;

  // stato da ripristinare
  const salva = {
    aspect: cam.aspect, pos: cam.position.clone(), quat: cam.quaternion.clone(), chiaveGeo: scena._chiaveGeo,
  };
  scena.attivo = false;
  cam.aspect = W / H;
  cam.updateProjectionMatrix();
  const tanMezzo = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);

  // mesh a piena risoluzione
  const N = u.uN.value, S = u.uLato.value;
  scena._chiaveGeo = null;
  scena._geometrie(N, S, scena.esterno.visible ? u.uNE.value : 0, Number(v['render.mesh']));

  // profondità di campo
  const dof = v['cam.dof'];
  const fuoco = v['cam.autofuoco'] ? scena.distanzaAlCentro() : v['cam.fuoco'];
  const raggioApertura = dof ? (v['cam.focale'] / 1000) / v['cam.apertura'] / 2 : 0;
  const destra = new THREE.Vector3(1, 0, 0).applyQuaternion(salva.quat);
  const su = new THREE.Vector3(0, 1, 0).applyQuaternion(salva.quat);

  const opz = { type: THREE.HalfFloatType, depthBuffer: false };
  const lato = tassello + MARGINE * 2;
  const rtS = new THREE.WebGLRenderTarget(lato, lato, { type: THREE.HalfFloatType, samples: campioni < 4 ? 4 : 0 });
  let accA = new THREE.WebGLRenderTarget(lato, lato, { ...opz, type: THREE.FloatType });
  let accB = new THREE.WebGLRenderTarget(lato, lato, { ...opz, type: THREE.FloatType });
  const b1 = new THREE.WebGLRenderTarget(lato >> 2, lato >> 2, opz);
  const b2 = new THREE.WebGLRenderTarget(lato >> 2, lato >> 2, opz);
  const ldr = new THREE.WebGLRenderTarget(lato, lato, { type: THREE.UnsignedByteType, depthBuffer: false });

  const tela = document.createElement('canvas');
  tela.width = W; tela.height = H;
  const ctx = tela.getContext('2d');
  const qualita = { ombre: v['render.ombre'], nuvole: v['render.nuvole'], atmosfera: v['render.atmosfera'] };

  const nx = Math.ceil(W / tassello), ny = Math.ceil(H / tassello);
  const totale = nx * ny * campioni;
  let fatti = 0;
  const t0 = performance.now();
  let interrotto = false;

  try {
    for (let ty = 0; ty < ny && !interrotto; ty++) {
      for (let tx = 0; tx < nx && !interrotto; tx++) {
        const x0 = tx * tassello, y0 = ty * tassello;
        const tw = Math.min(tassello, W - x0), th = Math.min(tassello, H - y0);
        const rw = tw + MARGINE * 2, rh = th + MARGINE * 2;
        for (const rt of [rtS, accA, accB, ldr]) rt.setSize(rw, rh);
        b1.setSize(Math.max(1, rw >> 2), Math.max(1, rh >> 2));
        b2.setSize(Math.max(1, rw >> 2), Math.max(1, rh >> 2));

        for (let s = 0; s < campioni; s++) {
          if (annullato()) { interrotto = true; break; }
          const jx = campioni > 1 ? halton(s + 1, 2) - 0.5 : 0;
          const jy = campioni > 1 ? halton(s + 1, 3) - 0.5 : 0;
          let dx = 0, dy = 0;
          cam.position.copy(salva.pos);
          if (raggioApertura > 0) {
            // punto sul disco dell'apertura (mappatura concentrica) e compensazione sul piano di fuoco
            const a = halton(s + 1, 5) * 2 - 1, b = halton(s + 1, 7) * 2 - 1;
            let r, phi;
            if (Math.abs(a) > Math.abs(b)) { r = a; phi = (Math.PI / 4) * (b / (a || 1)); } else { r = b; phi = Math.PI / 2 - (Math.PI / 4) * (a / (b || 1)); }
            const ox = r * Math.cos(phi) * raggioApertura, oy = r * Math.sin(phi) * raggioApertura;
            cam.position.addScaledVector(destra, ox).addScaledVector(su, oy);
            dx = (-ox / (fuoco * tanMezzo * cam.aspect)) * (W / 2);
            dy = (oy / (fuoco * tanMezzo)) * (H / 2);
          }
          cam.updateMatrixWorld();
          cam.setViewOffset(W, H, x0 - MARGINE + jx + dx, y0 - MARGINE + jy + dy, rw, rh);
          u.uSeme.value = s * 0.618 + tx * 3.1 + ty * 7.7;
          scena.disegnaScena(rtS, qualita);
          scena.pAcc.u.uNuovo.value = rtS.texture;
          scena.pAcc.u.uPrima.value = accA.texture;
          scena.pAcc.u.uPeso.value = 1 / (s + 1);
          scena.passoQuad(scena.pAcc, accB);
          [accA, accB] = [accB, accA];
          fatti++;
          if (s % 2 === 1 || campioni === 1) {
            const trascorso = (performance.now() - t0) / 1000;
            progresso(fatti / totale, trascorso, (trascorso / fatti) * (totale - fatti), `Tassello ${ty * nx + tx + 1} di ${nx * ny} · campione ${s + 1}/${campioni}`);
            await pausa();
          }
        }
        if (interrotto) break;

        // post del tassello (con margine) e copia nell'immagine finale
        scena.bagliore(accA, b1, b2);
        const p = scena.pPost.u;
        p.uSorg.value = accA.texture;
        p.uBloom.value = b1.texture;
        p.uDiretto.value = 0;
        p.uRisoluzione.value.set(W, H);
        const xm = x0 - MARGINE, ym = y0 - MARGINE;
        p.uRiquadro.value.set(xm / W, 1 - (ym + rh) / H, rw / W, rh / H);
        p.uSemeGrana.value = tx * 13 + ty * 29;
        scena.passoQuad(scena.pPost, ldr);
        const px = new Uint8Array(rw * rh * 4);
        renderer.readRenderTargetPixels(ldr, 0, 0, rw, rh, px);
        const img = ctx.createImageData(tw, th);
        for (let y = 0; y < th; y++) {
          // le righe lette partono dal basso
          const sorg = (rh - 1 - (y + MARGINE)) * rw * 4 + MARGINE * 4;
          img.data.set(px.subarray(sorg, sorg + tw * 4), y * tw * 4);
        }
        ctx.putImageData(img, x0, y0);
        if (anteprima) anteprima(tela);
        await pausa();
      }
    }
  } finally {
    cam.clearViewOffset();
    cam.position.copy(salva.pos);
    cam.quaternion.copy(salva.quat);
    cam.aspect = salva.aspect;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    for (const rt of [rtS, accA, accB, b1, b2, ldr]) rt.dispose();
    scena._chiaveGeo = null;
    const [n, s2, ne, div] = salva.chiaveGeo ? salva.chiaveGeo.split('|').map(Number) : [N, S, 0, 1];
    scena._geometrie(n, s2, ne, div);
    scena.ridimensiona();
  }
  return interrotto ? null : tela;
}
