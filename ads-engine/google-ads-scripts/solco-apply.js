/**
 * Solco — applica le modifiche APPROVATE nell'ads-engine.
 *
 * Legge la scheda "approvate" del Foglio (scritta dall'ads-engine dopo la tua
 * approvazione) e, per ogni riga con stato DA_APPLICARE, aggiunge:
 *   - keyword       → nel gruppo di annunci indicato
 *   - negativa      → keyword esclusa a livello di campagna
 *   - annuncio      → annuncio adattabile della rete di ricerca (RSA) nel gruppo
 *
 * NON tocca mai budget, offerte, stati di campagne o annunci esistenti.
 *
 * Uso sicuro:
 *   1. "Anteprima": Google Ads mostra cosa cambierebbe SENZA modificare nulla;
 *      nel Foglio la colonna "esito" riporta "ANTEPRIMA: …" e lo stato resta
 *      DA_APPLICARE.
 *   2. "Esegui": applica davvero; lo stato diventa APPLICATA (o ERRORE con il motivo).
 * Non programmarlo: lancialo a mano dopo aver controllato l'anteprima.
 */

var SHEET_URL = 'INCOLLA_QUI_URL_DEL_FOGLIO';
var APPROVED_TAB = 'approvate';

var PENDING = 'DA_APPLICARE';
var DONE = 'APPLICATA';
var FAILED = 'ERRORE';

// --- logica pura (testabile senza Google Ads) ------------------------------

/** "exact" → [testo], "phrase" → "testo", "broad" → testo */
function formatKeyword(text, matchType) {
  var t = String(text || '').trim().replace(/[\[\]"]/g, '');
  var m = String(matchType || 'phrase').toLowerCase();
  if (m === 'exact') return '[' + t + ']';
  if (m === 'phrase') return '"' + t + '"';
  return t;
}

/** Righe del foglio → oggetti indicizzati per intestazione, con il numero di riga. */
function rowsToObjects(values) {
  if (!values || values.length < 2) return [];
  var header = values[0].map(function (h) { return String(h).trim(); });
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var obj = { _row: i + 1 };
    for (var j = 0; j < header.length; j++) obj[header[j]] = values[i][j];
    out.push(obj);
  }
  return out;
}

/** Controlla una riga prima di toccare l'account. Restituisce un errore o null. */
function validateRow(r) {
  var tipo = String(r.tipo || '');
  if (!r.account_id) return 'manca account_id';
  if (!r.campagna) return 'manca campagna';
  if (tipo === 'keyword' || tipo === 'annuncio') {
    if (!r.gruppo) return 'manca gruppo';
  }
  if (tipo === 'keyword' || tipo === 'negativa') {
    if (!String(r.testo || '').trim()) return 'manca testo';
    return null;
  }
  if (tipo === 'annuncio') {
    var h = splitList(r.titoli), d = splitList(r.descrizioni);
    if (h.length < 3) return 'servono almeno 3 titoli';
    if (d.length < 2) return 'servono almeno 2 descrizioni';
    for (var i = 0; i < h.length; i++) if (h[i].length > 30) return 'titolo oltre 30 caratteri: ' + h[i];
    for (var k = 0; k < d.length; k++) if (d[k].length > 90) return 'descrizione oltre 90 caratteri: ' + d[k];
    if (!/^https:\/\//.test(String(r.url || ''))) return 'URL finale mancante o non https';
    return null;
  }
  return 'tipo sconosciuto: ' + tipo;
}

/** Titoli/descrizioni sono salvati nel Foglio separati da " | ". */
function splitList(v) {
  return String(v || '').split('|').map(function (s) { return s.trim(); })
    .filter(function (s) { return s.length > 0; });
}

/** Raggruppa le righe da applicare per account (una selezione per account). */
function pendingByAccount(rows) {
  var groups = {};
  rows.forEach(function (r) {
    if (String(r.stato) !== PENDING) return;
    var id = String(r.account_id || '').replace(/-/g, '');
    (groups[id] = groups[id] || []).push(r);
  });
  return groups;
}

// --- Google Ads ------------------------------------------------------------

function quote(s) { return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }

function findCampaign(name) {
  var it = AdsApp.campaigns().withCondition('campaign.name = ' + quote(name)).get();
  return it.hasNext() ? it.next() : null;
}

function findAdGroup(campaignName, adGroupName) {
  var it = AdsApp.adGroups()
    .withCondition('campaign.name = ' + quote(campaignName))
    .withCondition('ad_group.name = ' + quote(adGroupName)).get();
  return it.hasNext() ? it.next() : null;
}

/** Applica una riga nell'account già selezionato. Restituisce la descrizione. */
function applyRow(r, preview) {
  var tipo = String(r.tipo);
  if (tipo === 'negativa') {
    var campaign = findCampaign(r.campagna);
    if (!campaign) throw new Error('campagna non trovata: ' + r.campagna);
    var neg = formatKeyword(r.testo, r.corrispondenza);
    if (!preview) campaign.createNegativeKeyword(neg);
    return 'esclusa ' + neg + ' su "' + r.campagna + '"';
  }
  var adGroup = findAdGroup(r.campagna, r.gruppo);
  if (!adGroup) throw new Error('gruppo non trovato: ' + r.campagna + ' / ' + r.gruppo);
  if (tipo === 'keyword') {
    var kw = formatKeyword(r.testo, r.corrispondenza);
    if (!preview) {
      var op = adGroup.newKeywordBuilder().withText(kw).build();
      if (!op.isSuccessful()) throw new Error(op.getErrors().join('; '));
    }
    return 'keyword ' + kw + ' in "' + r.gruppo + '"';
  }
  // annuncio RSA
  var headlines = splitList(r.titoli).map(function (t) { return { text: t }; });
  var descriptions = splitList(r.descrizioni).map(function (t) { return { text: t }; });
  if (!preview) {
    var adOp = adGroup.newAd().responsiveSearchAdBuilder()
      .withHeadlines(headlines).withDescriptions(descriptions).withFinalUrl(String(r.url)).build();
    if (!adOp.isSuccessful()) throw new Error(adOp.getErrors().join('; '));
  }
  return 'annuncio RSA (' + headlines.length + ' titoli) in "' + r.gruppo + '"';
}

function main() {
  var preview = AdsApp.getExecutionInfo().isPreview();
  var sheet = SpreadsheetApp.openByUrl(SHEET_URL).getSheetByName(APPROVED_TAB);
  if (!sheet) { Logger.log('Scheda "' + APPROVED_TAB + '" assente: niente da applicare.'); return; }

  var values = sheet.getDataRange().getValues();
  var header = values[0].map(function (h) { return String(h).trim(); });
  var col = function (name) { return header.indexOf(name) + 1; };
  var rows = rowsToObjects(values);
  var groups = pendingByAccount(rows);
  var now = new Date().toISOString();
  var count = 0;

  function mark(r, stato, esito) {
    if (stato) sheet.getRange(r._row, col('stato')).setValue(stato);
    sheet.getRange(r._row, col('esito')).setValue(esito);
    sheet.getRange(r._row, col('aggiornato')).setValue(now);
  }

  for (var accountId in groups) {
    var it = AdsManagerApp.accounts().withIds([accountId]).get();
    if (!it.hasNext()) {
      groups[accountId].forEach(function (r) { mark(r, FAILED, 'account non gestito dal manager: ' + accountId); });
      continue;
    }
    AdsManagerApp.select(it.next());
    groups[accountId].forEach(function (r) {
      var problem = validateRow(r);
      if (problem) { mark(r, FAILED, problem); return; }
      try {
        var what = applyRow(r, preview);
        if (preview) mark(r, null, 'ANTEPRIMA: verrebbe aggiunta ' + what);
        else mark(r, DONE, 'aggiunta ' + what);
        count++;
      } catch (e) {
        mark(r, preview ? null : FAILED, (preview ? 'ANTEPRIMA: ' : '') + String(e.message || e));
      }
    });
  }
  Logger.log((preview ? '[ANTEPRIMA] ' : '') + 'Righe elaborate: ' + count);
}

// Solo per i test in Node; in Google Ads `module` non esiste.
if (typeof module !== 'undefined') {
  module.exports = { formatKeyword: formatKeyword, rowsToObjects: rowsToObjects,
    validateRow: validateRow, splitList: splitList, pendingByAccount: pendingByAccount,
    applyRow: applyRow };
}
