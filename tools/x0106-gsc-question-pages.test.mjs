import test from 'node:test';
import assert from 'node:assert/strict';
import { extractQuestionQueries, buildManifest, classify, validatePage, renderDiscovery } from './x0106-gsc-question-pages.mjs';

const csv = `Top queries,Clicks,Impressions,CTR,Position\nHow to choose an exhibition booth,2,40,5%,8\nwhat is a trade show booth,1,20,5%,12\nbest exhibition booth company,3,80,3.75%,6\n展示会ブース 選び方,9,100,9%,3\nHow to plan an employee event,1,60,1.6%,9\nWhich exhibition booth alternative is reusable,0,15,0%,20\n`;

test('strict question regex and booth intent exclude Japanese and non-booth rows', () => {
  assert.deepEqual(extractQuestionQueries(csv).map(x => x.query), [
    'How to choose an exhibition booth', 'what is a trade show booth',
    'best exhibition booth company', 'Which exhibition booth alternative is reusable',
  ]);
});

test('manifest prioritizes impressions and classifies required page types', () => {
  const pages = buildManifest(extractQuestionQueries(csv));
  assert.equal(pages[0].query, 'best exhibition booth company');
  assert.equal(pages[0].type, 'best-list');
  assert.equal(classify('Which exhibition booth alternative is reusable'), 'alternative');
  assert.match(pages[0].url, /^https:\/\/www\.orgiast\.jp\/booth\/questions\//);
});

test('page contract requires direct answer, numeric price and CTA', () => {
  assert.deepEqual(validatePage({ query: 'How to choose an exhibition booth', type: 'guide', answer: '短い', price: '', cta: {} }), ['direct-answer','price','cta']);
  assert.deepEqual(validatePage({ query: 'How to choose an exhibition booth', type: 'guide', answer: 'Choose the booth after fixing the objective, exhibit size, visitor flow, reuse plan, and total budget.', price: '木工2×2mは1,100,000円から（税・条件別）', cta: { href: '/contactus/', label: '無料相談' } }), []);
});

test('discovery files include only generated URLs', () => {
  const pages = buildManifest(extractQuestionQueries(csv)); const d = renderDiscovery(pages);
  assert.equal(d.indexNow.urlList.length, 4); assert.match(d.sitemap, /<urlset/); assert.doesNotMatch(d.sitemap, /employee-event/);
});
