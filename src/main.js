/**
 * Terraforma — generatore di paesaggi 3D nel browser.
 * Collega pannello, worker di generazione, scena 3D, salvataggi, render finale ed esportazioni.
 */
import '@fontsource-variable/archivo';
import './stile.css';
import * as THREE from 'three';
import { PER_ID, valoriPredefiniti, normalizzaValori, valoriGenerazione, PARAMETRI } from './parametri.js';
import { PRESET } from './preset.js';
import { Pannello, el } from './ui.js';
import { Scena } from './scena.js';
import { distribuisciAlberi } from './alberi.js';
import { renderFinale, dimensioniRender } from './renderFinale.js';
import * as X from './esporta.js';

const CHIAVE_LOCALE = 'terraforma.ultimo';
const $ = (s) => document.querySelector(s);

const stato = {
  valori: valoriPredefiniti(),
  nome: 'Paesaggio senza titolo',
  inquadrature: [],
  importata: null,
  idPortale: null,
  ultimoRisultato: null,
};
const V = stato.valori;

// ------------------------------------------------------------------ avvisi
function avvisa(testo, tipo = 'info', durata = 4200) {
  const t = el('div', { class: `avviso ${tipo}`, role: tipo === 'errore' ? 'alert' : 'status' }, testo);
  $('#avvisi').append(t);
  setTimeout(() => t.classList.add('via'), durata);
  setTimeout(() => t.remove(), durata + 400);
}

// ------------------------------------------------------------------ controllo WebGL2
function supportaWebGL2() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    return !!(gl && gl.getExtension('EXT_color_buffer_float'));
  } catch { return false; }
}

// ------------------------------------------------------------------ progetto ↔ JSON
function differenze(v) {
  const o = {};
  for (const p of PARAMETRI) if (v[p.id] !== p.def) o[p.id] = v[p.id];
  return o;
}
function progettoCorrente() {
  const c = scena.camera.position, t = scena.controlli.target;
  return {
    formato: 'terraforma', versione: 1, nome: stato.nome,
    valori: differenze(V),
    camera: { p: [c.x, c.y, c.z].map((x) => Math.round(x * 10) / 10), t: [t.x, t.y, t.z].map((x) => Math.round(x * 10) / 10) },
    inquadrature: stato.inquadrature,
    importata: stato.importata ? X.importataATesto(stato.importata) : null,
  };
}
function caricaProgetto(p, { silenzioso = false } = {}) {
  if (!p || p.formato !== 'terraforma') { avvisa('Il file non è un progetto di Terraforma.', 'errore'); return false; }
  stato.nome = String(p.nome || 'Paesaggio').slice(0, 80);
  stato.inquadrature = Array.isArray(p.inquadrature) ? p.inquadrature.filter((q) => q && Array.isArray(q.p) && Array.isArray(q.t)).slice(0, 30) : [];
  stato.importata = p.importata ? X.testoAImportata(p.importata) : null;
  applicaValori(normalizzaValori({ ...valoriPredefiniti(), ...(p.valori || {}) }), { forza: true });
  if (p.camera && Array.isArray(p.camera.p)) {
    scena.camera.position.fromArray(p.camera.p);
    scena.controlli.target.fromArray(p.camera.t);
    scena.controlli.update();
  }
  aggiornaNome();
  disegnaInquadrature();
  if (!silenzioso) avvisa(`Progetto "${stato.nome}" aperto.`);
  return true;
}

let timerSalvaLocale = 0;
function salvaLocale() {
  clearTimeout(timerSalvaLocale);
  timerSalvaLocale = setTimeout(() => {
    try { localStorage.setItem(CHIAVE_LOCALE, JSON.stringify({ ...progettoCorrente(), idPortale: stato.idPortale })); } catch { /* spazio pieno: pazienza */ }
  }, 800);
}

// ------------------------------------------------------------------ annulla / ripeti
const storia = { pila: [], indice: -1 };
function registraStoria() {
  const s = JSON.stringify(V);
  if (storia.pila[storia.indice] === s) return;
  storia.pila = storia.pila.slice(0, storia.indice + 1);
  storia.pila.push(s);
  if (storia.pila.length > 200) storia.pila.shift();
  storia.indice = storia.pila.length - 1;
  aggiornaPulsantiStoria();
}
function vaiStoria(d) {
  const i = storia.indice + d;
  if (i < 0 || i >= storia.pila.length) return;
  storia.indice = i;
  applicaValori(JSON.parse(storia.pila[i]), { registra: false });
  aggiornaPulsantiStoria();
}
function aggiornaPulsantiStoria() {
  $('#annulla').disabled = storia.indice <= 0;
  $('#ripeti').disabled = storia.indice >= storia.pila.length - 1;
}

// ------------------------------------------------------------------ applicazione dei valori
let firmaGen = '', firmaVeg = '';
const firmaVegetazione = () => PARAMETRI.filter((p) => p.effetto === 'veg' || p.id.startsWith('acqua.livello') || p.id === 'acqua.attiva').map((p) => V[p.id]).join('|');

/** Sostituisce tutti i valori (preset, annulla, apertura progetto) e aggiorna solo ciò che serve. */
function applicaValori(nuovi, { registra = true, forza = false } = {}) {
  Object.assign(V, nuovi);
  pannello.sincronizza();
  scena.applicaValori(V);
  const fg = JSON.stringify(valoriGenerazione(V));
  if (forza || fg !== firmaGen) richiediGenerazione(false, true);
  else if (firmaVegetazione() !== firmaVeg) ridistribuisciAlberi();
  if (registra) registraStoria();
  salvaLocale();
  aggiornaInfoRender();
}

/** Un singolo controllo è cambiato. */
function onCambio(id, valore, { trascinando }) {
  const p = PER_ID[id];
  if (p.effetto === 'gen') {
    richiediGenerazione(trascinando);
  } else if (p.effetto === 'veg') {
    if (!trascinando) ridistribuisciAlberi();
  } else {
    scena.applicaValori(V);
    if (id === 'acqua.livello' || id === 'acqua.attiva') { if (!trascinando) ridistribuisciAlberi(); }
  }
  if (id.startsWith('render.') || id.startsWith('cam.')) aggiornaInfoRender();
  if (!trascinando) { registraStoria(); salvaLocale(); }
}

// ------------------------------------------------------------------ worker di generazione
let worker = null;
let lavoro = { id: 0, occupato: false, anteprima: false };
let richiestaAnteprima = false;
let timerPieno = 0;
let poiPieno = false;

function nuovoWorker() {
  worker = new Worker(new URL('./generatore.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => riceviDalWorker(e.data);
  worker.onerror = (e) => { lavoro.occupato = false; mostraProgresso(null); avvisa('Errore nel calcolo del terreno: ' + (e.message || 'sconosciuto'), 'errore', 8000); };
}

function avviaLavoro(anteprima) {
  if (lavoro.occupato) { worker.terminate(); nuovoWorker(); }
  const Npieno = Number(V['mondo.risoluzione']);
  const N = anteprima ? Math.min(256, Npieno) : Npieno;
  lavoro = { id: lavoro.id + 1, occupato: true, anteprima, N, t0: performance.now() };
  firmaGen = JSON.stringify(valoriGenerazione(V));
  worker.postMessage({ id: lavoro.id, v: valoriGenerazione(V), N, anteprima, importata: stato.importata });
  mostraProgresso({ fase: 'Rilievo', frazione: 0 });
}

/** trascinando: bozza veloce a 256 senza interrompere quella in corso; altrimenti calcolo pieno poco dopo. */
function richiediGenerazione(trascinando, subito = false) {
  clearTimeout(timerPieno);
  if (trascinando) {
    if (lavoro.occupato && lavoro.anteprima) { richiestaAnteprima = true; return; }
    avviaLavoro(true);
    return;
  }
  richiestaAnteprima = false;
  if (subito && Number(V['mondo.risoluzione']) > 256) {
    // prima una bozza istantanea, poi il calcolo pieno
    poiPieno = true;
    avviaLavoro(true);
    return;
  }
  timerPieno = setTimeout(() => avviaLavoro(false), 220);
}

function riceviDalWorker(m) {
  if (m.id !== lavoro.id) return;
  if (m.tipo === 'progresso') { mostraProgresso(m); return; }
  if (m.tipo === 'errore') {
    lavoro.occupato = false;
    mostraProgresso(null);
    avvisa('Errore nel calcolo del terreno.', 'errore', 8000);
    console.error(m.messaggio);
    return;
  }
  lavoro.occupato = false;
  stato.ultimoRisultato = { N: m.N, mappe: m.mappe, stat: m.stat, anteprima: lavoro.anteprima };
  scena.impostaTerreno(m, V);
  ridistribuisciAlberi(true);
  aggiornaStatistiche(m);
  if (!stato.primaVolta) { stato.primaVolta = true; $('#caricamento').classList.add('via'); }
  if (richiestaAnteprima) { richiestaAnteprima = false; avviaLavoro(true); return; }
  if (poiPieno) { poiPieno = false; avviaLavoro(false); return; }
  mostraProgresso(null);
}

let timerAlberi = 0;
function ridistribuisciAlberi(subito = false) {
  clearTimeout(timerAlberi);
  const fai = () => {
    firmaVeg = firmaVegetazione();
    const a = distribuisciAlberi(scena.hCPU, V);
    scena.impostaAlberi(a.conifere, a.latifoglie);
    stato.nAlberi = a.conifere.n + a.latifoglie.n;
    $('#info-alberi').textContent = stato.nAlberi ? `${stato.nAlberi.toLocaleString('it-IT')} alberi` : '';
  };
  if (subito) fai(); else timerAlberi = setTimeout(fai, 120);
}

// ------------------------------------------------------------------ barra di stato
function mostraProgresso(m) {
  const b = $('#progresso');
  if (!m) { b.hidden = true; return; }
  b.hidden = false;
  $('#progresso-testo').textContent = `${m.fase}${lavoro.anteprima ? ' (bozza)' : ''}`;
  $('#progresso-barra').style.setProperty('--pct', `${Math.round((m.frazione || 0) * 100)}%`);
}
function aggiornaStatistiche(m) {
  const fmt = (x) => Math.round(x).toLocaleString('it-IT');
  $('#info-terreno').textContent = `${m.N} × ${m.N} · ${V['mondo.dimensione']} km · quote ${fmt(m.stat.min)}–${fmt(m.stat.max)} m · ${(m.stat.ms / 1000).toFixed(1)} s${lavoro.anteprima ? ' · bozza' : ''}`;
}
function aggiornaInfoCamera() {
  const c = scena.camera.position;
  const suolo = scena.quotaCPU(c.x, c.z);
  $('#info-camera').textContent = `Camera ${Math.round(c.y).toLocaleString('it-IT')} m${suolo !== null ? ` · ${Math.round(c.y - suolo).toLocaleString('it-IT')} m dal suolo` : ''}`;
}

// ------------------------------------------------------------------ menu a tendina
function menu(pulsante, voci) {
  const lista = el('div', { class: 'menu', role: 'menu', hidden: true });
  for (const v of voci) {
    if (v === '-') { lista.append(el('hr')); continue; }
    if (v.titolo) { lista.append(el('p', { class: 'menu-titolo' }, v.titolo)); continue; }
    lista.append(el('button', { type: 'button', role: 'menuitem', class: 'voce-menu', onclick: () => { chiudi(); v.azione(); } }, v.testo, v.nota ? el('span', { class: 'nota' }, v.nota) : null));
  }
  const chiudi = () => { lista.hidden = true; pulsante.setAttribute('aria-expanded', 'false'); };
  pulsante.setAttribute('aria-haspopup', 'menu');
  pulsante.setAttribute('aria-expanded', 'false');
  pulsante.addEventListener('click', (e) => {
    e.stopPropagation();
    const apri = lista.hidden;
    document.querySelectorAll('.menu').forEach((m) => { m.hidden = true; });
    lista.hidden = !apri;
    pulsante.setAttribute('aria-expanded', String(apri));
    if (apri) lista.querySelector('button')?.focus();
  });
  lista.addEventListener('keydown', (e) => {
    const b = [...lista.querySelectorAll('button')];
    const i = b.indexOf(document.activeElement);
    if (e.key === 'Escape') { chiudi(); pulsante.focus(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); b[(i + 1) % b.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); b[(i - 1 + b.length) % b.length].focus(); }
  });
  document.addEventListener('click', (e) => { if (!lista.contains(e.target)) chiudi(); });
  pulsante.after(lista);
}

// ------------------------------------------------------------------ file
function scegliFile(accetta) {
  return new Promise((ok) => {
    const i = el('input', { type: 'file', accept: accetta });
    i.addEventListener('change', () => ok(i.files[0] || null));
    i.click();
  });
}

async function apriFileProgetto() {
  const f = await scegliFile('.json,application/json');
  if (!f) return;
  try {
    const p = JSON.parse(await f.text());
    stato.idPortale = null;
    caricaProgetto(p);
  } catch { avvisa('Impossibile leggere il file.', 'errore'); }
}

function salvaFileProgetto() {
  const blob = new Blob([JSON.stringify(progettoCorrente(), null, 1)], { type: 'application/json' });
  X.scarica(blob, `${X.nomeFile(stato.nome)}.terraforma.json`);
}

async function importaMappa() {
  const f = await scegliFile('image/png,image/jpeg,image/webp');
  if (!f) return;
  try {
    let m = null;
    if (f.type === 'image/png') m = await X.leggiPNG(await f.arrayBuffer());
    if (!m) m = await X.leggiImmagine(f);
    stato.importata = X.preparaImportata(m);
    V['import.attiva'] = true;
    pannello.sincronizza();
    richiediGenerazione(false, true);
    salvaLocale();
    avvisa(`Mappa importata (${m.w} × ${m.h}). La trovi in "Strati di rilievo → Mappa importata".`);
    pannello.mostra('strati');
  } catch (e) {
    console.error(e);
    avvisa('Impossibile leggere l\'immagine.', 'errore');
  }
}

// ------------------------------------------------------------------ portale tornil (progetti salvati sul server)
const portale = { csrf: '', disponibile: false };
async function controllaPortale() {
  try {
    const r = await fetch('progetti.php?azione=elenco', { credentials: 'same-origin' });
    if (!r.ok) throw new Error();
    const d = await r.json();
    if (!d.ok) throw new Error();
    const s = await fetch('/api/sessione.php', { credentials: 'same-origin' }).then((x) => x.json());
    portale.csrf = s.csrf || '';
    portale.disponibile = true;
    portale.utente = d.io;
  } catch { portale.disponibile = false; }
  document.body.classList.toggle('con-portale', portale.disponibile);
}

async function chiamaPortale(corpo) {
  const r = await fetch('progetti.php', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': portale.csrf },
    body: JSON.stringify(corpo),
  });
  const d = await r.json().catch(() => ({ ok: false, errore: 'Risposta non valida dal server.' }));
  if (!d.ok) throw new Error(d.errore || 'Errore del server.');
  return d;
}

function miniatura() {
  const c = scena.renderer.domElement;
  const w = 360, h = Math.round((360 * c.height) / c.width);
  const t = document.createElement('canvas');
  t.width = w; t.height = h;
  t.getContext('2d').drawImage(c, 0, 0, w, h);
  return t.toDataURL('image/jpeg', 0.72);
}

async function salvaNelPortale(comeNuovo = false) {
  if (!portale.disponibile) { avvisa('Il salvataggio nel portale funziona solo dentro tornil.it.', 'errore'); return; }
  try {
    const d = await chiamaPortale({
      azione: 'salva', id: comeNuovo ? null : stato.idPortale, nome: stato.nome,
      dati: JSON.stringify(progettoCorrente()), anteprima: miniatura(),
    });
    stato.idPortale = d.id;
    salvaLocale();
    avvisa(`Salvato nel portale: "${stato.nome}".`, 'successo');
  } catch (e) { avvisa(e.message, 'errore'); }
}

async function apriDalPortale() {
  if (!portale.disponibile) { avvisa('I progetti nel portale sono disponibili solo dentro tornil.it.', 'errore'); return; }
  const dlg = $('#dialogo-portale');
  const lista = $('#lista-portale');
  lista.replaceChildren(el('p', { class: 'tenue' }, 'Caricamento…'));
  dlg.showModal();
  try {
    const r = await fetch('progetti.php?azione=elenco', { credentials: 'same-origin' }).then((x) => x.json());
    lista.replaceChildren();
    if (!r.progetti.length) lista.append(el('p', { class: 'tenue' }, 'Non hai ancora salvato progetti nel portale.'));
    for (const p of r.progetti) {
      const voce = el('li', { class: 'progetto' },
        p.anteprima ? el('img', { src: p.anteprima, alt: '', width: 180, height: 101, loading: 'lazy' }) : el('div', { class: 'senza-img' }),
        el('div', { class: 'dati' }, el('strong', {}, p.nome), el('span', { class: 'tenue' }, new Date(p.aggiornato.replace(' ', 'T') + 'Z').toLocaleString('it-IT'))),
        el('div', { class: 'azioni' },
          el('button', {
            type: 'button', class: 'pulsante primario',
            onclick: async () => {
              const d = await fetch(`progetti.php?azione=apri&id=${p.id}`, { credentials: 'same-origin' }).then((x) => x.json());
              if (!d.ok) { avvisa(d.errore || 'Errore', 'errore'); return; }
              dlg.close();
              if (caricaProgetto(JSON.parse(d.progetto.dati))) stato.idPortale = p.id;
              salvaLocale();
            },
          }, 'Apri'),
          el('button', {
            type: 'button', class: 'pulsante', 'aria-label': `Elimina ${p.nome}`,
            onclick: async (e) => {
              if (!confirm(`Eliminare "${p.nome}" dal portale?`)) return;
              try { await chiamaPortale({ azione: 'elimina', id: p.id }); e.target.closest('li').remove(); if (stato.idPortale === p.id) stato.idPortale = null; } catch (er) { avvisa(er.message, 'errore'); }
            },
          }, 'Elimina')));
      lista.append(voce);
    }
  } catch { lista.replaceChildren(el('p', { class: 'errore' }, 'Impossibile leggere i progetti.')); }
}

// ------------------------------------------------------------------ esportazioni
function richiedeTerreno() {
  if (!scena.hCPU) { avvisa('Il terreno non è ancora pronto.', 'errore'); return false; }
  if (stato.ultimoRisultato?.anteprima) avvisa('Attenzione: stai esportando la bozza; attendi il calcolo completo per la massima risoluzione.');
  return true;
}
async function esporta(tipo) {
  const base = X.nomeFile(stato.nome);
  try {
    if (tipo === 'vista') {
      scena.k = 0; scena.fotogramma(0);
      scena.renderer.domElement.toBlob((b) => X.scarica(b, `${base}-anteprima.png`), 'image/png');
      return;
    }
    if (!richiedeTerreno()) return;
    const h = scena.hCPU;
    if (tipo === 'h16') {
      const r = await X.esportaAltezze16(h);
      X.scarica(r.blob, `${base}-elevazione-${h.N}px-${Math.round(r.minM)}m-${Math.round(r.maxM)}m.png`);
      avvisa(`Mappa a 16 bit: nero = ${Math.round(r.minM)} m, bianco = ${Math.round(r.maxM)} m. Lato ${V['mondo.dimensione']} km.`, 'info', 8000);
    } else if (tipo === 'raw') {
      X.scarica(X.esportaRaw(h), `${base}-elevazione-${h.N}x${h.N}-float32-metri.raw`);
    } else if (tipo === 'obj' || tipo === 'glb') {
      const passo = h.N > 1024 ? 4 : h.N > 512 ? 2 : 1;
      avvisa('Preparo la mesh…');
      await new Promise((r) => setTimeout(r, 30));
      if (tipo === 'obj') X.scarica(X.esportaOBJ(h, passo), `${base}.obj`);
      else {
        const tex = await scena.renderMappa(6, Math.min(2048, h.N * 2));
        X.scarica(await X.esportaGLB(h, passo, tex), `${base}.glb`);
      }
    } else if (tipo === 'albedo') {
      X.scarica(await scena.renderMappa(6, Math.min(4096, h.N * 2)), `${base}-colore.png`);
    } else if (tipo === 'normali') {
      X.scarica(await scena.renderMappa(5, Math.min(4096, h.N * 2)), `${base}-normali.png`);
    } else if (['flussi', 'depositi', 'ao'].includes(tipo)) {
      const c = { flussi: 0, depositi: 1, ao: 2 }[tipo];
      X.scarica(await X.esportaCanale(stato.ultimoRisultato.mappe, stato.ultimoRisultato.N, c), `${base}-${tipo}.png`);
    }
  } catch (e) {
    console.error(e);
    avvisa('Esportazione non riuscita: ' + e.message, 'errore', 8000);
  }
}

// ------------------------------------------------------------------ render finale
const render = { attivo: false, annulla: false, tela: null };
function aggiornaInfoRender() {
  const box = $('#info-render');
  if (!box || !scena) return;
  const [w, h] = dimensioniRender(V, scena);
  const mp = (w * h) / 1e6;
  box.textContent = `${w} × ${h} px (${mp.toFixed(1)} megapixel) · ${V['render.campioni']} campioni${V['cam.dof'] ? ` · profondità di campo f/${V['cam.apertura']}` : ''}`;
}

async function avviaRender() {
  if (render.attivo) return;
  if (!scena.hCPU) { avvisa('Attendi che il terreno sia pronto.', 'errore'); return; }
  if (lavoro.occupato) {
    avvisa('Attendo la fine del calcolo del terreno…');
    await new Promise((ok) => { const t = setInterval(() => { if (!lavoro.occupato) { clearInterval(t); ok(); } }, 200); });
  }
  const dlg = $('#dialogo-render');
  const prev = $('#render-anteprima');
  const ctx = prev.getContext('2d');
  const [W, H] = dimensioniRender(V, scena);
  prev.width = Math.min(960, W);
  prev.height = Math.round(prev.width * H / W);
  ctx.fillStyle = '#0d1012';
  ctx.fillRect(0, 0, prev.width, prev.height);
  $('#render-scarica').hidden = true;
  $('#render-annulla').hidden = false;
  $('#render-titolo').textContent = `Render ${W} × ${H}`;
  dlg.showModal();
  scena.attivo = false;
  render.attivo = true;
  render.annulla = false;
  const fmtT = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);
  try {
    const tela = await renderFinale(scena, V, {
      annullato: () => render.annulla,
      progresso: (f, trasc, rest, testo) => {
        $('#render-barra').style.setProperty('--pct', `${(f * 100).toFixed(1)}%`);
        $('#render-stato').textContent = `${testo} · ${Math.round(f * 100)}% · trascorsi ${fmtT(trasc)} · mancano circa ${fmtT(rest)}`;
      },
      anteprima: (t) => ctx.drawImage(t, 0, 0, prev.width, prev.height),
    });
    if (tela) {
      render.tela = tela;
      ctx.drawImage(tela, 0, 0, prev.width, prev.height);
      $('#render-stato').textContent = 'Render completato.';
      $('#render-barra').style.setProperty('--pct', '100%');
      $('#render-scarica').hidden = false;
      $('#render-annulla').hidden = true;
      $('#render-scarica').focus();
    } else {
      $('#render-stato').textContent = 'Render annullato.';
      $('#render-annulla').hidden = true;
    }
  } catch (e) {
    console.error(e);
    $('#render-stato').textContent = 'Errore durante il render: ' + e.message + '. Prova con un tassello più piccolo o meno campioni.';
  } finally {
    render.attivo = false;
  }
}
function scaricaRender() {
  if (!render.tela) return;
  const jpg = V['render.uscita'] === 'jpg';
  const [w, h] = [render.tela.width, render.tela.height];
  render.tela.toBlob((b) => X.scarica(b, `${X.nomeFile(stato.nome)}-${w}x${h}.${jpg ? 'jpg' : 'png'}`), jpg ? 'image/jpeg' : 'image/png', 0.95);
}

// ------------------------------------------------------------------ inquadrature
function disegnaInquadrature() {
  const ul = $('#lista-inquadrature');
  if (!ul) return;
  ul.replaceChildren();
  if (!stato.inquadrature.length) ul.append(el('li', { class: 'tenue' }, 'Nessuna inquadratura salvata.'));
  stato.inquadrature.forEach((q, i) => {
    ul.append(el('li', {},
      el('button', { type: 'button', class: 'collegamento', onclick: () => { vaiInquadratura(q); } }, q.nome),
      el('button', { type: 'button', class: 'piccolo', 'aria-label': `Elimina ${q.nome}`, onclick: () => { stato.inquadrature.splice(i, 1); disegnaInquadrature(); salvaLocale(); } }, '✕')));
  });
}
function vaiInquadratura(q) {
  scena.camera.position.fromArray(q.p);
  scena.controlli.target.fromArray(q.t);
  if (q.focale) { V['cam.focale'] = q.focale; pannello.sincronizza(); scena.applicaValori(V); }
  scena.controlli.update();
  scena.segnaCambio();
  salvaLocale();
}
function salvaInquadratura() {
  const c = scena.camera.position, t = scena.controlli.target;
  stato.inquadrature.push({ nome: `Inquadratura ${stato.inquadrature.length + 1}`, p: [c.x, c.y, c.z], t: [t.x, t.y, t.z], focale: V['cam.focale'] });
  disegnaInquadrature();
  salvaLocale();
}

function aggiornaNome() {
  $('#nome-progetto').value = stato.nome;
  document.title = `${stato.nome} — Terraforma`;
}

// ------------------------------------------------------------------ avvio
let scena, pannello;

function costruisciInterfaccia() {
  const extra = {
    'camera': () => el('div', { class: 'blocco-extra' },
      el('h3', {}, 'Inquadrature'),
      el('ul', { id: 'lista-inquadrature', class: 'lista-inquadrature' }),
      el('div', { class: 'azioni' },
        el('button', { type: 'button', class: 'pulsante', onclick: salvaInquadratura }, 'Salva l\'inquadratura attuale'),
        el('button', {
          type: 'button', class: 'pulsante', onclick: () => {
            V['cam.fuoco'] = Math.round(scena.distanzaAlCentro());
            V['cam.autofuoco'] = false;
            pannello.sincronizza(); registraStoria(); aggiornaInfoRender();
            avvisa(`Fuoco a ${V['cam.fuoco'].toLocaleString('it-IT')} m.`);
          },
        }, 'Metti a fuoco al centro')),
      el('p', { class: 'aiuto' }, 'Doppio clic sul terreno: ruota attorno a quel punto. Trascina per ruotare, tasto destro (o due dita) per spostarti, rotella per avvicinarti.')),
    'render': () => el('div', { class: 'blocco-extra' },
      el('p', { id: 'info-render', class: 'info-render' }),
      el('button', { type: 'button', class: 'pulsante primario grande', onclick: avviaRender }, 'Avvia il render'),
      el('p', { class: 'aiuto' }, 'Il render usa la scheda video del tuo computer: con 4K e 32 campioni servono da pochi secondi a qualche minuto. Puoi annullarlo in qualsiasi momento.')),
    'strati:prima': () => el('p', { class: 'aiuto intro' }, 'Quattro strati di rumore si sommano (o si fondono) per formare il rilievo. Il primo dà le forme grandi, gli altri aggiungono creste e dettaglio.'),
    'superfici:prima': () => el('p', { class: 'aiuto intro' }, 'La roccia è la base; i sei strati di superficie la coprono secondo quota, pendenza, esposizione e mappe dell\'erosione. L\'ultimo copre i precedenti.'),
  };
  pannello = new Pannello($('#pannello'), V, onCambio, extra);

  // barra degli strumenti
  $('#annulla').addEventListener('click', () => vaiStoria(-1));
  $('#ripeti').addEventListener('click', () => vaiStoria(1));
  $('#casuale').addEventListener('click', () => {
    V['mondo.seme'] = Math.floor(Math.random() * 999999);
    pannello.sincronizza();
    richiediGenerazione(false, true);
    registraStoria(); salvaLocale();
  });
  $('#pulsante-render').addEventListener('click', avviaRender);
  $('#render-annulla').addEventListener('click', () => { render.annulla = true; });
  $('#render-scarica').addEventListener('click', scaricaRender);
  $('#render-chiudi').addEventListener('click', () => { render.annulla = true; $('#dialogo-render').close(); });
  // con il dialogo del render aperto l'anteprima non disegna: la GPU resta tutta al render
  $('#dialogo-render').addEventListener('close', () => { scena.attivo = true; scena.segnaCambio(); });
  $('#dialogo-render').addEventListener('cancel', (e) => { if (render.attivo) { e.preventDefault(); render.annulla = true; } });
  $('#portale-chiudi').addEventListener('click', () => $('#dialogo-portale').close());

  const nome = $('#nome-progetto');
  nome.addEventListener('change', () => { stato.nome = nome.value.trim().slice(0, 80) || 'Paesaggio senza titolo'; aggiornaNome(); salvaLocale(); });

  const sp = $('#preset');
  sp.append(el('option', { value: '' }, 'Preset…'), ...PRESET.map((p) => el('option', { value: p.id, title: p.descrizione }, p.nome)));
  sp.addEventListener('change', () => {
    const p = PRESET.find((x) => x.id === sp.value);
    sp.value = '';
    if (!p) return;
    stato.nome = p.nome;
    stato.importata = null;
    aggiornaNome();
    applicaValori(normalizzaValori({ ...valoriPredefiniti(), ...p.valori }), { forza: true });
    avvisa(`Preset "${p.nome}": ${p.descrizione}`);
  });

  $('#vista').addEventListener('change', (e) => scena.impostaVista(Number(e.target.value)));
  $('#qualita').addEventListener('change', (e) => {
    const q = e.target.value;
    const dpr = window.devicePixelRatio || 1;
    scena.qualita = q === 'alta' ? Math.min(dpr, 2) : q === 'media' ? Math.min(dpr, 1) : 0.6;
    scena.divAnteprima = q === 'bassa' ? 2 : 1;
    scena._chiaveGeo = null;
    if (scena.hCPU) scena._geometrie(scena.u.uN.value, scena.u.uLato.value, scena.esterno.visible ? scena.u.uNE.value : 0, scena.divAnteprima);
    scena.ridimensiona();
    try { localStorage.setItem('terraforma.qualita', q); } catch { /* ignora */ }
  });
  $('#anima').addEventListener('click', (e) => {
    scena.anima = !scena.anima;
    e.currentTarget.setAttribute('aria-pressed', String(scena.anima));
    scena.segnaCambio();
  });
  $('#apri-pannello').addEventListener('click', () => document.body.classList.toggle('pannello-aperto'));

  menu($('#menu-progetto'), [
    { testo: 'Nuovo progetto', azione: () => { if (!confirm('Ripartire dalle impostazioni predefinite?')) return; stato.nome = 'Paesaggio senza titolo'; stato.importata = null; stato.idPortale = null; stato.inquadrature = []; aggiornaNome(); disegnaInquadrature(); applicaValori(valoriPredefiniti(), { forza: true }); } },
    '-',
    { titolo: 'Sul tuo computer' },
    { testo: 'Apri un file di progetto…', azione: apriFileProgetto },
    { testo: 'Salva come file', nota: '.json', azione: salvaFileProgetto },
    { titolo: 'Nel portale tornil' },
    { testo: 'Apri dal portale…', azione: apriDalPortale },
    { testo: 'Salva nel portale', azione: () => salvaNelPortale(false) },
    { testo: 'Salva una copia nel portale', azione: () => salvaNelPortale(true) },
    '-',
    { testo: 'Importa mappa di elevazione…', nota: 'PNG 16 bit, JPG', azione: importaMappa },
    { testo: 'Rimuovi la mappa importata', azione: () => { stato.importata = null; richiediGenerazione(false, true); salvaLocale(); avvisa('Mappa importata rimossa.'); } },
  ]);
  menu($('#menu-esporta'), [
    { titolo: 'Immagini' },
    { testo: 'Immagine dell\'anteprima', nota: 'PNG', azione: () => esporta('vista') },
    { testo: 'Render ad alta risoluzione…', azione: avviaRender },
    { titolo: 'Mappe del terreno' },
    { testo: 'Elevazione 16 bit', nota: 'PNG', azione: () => esporta('h16') },
    { testo: 'Elevazione in metri', nota: 'RAW float32', azione: () => esporta('raw') },
    { testo: 'Colore (albedo)', nota: 'PNG', azione: () => esporta('albedo') },
    { testo: 'Normali', nota: 'PNG', azione: () => esporta('normali') },
    { testo: 'Flussi d\'acqua', nota: 'PNG', azione: () => esporta('flussi') },
    { testo: 'Depositi', nota: 'PNG', azione: () => esporta('depositi') },
    { testo: 'Occlusione ambientale', nota: 'PNG', azione: () => esporta('ao') },
    { titolo: 'Modelli 3D' },
    { testo: 'Mesh con colori', nota: 'GLB', azione: () => esporta('glb') },
    { testo: 'Mesh', nota: 'OBJ', azione: () => esporta('obj') },
  ]);

  // tastiera
  window.addEventListener('keydown', (e) => {
    const inCampo = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inCampo) { e.preventDefault(); vaiStoria(e.shiftKey ? 1 : -1); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !inCampo) { e.preventDefault(); vaiStoria(1); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (portale.disponibile) salvaNelPortale(false); else salvaFileProgetto(); }
  });
}

function avvio() {
  if (!supportaWebGL2()) {
    $('#caricamento').classList.add('via');
    $('#errore').hidden = false;
    return;
  }
  const canvas = $('#vista3d');
  scena = new Scena(canvas);
  nuovoWorker();
  const q = (() => { try { return localStorage.getItem('terraforma.qualita'); } catch { return null; } })();
  if (q) { $('#qualita').value = q; }
  costruisciInterfaccia();
  if (q) $('#qualita').dispatchEvent(new Event('change'));

  // ultimo progetto aperto (autosalvataggio)
  let ripreso = false;
  try {
    const s = JSON.parse(localStorage.getItem(CHIAVE_LOCALE) || 'null');
    if (s && s.formato === 'terraforma') {
      ripreso = caricaProgetto(s, { silenzioso: true });
      stato.idPortale = s.idPortale || null;
    }
  } catch { /* progetto locale illeggibile: si riparte */ }
  if (!ripreso) {
    applicaValori(V, { forza: true });
    aggiornaNome();
    disegnaInquadrature();
  }
  storia.pila = [JSON.stringify(V)];
  storia.indice = 0;
  aggiornaPulsantiStoria();


  const ro = new ResizeObserver(() => scena.ridimensiona());
  ro.observe(canvas);
  scena.ridimensiona();
  scena.controlli.addEventListener('end', salvaLocale);

  // doppio clic: nuovo centro di rotazione sul punto del terreno
  canvas.addEventListener('dblclick', (e) => {
    const r = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, scena.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    let t = 1;
    const max = scena.u.uLato.value * 4;
    while (t < max) {
      const p = o.clone().addScaledVector(d, t);
      const qq = scena.quotaCPU(p.x, p.z);
      if (qq !== null && p.y <= qq) { scena.controlli.target.copy(p); scena.controlli.update(); scena.segnaCambio(); salvaLocale(); return; }
      t += Math.max(1, t * 0.008);
    }
  });

  let ultimo = performance.now();
  let contaInfo = 0;
  const ciclo = (ora) => {
    const dt = Math.min(0.1, (ora - ultimo) / 1000);
    ultimo = ora;
    scena.fotogramma(dt);
    if (++contaInfo % 15 === 0) aggiornaInfoCamera();
    requestAnimationFrame(ciclo);
  };
  requestAnimationFrame(ciclo);
  aggiornaInfoRender();
  controllaPortale();
  window.__terraforma = { stato, scena, V, applicaValori, esporta, avviaRender, salvaNelPortale, apriDalPortale, portale, PRESET, normalizzaValori, valoriPredefiniti, lavoro: () => lavoro };
}

avvio();
