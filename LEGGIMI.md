# Terraforma — generatore di paesaggi 3D

App del portale tornil.it (sezione "Le tue app"). Si apre solo dopo l'accesso, da `/apps/terraforma/`.
Tutto il calcolo avviene nel browser: il server serve solo i file e salva i progetti.

## Come è fatta

| File | Cosa fa |
|---|---|
| `src/parametri.js` | Schema di tutte le impostazioni (oltre 300): il pannello si costruisce da qui |
| `src/nucleoGenerazione.js`, `src/rumore.js` | Rilievo (8 tipi di rumore, 4 strati, forme, terrazze), erosione idraulica a gocce e termica, occlusione, orizzonte |
| `src/generatore.worker.js` | Esegue la generazione in un thread separato |
| `src/scena.js`, `src/shader.js`, `src/atmosfera.js` | Three.js: terreno con superfici a regole, ombre sul campo di altezze, cielo a dispersione Rayleigh/Mie, nuvole volumetriche, acqua, alberi instanziati, post-produzione |
| `src/renderFinale.js` | Render a tasselli con N campioni per pixel e profondità di campo |
| `src/esporta.js` | PNG 16 bit (codificato a mano), RAW float32, OBJ, GLB, mappe |
| `src/preset.js` | Preset (differenze rispetto ai predefiniti) |
| `public/progetti.php` | Progetti salvati nel portale (tabella `terraforma_progetti`, creata al primo uso) |

## Compilazione

`npm ci` e poi `npm run build`: l'app compilata è in `dist/`, che sul sito diventa `_privato/apps/terraforma/`.

## Note

- Serve WebGL 2 con `EXT_color_buffer_float` (tutti i browser desktop recenti).
- L'anteprima accumula fino a 24 fotogrammi quando la camera è ferma, poi smette di disegnare.
- I progetti si salvano anche in automatico nel browser (localStorage) e come file `.terraforma.json`.
- Font Archivo (licenza OFL) e Three.js (licenza MIT) sono inclusi nel build: nessuna risorsa esterna.
