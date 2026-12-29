/**
 * Worker di generazione: costruisce la mappa di elevazione, la erode e calcola le mappe ausiliarie.
 * Gira in un thread separato; il main thread lo termina e lo ricrea se arriva un lavoro più nuovo.
 *
 * Messaggio in ingresso: { id, v (valori 'gen'), N, anteprima, importata?: {w, h, dati: Float32Array} }
 * Messaggi in uscita:   { tipo: 'progresso', id, fase, frazione }
 *                       { tipo: 'fatto', id, N, altezze, mappe (RGBA: flusso, deposito, ao, 0), esterno, stat }
 */
import { generaMappa } from './nucleoGenerazione.js';

self.onmessage = (e) => {
  const m = e.data;
  try {
    const t0 = performance.now();
    const ris = generaMappa(m, (fase, frazione) => self.postMessage({ tipo: 'progresso', id: m.id, fase, frazione }));
    ris.stat.ms = Math.round(performance.now() - t0);
    const trasferibili = [ris.altezze.buffer, ris.mappe.buffer];
    if (ris.esterno) trasferibili.push(ris.esterno.altezze.buffer);
    self.postMessage({ tipo: 'fatto', id: m.id, ...ris }, trasferibili);
  } catch (err) {
    self.postMessage({ tipo: 'errore', id: m.id, messaggio: String((err && err.stack) || err) });
  }
};
