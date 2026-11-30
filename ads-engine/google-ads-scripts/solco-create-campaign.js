/**
 * Solco — crea la campagna di ricerca in un account cliente, dal manager.
 *
 * Crea in un'unica operazione atomica (tutto o niente):
 *   budget giornaliero → campagna Rete di ricerca (solo Google) → Italia + italiano
 *   → keyword escluse di campagna → gruppi di annunci → keyword → annunci RSA.
 *
 * SICUREZZA
 *   - START_ENABLED = false (predefinito): la campagna nasce IN PAUSA. La attivi tu
 *     in Google Ads dopo aver controllato fatturazione, annunci e sito.
 *   - Se esiste già una campagna con lo stesso nome lo script si ferma: lanciarlo
 *     due volte non crea doppioni.
 *   - Prima usa "Anteprima": Google Ads simula la creazione senza modificare nulla.
 *
 * Uso: Google Ads (manager) → Strumenti → Azioni collettive → Script → +,
 * incolla, Autorizza, Anteprima, poi Esegui. Non programmarlo.
 */

// --- Impostazioni ----------------------------------------------------------
var ACCOUNT_ID = 'INSERISCI_ID_ACCOUNT_CLIENTE';   // es. 123-456-7890
var CAMPAIGN_NAME = 'Solco – Search – IT';
var DAILY_BUDGET_EUR = 20;
var MAX_CPC_EUR = 0.60;          // tetto CPC per "Massimizza i clic"
var START_ENABLED = false;       // true = la campagna parte subito (spesa reale)
var GEO_TARGET = 'geoTargetConstants/2380';     // Italia
var LANGUAGE = 'languageConstants/1004';        // italiano

var CONFIG = {
  adGroups: [],   // [{ name, finalUrl, keywords: [{text, match}], headlines: [], descriptions: [] }]
  negatives: [],  // ['torrent', ...] — escluse a livello di campagna
};
// ---------------------------------------------------------------------------

var MICROS = 1000000;

/** Costruisce l'elenco di operazioni (logica pura, testabile senza Google Ads). */
function buildOperations(customerId, cfg, opts) {
  var cid = String(customerId).replace(/-/g, '');
  var base = 'customers/' + cid;
  var budget = base + '/campaignBudgets/-1';
  var campaign = base + '/campaigns/-2';
  var ops = [];

  ops.push({ campaignBudgetOperation: { create: {
    resourceName: budget,
    name: opts.campaignName + ' – budget',
    amountMicros: String(Math.round(opts.dailyBudgetEur * MICROS)),
    deliveryMethod: 'STANDARD',
    explicitlyShared: false,
  } } });

  ops.push({ campaignOperation: { create: {
    resourceName: campaign,
    name: opts.campaignName,
    status: opts.startEnabled ? 'ENABLED' : 'PAUSED',
    advertisingChannelType: 'SEARCH',
    campaignBudget: budget,
    targetSpend: { cpcBidCeilingMicros: String(Math.round(opts.maxCpcEur * MICROS)) },
    networkSettings: {
      targetGoogleSearch: true,
      targetSearchNetwork: false,
      targetContentNetwork: false,
      targetPartnerSearchNetwork: false,
    },
    geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE' },
    containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
  } } });

  ops.push({ campaignCriterionOperation: { create: {
    campaign: campaign, location: { geoTargetConstant: opts.geoTarget } } } });
  ops.push({ campaignCriterionOperation: { create: {
    campaign: campaign, language: { languageConstant: opts.language } } } });

  cfg.negatives.forEach(function (text) {
    ops.push({ campaignCriterionOperation: { create: {
      campaign: campaign, negative: true, keyword: { text: text, matchType: 'BROAD' } } } });
  });

  cfg.adGroups.forEach(function (g, i) {
    var adGroup = base + '/adGroups/-' + (10 + i);
    ops.push({ adGroupOperation: { create: {
      resourceName: adGroup, name: g.name, campaign: campaign,
      status: 'ENABLED', type: 'SEARCH_STANDARD',
    } } });
    g.keywords.forEach(function (k) {
      ops.push({ adGroupCriterionOperation: { create: {
        adGroup: adGroup, status: 'ENABLED',
        keyword: { text: k.text, matchType: String(k.match).toUpperCase() },
      } } });
    });
    ops.push({ adGroupAdOperation: { create: {
      adGroup: adGroup, status: 'ENABLED',
      ad: {
        finalUrls: [g.finalUrl],
        responsiveSearchAd: {
          headlines: g.headlines.map(function (t) { return { text: t }; }),
          descriptions: g.descriptions.map(function (t) { return { text: t }; }),
        },
      },
    } } });
  });
  return ops;
}

/** Controlli prima di creare: lunghezze RSA, URL, contenuti minimi. */
function validateConfig(cfg) {
  var errors = [];
  if (!cfg.adGroups.length) errors.push('nessun gruppo di annunci');
  cfg.adGroups.forEach(function (g) {
    if (!/^https:\/\//.test(g.finalUrl || '')) errors.push(g.name + ': URL finale non https');
    if (!g.keywords.length) errors.push(g.name + ': nessuna keyword');
    if (g.headlines.length < 3 || g.headlines.length > 15) errors.push(g.name + ': servono 3-15 titoli');
    if (g.descriptions.length < 2 || g.descriptions.length > 4) errors.push(g.name + ': servono 2-4 descrizioni');
    g.headlines.forEach(function (h) { if (h.length > 30) errors.push(g.name + ': titolo >30: ' + h); });
    g.descriptions.forEach(function (d) { if (d.length > 90) errors.push(g.name + ': descrizione >90: ' + d); });
  });
  return errors;
}

function main() {
  var problems = validateConfig(CONFIG);
  if (problems.length) throw new Error('Configurazione non valida: ' + problems.join(' | '));

  var it = AdsManagerApp.accounts().withIds([ACCOUNT_ID.replace(/-/g, '')]).get();
  if (!it.hasNext()) throw new Error('Account ' + ACCOUNT_ID + ' non trovato sotto questo manager.');
  AdsManagerApp.select(it.next());

  var existing = AdsApp.campaigns()
    .withCondition("campaign.name = '" + CAMPAIGN_NAME.replace(/'/g, "\\'") + "'").get();
  if (existing.hasNext()) {
    Logger.log('La campagna "' + CAMPAIGN_NAME + '" esiste già: nessuna modifica.');
    return;
  }

  var ops = buildOperations(ACCOUNT_ID, CONFIG, {
    campaignName: CAMPAIGN_NAME, dailyBudgetEur: DAILY_BUDGET_EUR, maxCpcEur: MAX_CPC_EUR,
    startEnabled: START_ENABLED, geoTarget: GEO_TARGET, language: LANGUAGE,
  });
  var results = AdsApp.mutateAll(ops, { partialFailure: false });
  var failed = results.filter(function (r) { return !r.isSuccessful(); });
  if (failed.length) {
    throw new Error('Creazione annullata: ' + failed.map(function (r) {
      return r.getErrorMessages().join('; ');
    }).join(' | '));
  }
  Logger.log((AdsApp.getExecutionInfo().isPreview() ? '[ANTEPRIMA] ' : '') +
    'Campagna "' + CAMPAIGN_NAME + '" ' + (START_ENABLED ? 'ATTIVA' : 'creata IN PAUSA') +
    ': ' + ops.length + ' operazioni, budget ' + DAILY_BUDGET_EUR + ' €/giorno.');
}

if (typeof module !== 'undefined') {
  module.exports = { buildOperations: buildOperations, validateConfig: validateConfig };
}
