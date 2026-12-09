// Daily demand check: which searches have the most volume, where we rank, and what to work on first.
// Inputs: data/keywords.json (monthly volume from Google Ads data, refreshed weekly) and
//         data/search-console.json (last 28 days from Search Console, refreshed daily by the SEO routine).
// Usage: node scripts/keyword-priorities.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, site, cities } from './lib.mjs';

const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const kw = read('keywords.json');
const sc = read('search-console.json');
// Typical organic CTR by position (rough industry curve), used only to rank opportunities.
const ctr = (p) => (p <= 1 ? 0.28 : p <= 2 ? 0.15 : p <= 3 ? 0.1 : p <= 5 ? 0.06 : p <= 10 ? 0.025 : p <= 20 ? 0.008 : 0.001);
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const scq = new Map(sc.queries.map(([q, c, i, p]) => [norm(q), { clicks: c, impressions: i, position: p }]));
const prev = new Map((sc.previous?.queries || []).map(([q, c, i, p]) => [norm(q), { impressions: i, position: p }]));

// 1) City demand: monthly volume vs our best position for that city's queries
const core = cities.filter((c) => (site.coreCities || []).includes(c.slug));
const cityRows = core.map((c) => {
  const name = c.name.toLowerCase();
  const mine = [...scq.entries()].filter(([q]) => q.includes(name));
  const best = mine.reduce((m, [, v]) => Math.min(m, v.position), 100);
  const volume = (kw.cityVolume || {})[c.slug] || 0;
  return { city: c.full, page: `/areas/${c.slug}/house-cleaning/`, volume, bestPosition: mine.length ? best : null,
    opportunityClicks: Math.round(volume * (ctr(3) - ctr(mine.length ? best : 100))) };
}).sort((a, b) => b.opportunityClicks - a.opportunityClicks);

// 2) State-level terms ("near me" etc.): monthly volume vs our position (Search Console)
const termRows = Object.entries(kw.googleAdsVolumeSC || {}).map(([q, volume]) => {
  const s = scq.get(norm(q));
  return { query: q, volumeSC: volume, impressions28d: s?.impressions ?? 0, position: s?.position ?? null,
    opportunityClicks: Math.round(volume * (ctr(3) - ctr(s?.position ?? 100))) };
}).sort((a, b) => b.opportunityClicks - a.opportunityClicks);

// 3) Movers since the previous snapshot (impressions up 30%+ and at least 10 more)
const movers = [...scq.entries()].map(([q, v]) => ({ q, v, p: prev.get(q) }))
  .filter(({ v, p }) => p && v.impressions - p.impressions >= 10 && v.impressions >= p.impressions * 1.3)
  .map(({ q, v, p }) => ({ query: q, impressions: `${p.impressions} -> ${v.impressions}`, position: `${p.position} -> ${v.position}` }));

const topCity = cityRows[0];
const topTerm = termRows[0];
console.log(JSON.stringify({
  date: sc.date,
  volumeUpdated: kw._source?.match(/\d{4}-\d{2}-\d{2}/g)?.pop() || null,
  focusToday: [
    topCity && `City page with the most to gain: ${topCity.page} (${topCity.volume} searches/month, best position ${topCity.bestPosition ?? 'not ranking'})`,
    topTerm && `Biggest term: "${topTerm.query}" (${topTerm.volumeSC}/month in SC, our position ${topTerm.position ?? 'not ranking'}); "near me" terms are won mostly by the Google Business Profile (reviews, posts, photos)`,
  ].filter(Boolean),
  cities: cityRows,
  terms: termRows.slice(0, 10),
  movers,
}, null, 2));
