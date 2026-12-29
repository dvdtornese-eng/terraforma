# Terraforma

Paesaggi 3D da modellare nel browser, con Three.js.

- `src/`, `index.html`: l'app
- `public/`: copertina e salvataggio dei progetti (PHP)

## Compilare e provare

```bash
npm ci
npm run dev            # sviluppo
npm run build          # compila in dist/
```

## Controlli e pubblicazione

Ogni push su `main` che tocca `src/`, `public/`, `index.html`, `vite.config.js` o i `package*.json` esegue i controlli (`.github/workflows/verifica.yml`) e poi pubblica su Aruba, nella cartella
`_privato/apps/terraforma/` del sito. Per pubblicare servono i Secrets `FTP_SERVER`, `FTP_USERNAME` e `FTP_PASSWORD`: finché mancano,
il flusso controlla soltanto. Dopo il caricamento il flusso rilegge dal server la versione pubblicata.

Se una pubblicazione va male: si legge il passo in errore in Actions, si corregge e si fa un nuovo push. Per tornare
indietro si annulla il commit con `git revert`.

## Licenza

Il codice proprio di questa app non ha ancora una licenza: si può leggere, ma tutti i diritti sono riservati. Three.js è MIT.
