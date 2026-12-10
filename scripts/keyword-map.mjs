// Demand engine: maps every Search Console query to the ONE page that should win it, weights it by how likely it is
// to become a free estimate, and ranks pages by estimate opportunity. Also shows demand outside Greer per city.
// Inputs: data/search-console.json (daily), data/keywords.json (weekly volume), data/services.json, data/cities.json.
// Output: data/keyword-map.json and a short summary on stdout.
// Usage: node scripts/keyword-map.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, site, cities, services } from './lib.mjs';

const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const kw = read('keywords.json');
const sc = read('search-console.json');
const core = new Set(site.coreCities || []);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
const ctr = (p) => (p <= 1 ? 0.28 : p <= 2 ? 0.15 : p <= 3 ? 0.1 : p <= 5 ? 0.06 : p <= 10 ? 0.025 : p <= 20 ? 0.008 : 0.001);

// Services Perfect Services does NOT offer: impressions here are noise, never a target.
const NOT_OFFERED = /carpet|upholster|grease trap|drain|septic|pressure wash|power wash|mold|dryer vent|air duct|hardwood floor|tile (&|and)? ?grout|grout clean|steam clean|patio|window wash|gutter|chimney|leather|dehumidif|painters?\b|painting|sell your house|estate clean ?out|clean ?out|junk|storefront|restroom|bathroom stall/;
// Intent weight = how likely a click becomes an estimate request.
const INTENT = [
  ['informational', 0.15, /\b(how|what|why|when|checklist|tips?|guide|vs|versus|phases?|rule|prepare|should i|diy|is it)\b/],
  ['price', 0.6, /\b(cost|price|prices|pricing|rates?|cheap|affordable|how much)\b/],
  ['navigational', 0.3, /\bperfect\b/],
  ['transactional', 1, /./],
];
// Service detection: first match wins (more specific first).
const SVC = [
  ['commercial-office-cleaning', /office|commercial|business|janitorial|small business|retail/],
  ['post-construction-cleaning', /construction|renovation|remodel|builders?|construction dust/],
  ['move-in-move-out-cleaning', /move ?(in|out)|moving|end of lease|make ready|turnover clean(ing)? (for )?rental|pre.?listing|post.?sale|open house/],
  ['airbnb-vacation-rental-cleaning', /airbnb|vrbo|vacation rental|short term rental|str\b|turnover/],
  ['apartment-condo-cleaning', /apartment|apt\b|condo|townhome/],
  ['deep-cleaning', /deep/],
  ['one-time-cleaning', /one time|single|occasional|party/],
  ['eco-friendly-green-cleaning', /eco|green|non toxic|natural|pet safe/],
  ['brazilian-house-cleaning', /brazil/],
  ['house-cleaning', /house|home|maid|housekeep|residential|cleaners?|cleaning (service|company|lady|team)|cleaning services|recurring|weekly|biweekly|monthly|cleaning$/],
];
const cityRe = cities.map((c) => [c, new RegExp(`\\b${c.name.toLowerCase().replace(/[^a-z ]/g, '')}\\b`)]);

function classify(q) {
  const n = norm(q);
  if (NOT_OFFERED.test(n)) return { n, offered: false };
  const [intent, weight] = INTENT.find(([, , re]) => re.test(n));
  const svc = (SVC.find(([, re]) => re.test(n)) || [null])[0];
  const city = (cityRe.find(([, re]) => re.test(n)) || [null])[0];
  const nearMe = /near me|nearby|near\b/.test(n);
  return { n, offered: true, intent, weight, svc, city, nearMe };
}

// The ONE page that should own a query (keyword map rule: one primary keyword per URL, never two pages per query).
function owner({ svc, city, intent }) {
  if (intent === 'informational') return '/blog';
  const s = svc || 'house-cleaning';
  if (city && core.has(city.slug)) return `/areas/${city.slug}/${s}/`;
  if (city) return `/areas/${city.slug}/`; // non-core city: the city page, never a new city x service page
  if (s === 'house-cleaning') return '/'; // generic + "near me" house cleaning: the home page
  return `/services/${s}/`;
}

const rows = [];
const outside = {};
const noise = [];
for (const [q, clicks, impressions, position] of sc.queries) {
  const k = classify(q);
  if (!k.offered) { noise.push({ query: q, impressions, position }); continue; }
  const page = owner(k);
  const gain = impressions * k.weight * Math.max(0, ctr(3) - ctr(position));
  rows.push({ query: q, clicks, impressions, position, intent: k.intent, service: k.svc, city: k.city?.slug || null, nearMe: k.nearMe, page, estimateScore: +gain.toFixed(2) });
  if (k.city && k.city.slug !== 'greer-sc') {
    const o = (outside[k.city.slug] ||= { city: k.city.full, core: core.has(k.city.slug), monthlyVolume: (kw.cityVolume || {})[k.city.slug] || 0, impressions: 0, queries: 0, bestPosition: 100 });
    o.impressions += impressions; o.queries += 1; o.bestPosition = Math.min(o.bestPosition, position);
  }
}

const pages = {};
for (const r of rows) {
  const p = (pages[r.page] ||= { page: r.page, primary: null, queries: [], impressions: 0, estimateScore: 0, weightedPos: 0 });
  p.queries.push(r.query); p.impressions += r.impressions; p.estimateScore += r.estimateScore; p.weightedPos += r.position * r.impressions;
  // primary keyword = the transactional query with the most monthly volume (Google Ads data), else the most impressions
  const vol = (kw.googleAdsVolumeSC || {})[r.query] || 0;
  const cur = p.primary;
  if (r.intent === 'transactional' && (!cur || vol > cur.volume || (vol === cur.volume && r.impressions > cur.impressions))) p.primary = { query: r.query, volume: vol, impressions: r.impressions, position: r.position };
}
const pageRows = Object.values(pages).map((p) => ({ ...p, estimateScore: +p.estimateScore.toFixed(2), avgPosition: +(p.weightedPos / p.impressions).toFixed(1), queries: p.queries.slice(0, 12), weightedPos: undefined }))
  .sort((a, b) => b.estimateScore - a.estimateScore);

// "almost page 1": transactional queries in positions 8-20 with real impressions
const almost = rows.filter((r) => r.intent !== 'informational' && r.position >= 8 && r.position <= 20 && r.impressions >= 15).sort((a, b) => b.estimateScore - a.estimateScore);
const noiseImpr = noise.reduce((s, r) => s + r.impressions, 0);
const totalImpr = sc.queries.reduce((s, r) => s + r[2], 0);

const out = {
  date: sc.date,
  method: 'Each query -> one owner page (core city x service, non-core city page, service hub, home for generic house cleaning and near me, blog for informational). estimateScore = impressions x intent weight x (CTR at #3 - CTR now). Services we do not offer are noise.',
  topPages: pageRows.slice(0, 12),
  almostPage1: almost.slice(0, 15),
  demandOutsideGreer: Object.values(outside).sort((a, b) => b.monthlyVolume - a.monthlyVolume || b.impressions - a.impressions),
  noise: { share: `${Math.round((100 * noiseImpr) / Math.max(1, totalImpr))}% of listed impressions`, top: noise.sort((a, b) => b.impressions - a.impressions).slice(0, 8) },
};
fs.writeFileSync(path.join(ROOT, 'data', 'keyword-map.json'), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify({
  date: out.date,
  topPages: out.topPages.slice(0, 6).map((p) => `${p.page} | primary: ${p.primary?.query ?? '-'} | ${p.impressions} impr | pos ${p.avgPosition} | score ${p.estimateScore}`),
  almostPage1: out.almostPage1.slice(0, 8).map((r) => `${r.query} (${r.impressions} impr, pos ${r.position}) -> ${r.page}`),
  demandOutsideGreer: out.demandOutsideGreer.slice(0, 8).map((c) => `${c.city}${c.core ? '' : ' (not core)'}: ${c.monthlyVolume}/mo, ${c.impressions} impr, best ${c.bestPosition}`),
  noise: out.noise.share,
}, null, 2));
