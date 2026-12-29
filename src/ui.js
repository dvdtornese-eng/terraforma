/**
 * Pannello delle impostazioni, costruito dallo schema in parametri.js.
 * - un'icona per sezione, gruppi richiudibili, ricerca su tutte le impostazioni
 * - cursore + campo numerico, doppio clic sull'etichetta = valore predefinito
 */
import { SEZIONI, PARAMETRI, PER_ID } from './parametri.js';

const el = (tag, attr = {}, ...figli) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const f of figli) if (f != null) e.append(f);
  return e;
};
export { el };

const icona = (d) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
};
export { icona };

function decimali(passo) {
  const s = String(passo);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

export class Pannello {
  /**
   * @param {HTMLElement} radice
   * @param {object} valori        riferimento ai valori correnti
   * @param {(id, valore, opz) => void} onCambio   opz.trascinando = true durante il trascinamento
   * @param {object} extra         contenuti aggiuntivi per sezione: { camera: () => HTMLElement, ... }
   */
  constructor(radice, valori, onCambio, extra = {}) {
    this.radice = radice;
    this.valori = valori;
    this.onCambio = onCambio;
    this.righe = new Map();
    this.sezioneAttiva = 'mondo';

    const nav = el('nav', { class: 'schede', 'aria-label': 'Sezioni delle impostazioni', role: 'tablist', 'aria-orientation': 'vertical' });
    this.contenuto = el('div', { class: 'contenuto-pannello' });
    this.cerca = el('input', { type: 'search', class: 'cerca', placeholder: 'Cerca fra le impostazioni…', 'aria-label': 'Cerca fra le impostazioni' });
    this.cerca.addEventListener('input', () => this._filtra());
    this.titolo = el('h2', { class: 'titolo-sezione' });
    const testa = el('div', { class: 'testa-pannello' }, this.titolo, this.cerca);
    this.corpo = el('div', { class: 'corpo-pannello' });
    this.contenuto.append(testa, this.corpo);

    this.blocchi = {};
    for (const s of SEZIONI) {
      const b = el('button', { class: 'scheda', role: 'tab', 'aria-label': s.nome, title: s.nome, 'data-sezione': s.id, onclick: () => this.mostra(s.id) }, icona(s.icona));
      nav.append(b);
      const blocco = el('section', { class: 'blocco', 'data-sezione': s.id, hidden: true });
      if (extra[s.id + ':prima']) blocco.append(extra[s.id + ':prima']());
      let gruppo = null, nomeGruppo = null;
      for (const p of PARAMETRI.filter((x) => x.sezione === s.id)) {
        if (p.gruppo !== nomeGruppo) {
          nomeGruppo = p.gruppo;
          const chiuso = /^Strato [234]$/.test(nomeGruppo) || (s.id === 'superfici' && nomeGruppo !== 'Roccia di base');
          gruppo = el('details', { class: 'gruppo', open: !chiuso }, el('summary', {}, nomeGruppo));
          blocco.append(gruppo);
        }
        gruppo.append(this._riga(p));
      }
      if (extra[s.id]) blocco.append(extra[s.id]());
      this.blocchi[s.id] = blocco;
      this.corpo.append(blocco);
    }
    radice.append(nav, this.contenuto);
    this.nav = nav;
    this.mostra('mondo');
  }

  mostra(id) {
    this.sezioneAttiva = id;
    this.cerca.value = '';
    for (const [k, b] of Object.entries(this.blocchi)) b.hidden = k !== id;
    for (const b of this.nav.querySelectorAll('.scheda')) b.setAttribute('aria-selected', b.dataset.sezione === id ? 'true' : 'false');
    this.titolo.textContent = SEZIONI.find((s) => s.id === id).nome;
    for (const r of this.righe.values()) r.hidden = false;
    for (const d of this.corpo.querySelectorAll('details')) d.hidden = false;
    this.corpo.scrollTop = 0;
  }

  _filtra() {
    const q = this.cerca.value.trim().toLowerCase();
    if (!q) { this.mostra(this.sezioneAttiva); return; }
    this.titolo.textContent = 'Risultati';
    for (const b of Object.values(this.blocchi)) b.hidden = false;
    for (const [id, r] of this.righe) {
      const p = PER_ID[id];
      const testo = `${p.etichetta} ${p.gruppo} ${SEZIONI.find((s) => s.id === p.sezione).nome} ${p.aiuto || ''}`.toLowerCase();
      r.hidden = !testo.includes(q);
    }
    for (const d of this.corpo.querySelectorAll('details')) {
      const visibili = [...d.querySelectorAll('.riga')].some((r) => !r.hidden);
      d.hidden = !visibili;
      if (visibili) d.open = true;
    }
    for (const b of Object.values(this.blocchi)) b.querySelectorAll(':scope > :not(details)').forEach((x) => { x.hidden = true; });
  }

  _riga(p) {
    const idCampo = 'p-' + p.id.replace(/\./g, '-');
    const etichetta = el('label', { for: idCampo, title: (p.aiuto ? p.aiuto + '\n' : '') + 'Doppio clic: valore predefinito' }, p.etichetta);
    const ripristina = el('button', { class: 'ripristina', type: 'button', title: 'Torna al valore predefinito', 'aria-label': `Ripristina ${p.etichetta}` }, '↺');
    const riga = el('div', { class: `riga tipo-${p.tipo}`, 'data-id': p.id });
    const imposta = (x, trascinando) => {
      this.valori[p.id] = x;
      this._segnaModificato(p, riga);
      this.onCambio(p.id, x, { trascinando });
    };
    let aggiorna;
    if (p.tipo === 'num') {
      const dec = decimali(p.passo);
      const range = el('input', { type: 'range', id: idCampo, min: p.min, max: p.max, step: p.passo });
      const numero = el('input', { type: 'number', min: p.min, max: p.max, step: p.passo, 'aria-label': `${p.etichetta} (valore)`, class: 'numero' });
      const unita = p.unita ? el('span', { class: 'unita' }, p.unita) : null;
      aggiorna = (x) => {
        range.value = x;
        numero.value = Number(x).toFixed(dec);
        range.style.setProperty('--pct', `${((x - p.min) / (p.max - p.min)) * 100}%`);
      };
      range.addEventListener('input', () => { const x = Number(range.value); aggiorna(x); imposta(x, true); });
      range.addEventListener('change', () => imposta(Number(range.value), false));
      numero.addEventListener('change', () => {
        let x = Number(numero.value);
        if (!Number.isFinite(x)) x = p.def;
        x = Math.min(p.max, Math.max(p.min, x));
        aggiorna(x);
        imposta(x, false);
      });
      const controlli = [range, el('span', { class: 'valore' }, numero, unita)];
      if (p.seme) {
        controlli.push(el('button', {
          type: 'button', class: 'dado', title: 'Nuovo seme casuale', 'aria-label': 'Nuovo seme casuale',
          onclick: () => { const x = Math.floor(Math.random() * 999999); aggiorna(x); imposta(x, false); },
        }, '⚄'));
      }
      riga.append(el('div', { class: 'etichetta' }, etichetta, ripristina), el('div', { class: 'controllo' }, ...controlli));
    } else if (p.tipo === 'bool') {
      const c = el('input', { type: 'checkbox', id: idCampo, role: 'switch', class: 'interruttore' });
      aggiorna = (x) => { c.checked = !!x; };
      c.addEventListener('change', () => imposta(c.checked, false));
      riga.append(el('div', { class: 'etichetta' }, etichetta, ripristina), el('div', { class: 'controllo' }, c));
    } else if (p.tipo === 'scelta') {
      const s = el('select', { id: idCampo }, ...p.opzioni.map(([val, testo]) => el('option', { value: val }, testo)));
      aggiorna = (x) => { s.value = x; };
      s.addEventListener('change', () => imposta(s.value, false));
      riga.append(el('div', { class: 'etichetta' }, etichetta, ripristina), el('div', { class: 'controllo' }, s));
    } else if (p.tipo === 'colore') {
      const c = el('input', { type: 'color', id: idCampo });
      const t = el('input', { type: 'text', class: 'esadecimale', maxlength: 7, 'aria-label': `${p.etichetta} (esadecimale)`, spellcheck: 'false' });
      aggiorna = (x) => { c.value = x; t.value = x; };
      c.addEventListener('input', () => { t.value = c.value; imposta(c.value, true); });
      c.addEventListener('change', () => imposta(c.value, false));
      t.addEventListener('change', () => {
        const x = t.value.trim().toLowerCase();
        if (/^#[0-9a-f]{6}$/.test(x)) { c.value = x; imposta(x, false); } else t.value = c.value;
      });
      riga.append(el('div', { class: 'etichetta' }, etichetta, ripristina), el('div', { class: 'controllo' }, c, t));
    }
    const reset = () => { aggiorna(p.def); imposta(p.def, false); };
    etichetta.addEventListener('dblclick', (e) => { e.preventDefault(); reset(); });
    ripristina.addEventListener('click', reset);
    if (p.aiuto) riga.append(el('p', { class: 'aiuto' }, p.aiuto));
    riga._aggiorna = aggiorna;
    aggiorna(this.valori[p.id]);
    this._segnaModificato(p, riga);
    this.righe.set(p.id, riga);
    return riga;
  }

  _segnaModificato(p, riga) {
    riga.classList.toggle('modificato', this.valori[p.id] !== p.def);
  }

  /** Riallinea tutti i controlli ai valori (dopo annulla, preset, apertura di un progetto). */
  sincronizza() {
    for (const [id, r] of this.righe) {
      r._aggiorna(this.valori[id]);
      this._segnaModificato(PER_ID[id], r);
    }
  }
}
