/**
 * Schema di tutte le impostazioni di Terraforma.
 *
 * Ogni impostazione ha un id piatto ("strato.0.scala"), un'etichetta, un tipo e un "effetto":
 *   gen  → rigenera il terreno nel worker (rumore, forma, erosione)
 *   veg  → ridistribuisce gli alberi
 *   vis  → cambia solo uniform degli shader (immediato)
 *   rend → usato solo dal render finale
 * L'interfaccia viene costruita da qui, così aggiungere un parametro è una riga.
 */

export const SEZIONI = [
  { id: 'mondo', nome: 'Mondo', icona: 'M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18' },
  { id: 'strati', nome: 'Strati di rilievo', icona: 'M2 18l6-8 4 5 3-4 7 7z M2 21h20' },
  { id: 'erosione', nome: 'Erosione', icona: 'M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z' },
  { id: 'superfici', nome: 'Superfici', icona: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { id: 'acqua', nome: 'Acqua', icona: 'M2 14c3 0 3-2 5-2s2 2 5 2 3-2 5-2 2 2 5 2M2 19c3 0 3-2 5-2s2 2 5 2 3-2 5-2 2 2 5 2M12 3l3 5h-6z' },
  { id: 'atmosfera', nome: 'Atmosfera e luce', icona: 'M12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10zM12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1' },
  { id: 'nuvole', nome: 'Nuvole', icona: 'M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9.4 4.3 4.3 0 0 0 7 18z' },
  { id: 'vegetazione', nome: 'Vegetazione', icona: 'M12 2l5 8h-3l4 6h-5v6h-2v-6H6l4-6H7z' },
  { id: 'camera', nome: 'Camera', icona: 'M3 7h4l2-3h6l2 3h4v13H3zM12 10a4 4 0 1 0 0 8a4 4 0 0 0 0-8z' },
  { id: 'post', nome: 'Colore e post', icona: 'M12 3a9 9 0 1 0 0 18c1 0 2-1 1-2.5S13 15 15 15h3a3 3 0 0 0 3-3 9 9 0 0 0-9-9zM7.5 11.5h.01M10 7.5h.01M15 7.5h.01' },
  { id: 'render', nome: 'Render finale', icona: 'M4 4h16v12H4zM8 20h8M12 16v4M9 8l6 2-6 2z' },
];

export const TIPI_STRATO = [
  ['fbm', 'Colline (fBm)'],
  ['creste', 'Creste montuose'],
  ['alpino', 'Alpino eroso'],
  ['dossi', 'Dossi e cumuli'],
  ['celle', 'Picchi a celle'],
  ['fratture', 'Fratture e altipiani'],
  ['dune', 'Dune'],
  ['crateri', 'Crateri'],
];
export const FUSIONI = [
  ['somma', 'Somma'], ['massimo', 'Massimo'], ['minimo', 'Minimo'], ['moltiplica', 'Moltiplica'], ['sottrai', 'Sottrai'],
];
export const MASCHERE = [
  ['nessuna', 'Nessuna'], ['rumore', 'Rumore'], ['radiale', 'Radiale (centro)'], ['radiale-inv', 'Radiale inversa (bordi)'],
];
export const FORME = [
  ['nessuna', 'Nessuna (libero)'], ['isola', 'Isola'], ['arcipelago', 'Arcipelago'], ['cratere', 'Caldera / cratere'],
  ['valle', 'Valle centrale'], ['cresta', 'Catena centrale'], ['costa', 'Costa (mare a sud)'],
];

const P = [];
let sezioneCorrente = 'mondo';
let gruppoCorrente = '';
function sezione(id) { sezioneCorrente = id; }
function gruppo(nome) { gruppoCorrente = nome; }
function aggiungi(o) {
  P.push({ sezione: sezioneCorrente, gruppo: gruppoCorrente, effetto: 'vis', ...o });
}
// costruttori brevi
const num = (id, etichetta, min, max, passo, def, extra = {}) => aggiungi({ id, etichetta, tipo: 'num', min, max, passo, def, ...extra });
const intero = (id, etichetta, min, max, def, extra = {}) => aggiungi({ id, etichetta, tipo: 'num', min, max, passo: 1, def, ...extra });
const colore = (id, etichetta, def, extra = {}) => aggiungi({ id, etichetta, tipo: 'colore', def, ...extra });
const scelta = (id, etichetta, opzioni, def, extra = {}) => aggiungi({ id, etichetta, tipo: 'scelta', opzioni, def, ...extra });
const vf = (id, etichetta, def, extra = {}) => aggiungi({ id, etichetta, tipo: 'bool', def, ...extra });
const G = { effetto: 'gen' };
const V = { effetto: 'veg' };
const R = { effetto: 'rend' };

// ---------------------------------------------------------------- MONDO
sezione('mondo');
gruppo('Dimensioni');
intero('mondo.seme', 'Seme casuale', 0, 999999, 1847, { ...G, aiuto: 'Stesso seme e stesse impostazioni = stesso paesaggio.', seme: true });
num('mondo.dimensione', 'Lato del terreno', 1, 60, 0.5, 12, { ...G, unita: 'km' });
num('mondo.altezza', 'Dislivello massimo', 50, 9000, 10, 2600, { ...G, unita: 'm' });
scelta('mondo.risoluzione', 'Risoluzione mappa', [['256', '256 × 256 (bozza)'], ['512', '512 × 512'], ['1024', '1024 × 1024'], ['2048', '2048 × 2048 (lento)']], '1024', { ...G, aiuto: 'Punti della mappa di elevazione. Durante la regolazione si usa una bozza a 256.' });
vf('mondo.orizzonte', 'Orizzonte infinito', true, { ...G, aiuto: 'Prosegue il paesaggio oltre i bordi a risoluzione minore, senza erosione.' });
gruppo('Distorsione globale');
num('mondo.warp.forza', 'Forza', 0, 8, 0.05, 1.2, { ...G, unita: 'km', aiuto: 'Piega e torce tutte le forme: rende il rilievo meno "da rumore".' });
num('mondo.warp.scala', 'Scala', 0.2, 30, 0.1, 6, { ...G, unita: 'km' });
intero('mondo.warp.ottave', 'Ottave', 1, 6, 3, G);
gruppo('Forma del paesaggio');
scelta('forma.tipo', 'Forma', FORME, 'nessuna', G);
num('forma.raggio', 'Raggio / estensione', 0.1, 1.2, 0.01, 0.62, G);
num('forma.morbidezza', 'Morbidezza bordo', 0.02, 1, 0.01, 0.35, G);
num('forma.forza', 'Forza', 0, 1, 0.01, 1, G);
num('forma.fondo', 'Profondità fuori forma', 0, 1, 0.01, 0.25, G);
gruppo('Curva delle quote');
vf('forma.normalizza', 'Normalizza 0–1', true, { ...G, aiuto: 'Riporta il punto più basso a 0 e il più alto al dislivello massimo.' });
num('forma.esponente', 'Esponente (vallate ampie ↔ picchi)', 0.3, 3.5, 0.01, 1.55, G);
num('forma.base', 'Innalzamento base', -0.5, 0.5, 0.005, 0, G);
num('forma.pianure.livello', 'Pianure: quota', 0, 0.6, 0.005, 0, { ...G, aiuto: 'Sotto questa quota il terreno viene spianato.' });
num('forma.pianure.forza', 'Pianure: forza', 0, 1, 0.01, 0.6, G);
num('forma.altopiano.livello', 'Altipiani: quota di taglio', 0.3, 1, 0.005, 1, G);
num('forma.altopiano.forza', 'Altipiani: forza', 0, 1, 0.01, 0.8, G);
gruppo('Terrazze');
intero('forma.terrazze.passi', 'Numero di gradoni', 0, 60, 0, { ...G, aiuto: '0 = nessuna terrazza.' });
num('forma.terrazze.forza', 'Forza', 0, 1, 0.01, 0.6, G);
num('forma.terrazze.alzata', 'Ripidità dell\'alzata', 0.02, 1, 0.01, 0.25, G);
num('forma.terrazze.rumore', 'Irregolarità', 0, 1, 0.01, 0.3, G);
gruppo('Levigatura');
intero('forma.levigatura', 'Passaggi di levigatura', 0, 8, 0, G);

// ---------------------------------------------------------------- STRATI
sezione('strati');
const DEF_STRATI = [
  { attivo: true, tipo: 'fbm', fusione: 'somma', ampiezza: 0.6, scala: 11, ottave: 5, lac: 2.0, pers: 0.5, nitidezza: 1, potenza: 1.0, distorsione: 1, rot: 0 },
  { attivo: true, tipo: 'creste', fusione: 'somma', ampiezza: 0.55, scala: 5.5, ottave: 7, lac: 2.05, pers: 0.48, nitidezza: 1.5, potenza: 1.25, distorsione: 0.8, rot: 23, maschera: 'rumore', mscala: 10, msoglia: 0.38, mmorb: 0.35 },
  { attivo: true, tipo: 'alpino', fusione: 'somma', ampiezza: 0.18, scala: 1.6, ottave: 6, lac: 2.1, pers: 0.5, nitidezza: 1.2, potenza: 1, distorsione: 0.4, rot: 51 },
  { attivo: false, tipo: 'dossi', fusione: 'somma', ampiezza: 0.08, scala: 0.5, ottave: 4, lac: 2.0, pers: 0.5, nitidezza: 1, potenza: 1, distorsione: 0.2, rot: 77 },
];
export const N_STRATI = DEF_STRATI.length;
DEF_STRATI.forEach((d, i) => {
  const k = `strato.${i}.`;
  gruppo(`Strato ${i + 1}`);
  vf(k + 'attivo', 'Attivo', d.attivo, G);
  scelta(k + 'tipo', 'Tipo di rumore', TIPI_STRATO, d.tipo, G);
  scelta(k + 'fusione', 'Fusione', FUSIONI, d.fusione, G);
  num(k + 'ampiezza', 'Ampiezza', 0, 2, 0.005, d.ampiezza, G);
  num(k + 'scala', 'Scala delle forme', 0.05, 40, 0.05, d.scala, { ...G, unita: 'km' });
  intero(k + 'ottave', 'Ottave (dettaglio)', 1, 12, d.ottave, G);
  num(k + 'lac', 'Lacunarità', 1.5, 3.5, 0.01, d.lac, G);
  num(k + 'pers', 'Persistenza', 0.1, 0.9, 0.01, d.pers, G);
  num(k + 'nitidezza', 'Nitidezza', 0.2, 5, 0.01, d.nitidezza, { ...G, aiuto: 'Creste: affilatura. Alpino: quanto i pendii smorzano il dettaglio. Celle: forma dei picchi.' });
  num(k + 'potenza', 'Potenza', 0.2, 4, 0.01, d.potenza, G);
  num(k + 'offset', 'Spostamento verticale', -1, 1, 0.005, 0, G);
  num(k + 'distorsione', 'Risposta alla distorsione', 0, 3, 0.01, d.distorsione, G);
  num(k + 'rot', 'Rotazione', 0, 360, 1, d.rot, { ...G, unita: '°' });
  num(k + 'x', 'Sposta X', -50, 50, 0.05, 0, { ...G, unita: 'km' });
  num(k + 'y', 'Sposta Y', -50, 50, 0.05, 0, { ...G, unita: 'km' });
  intero(k + 'seme', 'Variante (seme dello strato)', 0, 999, i * 7, G);
  scelta(k + 'maschera', 'Maschera', MASCHERE, d.maschera || 'nessuna', G);
  num(k + 'mscala', 'Maschera: scala', 0.2, 60, 0.1, d.mscala || 8, { ...G, unita: 'km' });
  num(k + 'msoglia', 'Maschera: soglia', 0, 1, 0.01, d.msoglia ?? 0.5, G);
  num(k + 'mmorb', 'Maschera: morbidezza', 0.01, 1, 0.01, d.mmorb ?? 0.25, G);
});
gruppo('Mappa importata');
vf('import.attiva', 'Usa la mappa importata', true, { ...G, aiuto: 'Importa un PNG/JPG in scala di grigi (anche PNG a 16 bit) dal menu Progetto.' });
num('import.peso', 'Peso', 0, 3, 0.01, 1, G);
scelta('import.modo', 'Fusione con gli strati', [['somma', 'Somma agli strati'], ['sostituisci', 'Solo mappa importata'], ['moltiplica', 'Moltiplica']], 'somma', G);
vf('import.inverti', 'Inverti', false, G);

// ---------------------------------------------------------------- EROSIONE
sezione('erosione');
gruppo('Erosione idraulica (gocce di pioggia)');
vf('ero.attiva', 'Attiva', true, G);
num('ero.gocce', 'Quantità di pioggia', 0.05, 3, 0.01, 0.9, { ...G, aiuto: 'Gocce simulate per punto della mappa. Più gocce = valli più incise, calcolo più lungo.' });
intero('ero.durata', 'Durata di una goccia', 5, 120, 40, { ...G, unita: 'passi' });
num('ero.inerzia', 'Inerzia', 0, 0.95, 0.01, 0.06, G);
num('ero.capacita', 'Capacità di trasporto', 0.5, 20, 0.1, 5, G);
num('ero.capmin', 'Capacità minima', 0, 0.2, 0.001, 0.01, G);
num('ero.erodi', 'Velocità di erosione', 0, 1, 0.01, 0.35, G);
num('ero.deposita', 'Velocità di deposito', 0, 1, 0.01, 0.25, G);
num('ero.evapora', 'Evaporazione', 0.001, 0.2, 0.001, 0.015, G);
num('ero.gravita', 'Gravità', 0.5, 20, 0.1, 6, G);
num('ero.raggio', 'Raggio di erosione', 1, 8, 0.1, 2.6, { ...G, unita: 'px a 512' });
num('ero.bordo', 'Sfumatura ai bordi', 0, 0.2, 0.005, 0.05, G);
gruppo('Erosione termica (frane e ghiaioni)');
vf('termica.attiva', 'Attiva', true, G);
intero('termica.iterazioni', 'Iterazioni', 1, 120, 8, G);
num('termica.angolo', 'Angolo di riposo', 15, 70, 0.5, 50, { ...G, unita: '°' });
num('termica.forza', 'Forza', 0.05, 1, 0.01, 0.25, G);
gruppo('Occlusione ambientale');
num('ao.raggio', 'Raggio', 4, 128, 1, 48, { ...G, unita: 'px' });
num('ao.forza', 'Forza', 0, 2, 0.01, 1);

// ---------------------------------------------------------------- SUPERFICI
sezione('superfici');
gruppo('Roccia di base');
colore('roccia.a', 'Colore principale', '#5c564f');
colore('roccia.b', 'Colore secondario', '#a39887');
num('roccia.variazione', 'Variazione: scala', 2, 800, 1, 70, { unita: 'm' });
num('roccia.mix', 'Variazione: forza', 0, 1, 0.01, 0.4);
num('roccia.strati', 'Stratificazione: forza', 0, 1, 0.01, 0.35);
num('roccia.strati.passo', 'Stratificazione: spessore', 2, 200, 0.5, 28, { unita: 'm' });
num('roccia.strati.distorsione', 'Stratificazione: ondulazione', 0, 200, 1, 40, { unita: 'm' });
num('roccia.dettaglio', 'Rilievo di dettaglio', 0, 2, 0.01, 1, { aiuto: 'Micro-rilievo procedurale aggiunto alla luce (non cambia la geometria).' });
num('roccia.dettaglio.scala', 'Dettaglio: scala', 1, 200, 0.5, 12, { unita: 'm' });
num('roccia.lucentezza', 'Lucentezza', 0, 1, 0.01, 0.08);

const DEF_SUP = [
  { nome: 'Sedimenti', a: '#7a6a55', b: '#8f7c63', qmin: -500, qmax: 6000, qm: 50, pmin: 0, pmax: 32, pm: 6, cop: 1, rum: 0.35, rscala: 60, nord: 0, flusso: 0, deposito: 1, luc: 0.05 },
  { nome: 'Prati', a: '#55673a', b: '#7e8748', qmin: -50, qmax: 1750, qm: 220, pmin: 0, pmax: 30, pm: 5, cop: 0.92, rum: 0.55, rscala: 90, nord: -0.2, flusso: 0, deposito: 0, luc: 0.02 },
  { nome: 'Boschi', a: '#2a3d24', b: '#364a29', qmin: 150, qmax: 1500, qm: 180, pmin: 0, pmax: 36, pm: 6, cop: 0.55, rum: 0.9, rscala: 260, nord: 0.25, flusso: 0, deposito: 0, luc: 0.01 },
  { nome: 'Sabbia e spiagge', a: '#c8b48a', b: '#d9c9a2', qmin: -200, qmax: 25, qm: 14, pmin: 0, pmax: 22, pm: 5, cop: 1, rum: 0.2, rscala: 40, nord: 0, flusso: 0, deposito: 0, luc: 0.1, mare: true },
  { nome: 'Ghiaioni', a: '#a49c90', b: '#b9b1a4', qmin: 600, qmax: 6000, qm: 200, pmin: 22, pmax: 42, pm: 4, cop: 0.8, rum: 0.5, rscala: 50, nord: 0, flusso: 0.8, deposito: 0, luc: 0.04 },
  { nome: 'Neve', a: '#f2f5fa', b: '#dfe7f2', qmin: 2050, qmax: 9999, qm: 260, pmin: 0, pmax: 44, pm: 6, cop: 1, rum: 0.6, rscala: 120, nord: 0.5, flusso: 0, deposito: 0, luc: 0.45 },
];
export const N_SUPERFICI = DEF_SUP.length;
export const NOMI_SUPERFICI = DEF_SUP.map((d) => d.nome);
DEF_SUP.forEach((d, i) => {
  const k = `sup.${i}.`;
  gruppo(d.nome);
  vf(k + 'attivo', 'Attivo', true);
  colore(k + 'a', 'Colore principale', d.a);
  colore(k + 'b', 'Colore secondario', d.b);
  num(k + 'qmin', 'Quota minima', -1000, 9999, 5, d.qmin, { unita: 'm', aiuto: d.mare ? 'Quote relative al livello del mare.' : 'Quote assolute del terreno.' });
  num(k + 'qmax', 'Quota massima', -1000, 9999, 5, d.qmax, { unita: 'm' });
  num(k + 'qm', 'Sfumatura quota', 1, 1200, 1, d.qm, { unita: 'm' });
  num(k + 'pmin', 'Pendenza minima', 0, 90, 0.5, d.pmin, { unita: '°' });
  num(k + 'pmax', 'Pendenza massima', 0, 90, 0.5, d.pmax, { unita: '°' });
  num(k + 'pm', 'Sfumatura pendenza', 0.5, 30, 0.5, d.pm, { unita: '°' });
  num(k + 'cop', 'Copertura', 0, 1, 0.01, d.cop);
  num(k + 'rum', 'Irregolarità del bordo', 0, 1.5, 0.01, d.rum);
  num(k + 'rscala', 'Irregolarità: scala', 2, 2000, 1, d.rscala, { unita: 'm' });
  num(k + 'nord', 'Preferenza versanti a nord', -1, 1, 0.01, d.nord);
  num(k + 'flusso', 'Segue i canali d\'acqua', 0, 1, 0.01, d.flusso);
  num(k + 'deposito', 'Segue i depositi', 0, 1, 0.01, d.deposito);
  num(k + 'luc', 'Lucentezza', 0, 1, 0.01, d.luc);
  if (d.mare) vf(k + 'relmare', 'Quote rispetto al mare', true);
});
gruppo('Umidità');
num('umido.forza', 'Scurimento nei canali', 0, 1, 0.01, 0.5);
num('umido.riva', 'Scurimento sulle rive', 0, 1, 0.01, 0.5);

// ---------------------------------------------------------------- ACQUA
sezione('acqua');
gruppo('Mare e laghi');
vf('acqua.attiva', 'Attiva', true);
num('acqua.livello', 'Livello del mare', -500, 9000, 1, 180, { unita: 'm' });
colore('acqua.profondo', 'Colore profondo', '#0b2f45');
colore('acqua.basso', 'Colore basso fondale', '#2a8c8c');
num('acqua.limpidezza', 'Limpidezza', 0.5, 60, 0.5, 9, { unita: 'm' });
num('acqua.riflessi', 'Riflessi', 0, 1.5, 0.01, 1);
num('acqua.sole', 'Riflesso del sole', 0, 4, 0.01, 1.4);
gruppo('Onde');
num('acqua.onde.scala', 'Scala delle onde', 1, 400, 1, 38, { unita: 'm' });
num('acqua.onde.forza', 'Forza', 0, 1, 0.01, 0.35);
num('acqua.onde.velocita', 'Velocità', 0, 4, 0.01, 0.6);
gruppo('Schiuma');
num('acqua.schiuma.larghezza', 'Larghezza sulla riva', 0, 40, 0.1, 3.5, { unita: 'm' });
num('acqua.schiuma.forza', 'Forza', 0, 1, 0.01, 0.6);

// ---------------------------------------------------------------- ATMOSFERA
sezione('atmosfera');
gruppo('Sole');
num('sole.elevazione', 'Altezza del sole', -8, 90, 0.1, 16, { unita: '°' });
num('sole.azimut', 'Direzione del sole', 0, 360, 0.5, 282, { unita: '°', aiuto: '0° = nord, 90° = est, 180° = sud.' });
num('sole.intensita', 'Intensità', 0, 4, 0.01, 1);
num('sole.disco', 'Dimensione del disco', 0.2, 6, 0.01, 1);
num('sole.morbidezza', 'Morbidezza delle ombre', 0.5, 40, 0.1, 10, { aiuto: 'Valori alti = ombre nette.' });
gruppo('Cielo');
num('cielo.rayleigh', 'Diffusione Rayleigh (azzurro)', 0, 4, 0.01, 1);
num('cielo.mie', 'Diffusione Mie (velatura)', 0, 10, 0.01, 1);
num('cielo.mieg', 'Alone attorno al sole', 0, 0.98, 0.001, 0.76);
num('cielo.intensita', 'Luminosità del cielo', 0, 3, 0.01, 1);
num('cielo.ambiente', 'Luce ambiente sul terreno', 0, 3, 0.01, 1.5);
num('cielo.rimbalzo', 'Luce riflessa dal suolo', 0, 1, 0.01, 0.4);
gruppo('Foschia atmosferica');
num('foschia.densita', 'Densità', 0, 4, 0.005, 1);
num('foschia.altezza', 'Altezza di scala', 100, 8000, 10, 1400, { unita: 'm' });
num('foschia.sole', 'Diffusione verso il sole', 0, 3, 0.01, 1);
vf('foschia.auto', 'Colore dal cielo', true);
colore('foschia.colore', 'Colore personalizzato', '#9fb6cc');
gruppo('Nebbia di valle');
vf('nebbia.attiva', 'Attiva', false);
num('nebbia.quota', 'Quota della nebbia', -200, 6000, 5, 450, { unita: 'm' });
num('nebbia.spessore', 'Spessore', 5, 1500, 5, 160, { unita: 'm' });
num('nebbia.densita', 'Densità', 0, 1, 0.001, 0.12);
colore('nebbia.colore', 'Colore', '#e8edf2');

// ---------------------------------------------------------------- NUVOLE
sezione('nuvole');
gruppo('Strato nuvoloso');
vf('nuvole.attive', 'Attive', true);
num('nuvole.copertura', 'Copertura', 0, 1, 0.005, 0.42);
num('nuvole.densita', 'Densità', 0.05, 4, 0.01, 1);
num('nuvole.quota', 'Quota della base', 300, 12000, 10, 3600, { unita: 'm' });
num('nuvole.spessore', 'Spessore', 50, 6000, 10, 1500, { unita: 'm' });
num('nuvole.scala', 'Dimensione dei banchi', 0.5, 40, 0.1, 6, { unita: 'km' });
num('nuvole.dettaglio', 'Dettaglio dei bordi', 0, 1, 0.01, 0.55);
num('nuvole.morbidezza', 'Morbidezza', 0.01, 0.5, 0.005, 0.12);
num('nuvole.x', 'Spostamento X (vento)', -40, 40, 0.05, 0, { unita: 'km' });
num('nuvole.y', 'Spostamento Y (vento)', -40, 40, 0.05, 0, { unita: 'km' });
gruppo('Luce nelle nuvole');
num('nuvole.assorbimento', 'Assorbimento', 0.1, 4, 0.01, 1.1);
num('nuvole.argento', 'Bordi d\'argento', 0, 1, 0.01, 0.5);
num('nuvole.ambiente', 'Luce del cielo nelle ombre', 0, 2, 0.01, 0.8);
vf('nuvole.ombre', 'Ombre delle nuvole sul terreno', true);
num('nuvole.ombre.forza', 'Forza delle ombre', 0, 1, 0.01, 0.75);
intero('nuvole.passi', 'Passi in anteprima', 6, 64, 18);

// ---------------------------------------------------------------- VEGETAZIONE
sezione('vegetazione');
gruppo('Alberi');
vf('veg.attiva', 'Attiva', true, V);
intero('veg.numero', 'Numero di alberi', 0, 150000, 40000, { ...V, passo: 500 });
intero('veg.seme', 'Seme della distribuzione', 0, 9999, 3, V);
num('veg.qmin', 'Quota minima sul mare', -100, 6000, 5, 15, { ...V, unita: 'm' });
num('veg.qmax', 'Quota massima (limite del bosco)', 0, 9000, 5, 1700, { ...V, unita: 'm' });
num('veg.pmax', 'Pendenza massima', 0, 70, 0.5, 34, { ...V, unita: '°' });
num('veg.gruppi.scala', 'Raggruppamento: scala', 20, 4000, 10, 420, { ...V, unita: 'm' });
num('veg.gruppi.soglia', 'Raggruppamento: soglia', 0, 1, 0.01, 0.45, V);
num('veg.altezza.min', 'Altezza minima', 2, 60, 0.5, 10, { ...V, unita: 'm' });
num('veg.altezza.max', 'Altezza massima', 2, 80, 0.5, 26, { ...V, unita: 'm' });
num('veg.conifere', 'Quota di conifere', 0, 1, 0.01, 0.65, V);
vf('veg.zona', 'Più conifere in quota', true, V);
gruppo('Colori');
colore('veg.colore.conifere', 'Conifere', '#24391f');
colore('veg.colore.latifoglie', 'Latifoglie', '#3f5a26');
num('veg.variazione', 'Variazione di colore', 0, 1, 0.01, 0.35, V);

// ---------------------------------------------------------------- CAMERA
sezione('camera');
gruppo('Obiettivo');
num('cam.focale', 'Lunghezza focale', 10, 400, 1, 35, { unita: 'mm', aiuto: 'Sensore full frame 36 × 24 mm.' });
num('cam.esposizione', 'Esposizione', -6, 6, 0.05, 0, { unita: 'EV' });
gruppo('Profondità di campo (render finale)');
vf('cam.dof', 'Attiva', false, R);
num('cam.apertura', 'Apertura', 1.2, 32, 0.1, 5.6, { ...R, unita: 'f/' });
vf('cam.autofuoco', 'Messa a fuoco al centro', true, R);
num('cam.fuoco', 'Distanza di fuoco', 1, 100000, 1, 2000, { ...R, unita: 'm' });
gruppo('Navigazione');
num('cam.minimo', 'Distanza minima dal suolo', 0.5, 200, 0.5, 2, { unita: 'm' });

// ---------------------------------------------------------------- POST
sezione('post');
gruppo('Tono');
scelta('post.tonemap', 'Curva tonale', [['aces', 'ACES filmico'], ['agx', 'AgX'], ['reinhard', 'Reinhard'], ['lineare', 'Lineare']], 'aces');
num('post.contrasto', 'Contrasto', 0.5, 1.8, 0.01, 1.05);
num('post.saturazione', 'Saturazione', 0, 2, 0.01, 1.05);
num('post.temperatura', 'Temperatura', -1, 1, 0.01, 0.02);
num('post.tinta', 'Tinta', -1, 1, 0.01, 0);
num('post.ombre', 'Ombre (lift)', -0.2, 0.2, 0.001, 0);
num('post.luci', 'Luci (gain)', 0.5, 1.5, 0.01, 1);
gruppo('Obiettivo');
num('post.vignetta', 'Vignettatura', 0, 1.5, 0.01, 0.35);
num('post.grana', 'Grana', 0, 0.2, 0.001, 0.015);
num('post.aberrazione', 'Aberrazione cromatica', 0, 3, 0.01, 0.2);
num('post.bagliore', 'Bagliore (bloom)', 0, 1.5, 0.01, 0.2);

// ---------------------------------------------------------------- RENDER
sezione('render');
gruppo('Immagine');
scelta('render.formato', 'Formato', [
  ['1920x1080', 'Full HD 1920 × 1080'], ['2560x1440', 'QHD 2560 × 1440'], ['3840x2160', '4K UHD 3840 × 2160'],
  ['7680x4320', '8K 7680 × 4320'], ['2160x2160', 'Quadrato 2160 × 2160'], ['1080x1350', 'Verticale 1080 × 1350'],
  ['5400x3600', 'Stampa 18×12″ a 300 dpi'], ['vista', 'Come la finestra (×2)'],
], '3840x2160', R);
intero('render.campioni', 'Campioni per pixel', 1, 256, 32, { ...R, aiuto: 'Anti-aliasing e profondità di campo. 16–64 per un render pulito.' });
scelta('render.uscita', 'File', [['png', 'PNG (senza perdita)'], ['jpg', 'JPEG qualità 95']], 'png', R);
gruppo('Qualità');
intero('render.ombre', 'Passi delle ombre', 16, 256, 128, R);
intero('render.nuvole', 'Passi delle nuvole', 12, 160, 64, R);
intero('render.atmosfera', 'Passi dell\'atmosfera', 8, 48, 24, R);
scelta('render.mesh', 'Dettaglio della mesh', [['1', 'Pieno (1 vertice per punto)'], ['2', 'Metà']], '1', R);
intero('render.tassello', 'Tassello', 256, 2048, 1024, { ...R, passo: 256, aiuto: 'Abbassalo se il browser si blocca con risoluzioni alte.' });

export const PARAMETRI = P;
export const PER_ID = Object.fromEntries(P.map((p) => [p.id, p]));

export function valoriPredefiniti() {
  const v = {};
  for (const p of P) v[p.id] = p.def;
  return v;
}

/** Unisce valori salvati con i predefiniti, scartando chiavi sconosciute e limitando i numeri. */
export function normalizzaValori(origine) {
  const v = valoriPredefiniti();
  if (!origine || typeof origine !== 'object') return v;
  for (const p of P) {
    if (!(p.id in origine)) continue;
    const x = origine[p.id];
    if (p.tipo === 'num' && typeof x === 'number' && Number.isFinite(x)) v[p.id] = Math.min(p.max, Math.max(p.min, x));
    else if (p.tipo === 'bool' && typeof x === 'boolean') v[p.id] = x;
    else if (p.tipo === 'colore' && typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)) v[p.id] = x.toLowerCase();
    else if (p.tipo === 'scelta' && p.opzioni.some((o) => o[0] === x)) v[p.id] = x;
  }
  return v;
}

/** Sottoinsieme di valori che il worker deve conoscere (effetto gen). */
export function valoriGenerazione(v) {
  const o = {};
  for (const p of P) if (p.effetto === 'gen') o[p.id] = v[p.id];
  return o;
}
