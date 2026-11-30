// Test dello script di applicazione con un finto AdsApp.
// Esegui: node --test google-ads-scripts/solco-apply.test.js
const test = require('node:test');
const assert = require('node:assert');
const s = require('./solco-apply.js');

test('formatKeyword: corrispondenze e ripulitura', () => {
  assert.strictEqual(s.formatKeyword('solco music', 'exact'), '[solco music]');
  assert.strictEqual(s.formatKeyword('streaming legale', 'PHRASE'), '"streaming legale"');
  assert.strictEqual(s.formatKeyword('musica', 'broad'), 'musica');
  assert.strictEqual(s.formatKeyword('"già citata"', 'exact'), '[già citata]');
});

const header = ['proposal_id', 'tipo', 'account_id', 'campagna', 'gruppo', 'testo',
  'corrispondenza', 'titoli', 'descrizioni', 'url', 'stato', 'esito', 'aggiornato'];
const row = (o) => header.map((h) => (o[h] === undefined ? '' : o[h]));

test('pendingByAccount: solo DA_APPLICARE, raggruppate per account', () => {
  const rows = s.rowsToObjects([header,
    row({ tipo: 'keyword', account_id: '111-222-3333', stato: 'DA_APPLICARE' }),
    row({ tipo: 'keyword', account_id: '1112223333', stato: 'APPLICATA' }),
    row({ tipo: 'negativa', account_id: '444', stato: 'DA_APPLICARE' })]);
  const g = s.pendingByAccount(rows);
  assert.deepStrictEqual(Object.keys(g).sort(), ['1112223333', '444']);
  assert.strictEqual(g['1112223333'].length, 1);
  assert.strictEqual(g['1112223333'][0]._row, 2);
});

test('validateRow: controlli prima di toccare l account', () => {
  const ok = { tipo: 'annuncio', account_id: '1', campagna: 'C', gruppo: 'G',
    titoli: 'Uno | Due | Tre', descrizioni: 'Desc uno | Desc due', url: 'https://www.solcomusic.online/' };
  assert.strictEqual(s.validateRow(ok), null);
  assert.match(s.validateRow({ ...ok, titoli: 'x'.repeat(31) + ' | a | b' }), /oltre 30/);
  assert.match(s.validateRow({ ...ok, url: 'http://x' }), /https/);
  assert.match(s.validateRow({ tipo: 'keyword', account_id: '1', campagna: 'C', testo: 'x' }), /manca gruppo/);
  assert.strictEqual(s.validateRow({ tipo: 'negativa', account_id: '1', campagna: 'C', testo: 'torrent' }), null);
  assert.match(s.validateRow({ tipo: 'budget', account_id: '1', campagna: 'C' }), /sconosciuto/);
});

function fakeAds(calls) {
  const iter = (items) => { let i = 0; return { hasNext: () => i < items.length, next: () => items[i++] }; };
  const ok = { isSuccessful: () => true, getErrors: () => [] };
  const adGroup = {
    newKeywordBuilder: () => ({ withText(t) { this.t = t; return this; }, build() { calls.push(['keyword', this.t]); return ok; } }),
    newAd: () => ({ responsiveSearchAdBuilder: () => ({
      withHeadlines(h) { this.h = h; return this; }, withDescriptions(d) { this.d = d; return this; },
      withFinalUrl(u) { this.u = u; return this; },
      build() { calls.push(['rsa', this.h.length, this.d.length, this.u]); return ok; } }) }),
  };
  const campaign = { createNegativeKeyword: (k) => calls.push(['negativa', k]) };
  const selector = (found) => {
    const sel = { conds: [], withCondition(c) { sel.conds.push(c); return sel; },
      get: () => iter(found(sel.conds) ? [found(sel.conds)] : []) };
    return sel;
  };
  global.AdsApp = {
    campaigns: () => selector((c) => (c[0] === "campaign.name = 'Solco – Search – IT'" ? campaign : null)),
    adGroups: () => selector((c) => (c[1] === "ad_group.name = 'Brand'" ? adGroup : null)),
  };
}

test('applyRow: anteprima non chiama nulla, esecuzione sì', () => {
  const calls = [];
  fakeAds(calls);
  const kw = { tipo: 'keyword', campagna: 'Solco – Search – IT', gruppo: 'Brand', testo: 'solco music', corrispondenza: 'exact' };
  assert.match(s.applyRow(kw, true), /\[solco music\]/);
  assert.deepStrictEqual(calls, []);
  s.applyRow(kw, false);
  s.applyRow({ tipo: 'negativa', campagna: 'Solco – Search – IT', testo: 'torrent', corrispondenza: 'broad' }, false);
  s.applyRow({ tipo: 'annuncio', campagna: 'Solco – Search – IT', gruppo: 'Brand', titoli: 'A | B | C',
    descrizioni: 'D1 | D2', url: 'https://www.solcomusic.online/' }, false);
  assert.deepStrictEqual(calls, [['keyword', '[solco music]'], ['negativa', 'torrent'],
    ['rsa', 3, 2, 'https://www.solcomusic.online/']]);
});

test('applyRow: gruppo o campagna inesistenti → errore, nessuna modifica', () => {
  const calls = [];
  fakeAds(calls);
  assert.throws(() => s.applyRow({ tipo: 'keyword', campagna: 'Solco – Search – IT', gruppo: 'Nessuno', testo: 'x' }, false), /gruppo non trovato/);
  assert.throws(() => s.applyRow({ tipo: 'negativa', campagna: 'Altra', testo: 'x' }, false), /campagna non trovata/);
  assert.deepStrictEqual(calls, []);
});
