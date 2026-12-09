// Prints today's unpublished article topics with the context needed to write them.
// Usage: node scripts/next-topics.mjs [N]
//   N = rotation topics across all cities (default: dailyPosts in data/site.json)
//   plus, when greerDailyPerService is set, that many topics per service for the base city (Greer).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, site, topicQueue, baseQueue, gbpPlan, cityBySlug, serviceBySlug, nearby, loadPosts, ALL_IMAGES, relatedKeywords } from './lib.mjs';

const n = Number(process.argv[2] || site.dailyPosts || 4);
const posts = loadPosts();
const published = new Set(posts.map((p) => p.slug));
const queue = topicQueue().filter((t) => !published.has(t.slug));
const base = baseQueue();
const perService = Number(site.greerDailyPerService || 0);
const baseRemaining = Object.values(base).map((list) => list.filter((t) => !published.has(t.slug)));
const baseToday = perService ? baseRemaining.flatMap((list) => list.slice(0, perService)) : [];

const expand = (t) => {
  const c = cityBySlug[t.city];
  const s = serviceBySlug[t.service];
  return {
    ...t,
    file: `content/posts/${t.slug}.json`,
    cityFacts: { name: c.name, st: c.st, county: c.county, zips: c.zips, roads: c.roads, note: c.note, milesFromGreer: c.distRound, direction: c.dir, driveMinutes: c.drive },
    service: { slug: s.slug, name: s.name, includes: s.includes, idealFor: s.idealFor, priceFactors: s.priceFactors },
    linkTo: {
      cityServicePage: `/areas/${c.slug}/${s.slug}/`,
      cityPage: `/areas/${c.slug}/`,
      servicePage: `/services/${s.slug}/`,
      nearbyCityPages: nearby(c, 3).map((x) => `/areas/${x.slug}/${s.slug}/`),
      existingPosts: posts.filter((p) => p.service === s.slug).slice(0, 3).map((p) => `/blog/${p.slug}.html`),
    },
    relatedKeywords: relatedKeywords(s.slug),
    allowedImages: ALL_IMAGES,
  };
};

// Google Business Profile posts for today (written to content/gbp/<date>.json)
// Keep a 7-day buffer: the panel shows the posts (text, keyword, link) a week ahead. Each run writes the first
// day in [today, today+6] that has no file yet (normally today+6).
const today = new Date().toISOString().slice(0, 10);
const gbpDay = [...Array(7).keys()].map((k) => new Date(Date.parse(`${today}T12:00:00Z`) + k * 86400000).toISOString().slice(0, 10))
  .find((d) => !fs.existsSync(path.join(ROOT, `content/gbp/${d}.json`)));
const gbpFile = gbpDay ? `content/gbp/${gbpDay}.json` : null;
const gbpToday = !gbpDay ? [] : gbpPlan(gbpDay).map((g) => {
  const c = cityBySlug[g.city]; const s = serviceBySlug[g.service];
  const article = posts.find((p) => p.city === g.city && p.service === g.service && !p.legacy);
  return { ...g, cityFacts: { county: c.county, zips: c.zips, roads: c.roads, note: c.note, milesFromGreer: c.distRound }, serviceFacts: { includes: s.includes, idealFor: s.idealFor, summary: s.summary }, relatedArticle: article ? { title: article.title, url: `${site.domain}/blog/${article.slug}.html` } : null };
});

console.log(JSON.stringify({
  gbpFile: gbpToday.length ? gbpFile : null,
  gbpDate: gbpToday.length ? gbpDay : null,
  gbpToday,
  remainingInQueue: queue.length,
  greerRemainingPerService: Object.fromEntries(Object.keys(base).map((k, i) => [k, baseRemaining[i].length])),
  totalToday: Math.min(n, queue.length) + baseToday.length,
  topics: [...queue.slice(0, n), ...baseToday].map(expand),
}, null, 2));
