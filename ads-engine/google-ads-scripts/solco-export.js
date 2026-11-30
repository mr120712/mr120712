/**
 * Solco — esportazione dati Google Ads verso un Foglio Google.
 *
 * Script per ACCOUNT MANAGER (MCC): legge tutti gli account cliente collegati e
 * scrive nel Foglio le metriche degli ultimi 7 giorni, la struttura
 * (campagne / gruppi di annunci), le keyword e i termini di ricerca.
 * L'ads-engine legge questo Foglio al posto dell'API Google Ads.
 *
 * SOLA LETTURA: questo script non modifica nulla nell'account.
 *
 * Installazione: Google Ads (manager) → Strumenti → Azioni collettive → Script → +
 * Incolla il file, imposta SHEET_URL, autorizza, poi programma "Ogni giorno".
 */

// URL del Foglio Google (lo stesso indicato all'ads-engine in GOOGLE_ADS_SHEET_ID).
var SHEET_URL = 'INCOLLA_QUI_URL_DEL_FOGLIO';
var PERIOD = 'LAST_7_DAYS';
var MAX_SEARCH_TERMS = 500; // per account

var TABS = {
  meta: ['chiave', 'valore'],
  accounts: ['account_id', 'nome', 'valuta', 'impressioni', 'clic', 'conversioni', 'costo'],
  ad_groups: ['account_id', 'campagna', 'stato_campagna', 'gruppo', 'stato_gruppo'],
  keywords: ['account_id', 'campagna', 'gruppo', 'keyword', 'corrispondenza', 'stato',
             'impressioni', 'clic', 'conversioni', 'costo'],
  search_terms: ['account_id', 'campagna', 'gruppo', 'termine', 'impressioni', 'clic',
                 'conversioni', 'costo'],
};

// Scheda letta dallo script di applicazione: qui la si crea solo se manca.
var APPROVED_TAB = 'approvate';
var APPROVED_HEADER = ['proposal_id', 'tipo', 'account_id', 'campagna', 'gruppo', 'testo',
  'corrispondenza', 'titoli', 'descrizioni', 'url', 'stato', 'esito', 'aggiornato'];

function main() {
  var ss = SpreadsheetApp.openByUrl(SHEET_URL);
  // Diagnostica nel Foglio: si vede subito se lo script è partito e dove si ferma,
  // senza dover copiare il log di Google Ads.
  progress(ss, 'in esecuzione: avvio');
  try {
    run(ss);
  } catch (e) {
    progress(ss, 'ERRORE: ' + e + (e && e.stack ? ' | ' + e.stack : ''));
    throw e;
  }
}

function run(ss) {
  var out = { accounts: [], ad_groups: [], keywords: [], search_terms: [] };
  var errors = [];
  // Da leggere PRIMA del ciclo: dopo select() l'account corrente è un cliente.
  var managerId = AdsApp.currentAccount().getCustomerId();
  if (typeof AdsManagerApp === 'undefined') {
    throw new Error('Questo script va eseguito dall\'account MANAGER, non da un account cliente.');
  }

  var ids = [];
  var it = AdsManagerApp.accounts().get();
  while (it.hasNext()) {
    var account = it.next();
    ids.push(account.getCustomerId());
    progress(ss, 'in esecuzione: leggo ' + account.getCustomerId());
    try {
      AdsManagerApp.select(account);
      collectAccount(out);
    } catch (e) {
      errors.push(account.getCustomerId() + ': ' + e);
    }
  }

  for (var name in out) writeTab(ss, name, TABS[name], out[name]);
  writeTab(ss, 'meta', TABS.meta, [
    ['aggiornato', new Date().toISOString()],
    ['periodo', PERIOD],
    ['manager_id', managerId],
    ['account_letti', out.accounts.length],
    ['account_trovati', ids.join(', ')],
    ['errori', errors.join(' | ')],
    ['stato', 'completato'],
  ]);
  ensureApprovedTab(ss);
  Logger.log('Account esportati: ' + out.accounts.length + (errors.length ? ' — errori: ' + errors.join(' | ') : ''));
}

function collectAccount(out) {
  var acc = AdsApp.currentAccount();
  var id = acc.getCustomerId().replace(/-/g, '');

  var totals = { impressions: 0, clicks: 0, conversions: 0, cost: 0 };
  eachRow('SELECT metrics.impressions, metrics.clicks, metrics.conversions, metrics.cost_micros ' +
          'FROM customer WHERE segments.date DURING ' + PERIOD, function (r) {
    var m = metricsOf(r);
    totals.impressions += m[0]; totals.clicks += m[1]; totals.conversions += m[2]; totals.cost += m[3];
  });
  out.accounts.push([id, acc.getName(), acc.getCurrencyCode(), totals.impressions, totals.clicks,
                     round2(totals.conversions), round2(totals.cost)]);

  eachRow("SELECT campaign.name, campaign.status, ad_group.name, ad_group.status FROM ad_group " +
          "WHERE campaign.status != 'REMOVED' AND ad_group.status != 'REMOVED'", function (r) {
    out.ad_groups.push([id, r.campaign.name, r.campaign.status, r.adGroup.name, r.adGroup.status]);
  });

  eachRow('SELECT campaign.name, ad_group.name, ad_group_criterion.keyword.text, ' +
          'ad_group_criterion.keyword.match_type, ad_group_criterion.status, ' +
          'metrics.impressions, metrics.clicks, metrics.conversions, metrics.cost_micros ' +
          'FROM keyword_view WHERE segments.date DURING ' + PERIOD, function (r) {
    var m = metricsOf(r);
    var k = r.adGroupCriterion;
    out.keywords.push([id, r.campaign.name, r.adGroup.name, k.keyword.text, k.keyword.matchType,
                       k.status, m[0], m[1], round2(m[2]), round2(m[3])]);
  });

  eachRow('SELECT campaign.name, ad_group.name, search_term_view.search_term, ' +
          'metrics.impressions, metrics.clicks, metrics.conversions, metrics.cost_micros ' +
          'FROM search_term_view WHERE segments.date DURING ' + PERIOD +
          ' ORDER BY metrics.impressions DESC LIMIT ' + MAX_SEARCH_TERMS, function (r) {
    var m = metricsOf(r);
    out.search_terms.push([id, r.campaign.name, r.adGroup.name, r.searchTermView.searchTerm,
                           m[0], m[1], round2(m[2]), round2(m[3])]);
  });
}

/** Scrive lo stato in meta!A1:B2 senza toccare il resto (sovrascritto a fine esecuzione). */
function progress(ss, text) {
  var sheet = ss.getSheetByName('meta') || ss.insertSheet('meta');
  sheet.getRange(1, 1, 2, 2).setValues([['chiave', 'valore'], ['stato', text + ' (' + new Date().toISOString() + ')']]);
  SpreadsheetApp.flush();
}

function eachRow(query, fn) {
  var rows = AdsApp.search(query);
  while (rows.hasNext()) fn(rows.next());
}

function metricsOf(r) {
  var m = r.metrics || {};
  return [Number(m.impressions || 0), Number(m.clicks || 0), Number(m.conversions || 0),
          Number(m.costMicros || 0) / 1e6];
}

function round2(x) { return Math.round(x * 100) / 100; }

function writeTab(ss, name, header, rows) {
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  sheet.clearContents();
  var values = [header].concat(rows);
  sheet.getRange(1, 1, values.length, header.length).setValues(values);
}

function ensureApprovedTab(ss) {
  if (ss.getSheetByName(APPROVED_TAB)) return;
  var sheet = ss.insertSheet(APPROVED_TAB);
  sheet.getRange(1, 1, 1, APPROVED_HEADER.length).setValues([APPROVED_HEADER]);
}
