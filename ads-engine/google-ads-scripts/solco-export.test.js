// Esegue solco-export.js per intero con Google Ads e Fogli simulati.
// Esegui: node --test google-ads-scripts/solco-export.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function fakeSheet() {
  const tabs = {};
  const sheet = (name) => ({
    clearContents() { tabs[name] = []; },
    getRange(r, c, nr, nc) {
      return { setValues(v) { const t = (tabs[name] = tabs[name] || []);
        v.forEach((row, i) => { t[r - 1 + i] = row.slice(0, nc); }); } };
    },
  });
  return {
    tabs,
    ss: { getSheetByName: (n) => (n in tabs ? sheet(n) : null),
          insertSheet: (n) => { tabs[n] = []; return sheet(n); } },
  };
}

function iter(items) { let i = 0; return { hasNext: () => i < items.length, next: () => items[i++] }; }

function run({ manager = true, accounts = [] } = {}) {
  const { tabs, ss } = fakeSheet();
  let current = { getCustomerId: () => '239-687-8300', getName: () => 'Manager', getCurrencyCode: () => 'EUR' };
  const rowsFor = (q) => {
    const a = current.data || {};
    if (q.includes('FROM customer ')) return a.customer || [];
    if (q.includes('FROM ad_group ')) return a.adGroups || [];
    if (q.includes('FROM keyword_view')) return a.keywords || [];
    if (q.includes('FROM search_term_view')) return a.terms || [];
    return [];
  };
  const ctx = {
    SpreadsheetApp: { openByUrl: () => ss, flush() {} },
    Logger: { log() {} },
    AdsApp: { currentAccount: () => current, search: (q) => iter(rowsFor(q)) },
  };
  if (manager) {
    ctx.AdsManagerApp = {
      accounts: () => ({ get: () => iter(accounts) }),
      select: (a) => { current = a; },
    };
  }
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/solco-export.js', 'utf8'), ctx);
  let error = null;
  try { ctx.main(); } catch (e) { error = e; }
  return { tabs, error };
}

const solco = {
  getCustomerId: () => '876-906-2201', getName: () => 'Solco', getCurrencyCode: () => 'EUR',
  data: {
    customer: [{ metrics: { impressions: '100', clicks: '7', conversions: 1, costMicros: '3500000' } }],
    adGroups: [{ campaign: { name: 'Solco – Search – IT', status: 'ENABLED' }, adGroup: { name: 'Brand', status: 'ENABLED' } }],
    keywords: [{ campaign: { name: 'Solco – Search – IT' }, adGroup: { name: 'Brand' },
      adGroupCriterion: { keyword: { text: 'solco music', matchType: 'EXACT' }, status: 'ENABLED' },
      metrics: { impressions: '50', clicks: '5', conversions: 1, costMicros: '2000000' } }],
    terms: [{ campaign: { name: 'Solco – Search – IT' }, adGroup: { name: 'Brand' },
      searchTermView: { searchTerm: 'solco musica app' },
      metrics: { impressions: '20', clicks: '2', conversions: 0, costMicros: '800000' } }],
  },
};

const meta = (tabs) => Object.fromEntries(tabs.meta.slice(1).map((r) => [r[0], r[1]]));

test('manager con un account: scrive tutte le schede e lo stato "completato"', () => {
  const { tabs, error } = run({ accounts: [solco] });
  assert.strictEqual(error, null);
  const m = meta(tabs);
  assert.strictEqual(m.stato, 'completato');
  assert.strictEqual(m.manager_id, '239-687-8300');
  assert.strictEqual(String(m.account_letti), '1');
  assert.strictEqual(m.account_trovati, '876-906-2201');
  assert.deepStrictEqual(Array.from(tabs.accounts[1]), ['8769062201', 'Solco', 'EUR', 100, 7, 1, 3.5]);
  assert.deepStrictEqual(Array.from(tabs.ad_groups[1]), ['8769062201', 'Solco – Search – IT', 'ENABLED', 'Brand', 'ENABLED']);
  assert.strictEqual(tabs.keywords[1][3], 'solco music');
  assert.strictEqual(tabs.search_terms[1][3], 'solco musica app');
  assert.ok(tabs.approvate && tabs.approvate[0][0] === 'proposal_id');
});

test('lanciato da un account cliente: errore chiaro scritto nel Foglio', () => {
  const { tabs, error } = run({ manager: false });
  assert.ok(error);
  assert.match(meta(tabs).stato, /ERRORE: .*MANAGER/);
});

test('un account che fallisce non blocca gli altri', () => {
  const broken = { getCustomerId: () => '111-111-1111', getName: () => 'Rotto', getCurrencyCode: () => 'EUR',
    data: { get customer() { throw new Error('boom'); } } };
  const { tabs, error } = run({ accounts: [broken, solco] });
  assert.strictEqual(error, null);
  const m = meta(tabs);
  assert.strictEqual(m.stato, 'completato');
  assert.strictEqual(String(m.account_letti), '1');
  assert.match(m.errori, /111-111-1111: Error: boom/);
});
