<?php
/**
 * Progetti di Terraforma salvati nel portale, uno per riga, visibili solo a chi li ha creati.
 * Viene eseguito da gate.php solo dopo l'accesso (le funzioni del nucleo sono già caricate).
 *
 *   GET  progetti.php?azione=elenco          → { ok, io, progetti: [{ id, nome, anteprima, aggiornato }] }
 *   GET  progetti.php?azione=apri&id=N       → { ok, progetto: { id, nome, dati } }
 *   POST progetti.php  { azione: 'salva', id?, nome, dati, anteprima }   → { ok, id }
 *   POST progetti.php  { azione: 'elimina', id }                         → { ok }
 *   Le richieste POST richiedono l'intestazione X-CSRF-Token.
 *
 * I dati stanno nel database SQLite del portale (tabella terraforma_progetti, creata al primo uso),
 * quindi finiscono nei backup automatici e nel backup ZIP del gestionale.
 */
declare(strict_types=1);
require_once TORNIL_PRIVATO . '/db.php';

const TF_MAX_DATI = 3_500_000;     // un progetto con mappa importata pesa circa 700 kB
const TF_MAX_ANTEPRIMA = 400_000;
const TF_MAX_PROGETTI = 200;

$u = utente_corrente();
if ($u === null) rispondi_json(['ok' => false, 'errore' => 'Accesso richiesto.'], 401);
$uid = (int) $u['id'];

db()->exec(<<<'SQL'
    CREATE TABLE IF NOT EXISTS terraforma_progetti (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        utente_id  INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
        nome       TEXT    NOT NULL,
        dati       TEXT    NOT NULL,
        anteprima  TEXT    NOT NULL DEFAULT '',
        creato     TEXT    NOT NULL DEFAULT (datetime('now')),
        aggiornato TEXT    NOT NULL DEFAULT (datetime('now'))
    )
SQL);
db()->exec('CREATE INDEX IF NOT EXISTS terraforma_progetti_utente ON terraforma_progetti(utente_id, aggiornato)');

$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($metodo === 'GET') {
    $azione = (string) ($_GET['azione'] ?? 'elenco');
    if ($azione === 'apri') {
        $id = (int) ($_GET['id'] ?? 0);
        $r = db_uno('SELECT id, nome, dati FROM terraforma_progetti WHERE id = ? AND utente_id = ?', [$id, $uid]);
        if ($r === null) rispondi_json(['ok' => false, 'errore' => 'Progetto non trovato.'], 404);
        rispondi_json(['ok' => true, 'progetto' => ['id' => (int) $r['id'], 'nome' => (string) $r['nome'], 'dati' => (string) $r['dati']]]);
    }
    $righe = db_tutti('SELECT id, nome, anteprima, aggiornato FROM terraforma_progetti WHERE utente_id = ? ORDER BY aggiornato DESC LIMIT 200', [$uid]);
    rispondi_json([
        'ok' => true,
        'io' => ['id' => $uid, 'nome' => (string) $u['nome']],
        'progetti' => array_map(static fn(array $r): array => [
            'id' => (int) $r['id'], 'nome' => (string) $r['nome'], 'anteprima' => (string) $r['anteprima'], 'aggiornato' => (string) $r['aggiornato'],
        ], $righe),
    ]);
}

if ($metodo !== 'POST') rispondi_json(['ok' => false, 'errore' => 'Metodo non consentito.'], 405);
if (!origine_valida() || !csrf_valido($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) {
    rispondi_json(['ok' => false, 'errore' => 'Sessione scaduta: ricarica la pagina.'], 419);
}

// corpo JSON più grande del normale (leggi_json del nucleo si ferma a 16 kB)
$grezzo = file_get_contents('php://input', false, null, 0, TF_MAX_DATI + TF_MAX_ANTEPRIMA + 20_000);
$d = json_decode($grezzo ?: '', true);
if (!is_array($d)) rispondi_json(['ok' => false, 'errore' => 'Richiesta non valida o troppo grande.'], 400);
$azione = (string) ($d['azione'] ?? '');

if ($azione === 'elimina') {
    db_esegui('DELETE FROM terraforma_progetti WHERE id = ? AND utente_id = ?', [(int) ($d['id'] ?? 0), $uid]);
    rispondi_json(['ok' => true]);
}

if ($azione !== 'salva') rispondi_json(['ok' => false, 'errore' => 'Azione sconosciuta.'], 400);

$nome = trim(preg_replace('/[\x00-\x1F\x7F]/u', '', (string) ($d['nome'] ?? '')) ?? '');
$nome = mb_substr($nome !== '' ? $nome : 'Paesaggio', 0, 80);
$dati = (string) ($d['dati'] ?? '');
$anteprima = (string) ($d['anteprima'] ?? '');

if (strlen($dati) > TF_MAX_DATI) rispondi_json(['ok' => false, 'errore' => 'Il progetto è troppo grande per essere salvato.'], 413);
$progetto = json_decode($dati, true);
if (!is_array($progetto) || ($progetto['formato'] ?? '') !== 'terraforma') {
    rispondi_json(['ok' => false, 'errore' => 'Dati del progetto non validi.'], 400);
}
// l'anteprima viene mostrata in un <img>: solo JPEG in base64, niente altro
if ($anteprima !== '' && (strlen($anteprima) > TF_MAX_ANTEPRIMA || !preg_match('#^data:image/jpeg;base64,[A-Za-z0-9+/=]+$#', $anteprima))) {
    $anteprima = '';
}

$id = (int) ($d['id'] ?? 0);
if ($id > 0 && db_uno('SELECT 1 FROM terraforma_progetti WHERE id = ? AND utente_id = ?', [$id, $uid])) {
    db_esegui("UPDATE terraforma_progetti SET nome = ?, dati = ?, anteprima = ?, aggiornato = datetime('now') WHERE id = ? AND utente_id = ?",
        [$nome, $dati, $anteprima, $id, $uid]);
    rispondi_json(['ok' => true, 'id' => $id]);
}

$quanti = (int) (db_uno('SELECT COUNT(*) AS n FROM terraforma_progetti WHERE utente_id = ?', [$uid])['n'] ?? 0);
if ($quanti >= TF_MAX_PROGETTI) rispondi_json(['ok' => false, 'errore' => 'Hai raggiunto il limite di ' . TF_MAX_PROGETTI . ' progetti: eliminane qualcuno.'], 409);

db_esegui('INSERT INTO terraforma_progetti (utente_id, nome, dati, anteprima) VALUES (?, ?, ?, ?)', [$uid, $nome, $dati, $anteprima]);
rispondi_json(['ok' => true, 'id' => (int) db()->lastInsertId()]);
