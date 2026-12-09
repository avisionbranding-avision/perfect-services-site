// Shared data + helpers for the Perfect Services site generator.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

export const site = readJSON('data/site.json');
export const services = readJSON('data/services.json');
// Keyword research (Google Trends + Search Console), see data/keywords.json
export const keywords = readJSON('data/keywords.json');
export const relatedKeywords = (svcSlug) => keywords.byService[svcSlug] || keywords.priority.slice(0, 3);
// Monthly searches for '<cleaning> <city> sc' (data/keywords.json cityVolume). Higher volume = higher priority.
export const cityVolume = (slugOrCity) => (keywords.cityVolume || {})[typeof slugOrCity === 'string' ? slugOrCity : slugOrCity.slug] || 0;
export const byVolume = (a, b) => cityVolume(b) - cityVolume(a) || a.dist - b.dist;
const allCities = readJSON('data/cities.json');

export const slugify = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const BASE = allCities.find((c) => c.name === site.baseCity);
const rad = (d) => (d * Math.PI) / 180;
function miles(a, b) {
  const dl = rad(b.lat - a.lat), dn = rad(b.lng - a.lng);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dn / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(deg / 45) % 8];
}

export const cities = allCities
  .filter((c) => site.includeNorthCarolina || c.st !== 'NC')
  .map((c) => {
    const dist = miles(BASE, c);
    return {
      ...c,
      slug: `${slugify(c.name)}-${c.st.toLowerCase()}`,
      full: `${c.name}, ${c.st}`,
      dist: Math.round(dist * 10) / 10,
      distRound: Math.max(1, Math.round(dist)),
      dir: bearing(BASE, c),
      drive: Math.max(10, Math.round((dist * 1.35 + 6) / 5) * 5),
      isBase: c.name === site.baseCity,
    };
  })
  .sort((a, b) => a.dist - b.dist);

// Gradual release: closest cities first, a few more each day after launch.
// Every daily rebuild (triggered by the article routine) releases the next cities.
export const allEligibleCities = cities.slice();
export const releasedCount = (() => {
  if (!site.launchDate) return cities.length;
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(`${site.launchDate}T00:00:00Z`)) / 86400000));
  return Math.min(cities.length, (site.citiesAtLaunch || 8) + days * (site.citiesPerDay || 3));
})();
cities.splice(releasedCount);

export const cityBySlug = Object.fromEntries(cities.map((c) => [c.slug, c]));
export const serviceBySlug = Object.fromEntries(services.map((s) => [s.slug, s]));

export function nearby(city, n = 6) {
  return cities.filter((c) => c.slug !== city.slug)
    .map((c) => ({ c, d: miles(city, c) }))
    .sort((a, b) => a.d - b.d).slice(0, n).map((x) => x.c);
}

// Deterministic hash + pickers so every page is stable between builds
export function hash(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export const pick = (arr, seed) => arr[seed % arr.length];
export function rotate(arr, seed, n = arr.length) {
  const k = seed % arr.length;
  return [...arr.slice(k), ...arr.slice(0, k)].slice(0, n);
}
export function shuffle(arr, seed) {
  const a = [...arr]; let s = seed || 1;
  for (let i = a.length - 1; i > 0; i--) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const fill = (t, city) => String(t).replaceAll('{city}', city ? city.name : 'Greer and the Upstate')
  .replaceAll('{st}', city ? city.st : 'SC');

// Posts: legacy HTML posts + new JSON posts in content/posts
export function loadPosts() {
  const legacy = readJSON('data/legacy-posts.json').map((p) => ({ ...p, city: 'greer-sc' }));
  const dir = path.join(ROOT, 'content', 'posts');
  const fresh = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
      const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, ''));
      const svc = serviceBySlug[p.service];
      return { category: svc ? svc.category : 'Cleaning tips', readTime: `${Math.max(3, Math.round(String(p.html).replace(/<[^>]+>/g, ' ').split(/\s+/).length / 220))} min read`, faqs: [], ...p };
    })
    : [];
  return [...fresh, ...legacy].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export const IMAGE_LABELS = {
  'bathroom-cleaning-greer.jpg': 'Bathroom vanity and floor',
  'bonus-room-carpet-cleaning.jpg': 'Bonus room carpet',
  'carpet-hallway-vacuum-lines.jpg': 'Carpeted hallway',
  'dining-room-hardwood-greer.jpg': 'Dining room hardwood',
  'double-vanity-bathroom.jpg': 'Double vanity bathroom',
  'family-room-cleaning-greer.jpg': 'Family room',
  'home-hallway.jpg': 'Hardwood entryway',
  'kitchen-dining-cleaning.jpg': 'Kitchen and dining area',
  'kitchen-dining-greer.jpg': 'Kitchen and dining room',
  'kitchen-island-marble.jpg': 'Marble kitchen island',
  'laundry-room-cleaning.jpg': 'Laundry room',
  'living-kitchen-open-plan.jpg': 'Open living room and kitchen',
  'living-room-greer.jpg': 'Living room',
  'master-bedroom-cleaning-greer.jpg': 'Master bedroom',
  'open-floor-plan-greer.jpg': 'Open floor plan',
  'oven-deep-cleaning.jpg': 'Wall oven and microwave',
  'perfect-services-team.jpg': 'The Perfect Services team',
};
export const ALL_IMAGES = Object.keys(IMAGE_LABELS);

// Extra angles used only for the home base (Greer), which gets one article per service every day.
// {S} = service short name (capitalized), {s} = lowercase, {kw} = main keyword, {zip0}/{zip1}, {road0}/{road1}
const BASE_ANGLES = [
  ['first-time', 'First-time {s} in Greer, SC: what to expect', '{kw} Greer SC'],
  ['how-long', 'How long does {s} take in Greer, SC?', '{kw} Greer how long'],
  ['how-often', 'How often should you book {s} in Greer?', '{kw} Greer how often'],
  ['prepare', 'How to prepare your Greer home for {s}', 'prepare for {kw} Greer'],
  ['after', 'After {s}: keeping your Greer home clean longer', '{kw} Greer tips'],
  ['mistakes', '5 {s} mistakes Greer homeowners make', '{kw} mistakes Greer'],
  ['questions', 'Questions to ask before hiring {s} in Greer', 'hire {kw} Greer SC'],
  ['price-factors', 'What changes the price of {s} in Greer, SC', '{kw} cost Greer SC'],
  ['diy-vs-pro', 'DIY vs. professional {s} in Greer', 'professional {kw} Greer'],
  ['kitchen', '{S} in Greer: the kitchen, step by step', '{kw} kitchen Greer SC'],
  ['bathroom', '{S} in Greer: bathrooms done right', '{kw} bathroom Greer SC'],
  ['bedrooms', '{S} in Greer: bedrooms and closets', '{kw} bedroom Greer'],
  ['living-areas', '{S} in Greer: living rooms and shared spaces', '{kw} living room Greer'],
  ['floors', '{S} in Greer: floors, baseboards and edges', '{kw} floors Greer SC'],
  ['pets', '{S} for pet owners in Greer, SC', '{kw} pet owners Greer'],
  ['families', '{S} for busy families in Greer', '{kw} families Greer SC'],
  ['seniors', '{S} for seniors and their families in Greer', '{kw} seniors Greer'],
  ['professionals', '{S} for busy professionals in Greer', '{kw} Greer professionals'],
  ['renters', '{S} for renters in Greer, SC', '{kw} renters Greer'],
  ['landlords', '{S} for landlords and property managers in Greer', '{kw} landlords Greer SC'],
  ['selling', '{S} before selling a home in Greer', '{kw} home sale Greer'],
  ['spring', 'Spring {s} in Greer, SC', 'spring {kw} Greer'],
  ['summer', 'Summer {s} in Greer: heat, humidity and dust', 'summer {kw} Greer SC'],
  ['fall', 'Fall {s} in Greer, SC', 'fall {kw} Greer'],
  ['winter', 'Winter {s} in Greer: indoor season tips', 'winter {kw} Greer SC'],
  ['holidays', '{S} before the holidays in Greer', 'holiday {kw} Greer'],
  ['pollen', '{S} during Upstate pollen season in Greer', '{kw} pollen Greer SC'],
  ['zip-0', '{S} in Greer ZIP {zip0}', '{kw} {zip0}'],
  ['zip-1', '{S} in Greer ZIP {zip1}', '{kw} {zip1}'],
  ['road-0', '{S} for homes near {road0} in Greer', '{kw} near {road0} Greer'],
  ['road-1', '{S} for homes near {road1} in Greer', '{kw} near {road1} Greer'],
  ['allergies', '{S} for allergy-sensitive homes in Greer', '{kw} allergies Greer'],
  ['large-homes', '{S} for large homes in Greer', '{kw} large home Greer SC'],
  ['small-homes', '{S} for small homes and townhomes in Greer', '{kw} townhome Greer'],
  ['short-notice', 'Booking {s} on short notice in Greer', '{kw} same week Greer'],
  ['full-checklist', 'The complete {s} checklist for Greer homes', '{kw} checklist Greer SC'],
  ['brazilian-way', 'The Brazilian approach to {s} in Greer', 'Brazilian {kw} Greer'],
  ['choose-company', 'How to choose a trustworthy {s} company in Greer', 'best {kw} Greer SC'],
  ['products', 'Safer products for {s} in Greer homes', 'safe {kw} Greer'],
  ['myths', 'Common myths about {s}, answered for Greer homeowners', '{kw} myths Greer'],
];
export function baseQueue() {
  const base = cities.find((c) => c.isBase);
  if (!base) return {};
  const out = {};
  services.forEach((svc) => {
    const s = svc.short.toLowerCase();
    const sub = (t) => t.replaceAll('{S}', svc.short).replaceAll('{s}', s).replaceAll('{kw}', svc.keywords[0])
      .replaceAll('{zip0}', base.zips[0] || base.zips[0]).replaceAll('{zip1}', base.zips[1] || base.zips[0])
      .replaceAll('{road0}', base.roads[0]).replaceAll('{road1}', base.roads[1] || base.roads[0]);
    const list = [];
    svc.angles.forEach((ang, a) => {
      if (a === 0 || (svc.slug === 'house-cleaning' && ang[0] === 'frequency')) return;
      list.push([ang[0], fill(ang[1], base), fill(ang[2], base)]);
    });
    BASE_ANGLES.forEach((ang) => {
      if (ang[0] === 'zip-1' && !base.zips[1]) return;
      if (ang[0] === 'road-1' && !base.roads[1]) return;
      list.push([ang[0], sub(ang[1]), sub(ang[2])]);
    });
    const seen = new Set();
    out[svc.slug] = list.map(([angle, title, keyword]) => ({
      slug: slugify(title).slice(0, 90).replace(/-+$/, ''), title, keyword, angle,
      city: base.slug, cityName: base.full, service: svc.slug, serviceName: svc.name,
      image: pick(svc.images, hash(title)),
    })).filter((t) => (seen.has(t.slug) ? false : seen.add(t.slug)));
  });
  return out;
}

// Google Business Profile (GBP) post plan: site.gbpDailyPosts posts a day, published by hand from 10h (São Paulo).
// Each post promotes ONE indexable page (core city x service) and links to it, so post and page say the same thing.
// The schedule is driven by data/keywords.json, refreshed weekly by the SEO routine:
// - cities: weekly slots in proportion to cityVolume (monthly searches); Greer, the profile's own city, gets at least 1;
//   core cities with too little volume for a slot of their own share one slot, a different one each week;
// - services: house cleaning in every other post of a city, gbpServiceMix in turn in between.
// When the volumes change, the next week's calendar changes with them; nothing else needs editing.
const GBP_ANGLES = ['tip', 'checklist', 'free-estimate', 'season', 'question', 'why-us', 'before-you-book'];
const dayIndex = (day) => Math.max(0, Math.floor((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${site.gbpStart || site.launchDate}T00:00:00Z`)) / 86400000));
function gbpWeek(w, perDay) {
  const slots = 7 * perDay;
  const core = cities.filter((c) => (site.coreCities || []).includes(c.slug));
  const total = core.reduce((t, c) => t + cityVolume(c), 0) || 1;
  const big = core.filter((c) => cityVolume(c) / total * slots >= 0.75 || c.isBase);
  const small = core.filter((c) => !big.includes(c)).sort(byVolume);
  const units = slots - (small.length ? 1 : 0);
  const bigTotal = big.reduce((t, c) => t + Math.max(cityVolume(c), 1), 0);
  const raw = big.map((c) => ({ c, x: Math.max(cityVolume(c), 1) / bigTotal * units }));
  raw.forEach((r) => { r.n = Math.max(1, Math.floor(r.x)); });
  let left = units - raw.reduce((t, r) => t + r.n, 0);
  raw.slice().sort((a, b) => (b.x - b.n) - (a.x - a.n)).forEach((r) => { if (left > 0) { r.n += 1; left -= 1; } });
  while (left < 0) { const r = raw.slice().sort((a, b) => b.n - a.n)[0]; r.n -= 1; left += 1; }
  const counts = raw.map((r) => ({ c: r.c, n: r.n }));
  if (small.length) counts.push({ c: small[w % small.length], n: 1 });
  // Smooth weighted round-robin: spreads each city's posts across the week instead of bunching them.
  const cur = counts.map(() => 0); const tot = counts.reduce((t, r) => t + r.n, 0); const seq = [];
  for (let i = 0; i < tot; i++) {
    counts.forEach((r, j) => { cur[j] += r.n; });
    let best = 0; cur.forEach((v, j) => { if (v > cur[best]) best = j; });
    cur[best] -= tot; seq.push(counts[best].c);
  }
  return seq;
}
export function gbpPlan(day) {
  const n = Number(site.gbpDailyPosts || 0);
  if (!n) return [];
  const d = dayIndex(day);
  const w = Math.floor(d / 7);
  const week = gbpWeek(w, n);
  const mix = (keywords.gbpServiceMix && keywords.gbpServiceMix.length ? keywords.gbpServiceMix : services.map((s) => s.slug).filter((x) => x !== 'house-cleaning'));
  const out = [];
  for (let i = 0; i < n; i++) {
    const slot = (d % 7) * n + i;
    const c = week[slot] || cities.find((x) => x.isBase);
    // how many times this city appeared before in the plan (all previous weeks + this week), for the service rotation
    const before = week.slice(0, slot).filter((x) => x.slug === c.slug).length + w * week.filter((x) => x.slug === c.slug).length;
    let svcSlug = before % 2 === 0 ? 'house-cleaning' : mix[Math.floor(before / 2) % mix.length];
    if (out.some((p) => p.city === c.slug && p.service === svcSlug)) svcSlug = mix[(Math.floor(before / 2) + 1) % mix.length];
    const s = services.find((x) => x.slug === svcSlug) || services[0];
    const k = d * n + i;
    const angle = GBP_ANGLES[k % GBP_ANGLES.length];
    const book = angle === 'free-estimate' || k % 7 === 5;
    const id = `${day}-${i + 1}`;
    const kws = keywords.byService[s.slug] || [s.keywords[0]];
    out.push({
      id, city: c.slug, cityName: c.full, service: s.slug, serviceName: s.name, angle,
      searchVolume: cityVolume(c),
      page: `${site.domain}/areas/${c.slug}/${s.slug}/`,
      button: book ? 'Book' : 'Learn more',
      link: `${site.domain}/areas/${c.slug}/${s.slug}/?utm_source=google&utm_medium=gbp_post&utm_campaign=${s.slug}&utm_content=${c.slug}${book ? '#book' : ''}`,
      photo: pick(s.images, hash(`${day}|${i}`)),
      image: `${site.domain}/images/gbp/${id}.jpg`,
      keyword: `${kws[k % kws.length]} ${c.name} ${c.st}`,
      relatedKeywords: relatedKeywords(s.slug),
    });
  }
  return out;
}
// The next `days` days of the plan, for the panel's calendar.
export function gbpSchedule(from, days = 14) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(Date.parse(`${from}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
    gbpPlan(day).forEach((p) => out.push({ date: day, id: p.id, cityName: p.cityName, serviceName: p.serviceName, button: p.button, page: p.page, keyword: p.keyword, searchVolume: p.searchVolume }));
  }
  return out;
}

// Topic queue for the daily article routine
export function topicQueue() {
  const out = [];
  const maxAngles = Math.max(...services.map((s) => s.angles.length));
  // Order: for each angle, one article per city before any city gets a second one (k = which of the
  // city's rotated services), so every region gets fresh content as early as possible.
  for (let a = 0; a < maxAngles; a++) {
    for (let k = 0; k < services.length; k++) [...cities].sort(byVolume).forEach((city, ci) => {
      if (site.greerDailyPerService && city.isBase) return; // the base city has its own daily queue
      if (site.coreCities && !site.coreCities.includes(city.slug)) return; // articles only for the core cities
      [rotate(services, ci + a)[k]].forEach((svc) => {
        const ang = svc.angles[a];
        if (!ang) return;
        // Greer already has legacy articles for these angles: skip them to avoid duplicate content
        if (city.isBase && (a === 0 || (svc.slug === 'house-cleaning' && ang[0] === 'frequency'))) return;
        const title = fill(ang[1], city);
        out.push({
          slug: slugify(title).slice(0, 90).replace(/-+$/, ''),
          title, keyword: fill(ang[2], city), angle: ang[0],
          city: city.slug, cityName: city.full, service: svc.slug, serviceName: svc.name,
          image: pick(svc.images, hash(title)),
        });
      });
    });
  }
  return out;
}
