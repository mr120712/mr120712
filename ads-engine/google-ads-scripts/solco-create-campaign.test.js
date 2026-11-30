// Esegui: node --test google-ads-scripts/solco-create-campaign.test.js
const test = require('node:test');
const assert = require('node:assert');
const s = require('./solco-create-campaign.js');

const cfg = {
  adGroups: [
    { name: 'Scoperta', finalUrl: 'https://www.solcomusic.online/',
      keywords: [{ text: 'musica indipendente italiana', match: 'phrase' }, { text: 'scoprire artisti emergenti', match: 'EXACT' }],
      headlines: ['Uno', 'Due', 'Tre'], descriptions: ['D1', 'D2'] },
    { name: 'Piani', finalUrl: 'https://www.solcomusic.online/piani',
      keywords: [{ text: 'abbonamento solco', match: 'EXACT' }],
      headlines: ['A', 'B', 'C'], descriptions: ['E1', 'E2'] },
  ],
  negatives: ['torrent', 'testi canzoni'],
};
const opts = { campaignName: 'Solco – Search – IT', dailyBudgetEur: 20, maxCpcEur: 0.6,
  startEnabled: false, geoTarget: 'geoTargetConstants/2380', language: 'languageConstants/1004' };

test('budget, campagna in pausa, solo Ricerca Google, Italia e italiano', () => {
  const ops = s.buildOperations('999-000-0001', cfg, opts);
  const budget = ops[0].campaignBudgetOperation.create;
  assert.strictEqual(budget.amountMicros, '20000000');
  const c = ops[1].campaignOperation.create;
  assert.strictEqual(c.status, 'PAUSED');
  assert.strictEqual(c.advertisingChannelType, 'SEARCH');
  assert.strictEqual(c.campaignBudget, budget.resourceName);
  assert.strictEqual(c.targetSpend.cpcBidCeilingMicros, '600000');
  assert.deepStrictEqual(c.networkSettings, { targetGoogleSearch: true, targetSearchNetwork: false,
    targetContentNetwork: false, targetPartnerSearchNetwork: false });
  assert.ok(c.resourceName.startsWith('customers/9990000001/'));
  const crit = ops.filter((o) => o.campaignCriterionOperation).map((o) => o.campaignCriterionOperation.create);
  assert.ok(crit.some((x) => x.location && x.location.geoTargetConstant === 'geoTargetConstants/2380'));
  assert.ok(crit.some((x) => x.language && x.language.languageConstant === 'languageConstants/1004'));
  assert.deepStrictEqual(crit.filter((x) => x.negative).map((x) => x.keyword.text), ['torrent', 'testi canzoni']);
});

test('gruppi, keyword e RSA collegati ai riferimenti giusti', () => {
  const ops = s.buildOperations('9990000001', cfg, { ...opts, startEnabled: true });
  assert.strictEqual(ops[1].campaignOperation.create.status, 'ENABLED');
  const groups = ops.filter((o) => o.adGroupOperation).map((o) => o.adGroupOperation.create);
  assert.deepStrictEqual(groups.map((g) => g.name), ['Scoperta', 'Piani']);
  assert.notStrictEqual(groups[0].resourceName, groups[1].resourceName);
  const kws = ops.filter((o) => o.adGroupCriterionOperation).map((o) => o.adGroupCriterionOperation.create);
  assert.strictEqual(kws.length, 3);
  assert.strictEqual(kws[0].adGroup, groups[0].resourceName);
  assert.strictEqual(kws[0].keyword.matchType, 'PHRASE');
  assert.strictEqual(kws[2].adGroup, groups[1].resourceName);
  const ads = ops.filter((o) => o.adGroupAdOperation).map((o) => o.adGroupAdOperation.create);
  assert.strictEqual(ads[1].ad.finalUrls[0], 'https://www.solcomusic.online/piani');
  assert.deepStrictEqual(ads[0].ad.responsiveSearchAd.headlines.map((h) => h.text), ['Uno', 'Due', 'Tre']);
  // Ogni risorsa temporanea viene creata prima di essere usata.
  const created = new Set();
  for (const o of ops) {
    const body = Object.values(o)[0].create;
    for (const ref of [body.campaign, body.adGroup, body.campaignBudget].filter(Boolean)) {
      assert.ok(created.has(ref), 'riferimento usato prima della creazione: ' + ref);
    }
    if (body.resourceName) created.add(body.resourceName);
  }
});

test('validateConfig blocca testi troppo lunghi e URL non https', () => {
  assert.deepStrictEqual(s.validateConfig(cfg), []);
  const bad = JSON.parse(JSON.stringify(cfg));
  bad.adGroups[0].headlines[0] = 'x'.repeat(31);
  bad.adGroups[1].finalUrl = 'http://solcomusic.online';
  const errs = s.validateConfig(bad);
  assert.ok(errs.some((e) => /titolo >30/.test(e)) && errs.some((e) => /https/.test(e)));
});
