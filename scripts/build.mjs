// Perfect Services site generator.
// Run: node scripts/build.mjs
// Generates service pages, area pages, city x service pages, city blogs,
// new blog posts (content/posts/*.json), the FAQ hub, blog index, sitemap and robots.
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, site, services, cities, gbpSchedule, cityBySlug, serviceBySlug, nearby, hash, pick, rotate, shuffle,
  fill, loadPosts, IMAGE_LABELS, slugify, allEligibleCities, topicQueue, baseQueue,
} from './lib.mjs';

const D = site.domain.replace(/\/$/, '');
const TODAY = new Date().toISOString().slice(0, 10);
const posts = loadPosts();
const urls = []; // for sitemap
// Honest <lastmod>: a page keeps its date until its content really changes (Google ignores lastmod that
// changes on every build). Hashes live in data/lastmod.json.
const LASTMOD_FILE = path.join(ROOT, 'data', 'lastmod.json');
let LASTMOD = {}; try { LASTMOD = JSON.parse(fs.readFileSync(LASTMOD_FILE, 'utf8')); } catch { LASTMOD = {}; }
// The shared footer is boilerplate: changing it is not a content change, so it never moves <lastmod>.
const pageHash = (html) => { let h = 0; const t = html.replace(/<!--ps-ga4-->[\s\S]*?<!--\/ps-ga4-->/, '').replace(/<footer>[\s\S]*?<\/footer>/, ''); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (s) => String(s).replace(/<[^>]+>/g, '');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const titleCase = (s) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(In|Of|And|Or|The|A|To|For|Vs)\b/g, (m) => m.toLowerCase());
const list = (arr) => (arr.length < 2 ? arr.join('') : `${arr.slice(0, -1).join(', ')} and ${arr[arr.length - 1]}`);
const trim = (s, n) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
// Page titles: never cut mid-word with "…" (Google shows ~60 characters). Titles are "Main | Tagline | Brand":
// keep the whole title if it fits, else drop the middle segments, else keep only the main part.
const TITLE_MAX = 60;
const fitTitle = (t) => {
  const segs = String(t).replace(/…$/, '').split(' | ').map((s) => s.trim()).filter(Boolean);
  const tries = [segs, segs.slice(0, -1), segs.length > 2 ? [segs[0], segs[1]] : null, [segs[0], segs[segs.length - 1]], [segs[0]]];
  for (const t2 of tries) if (t2 && t2.length && t2.join(' | ').length <= TITLE_MAX) return t2.join(' | ');
  return segs[0];
};
// Descriptions: Google shows ~155 characters. Never cut a sentence with "…": drop whole trailing sentences instead.
const DESC_MAX = 155;
const fitDescParts = (...parts) => {
  const ps = parts.flat().filter(Boolean);
  // 4 parts = [hook, detail, call to action, short call to action]: keep the hook and a call to action, drop the detail first.
  const tries = ps.length === 4 ? [[0, 1, 2], [0, 2], [0, 1, 3], [0, 3], [0]] : ps.map((_, i) => ps.slice(0, ps.length - i).map((__, k) => k));
  for (const t of tries) { const d = t.map((k) => ps[k]).join(' '); if (d.length <= DESC_MAX) return d; }
  return trim(ps[0], DESC_MAX);
};
// Pick the longest set of whole sentences that fits (a contiguous run, or the first sentence plus one other), so a short
// question hook like "Selling in Greer, SC?" never ends up as the whole snippet. If even that is short, cut at a clause.
const fitDesc = (d) => {
  const t = String(d).replace(/\s+/g, ' ').trim();
  if (t.length <= DESC_MAX) return t;
  const sents = (t.match(/[^.!?]+[.!?]+/g) || [t]).map((x) => x.trim());
  const cands = [];
  for (let i = 0; i < sents.length; i++) for (let j = i + 1; j <= sents.length; j++) cands.push(sents.slice(i, j).join(' '));
  for (let k = 2; k < sents.length; k++) cands.push(`${sents[0]} ${sents[k]}`);
  const best = cands.filter((c) => c.length <= DESC_MAX).sort((a, b) => b.length - a.length)[0] || '';
  // Keep the hook (it usually carries the city) when the rest can be cut at a clause and still fits.
  if (sents.length > 1 && !best.startsWith(sents[0])) {
    const room = DESC_MAX - sents[0].length - 2;
    const rest = sents.slice(1).join(' ').slice(0, room);
    const at = Math.max(rest.lastIndexOf(', '), rest.lastIndexOf(' and '));
    const lead = at > 40 ? `${sents[0]} ${rest.slice(0, at).replace(/[\s,:;]+$/, '')}.` : '';
    if (lead.length >= 100) return lead;
  }
  if (best.length >= 100) return best;
  const cut = t.slice(0, DESC_MAX - 1);
  const at = Math.max(cut.lastIndexOf(', '), cut.lastIndexOf(': '), cut.lastIndexOf('; '));
  const clause = at > 100 ? `${cut.slice(0, at).replace(/[\s,:;]+$/, '')}.` : '';
  return clause.length > best.length ? clause : best || trim(t, DESC_MAX);
};
const STARS = '5★ Google reviews';
// One short, concrete line per service for search snippets (what the client gets, in plain words).
const PITCH = {
  'house-cleaning': 'Weekly or biweekly maid service, every corner hand-wiped.',
  'deep-cleaning': 'Baseboards, grout, vents and appliances, top to bottom.',
  'move-in-move-out-cleaning': 'Inside cabinets, fridge and oven, ready for your deposit.',
  'post-construction-cleaning': 'Fine dust and residue removed, ready to move in.',
  'commercial-office-cleaning': 'Offices and stores cleaned around your business hours.',
  'brazilian-house-cleaning': 'The hands-on Brazilian method: every surface by hand.',
  'airbnb-vacation-rental-cleaning': 'Fast, consistent turnovers between guests.',
  'apartment-condo-cleaning': 'Apartments, condos and townhomes cleaned in detail.',
  'one-time-cleaning': 'One clean, no contract: before guests or after a party.',
  'eco-friendly-green-cleaning': 'Low-odor, pet- and kid-friendly products on request.',
};
const TEL = site.phoneDisplay;

// Forms: on Cloudflare Pages (CF_PAGES is set during its build) they post to /api/lead (functions/api/lead.js);
// anywhere else they stay Netlify Forms. The same repository deploys correctly on both during the move.
const ON_CF = !!process.env.CF_PAGES || process.env.FORMS === 'cloudflare';
const formTag = (cls, name) => (ON_CF
  ? `<form class="${cls}" name="${name}" method="POST" action="/api/lead">`
  : `<form class="${cls}" name="${name}" method="POST" action="/thank-you.html" data-netlify="true" netlify-honeypot="company">`);
const formMode = (html) => html.replace(/<form class="(quote[^"]*)" name="(estimate[\w-]*)" method="POST"[^>]*>/g, (_, c, n) => formTag(c, n));

// Office cleaning pages speak to a business owner, not a homeowner: the estimate visit is on-site at the business,
// the price factors are square feet and restrooms (not bedrooms), and home photos are not captioned as offices.
// (SEO daily 2026-12-08: /services/commercial-office-cleaning/ had 327 impressions at position 66 with home wording.)
const BIZ_COPY = [
  [/free in-home estimate/g, 'free on-site estimate'], [/Free in-home estimate/g, 'Free on-site estimate'], [/Free In-Home Estimate/g, 'Free On-Site Estimate'],
  [/Free, in your home/g, 'Free, at your business'],
  [/We visit your home, free\./g, 'We visit your business, free.'],
  [/We visit your home, walk through every room with you/g, 'We visit your business, walk through every area with you'],
  [/We visit, see the space and give you a free estimate made for it/g, 'We visit your business, see the space and give you a free estimate made for it'],
  [/We walk through the rooms with you, note what matters most to you/g, 'We walk through the space with you, note your hours and what matters most'],
  [/Your free estimate, made for your home/g, 'Your free estimate, made for your space'],
  [/Made for your home, with no commitment/g, 'Made for your space, with no commitment'],
  [/How long the team will be at your home/g, 'How long the team will be on site'],
  [/whatever your home really needs/g, 'whatever your space really needs'],
  [/A room-by-room cleaning plan/g, 'An area-by-area cleaning plan'],
  [/Bedrooms, bathrooms, best day \(optional\)/g, 'Square feet, restrooms, best time (optional)'],
  [/the size of the home, the number of bedrooms and bathrooms, how long since the last professional clean and any extras you add/g, 'the square footage, the number of restrooms, how often you want service and whether it happens after hours'],
  [/the size of your home, the number of bedrooms and bathrooms, and how long since the last professional clean/g, 'the square footage, the number of restrooms and how often you want service'],
  [/every home is different/g, 'every space is different'],
  [/A maintained home takes less time/g, 'A maintained office takes less time'],
  [/a home that has not been cleaned in a while/g, 'a space that has not been cleaned in a while'],
  [/visit to your ([A-Z][\w .'-]*?) home/g, 'visit to your $1 business'], [/at your ([A-Z][\w .'-]*?) home/g, 'at your $1 business'],
  [/homeowners who look for/g, 'business owners who look for'], [/house cleaning services nearby/g, 'commercial cleaning nearby'],
  [/Why ([A-Z][\w .'-]*?) (homeowners|families|residents|clients) choose/g, 'Why $1 businesses choose'],
  [/Real homes, real results/g, 'Our detail-first work (photos from homes we clean)'],
  [/Office cleaning results from our team/g, 'Our detail-first work (photos from homes we clean)'],
  [/Perfect Services office cleaning · serving/g, 'Perfect Services detail-first cleaning · serving'],
  [/after office cleaning by Perfect Services/g, 'cleaned by Perfect Services'],
];
const bizCopy = (html) => BIZ_COPY.reduce((h, [re, to]) => h.replace(re, to), html);

function write(rel, html, { sitemap = true, priority = 0.6, lastmod = TODAY } = {}) {
  if (/(^|\/)(services|areas\/[\w-]+)\/commercial-office-cleaning\/index\.html$/.test(rel.replace(/\\/g, '/'))) html = bizCopy(html);
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
  if (sitemap) {
    const loc = `${D}/${rel.replace(/\\/g, '/').replace(/index\.html$/, '').replace(/\.html$/, '')}`;
    const hsh = pageHash(html); const prev = LASTMOD[loc];
    // v2 (2026-12-18): hash without the footer; the first v2 build keeps each page's previous date.
    if (lastmod === TODAY && prev && (prev.h === hsh || prev.v !== 2)) lastmod = prev.d;
    LASTMOD[loc] = { h: hsh, d: lastmod, v: 2 };
    urls.push({ loc, priority, lastmod });
  }
}

const cityUrl = (c) => `/areas/${c.slug}/`;
const cityServiceUrl = (c, s) => `/areas/${c.slug}/${s.slug}/`;
const serviceUrl = (s) => `/services/${s.slug}/`;
const cityBlogUrl = (c) => `/blog/${c.slug}/`;
const postUrl = (p) => `/blog/${p.slug}`;
// Internal links point only to pages Google may index: core-city service pages, else the city page.
const isCore = (c) => !site.coreCities || site.coreCities.includes(c.slug);
// Footer "House cleaning <City>" links: core cities first (most monthly searches first), each pointing to the page that
// owns "house cleaning <city>" (/areas/<city>/house-cleaning/), then the nearest non-core cities (their city page).
const footerCities = () => [...cities.filter(isCore).sort((a, b) => (VOL[b.slug] || 0) - (VOL[a.slug] || 0) || a.dist - b.dist), ...cities.filter((c) => !isCore(c))].slice(0, 12);
// Cache-busting for the stylesheets: the version changes only when the CSS changes.
const CSSV = hash(fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8') + fs.readFileSync(path.join(ROOT, 'css', 'local.css'), 'utf8')).toString(36);
const VOL = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'keywords.json'), 'utf8')).cityVolume || {}; } catch { return {}; } })();
const vol = (c) => VOL[c.slug] || 0;
// Core cities ordered by monthly search volume (data/keywords.json): Greenville first, then Spartanburg, Greer...
const coreByVol = () => cities.filter(isCore).sort((a, b) => vol(b) - vol(a) || a.dist - b.dist);
const linkCityService = (c, s) => (isCore(c) ? cityServiceUrl(c, s) : cityUrl(c));
// Formula articles kept online but noindex (see buildPosts): never listed or linked from other pages.
const THIN_RE = /-zip-\d{5}$|-near-i-\d+-in-|-for-homes-near-|-along-|pollen-season/;
const nonCorePost = new Set(posts.filter((p) => p.city && cityBySlug[p.city] && !isCore(cityBySlug[p.city])).map((p) => p.slug));
const isThinSlug = (sl) => THIN_RE.test(sl) || nonCorePost.has(sl);
const isThin = (p) => isThinSlug(p.slug);
const listPosts = posts.filter((p) => !isThin(p));

// ---------- layout ----------
const PHONE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>';

// Google Analytics 4 + lead tracking (calls, texts, estimate form). Marker comment keeps patching idempotent.
// Google Tag Manager (GTM) loads GA4 and the lead events; js/track.js pushes them to the dataLayer.
// Without site.gtm it falls back to the direct GA4 tag.
// Analytics: Google Tag Manager (agency container, loads the agency GA4) and, in parallel, the Perfect Services GA4
// property loaded directly with gtag. js/track.js sends every lead event to both.
const GTAG = site.ga4 ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${site.ga4}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${site.ga4}');</script>` : '';
const GTM = site.gtm ? `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${site.gtm}');</script>` : '';
const ANALYTICS = (GTAG || GTM) ? `<!--ps-ga4-->${GTAG}${GTM}
<script src="/js/track.js?v=20261202b" defer></script><!--/ps-ga4-->` : '';const withAnalytics = (html) => {
  const clean = html.replace(/<!--ps-ga4-->[\s\S]*?<!--\/ps-ga4-->\s*/, '');
  return ANALYTICS ? clean.replace('</head>', `${ANALYTICS}\n</head>`) : clean;
};

function footerServices() {
  return `<div><h3>Services</h3><ul>${services.map((s) => `<li><a href="${serviceUrl(s)}">${esc(s.name)}</a></li>`).join('')}<li><a href="/#estimate">Free estimate</a></li></ul></div>`;
}
function layout({ title, description, canonical, image = 'open-floor-plan-greer.jpg', jsonld = [], body, current = '', type = 'website', robots = '' }) {
  title = fitTitle(title);
  description = fitDesc(description);
  const nav = [['/services/', 'Services', 'services'], ['/areas/', 'Areas', 'areas'], ['/#method', 'Brazilian method', ''], ['/blog', 'Blog', 'blog'], ['/faq/', 'FAQ', 'faq'], ['/awards/', 'Best in Greer ★', 'award']];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${robots ? `<meta name="robots" content="${robots}">` : `<meta name="robots" content="max-image-preview:large">\n<link rel="canonical" href="${D}${canonical}">`}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${D}/images/${image}">
<meta property="og:url" content="${D}${canonical}">
<meta property="og:type" content="${type}">
<meta name="geo.region" content="US-SC">
<link rel="icon" href="/images/logo.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800;900&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css?v=${CSSV}">
<link rel="stylesheet" href="/css/local.css?v=${CSSV}">
${jsonld.length ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': jsonld })}</script>` : ''}
${ANALYTICS}
</head>
<body>
<div class="strip"><div class="wrap"><div><span>Call <a href="tel:${site.phone.replace(/-/g, '')}">${site.phoneDisplay}</a></span><span>Text <a href="sms:${site.sms}">${site.smsDisplay}</a></span></div><span><a href="/awards/" style="color:inherit">★ Named Best Cleaners in Greer · Nov 2026</a></span></div></div>
<header><div class="wrap">
  <a class="brand" href="/" aria-label="Perfect Services house cleaning home"><img src="/images/logo.png" alt="Perfect Services cleaning company logo" width="150" height="70"></a>
  <nav class="main" aria-label="Main"><ul>${nav.map(([h, t, k]) => `<li><a href="${h}"${k && k === current ? ' aria-current="page"' : ''}>${t}</a></li>`).join('')}</ul></nav>
  <div class="header-cta"><a class="header-phone" href="tel:${site.phone.replace(/-/g, '')}">${site.phoneDisplay}</a><a class="btn btn-blue" href="/#estimate">Get free estimate</a></div>
</div></header>
<main>
${body}
</main>
<footer><div class="wrap">
  <div><img src="/images/logo.png" alt="Perfect Services" loading="lazy"><p>Brazilian-style house cleaning, maid service and commercial cleaning in Greer, South Carolina, and ${cities.length} surrounding communities.</p>
  <ul style="margin-top:16px"><li><a href="tel:${site.phone.replace(/-/g, '')}">${site.phoneDisplay}</a></li><li><a href="sms:${site.sms}">${site.smsDisplay} (text)</a></li><li><!--email_off--><a href="mailto:${site.email}">${site.email}</a><!--/email_off--></li><li>${site.baseCity}, ${site.baseState} ${site.baseZip}</li><li>Open every day, 9 AM to 6 PM</li><li><a href="/awards/">Best Cleaners in Greer, Nov 2026</a></li></ul></div>
  ${footerServices()}
  <div class="f-guides"><h3>Areas we serve</h3><ul>${footerCities().map((c) => `<li><a href="${isCore(c) ? cityServiceUrl(c, { slug: 'house-cleaning' }) : cityUrl(c)}">House cleaning ${esc(c.full)}</a></li>`).join('')}<li><a href="/areas/">All ${cities.length} areas</a></li></ul></div>
  <p class="copy">© ${TODAY.slice(0, 4)} Perfect Services. House cleaning in Greer, SC and the Upstate. <a href="${site.instagram}" target="_blank" rel="noopener">Instagram @perfectservices</a></p>
</div></footer>
<nav class="callbar" aria-label="Quick contact"><a href="tel:${site.phone.replace(/-/g, '')}">Call</a><a href="sms:${site.sms}">Text</a><a href="/#estimate">Free estimate</a></nav>
</body>
</html>
`;
}

// ---------- shared blocks ----------
const BUSINESS = { '@id': `${D}/#business` };
// ---------- strategic internal linking ----------
// Services that naturally go together (used for in-text links between money pages)
const PAIRS = {
  'house-cleaning': ['deep-cleaning', 'eco-friendly-green-cleaning', 'one-time-cleaning'],
  'deep-cleaning': ['house-cleaning', 'move-in-move-out-cleaning', 'brazilian-house-cleaning'],
  'move-in-move-out-cleaning': ['deep-cleaning', 'apartment-condo-cleaning', 'post-construction-cleaning'],
  'post-construction-cleaning': ['deep-cleaning', 'move-in-move-out-cleaning', 'commercial-office-cleaning'],
  'commercial-office-cleaning': ['post-construction-cleaning', 'eco-friendly-green-cleaning', 'deep-cleaning'],
  'brazilian-house-cleaning': ['deep-cleaning', 'house-cleaning', 'airbnb-vacation-rental-cleaning'],
  'airbnb-vacation-rental-cleaning': ['deep-cleaning', 'one-time-cleaning', 'apartment-condo-cleaning'],
  'apartment-condo-cleaning': ['move-in-move-out-cleaning', 'house-cleaning', 'eco-friendly-green-cleaning'],
  'one-time-cleaning': ['deep-cleaning', 'house-cleaning', 'airbnb-vacation-rental-cleaning'],
  'eco-friendly-green-cleaning': ['house-cleaning', 'deep-cleaning', 'apartment-condo-cleaning'],
};
const pairsOf = (svc) => (PAIRS[svc.slug] || []).map((s) => serviceBySlug[s]).filter(Boolean);
// Keyword anchor for a service, varied per page so anchors are not all identical
const anchorKw = (s, seed) => pick(s.keywords.slice(0, 4), seed);
function pairParagraph(city, svc, seed) {
  const [a, b, c] = pairsOf(svc);
  const L = (s, k) => `<a href="${linkCityService(city, s)}">${esc(anchorKw(s, seed + k))} in ${esc(city.name)}</a>`;
  const n = esc(city.name), me = esc(svc.short.toLowerCase());
  return pick([
    `Many ${n} clients pair ${me} with ${L(a, 1)}. If you need a different kind of visit, we also offer ${L(b, 2)} and ${L(c, 3)}, all with the same checklist and the same local team.`,
    `${me.charAt(0).toUpperCase() + me.slice(1)} is not the only option in ${n}: homes that need extra attention often start with ${L(a, 1)}, while others book ${L(b, 2)} or ${L(c, 3)}. Not sure which fits? We will tell you at the free in-home estimate.`,
    `Planning more than one visit in ${n}? Combine ${me} with ${L(a, 1)}, or look at ${L(b, 2)} and ${L(c, 3)}. Each page lists what is included and what changes the price.`,
  ], seed);
}

// Phrases in article text that become links to the matching page (first mention only)
const GENERIC = new Set(['cleaning service near me', 'detailed house cleaning', 'Brazilian deep cleaning', 'house cleaning', 'residential cleaning']);
const svcPhrases = (s) => [...new Set([s.name, s.short, ...s.keywords])].filter((k) => !GENERIC.has(k));
function autoLink(html, { city, svc, max = 7 }) {
  const targets = [];
  const used = new Set([...String(html).matchAll(/href="([^"]+)"/g)].map((m) => m[1]));
  const add = (phrases, url) => { if (!used.has(url)) phrases.forEach((ph) => targets.push({ ph, url })); };
  // 1) services in the article's city (money pages), own service first
  const order = svc ? [svc, ...pairsOf(svc), ...services.filter((s) => s !== svc && !pairsOf(svc).includes(s))] : services;
  order.forEach((s) => add(svcPhrases(s), city ? linkCityService(city, s) : serviceUrl(s)));
  // 2) other released cities mentioned in the text
  cities.filter((c) => !city || c.slug !== city.slug).forEach((c) => add([c.full, c.name], cityUrl(c)));
  targets.sort((x, y) => y.ph.length - x.ph.length);
  let count = 0; let blocked = 0;
  return String(html).split(/(<[^>]+>)/).map((tok) => {
    if (tok.startsWith('<')) {
      if (/^<(a|h[1-6]|summary|figcaption|button)\b/i.test(tok)) blocked++;
      else if (/^<\/(a|h[1-6]|summary|figcaption|button)>/i.test(tok)) blocked = Math.max(0, blocked - 1);
      return tok;
    }
    if (blocked || count >= max || !tok.trim()) return tok;
    let out = ''; let rest = tok;
    while (count < max) {
      let best = null;
      for (const t of targets) {
        if (used.has(t.url)) continue;
        const re = new RegExp(`(^|[^\\w-])(${t.ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\w-])`, 'i');
        const m = re.exec(rest);
        if (m) { const i = m.index + m[1].length; if (!best || i < best.i) best = { i, len: m[2].length, text: m[2], url: t.url }; }
      }
      if (!best) break;
      used.add(best.url); count++;
      out += `${rest.slice(0, best.i)}<a href="${best.url}">${best.text}</a>`;
      rest = rest.slice(best.i + best.len);
    }
    return out + rest;
  }).join('');
}

const faqMore = (slug) => `<p class="faq-more"><a href="/faq/${slug && serviceBySlug[slug] ? `#${slug}` : ''}">More answers in our house cleaning FAQ${slug && serviceBySlug[slug] ? `: ${esc(serviceBySlug[slug].short.toLowerCase())}` : ''} &rarr;</a></p>`;
const crumbs = (items) => `<nav class="crumbs" aria-label="Breadcrumb">${items.map(([t, h], i) => (h && i < items.length - 1 ? `<a href="${h}">${esc(t)}</a>` : `<span>${esc(t)}</span>`)).join('<span>/</span>')}</nav>`;
const crumbsLD = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([t, h], i) => ({ '@type': 'ListItem', position: i + 1, name: t, ...(h ? { item: `${D}${h}` } : {}) })) });
const faqLD = (faqs) => ({ '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: plain(q), acceptedAnswer: { '@type': 'Answer', text: plain(a) } })) });
const faqHTML = (faqs, heading = 'Frequently asked questions') => `<section class="post-faq" id="faq"><h2>${esc(heading)}</h2>${faqs.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(q)}</summary><p>${a}</p></details>`).join('')}</section>`;

function cta(city) {
  const where = city ? ` in ${esc(city.full)}` : '';
  return `<div class="inline-cta"><div><h2>Get your free estimate${where}</h2><p>We visit your home, walk through every room with you and build a cleaning plan made for it. Free estimate, free visit, no commitment.</p></div><div class="ic-actions"><a class="btn btn-white" href="/#estimate">Schedule my free estimate visit</a><a class="btn btn-ghost" href="tel:${site.phone.replace(/-/g, '')}">${PHONE_SVG} Call ${site.phoneDisplay}</a></div></div>`;
}
function gallery(images, svc, city, seed) {
  return `<div class="pics">${images.map((img, i) => {
    const label = IMAGE_LABELS[img] || 'Clean home';
    const kw = svc ? pick(svc.keywords, seed + i) : 'house cleaning';
    const place = city ? city.full : 'Greer, SC';
    return `<figure><img src="/images/${img}" alt="${esc(`${label} after ${svc ? svc.short.toLowerCase() : 'house cleaning'} by Perfect Services, ${kw} ${place}`)}" loading="lazy" width="600" height="600"><figcaption><strong>${esc(label)}</strong>Perfect Services ${esc(svc ? svc.short.toLowerCase() : 'cleaning')} · serving ${esc(place)}</figcaption></figure>`;
  }).join('')}</div>`;
}
function postCard(p) {
  return `<a class="post-card" href="${postUrl(p)}" data-cat="${esc(p.category)}">
<div class="pc-img"><img src="/images/${p.image}" alt="${esc(p.title)}" loading="lazy"><span class="pc-cat">${esc(p.category)}</span></div>
<div class="pc-body"><h3>${esc(p.title)}</h3><p>${esc(p.description)}</p><span class="pc-meta">${esc(p.readTime || '4 min read')}</span></div></a>`;
}
function relatedPosts({ city, svc, exclude, n = 3 }) {
  const score = (p) => (city && p.city === city.slug ? 2 : 0) + (svc && p.service === svc.slug ? 3 : 0);
  return listPosts.filter((p) => p.slug !== exclude).map((p) => ({ p, s: score(p) }))
    .sort((a, b) => b.s - a.s || (a.p.date < b.p.date ? 1 : -1)).slice(0, n).map((x) => x.p);
}
const svcCard = (s, href, city) => `<a class="card" href="${href}"><img src="/images/${s.images[0]}" alt="${esc(`${s.name}${city ? ` in ${city.full}` : ''} by Perfect Services`)}" loading="lazy"><div><h3>${esc(s.name)}${city ? ` in ${esc(city.name)}` : ''}</h3><p>${esc(s.summary)}</p><span>See ${esc(s.short.toLowerCase())}${city ? ` in ${esc(city.name)}` : ''} →</span></div></a>`;
const cityLinks = (arr, hrefFn, labelFn) => `<ul class="links">${arr.map((c) => `<li><a href="${hrefFn(c)}">${labelFn(c)}<small>${c.isBase ? 'Our home base' : `${c.distRound} mi from Greer · ${esc(c.county)}`}</small></a></li>`).join('')}</ul>`;

function cityFacts(city) {
  return `<dl><dt>County</dt><dd>${esc(city.county)}</dd><dt>ZIP codes</dt><dd>${esc(city.zips.join(', '))}</dd>${city.neighborhoods ? `<dt>Areas we cover</dt><dd>${esc(city.neighborhoods.join(', '))}</dd>` : ''}<dt>Main roads</dt><dd>${esc(city.roads.join(', '))}</dd><dt>From Greer</dt><dd>${city.isBase ? 'Our home base' : `About ${city.distRound} miles ${city.dir}, roughly ${city.drive} minutes`}</dd></dl>`;
}
function localParagraph(city, svc, seed) {
  const s = svc ? svc.short.toLowerCase() : 'house cleaning';
  if (city.isBase) {
    return `Greer is ${city.note}. Perfect Services is based right here in Greer (ZIP ${list(city.zips)}), so our team is usually minutes away from your home, whether you are near ${list(city.roads.slice(0, 2))} or anywhere in ${city.county}.`;
  }
  const v = [
    `${city.name} is ${city.note}. Our Greer-based team is about ${city.distRound} miles away, roughly ${city.drive} minutes via ${city.roads[0]}, and we schedule ${s} visits across ${city.county}, including ZIP code${city.zips.length > 1 ? 's' : ''} ${list(city.zips)}.`,
    `We drive to ${city.full} from our base in Greer, about ${city.distRound} miles to the ${city.dir}. ${city.name} is ${city.note}, and every home we clean there gets the same ${s} checklist and Brazilian attention to detail as our clients next door in Greer.`,
    `Homes in ${city.name} (${list(city.zips)}) are part of our regular service area in ${city.county}. ${cap(city.name)} is ${city.note}. Perfect Services reaches ${city.name} in roughly ${city.drive} minutes from Greer, so booking ${s} here is as easy as anywhere in the Upstate.`,
  ];
  return pick(v, seed);
}
function cityFaqs(city, svc) {
  const s = svc ? svc.short.toLowerCase() : 'house cleaning';
  const near = nearby(city, 4).map((c) => c.name);
  return [
    [`Do you offer ${s} in ${city.full}?`, `Yes. Perfect Services provides ${s} in ${city.name} and across ${city.county}, including ZIP code${city.zips.length > 1 ? 's' : ''} ${list(city.zips)}.`],
    [`How far is ${city.name} from your team?`, city.isBase ? 'Greer is our home base, so we are usually just minutes away.' : `${city.name} is about ${city.distRound} miles ${city.dir} of our base in Greer, roughly ${city.drive} minutes away. We schedule visits there every week.`],
    [`Do you also clean near ${city.name}?`, `Yes. We also serve ${list(near)} and the rest of the Upstate. <a href="/areas/">See all areas we serve</a>.`],
    [`How do I get a cleaning price in ${city.name}?`, `Book a free in-home estimate: fill out our <a href="/#estimate">estimate form</a>, call ${site.phoneDisplay} or text ${site.smsDisplay}. We visit your home in ${city.name}, see the space and build your cleaning plan, with no commitment.`],
  ];
}

// ---------- service hub pages ----------
function buildServices() {
  const items = [['Home', '/'], ['Services', null]];
  write('services/index.html', layout({
    title: 'House Cleaning Services in Greer & the Upstate SC | Perfect Services',
    description: `All Perfect Services cleaning services: ${services.map((s) => s.short.toLowerCase()).join(', ')}. Serving Greer and ${cities.length - 1} nearby communities.`,
    canonical: '/services/', current: 'services', jsonld: [crumbsLD(items)],
    body: `<section class="page-hero"><div class="wrap">${crumbs(items)}<span class="tag">Every clean starts with the details</span><h1>House cleaning services in Greer and the Upstate</h1><p class="sub">From weekly maid service to post-construction cleanup, every service follows the same room-by-room checklist and the Brazilian detail-first method.</p></div></section>
<section class="lp"><div class="wrap"><div class="cards">${services.map((s) => svcCard(s, serviceUrl(s))).join('')}</div></div></section>
<section class="lp alt"><div class="wrap"><h2>Find your city</h2>${cityLinks(cities, cityUrl, (c) => `Cleaning services ${esc(c.full)}`)}</div></section>
<section class="lp"><div class="wrap">${cta()}</div></section>`,
  }), { priority: 0.8 });

  services.forEach((svc, si) => {
    const seed = hash(svc.slug);
    const items2 = [['Home', '/'], ['Services', '/services/'], [svc.name, null]];
    const faqs = svc.faqs.map(([q, a]) => [fill(q), fill(a)]);
    const rel = relatedPosts({ svc });
    write(`services/${svc.slug}/index.html`, layout({
      title: svc.slug === 'commercial-office-cleaning' ? 'Commercial Cleaning Services & Office Cleaning | Greer, SC' : `${svc.name} Greer, SC | Free In-Home Estimate | Perfect Services`,
      description: fitDescParts(`${svc.short} across Greer, Greenville and the Upstate, ${STARS}.`, PITCH[svc.slug], `Free in-home estimate: ${TEL}.`, `Free estimate, no commitment.`),
      canonical: serviceUrl(svc), image: svc.images[0], current: 'services',
      jsonld: [{ '@type': 'Service', name: svc.name, serviceType: svc.name, description: svc.summary, provider: BUSINESS, areaServed: cities.map((c) => ({ '@type': 'City', name: c.full })), url: `${D}${serviceUrl(svc)}` }, crumbsLD(items2), faqLD(faqs)],
      body: `<section class="page-hero"><div class="wrap">${crumbs(items2)}<span class="tag">${esc(svc.category)}</span><h1>${svc.slug === 'commercial-office-cleaning' ? 'Commercial cleaning services and office cleaning in Greer, Greenville &amp; Spartanburg' : `${esc(svc.name)} in Greer and the Upstate`}</h1><p class="sub">${esc(svc.summary)}</p><div class="hero-actions"><a class="btn btn-white" href="/#estimate">Get my free estimate</a><a class="btn btn-ghost" href="tel:${site.phone.replace(/-/g, '')}">${PHONE_SVG} ${site.phoneDisplay}</a></div></div></section>
<section class="lp"><div class="wrap cols"><div class="prose">${svc.intro.map((p) => `<p>${esc(p)}</p>`).join('')}${svc.slug === 'commercial-office-cleaning' ? `<h2>Office cleaning and business cleaning near you</h2>
<p>Looking for office cleaning services, a business cleaning company or janitorial help near Greer? Perfect Services cleans offices, small businesses and commercial spaces across Greer, Greenville, Spartanburg, Simpsonville, Taylors and Mauldin. We work before opening or after closing, follow a written checklist for your space and start with a free on-site estimate, so you know the plan before the first visit.</p>
<p>See the page for your city: ${coreByVol().map((c) => `<a href="${cityServiceUrl(c, svc)}">commercial cleaning in ${esc(c.name)}</a>`).join(', ')}.</p>` : ''}<h2>What's included</h2><ul class="chk">${svc.includes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><h2>Who it's for</h2><ul>${svc.idealFor.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
<aside class="side-facts"><h3>${esc(svc.name)} at a glance</h3><dl><dt>Service area</dt><dd>Greer + ${cities.length - 1} nearby cities</dd><dt>Estimate</dt><dd>Free, in your home</dd><dt>Method</dt><dd>Brazilian detail-first</dd><dt>Supplies</dt><dd>We bring everything</dd></dl><a class="btn btn-blue" href="/#estimate">Get my free estimate</a></aside></div></section>
<section class="lp alt"><div class="wrap"><h2>Real homes, real results</h2>${gallery(rotate(svc.images, seed, 4), svc, null, seed)}</div></section>
<section class="lp"><div class="wrap prose"><h2>What we look at in your free estimate visit</h2><div class="table-wrap"><table><thead><tr><th>Factor</th><th>Why it matters</th></tr></thead><tbody>${svc.priceFactors.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table></div>${faqHTML(faqs)}${faqMore(svc.slug)}</div></section>
<section class="lp alt"><div class="wrap"><h2>${esc(svc.name)} by city</h2>${cityLinks(coreByVol(), (c) => cityServiceUrl(c, svc), (c) => `${esc(svc.short)} ${esc(c.full)}`)}<p style="margin-top:16px"><a class="blue-link" href="/areas/">See all areas we serve →</a></p></div></section>
<section class="related"><div class="wrap"><h2>${esc(svc.short)} guides</h2><div class="post-grid">${rel.map(postCard).join('')}</div></div></section>
<section class="lp"><div class="wrap">${cta()}</div></section>`,
    }), { priority: 0.8 });
  });
}

// ---------- areas ----------
function buildAreas() {
  const items = [['Home', '/'], ['Areas we serve', null]];
  const groups = [[0, 10], [10, 15], [15, 20], [20, 25], [25, 31]];
  write('areas/index.html', layout({
    title: `Areas We Serve: House Cleaning Within 30 Miles of Greer, SC | Perfect Services`,
    description: `Perfect Services cleans homes and businesses in ${cities.length} communities within 30 miles of Greer, SC, including ${cities.slice(1, 6).map((c) => c.name).join(', ')} and more.`,
    canonical: '/areas/', current: 'areas', jsonld: [crumbsLD(items)],
    body: `<section class="page-hero"><div class="wrap">${crumbs(items)}<span class="tag">Within 30 miles of Greer</span><h1>House cleaning in ${cities.length} Upstate communities</h1><p class="sub">Based in Greer, SC, Perfect Services cleans homes and businesses across Greenville, Spartanburg, Pickens, Anderson and Laurens counties${site.includeNorthCarolina ? ', plus nearby Polk and Henderson counties in North Carolina' : ''}.</p></div></section>
<section class="lp"><div class="wrap">${groups.map(([a, b]) => {
      const g = cities.filter((c) => c.dist >= a && c.dist < b);
      return g.length ? `<div class="dist-group"><h2>${a === 0 ? 'Within 10 miles' : `${a}–${b - 1} miles`} of Greer</h2>${cityLinks(g, cityUrl, (c) => `Cleaning services ${esc(c.full)}`)}</div>` : '';
    }).join('')}</div></section>
<section class="lp alt"><div class="wrap">${cta()}</div></section>`,
  }), { priority: 0.8 });

  cities.forEach((city) => {
    const seed = hash(city.slug);
    const items2 = [['Home', '/'], ['Areas', '/areas/'], [city.full, null]];
    const faqs = shuffle([...cityFaqs(city, null), ...services.slice(0, 3).map((s) => [fill(s.faqs[0][0], city), fill(s.faqs[0][1], city)])], seed);
    const rel = relatedPosts({ city });
    const imgs = shuffle(services.flatMap((s) => s.images.slice(0, 2)).filter((v, i, a) => a.indexOf(v) === i), seed).slice(0, 4);
    write(`areas/${city.slug}/index.html`, layout({
      title: `Cleaning Services in ${city.full} | Free Estimate, 5★`,
      description: fitDescParts(`Cleaning services in ${city.full}, ${STARS}.`, `House, deep, move-out and office cleaning. We bring all supplies.`, `Free in-home estimate: call or text ${TEL}.`, `Free in-home estimate, no commitment.`),
      canonical: cityUrl(city), image: imgs[0], current: 'areas',
      jsonld: [{ '@type': 'Service', name: `Cleaning services in ${city.full}`, serviceType: 'Cleaning services', provider: BUSINESS, areaServed: { '@type': 'City', name: city.full }, url: `${D}${cityUrl(city)}` }, crumbsLD(items2), faqLD(faqs)],
      body: `<section class="page-hero"><div class="wrap">${crumbs(items2)}<span class="tag">${city.isBase ? 'Our home base' : `${city.distRound} miles from Greer`}</span><h1>Cleaning services in ${esc(city.full)}</h1><p class="sub">House cleaning, home cleaning services and commercial cleaning in ${esc(city.name)} from a local, Brazilian-owned cleaning company. Every corner, every visit.</p><ul class="facts"><li>${esc(city.county)}</li><li>ZIP ${esc(city.zips.join(', '))}</li><li>Free in-home estimate</li></ul><div class="hero-actions"><a class="btn btn-white" href="/#estimate">Get my free estimate</a></div></div></section>
<section class="lp"><div class="wrap cols"><div class="prose"><p>${esc(localParagraph(city, null, seed))}</p>${isCore(city) ? `<p>For regular cleaning of your home, see our <a href="${cityServiceUrl(city, services[0])}">house cleaning services in ${esc(city.full)}</a>. This page lists every cleaning service we offer in ${esc(city.name)}.</p>` : ''}<p>${esc(pick(services[0].intro, seed))}</p><h2>Cleaning services in ${esc(city.name)}</h2><p>Choose the service that fits your home or business. Each one has its own checklist, price factors and answers for ${esc(city.name)} clients.</p></div>
<aside class="side-facts"><h3>${esc(city.full)} service area</h3>${cityFacts(city)}<div class="map-box"><iframe title="Map of ${esc(city.full)}" loading="lazy" src="https://maps.google.com/maps?q=${encodeURIComponent(city.full)}&z=12&output=embed"></iframe></div><a class="btn btn-blue" href="/#estimate">Get my free estimate</a></aside></div>
<div class="wrap"><div class="cards">${services.map((s) => (isCore(city) ? svcCard(s, cityServiceUrl(city, s), city) : svcCard(s, serviceUrl(s), null))).join('')}</div></div></section>
${isCore(city) ? `${teamBlock(city, seed)}\n` : ''}<section class="lp alt"><div class="wrap"><h2>Homes we clean around ${esc(city.name)}</h2>${gallery(imgs, null, city, seed)}</div></section>
<section class="lp"><div class="wrap prose">${faqHTML(faqs, `Cleaning FAQ: ${city.full}`)}${faqMore()}</div></section>
<section class="lp alt"><div class="wrap"><h2>Nearby areas we serve</h2>${cityLinks(nearby(city, 9), cityUrl, (c) => `Cleaning services ${esc(c.full)}`)}</div></section>
<section class="related"><div class="wrap"><h2>Cleaning guides for ${esc(city.name)}</h2><div class="post-grid">${rel.map(postCard).join('')}</div><p style="margin-top:24px"><a class="blue-link" href="${cityBlogUrl(city)}">See the ${esc(city.name)} cleaning blog →</a></p></div></section>
<section class="lp"><div class="wrap">${cta(city)}</div></section>`,
    }), { priority: city.dist < 15 ? 0.8 : 0.7 });

    services.forEach((svc) => buildCityService(city, svc));
  });
}

// ---------- search-intent content (from Google search suggestions for the Upstate, Nov 2026) ----------
// What people around Greer type: "house cleaning services <city> sc", "how much does house cleaning cost",
// "house cleaners near me prices", "how long does it take a cleaner to clean a house", "maid service today",
// "is deep cleaning worth it", "what is move out cleaning", "what does post construction cleaning include".
const REVIEWS = [
  { who: 'Douglas Meireles', text: 'I highly recommend Regiane’s work. She is an excellent professional, very dedicated and meticulous. She performs her cleaning tasks with great care and attention to detail.' },
  { who: 'Julie Purkhiser', text: 'Regiani is an exceptional cleaner. Reliable, consistent, and always does a fantastic job. Highly recommend her!' },
  { who: 'Kissilla Sanders', text: 'She pays attention to every little detail, and truly cares about making everything look perfect. My house always felt so clean, fresh, and organized after she finished.' },
];
const SERVICE_DEF = {
  'deep-cleaning': ['Is a deep cleaning worth it?', 'For most homes, yes, at least once or twice a year and before starting recurring service. A deep cleaning removes the build-up on baseboards, grout, cabinet fronts, vents and appliances that regular visits only maintain, so every visit after it is faster and the home stays cleaner longer.'],
  'move-in-move-out-cleaning': ['What is move-out cleaning?', 'A move-out cleaning is a top-to-bottom clean of an empty home: inside cabinets, closets and drawers, inside the fridge and oven, bathrooms, floors, baseboards and switches. It is done so the home is ready for the final walkthrough, the deposit and the next family.'],
  'post-construction-cleaning': ['What does post-construction cleaning include?', 'Removing the fine dust that settles everywhere after a build or remodel: on ledges, inside cabinets and drawers, on vents, fixtures, windows sills and floors, plus sticker and residue removal, so the space is ready to live or work in.'],
  'airbnb-vacation-rental-cleaning': ['How fast can you turn over an Airbnb?', 'We plan turnovers around your check-out and check-in times. Send us your calendar and the size of the unit, and we confirm a turnover window and a checklist that matches your listing.'],
  'commercial-office-cleaning': ['Can you clean our office after hours?', 'Yes. Most offices prefer cleaning before opening or after closing, so the work never gets in the way of your team or customers. Tell us your hours and we build the schedule around them.'],
};
function intentBlocks(city, svc, seed) {
  const s = svc.short.toLowerCase();
  const n = esc(city.name);
  const nearMe = pick([`house cleaners near me`, `a cleaning service near me`, `${s} near me`], seed);
  const keywordLine = pick([
    `Searching for <strong>${esc(s)} in ${n}, ${city.st}</strong>, house cleaning services nearby or ${esc(nearMe)}? Here is exactly how pricing, timing and booking work with Perfect Services in ${n}.`,
    `If you typed "${esc(nearMe)}" from ${n}, this page answers the three questions people ask before they book: how much it costs, how long it takes and how soon we can come.`,
    `Most ${n} homeowners who look for ${esc(s)} want to know the price, the time it takes and the next opening. Here are straight answers for ${n}, ${city.st}.`,
  ], seed);
  return `<p>${keywordLine}</p>
<h2>How much does ${esc(s)} cost in ${n}?</h2>
<p>The price of ${esc(s)} in ${n} depends on the size of the home, the number of bedrooms and bathrooms, how long since the last professional clean and any extras you add. We never quote a blind number over the phone: every home is different, so we build your cleaning plan after a <strong>free in-home estimate</strong>, with no commitment.</p>
<p><strong>How to get your cleaning plan:</strong> use the short form below, call ${site.phoneDisplay} or text ${site.smsDisplay}. We schedule a quick visit to your ${n} home, look at the rooms and the condition, and tell you the price before any work starts. If you want ongoing help, ask about a recurring schedule (weekly, every two weeks or monthly) during the visit.</p>
<h2>How long does ${esc(s)} take?</h2>
<p>It depends on the same factors as the price. A recurring visit in a maintained home is the quickest, while a first-time ${esc(s)} or a home that has not been cleaned in a while takes longer. When we send your price, we also tell you how long the team expects to be at your ${n} home, so you can plan your day.</p>
<h2>Need ${esc(s)} this week in ${n}?</h2>
<p>Our team is based in Greer${city.isBase ? '' : `, about ${city.drive} minutes from ${n}`}. Text or call to schedule your free in-home estimate, and we tell you the next available cleaning date for your ${city.zips[0]} address.</p>`;
}
function teamBlock(city, seed) {
  const revs = rotate(REVIEWS, seed + 1, 2);
  return `<section class="lp" id="team"><div class="wrap cols"><div class="prose">
<h2>Who cleans your ${esc(city.name)} home</h2>
<p>Perfect Services is Regiani and Tony, a Brazilian cleaning team based in Greer, SC. You talk to the team directly, in person, not to a call center.</p>
<p>${city.isBase ? 'Greer is home, so we are usually just minutes away.' : `We drive about ${city.drive} minutes from Greer to ${esc(city.name)} and schedule visits there every week.`} Before the first cleaning, we walk through the rooms with you and write down what matters most in your home.</p>
<h3>What clients say on Google</h3>
${revs.map((r) => `<blockquote class="rv-q"><p>“${esc(r.text)}”</p><cite>${esc(r.who)} · ★★★★★ Google review</cite></blockquote>`).join('')}
<p style="margin-top:16px"><a class="blue-link" href="${site.googleBusinessProfile}" target="_blank" rel="noopener">See all our reviews on Google →</a></p>
</div>
<figure class="team-local"><img src="/images/perfect-services-team.jpg" alt="Regiani and Tony, the Perfect Services cleaning team that serves ${esc(city.full)}" width="768" height="1024" loading="lazy"><figcaption><strong>Regiani and Tony.</strong> Local, Brazilian and in your home in person.</figcaption></figure>
</div></section>`;
}
function bookingBlock(city, svc, seed) {
  const opts = services.map((x) => `<option${x.slug === svc.slug ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  const revs = rotate(REVIEWS, seed, 2);
  return `<section class="lp alt" id="book"><div class="wrap cols"><div class="prose">
<h2>Book ${esc(svc.short.toLowerCase())} in ${esc(city.name)} in 3 steps</h2>
<ol class="steps"><li><span><strong>Send the form (1 minute).</strong> Or call ${site.phoneDisplay} / text ${site.smsDisplay}.</span></li><li><span><strong>We visit your home, free.</strong> We walk through the rooms with you, note what matters most to you and build your cleaning plan.</span></li><li><span><strong>You get your free estimate.</strong> Made for your home, with no commitment. Pick your cleaning day only if you like the plan.</span></li></ol>
<h3 style="margin-top:28px">What you get from the free visit</h3><ul class="chk"><li>A room-by-room cleaning plan for your ${esc(city.name)} ${svc.slug === 'commercial-office-cleaning' ? 'space' : 'home'}</li><li>Your free estimate, made for your home</li><li>How long the team will be at your home</li><li>An honest tip: regular, deep or one-time, whatever your home really needs</li></ul>
<h2 style="margin-top:32px">What clients say</h2>
${revs.map((r) => `<blockquote class="rv-q"><p>“${esc(r.text)}”</p><cite>${esc(r.who)} · ★★★★★ Google review</cite></blockquote>`).join('')}
</div>
${formTag('quote quote-local', 'estimate-local')}
<input type="hidden" name="form-name" value="estimate-local"><input type="hidden" name="page" value="${esc(svc.name)} – ${esc(city.full)}">
<p class="hidden"><label>Leave this empty <input name="company"></label></p>
<h3>Schedule your free estimate visit</h3><p>${esc(city.name)} · takes 1 minute · no commitment</p>
<div class="field"><label for="q-name">Name</label><input id="q-name" name="name" autocomplete="name" required></div>
<div class="field"><label for="q-phone">Phone</label><input id="q-phone" name="phone" type="tel" autocomplete="tel" required></div>
<div class="field"><label for="q-zip">ZIP code</label><input id="q-zip" name="zip" inputmode="numeric" autocomplete="postal-code" value="${esc(city.zips[0])}" required></div>
<div class="field"><label for="q-service">Type of cleaning</label><select id="q-service" name="service">${opts}</select></div>
<div class="field"><label for="q-msg">Bedrooms, bathrooms, best day (optional)</label><textarea id="q-msg" name="message" rows="3"></textarea></div>
<label class="consent"><input type="checkbox" name="consent" required>I agree that Perfect Services may call or text me about this estimate. Message and data rates may apply. Reply STOP to opt out.</label>
<button class="btn btn-blue" type="submit">Schedule my free estimate visit</button>
<p class="after">Next: we call or text you to pick a visit time that works for you. No pressure.</p>
</form></div></section>`;
}

// Room-by-room checklist (same items as services.json, grouped by room), like the top-ranked local pages.
const ROOMS = [
  ['Kitchen', /kitchen|appliance|stovetop|oven|fridge|refrigerator|microwave|range hood|backsplash|cabinet|dishes|break room/i],
  ['Bathrooms', /bath|toilet|shower|tub|vanity|restroom|grout/i],
  ['Bedrooms and closets', /\bbeds?\b|bedroom|closet|linens/i],
];
function roomChecklist(items) {
  const groups = ROOMS.map(([name]) => [name, []]);
  const rest = [];
  items.forEach((x) => { const k = ROOMS.findIndex(([, re]) => re.test(x)); (k >= 0 ? groups[k][1] : rest).push(x); });
  const all = [...groups, ['Whole home', rest]].filter(([, list]) => list.length);
  if (all.length < 2) return `<ul class="chk">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return all.map(([name, list]) => `<h3>${esc(name)}</h3><ul class="chk">${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`).join('');
}
function buildCityService(city, svc) {
  const seed = hash(`${city.slug}|${svc.slug}`);
  const kw = rotate(svc.keywords, seed);
  const items = [['Home', '/'], ['Areas', '/areas/'], [city.full, cityUrl(city)], [svc.name, null]];
  const sLow = svc.short.toLowerCase();
  const intentFaqs = [
    [`How much does ${sLow} cost in ${city.name}?`, `It depends on the size of your home, the number of bedrooms and bathrooms, and how long since the last professional clean. We build your cleaning plan after a free in-home estimate: request it with the form on this page, call ${site.phoneDisplay} or text ${site.smsDisplay}. No commitment.`],
    [`How long does ${sLow} take?`, `A maintained home takes less time than a first-time or overdue clean. With your price, we also tell you how long the team expects to be at your ${city.name} home.`],
    [`Can I book ${sLow} this week in ${city.name}?`, `Often, yes. Text or call ${site.phoneDisplay} and we tell you the next available opening for your ${city.zips[0]} address.`],
    ...(SERVICE_DEF[svc.slug] ? [SERVICE_DEF[svc.slug]] : []),
  ];
  // City pages keep only 2 of the service FAQs (the full list lives on the service hub and /faq/), so the
  // Greenville, Spartanburg and Greer versions of one service stop sharing most of their text (Siteliner, Dec 2026).
  const faqs = [...intentFaqs.slice(0, 2), ...shuffle([...rotate(svc.faqs, seed, 2).map(([q, a]) => [fill(q, city), fill(a, city)]), ...cityFaqs(city, svc).slice(0, 3), ...intentFaqs.slice(2)], seed)];
  const rel = relatedPosts({ city, svc });
  const imgs = rotate(svc.images, seed, 4);
  const coreHouse = isCore(city) && svc.slug === 'house-cleaning';
  const h1 = coreHouse ? `House Cleaning Services in ${city.full}` : pick([`${svc.name} in ${city.full}`, `${titleCase(svc.keywords[0])} in ${city.full}`, `${svc.name} for ${city.name} homes`], seed);
  const audience = pick(['homeowners', 'families', 'clients', 'residents'], seed);
  const others = services.filter((s) => s.slug !== svc.slug);
  const titleKw = titleCase(svc.keywords[0]);
  // Saramin-style consolidation: only the core cities keep an indexable page per service. Elsewhere the page
  // stays for visitors (it has the form) but is noindex and out of the sitemap, so Google sees one official
  // page per service instead of dozens of near-identical copies.
  const core = !site.coreCities || site.coreCities.includes(city.slug);
  write(`areas/${city.slug}/${svc.slug}/index.html`, layout({
    robots: core ? '' : 'noindex, follow',
    // Long city names (Greenville, Spartanburg, Simpsonville) pass 60 characters with ", 5★" and fitTitle would drop the
    // whole suffix, losing the free-estimate promise on the pages with the most impressions. Keep "Free Estimate" then.
    title: coreHouse ? (`House Cleaning Services in ${city.full} | Free Estimate, 5★`.length <= TITLE_MAX ? `House Cleaning Services in ${city.full} | Free Estimate, 5★` : `House Cleaning Services in ${city.full} | Free Estimate`) :`${titleKw} ${city.full} | ${pick(['Free In-Home Estimate', '5★ Google Reviews', 'Brazilian Detail, 5★'], seed)} | Perfect Services`,
    description: fitDescParts(`${svc.short} in ${city.full}, ${STARS}.`, PITCH[svc.slug], `Free in-home estimate: ${TEL}.`, `Free estimate, no commitment.`),
    canonical: cityServiceUrl(city, svc), image: imgs[0], current: 'areas',
    jsonld: [{ '@type': 'Service', name: `${svc.name} in ${city.full}`, serviceType: svc.name, description: svc.summary, provider: BUSINESS, areaServed: { '@type': 'City', name: city.full }, url: `${D}${cityServiceUrl(city, svc)}` }, crumbsLD(items), faqLD(faqs)],
    body: `<section class="page-hero"><div class="wrap">${crumbs(items)}<span class="tag">${esc(svc.category)} · ${esc(city.name)}</span><h1>${esc(h1)}</h1><p class="sub">${coreHouse ? `Home cleaning services in ${esc(city.name)} from a local cleaning company: recurring, deep and move-out residential cleaning. ` : ''}${esc(svc.summary)} Serving ${esc(city.name)} and ${esc(city.county)} from our base in Greer.</p><ul class="facts"><li>ZIP ${esc(city.zips.join(', '))}</li><li>${city.isBase ? 'Local Greer team' : `${city.distRound} mi from Greer`}</li><li>Free in-home estimate</li>${isCore(city) ? '<li>Locally owned in Greer</li><li>We bring all supplies</li><li><a href="/awards/" style="color:inherit">Best Cleaners in Greer award, Nov 2026</a></li>' : ''}</ul><div class="hero-actions"><a class="btn btn-white" href="#book">Get my free estimate</a><a class="btn btn-ghost" href="tel:${site.phone.replace(/-/g, '')}">${PHONE_SVG} ${site.phoneDisplay}</a></div></div></section>
<section class="lp"><div class="wrap cols"><div class="prose">
<p>${esc(pick(svc.intro, seed))}</p>
<p>${esc(localParagraph(city, svc, seed >> 3))}</p>
${city.neighborhoods && isCore(city) ? `<p>Our ${esc(sLow)} service area in ${esc(city.name)} covers ${esc(list(city.neighborhoods))}, plus the rest of ZIP code${city.zips.length > 1 ? 's' : ''} ${esc(list(city.zips))}. If you are not sure we reach your street, text ${site.smsDisplay} with your address and we let you know.</p>` : ''}
<p>${esc(svc.short)} in ${esc(city.name)} is done by Regiani and Tony, the Brazilian team behind Perfect Services, ${city.isBase ? 'based right here in Greer' : `based about ${city.drive} minutes away in Greer`}. Every visit follows a written checklist, and the free in-home estimate is where we plan it with you.</p>
<p>${pairParagraph(city, svc, seed)}</p>
${coreHouse && (vol(city) >= 100 || city.isBase) ? `<h2>House cleaners and weekly maid service in ${esc(city.name)}</h2>
<p>Whether you search for house cleaners, a maid service or a cleaning company in ${esc(city.name)}, most people want the same thing: a trusted team that cleans the house on a schedule. With Perfect Services it is one service: recurring house cleaning (weekly, every two weeks or monthly) done by Regiani and Tony, plus deep cleaning and move-out cleaning when you need them. We bring all supplies, follow a written room-by-room checklist and start with a free in-home estimate in ${esc(city.name)}.</p>` : ''}
<h2>What our ${esc(svc.short.toLowerCase())} in ${esc(city.name)} includes</h2>${isCore(city) ? roomChecklist(svc.includes) : `<ul class="chk">${shuffle(svc.includes, seed).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`}
<h2>Why ${esc(city.name)} ${audience} choose Perfect Services</h2><ul>
<li><strong>Brazilian detail-first method.</strong> Every surface is hand-wiped, including the edges, corners and baseboards a rushed clean skips.</li>
<li><strong>${city.isBase ? 'Based right here in Greer.' : `A local team ${city.distRound} miles away.`}</strong> ${city.isBase ? 'We are your neighbors, not a call center.' : `We drive to ${esc(city.name)} from Greer every week, roughly ${city.drive} minutes away.`}</li>
<li><strong>Free in-home estimate.</strong> We visit, see the space and give you a free estimate made for it, with no commitment.</li>
<li><strong>Built for ${esc(svc.idealFor[seed % svc.idealFor.length].charAt(0).toLowerCase() + svc.idealFor[seed % svc.idealFor.length].slice(1))}.</strong> ${esc(svc.name)} is planned around how you actually use your space.</li>
</ul></div>
<aside class="side-facts"><h3>${esc(svc.short)} in ${esc(city.full)}</h3>${cityFacts(city)}<a class="btn btn-blue" href="#book">Get my free ${esc(city.name)} estimate</a><a class="side-phone" style="color:var(--blue)" href="tel:${site.phone.replace(/-/g, '')}">or call ${site.phoneDisplay}</a></aside></div></section>
<section class="lp alt"><div class="wrap"><h2>${esc(svc.short)} results from our team</h2>${gallery(imgs, svc, city, seed)}</div></section>
<section class="lp"><div class="wrap prose">${intentBlocks(city, svc, seed)}
<h3>What we look at when we visit for ${esc(sLow)} in ${esc(city.name)}</h3>
<p>At your ${esc(city.name)} ${svc.slug === 'commercial-office-cleaning' ? 'space' : 'home'} we check ${esc(list(svc.priceFactors.map(([a]) => a.toLowerCase())))}. The full breakdown of each factor is on our <a href="${serviceUrl(svc)}">${esc(svc.name.toLowerCase())} page</a>.</p>
</div></section>
${bookingBlock(city, svc, seed)}
<section class="lp"><div class="wrap prose">
${faqHTML(faqs, `${svc.short} FAQ: ${city.full}`)}${faqMore(svc.slug)}</div></section>
<section class="lp alt"><div class="wrap"><h2>More cleaning services in ${esc(city.name)}</h2><ul class="links">${others.map((s) => `<li><a href="${cityServiceUrl(city, s)}">${esc(s.name)}<small>${esc(city.full)}</small></a></li>`).join('')}<li><a href="${cityUrl(city)}">All services in ${esc(city.name)}<small>${esc(city.county)}</small></a></li></ul>
<h2 style="margin-top:48px">${esc(svc.short)} near ${esc(city.name)}</h2>${cityLinks(nearby(city, 6), (c) => linkCityService(c, svc), (c) => `${esc(svc.short)} ${esc(c.full)}`)}</div></section>
<section class="related"><div class="wrap"><h2>${esc(svc.short)} guides for ${esc(city.name)}</h2><div class="post-grid">${rel.map(postCard).join('')}</div><p style="margin-top:24px"><a class="blue-link" href="${cityBlogUrl(city)}">More from the ${esc(city.name)} cleaning blog →</a></p></div></section>`,
  }), { priority: city.dist < 15 ? 0.7 : 0.6, sitemap: core });
}

// ---------- blog ----------
// Saramin-style consolidation of the blog: formula articles (one per ZIP code, per highway, per pollen season)
// repeat the same text with one word changed. Google crawled them and chose not to index them, so they stay
// online for visitors but are noindex and out of the sitemap. Real guides keep being indexed.
const THIN_POST = THIN_RE;
// Calls to action inside the article: one right under the intro (first screen) and one every few sections,
// with different wording each time, so a reader never has to scroll back up to ask for a price.
const MID_CTA = [
  (w, s) => [`Want this done for you${w}?`, `We come to your place, see the rooms and build a ${s} plan around them. Free estimate, no commitment.`, 'Schedule my free visit'],
  (w, s, place) => [`Every ${place} is different${w}`, `That is why we visit first. We see your ${place}, listen to what matters to you and give you a free estimate made for it.`, 'Get my free estimate'],
  (w) => [`Booking this week${w}?`, `Call or text and we set up your free estimate visit. 5★ on Google, and we bring all the supplies.`, 'Pick my visit time'],
];
function midCta(city, svc, k) {
  const w = city ? ` in ${esc(city.name)}` : '';
  const sLow = svc ? esc(svc.short.toLowerCase()) : 'house cleaning';
  const place = svc && svc.slug === 'commercial-office-cleaning' ? 'office' : 'home';
  const [h, p, b] = MID_CTA[k % MID_CTA.length](w, sLow, place);
  const href = city && svc ? `${linkCityService(city, svc)}${isCore(city) ? '#book' : '#estimate'}` : '/#estimate';
  return `<aside class="mid-cta"><div><p class="mc-h">${h}</p><p>${p}</p></div><div class="mc-actions"><a class="btn btn-blue" href="${href}">${b}</a><a class="mc-tel" href="tel:${site.phone.replace(/-/g, '')}">or call ${site.phoneDisplay}</a></div></aside>`;
}
function withMidCtas(html, city, svc, seed) {
  let n = 0; let k = seed % MID_CTA.length;
  // Before the 2nd, 4th, 7th... <h2>: never stacked next to the end-of-article CTA.
  const total = (html.match(/<h2[\s>]/g) || []).length;
  return html.replace(/<h2[\s>]/g, (m) => {
    n += 1;
    const put = (n === 2 || (n >= 4 && (n - 4) % 3 === 0)) && n < total;
    return put ? `${midCta(city, svc, k++)}\n${m}` : m;
  });
}
function buildPosts() {
  posts.filter((p) => !p.legacy).forEach((p) => {
    const city = cityBySlug[p.city];
    const svc = serviceBySlug[p.service];
    const ids = [];
    const html = withMidCtas(autoLink(String(p.html), { city, svc }), city, svc, hash(p.slug))
      // links written inside articles: send readers to indexable pages only
      .replace(/href="\/areas\/([a-z-]+)\/([a-z-]+)\/"/g, (m, c, sv) => (cityBySlug[c] && !isCore(cityBySlug[c]) ? `href="/areas/${c}/"` : m))
      .replace(/href="\/blog\/([a-z0-9-]+?)(?:\.html)?"/g, (m, sl) => (isThinSlug(sl) ? `href="${svc ? serviceUrl(svc) : '/blog'}"` : m)).replace(/<h2(\s[^>]*)?>(.*?)<\/h2>/g, (m, attrs = '', inner) => {
      const idm = /id="([^"]+)"/.exec(attrs);
      const id = idm ? idm[1] : slugify(plain(inner)).slice(0, 50);
      ids.push([id, plain(inner)]);
      return idm ? m : `<h2 id="${id}"${attrs}>${inner}</h2>`;
    });
    const items = [['Home', '/'], ['Blog', '/blog'], ...(city ? [[city.full, cityBlogUrl(city)]] : []), [p.title, null]];
    const faqs = p.faqs || [];
    const rel = relatedPosts({ city, svc, exclude: p.slug });
    const words = plain(p.html).split(/\s+/).length;
    // Articles for cities outside the core list are the same template with another city name (25 copies of one
    // article). Search Console (Dec 2026) showed them at positions 50-90, pulling signals away from the pages
    // with the most search volume, so they stay online for visitors but leave the index.
    const thin = THIN_POST.test(p.slug) || (city && !isCore(city));
    write(`blog/${p.slug}.html`, layout({
      robots: thin ? 'noindex, follow' : '',
      title: `${p.title} | Perfect Services`, description: p.description, canonical: postUrl(p), image: p.image, current: 'blog', type: 'article',
      jsonld: [{ '@type': 'BlogPosting', headline: p.title, description: p.description, image: `${D}/images/${p.image}`, datePublished: p.date, dateModified: p.updated || p.date, author: { '@type': 'Organization', name: 'Perfect Services' }, publisher: BUSINESS, keywords: p.keywords || '', articleSection: p.category, wordCount: words, mainEntityOfPage: `${D}${postUrl(p)}`, ...(city ? { about: { '@type': 'City', name: city.full } } : {}) }, crumbsLD(items), ...(faqs.length ? [faqLD(faqs)] : [])],
      body: `<div class="post-head"><div class="wrap">${crumbs(items)}<span class="tag">${esc(p.category)}${city ? ` · ${esc(city.name)}` : ''}</span><h1>${esc(p.h1 || p.title)}</h1><p class="post-dek">${esc(p.description)}</p><div class="post-meta"><img src="/images/logo.png" alt=""><span><strong>Perfect Services Team</strong><br><time datetime="${p.date}">${new Date(`${p.date}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</time> · ${esc(p.readTime)}</span></div></div></div>
<div class="wrap post-cover"><img src="/images/${p.image}" alt="${esc(`${IMAGE_LABELS[p.image] || 'Clean home'}, ${p.keywords || p.title} - Perfect Services`)}"></div>
<div class="wrap post-layout"><article class="prose">
${p.takeaways && p.takeaways.length ? `<div class="takeaways"><h2>Key takeaways</h2><ul>${p.takeaways.map((t) => `<li>${t}</li>`).join('')}</ul></div>` : ''}
${html}
${cta(city)}
${faqs.length ? faqHTML(faqs) : ''}${faqMore(p.service)}
</article>
<aside class="post-side">${ids.length ? `<div class="side-box toc"><h3>In this article</h3><ol>${ids.map(([id, t]) => `<li><a href="#${id}">${esc(t)}</a></li>`).join('')}${faqs.length ? '<li><a href="#faq">FAQ</a></li>' : ''}</ol></div>` : ''}
${city && svc ? `<div class="side-box"><h3>${esc(svc.short)} in ${esc(city.name)}</h3><p style="font-size:.93rem;color:var(--muted);margin-bottom:12px">${esc(svc.summary)}</p><a class="blue-link" href="${linkCityService(city, svc)}">See ${esc(svc.short.toLowerCase())} in ${esc(city.name)} →</a></div>` : ''}
<div class="side-box side-cta"><h3>Need it done for you?</h3><p>We visit${city ? ` your ${esc(city.name)} home` : ' your home'} and build your cleaning plan. Free estimate, no commitment.</p><a class="btn btn-blue" href="${city && svc && isCore(city) ? `${cityServiceUrl(city, svc)}#book` : '/#estimate'}">Schedule my free visit</a><a class="side-phone" href="tel:${site.phone.replace(/-/g, '')}">or call ${site.phoneDisplay}</a></div></aside></div>
<section class="related"><div class="wrap"><h2>Keep reading</h2><div class="post-grid">${rel.map(postCard).join('')}</div></div></section>`,
    }), { priority: 0.6, lastmod: p.updated || p.date, sitemap: !thin });
  });
  // legacy posts are already HTML; add them to the sitemap
  posts.filter((p) => p.legacy).forEach((p) => urls.push({ loc: `${D}${postUrl(p)}`, priority: 0.6, lastmod: p.date }));
}

function buildBlogIndex() {
  const cats = [...new Set(posts.map((p) => p.category))];
  const [feat, ...rest] = listPosts;
  write('blog.html', layout({
    title: 'House Cleaning Tips & Guides for Greer and the Upstate SC | Perfect Services Blog',
    description: 'Expert house cleaning guides for Greer and the Upstate: prices, deep cleaning, move-out checklists, maid service, Airbnb, post-construction and commercial cleaning.',
    canonical: '/blog', current: 'blog',
    jsonld: [{ '@type': 'Blog', name: 'Perfect Services Cleaning Blog', url: `${D}/blog`, publisher: BUSINESS, blogPost: listPosts.slice(0, 50).map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${D}${postUrl(p)}`, datePublished: p.date })) }],
    body: `<section class="blog-hero"><div class="wrap bh-grid">
<div><span class="tag">Perfect Services blog</span><h1>House cleaning guides for Upstate SC homes</h1><p>Checklists, prices and honest advice from a Brazilian cleaning team in Greer, written for homeowners, renters, hosts and small businesses in ${cities.length} Upstate communities.</p><div class="hero-actions"><a class="btn btn-white" href="/#estimate">Get my free estimate</a><a class="btn btn-ghost" href="/faq/">Read the FAQ</a></div></div>
<div class="bh-stats"><div><b>${listPosts.length}</b><span>cleaning guides</span></div><div><b>${cities.length}</b><span>city blogs</span></div>${site.googleBusinessProfile ? `<a href="${site.googleBusinessProfile}" target="_blank" rel="noopener" style="text-decoration:none;color:#fff"><div><b>★★★★★</b><span>Google reviews</span></div></a>` : '<div><b>Free</b><span>in-home estimates</span></div>'}</div>
</div></section>
<section class="blog-list"><div class="wrap">
<div class="featured">${postCard(feat).replace('class="post-card"', 'class="post-card big"')}</div>
<div class="chips" role="group" aria-label="Filter by topic"><button class="chip" aria-pressed="true" data-f="all">All guides</button>${cats.map((c) => `<button class="chip" aria-pressed="false" data-f="${esc(c)}">${esc(c)}</button>`).join('')}</div>
<div class="post-grid" id="grid">${[feat, ...rest].map(postCard).join('')}</div>
<div style="margin-top:64px"><h2>Cleaning blog by city</h2><p class="lead" style="margin-bottom:24px">Local guides for every community we serve.</p>${cityLinks(cities, cityBlogUrl, (c) => `${esc(c.name)} cleaning blog`)}</div>
</div></section>
<section class="blog-cta"><div class="wrap"><div><h2>Rather have it done for you?</h2><p>Perfect Services cleans homes and businesses in Greer and the Upstate. Free in-home estimate, no commitment.</p></div><div class="ic-actions"><a class="btn btn-white" href="/#estimate">Get my free estimate</a><a class="btn btn-ghost" href="tel:${site.phone.replace(/-/g, '')}">Call ${site.phoneDisplay}</a></div></div></section>
<script>
(function(){var chips=document.querySelectorAll('.chip'),cards=document.querySelectorAll('#grid .post-card'),feat=document.querySelector('.featured');
cards[0].hidden=true;
chips.forEach(function(c){c.addEventListener('click',function(){var f=c.dataset.f;
chips.forEach(function(x){x.setAttribute('aria-pressed',x===c?'true':'false')});
feat.hidden=f!=='all';
cards.forEach(function(k,i){k.hidden = f==='all' ? i===0 : k.dataset.cat!==f});})});})();
</script>`,
  }), { priority: 0.8 });

  cities.forEach((city) => {
    const own = (isCore(city) ? listPosts : posts.filter((p) => !p.legacy)).filter((p) => p.city === city.slug);
    const general = listPosts.filter((p) => p.city !== city.slug).slice(0, Math.max(3, 9 - own.length));
    const items = [['Home', '/'], ['Blog', '/blog'], [`${city.name} blog`, null]];
    write(`blog/${city.slug}/index.html`, layout({
      title: `${city.name} House Cleaning Blog: Tips, Checklists & Prices | Perfect Services`,
      description: trim(`House cleaning tips, checklists and price guides for ${city.full} homeowners, renters, hosts and businesses, from the Perfect Services team in Greer.`, 158),
      canonical: cityBlogUrl(city), current: 'blog', robots: isCore(city) ? '' : 'noindex, follow',
      jsonld: [{ '@type': 'Blog', name: `${city.name} House Cleaning Blog`, url: `${D}${cityBlogUrl(city)}`, publisher: BUSINESS, about: { '@type': 'City', name: city.full }, blogPost: own.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${D}${postUrl(p)}`, datePublished: p.date })) }, crumbsLD(items)],
      body: `<section class="blog-hero"><div class="wrap bh-grid"><div>${crumbs(items)}<span class="tag">${esc(city.county)}</span><h1>${esc(city.name)} house cleaning blog</h1><p>Guides, checklists and cleaning advice for homes and businesses in ${esc(city.full)}${city.isBase ? '' : `, ${city.distRound} miles from our Greer base`}.</p><div class="hero-actions"><a class="btn btn-white" href="${cityUrl(city)}">Cleaning services in ${esc(city.name)}</a></div></div>
<div class="bh-stats"><div><b>${own.length}</b><span>${esc(city.name)} guides</span></div><div><b>${services.length}</b><span>cleaning services</span></div><div><b>Free</b><span>in-home estimates</span></div></div></div></section>
<section class="blog-list"><div class="wrap">
${own.length ? `<h2 style="margin-bottom:24px">Latest from ${esc(city.name)}</h2><div class="post-grid">${own.map(postCard).join('')}</div>` : ''}
<h2 style="margin:${own.length ? '56px' : '0'} 0 24px">${own.length ? 'More cleaning guides' : `Cleaning guides for ${esc(city.name)} homes`}</h2><div class="post-grid">${general.map(postCard).join('')}</div>
<div style="margin-top:56px"><h2>Services in ${esc(city.name)}</h2><ul class="links" style="margin-top:20px">${services.map((s) => `<li><a href="${linkCityService(city, s)}">${esc(s.name)}<small>${esc(city.full)}</small></a></li>`).join('')}</ul></div>
</div></section>`,
    }), { priority: 0.6, sitemap: isCore(city) });
  });
}



// JMR-style award card: testimonial video in the background, award text on the left, seal on the right and a play
// button. Used on the home page (between <!--aw-card--> markers) and on /awards/.
const G_ICO = '<svg class="g-ico" viewBox="0 0 48 48" aria-label="Google review"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
function awardCard(link = true) {
  return `<div class="aw-card aw-play">
      <video class="aw-vid" src="/video/client-testimonial.mp4" poster="/video/client-testimonial.jpg" preload="none" playsinline aria-label="Client testimonial, Perfect Services house cleaning in Greer, SC"></video>
      <div class="aw-shade"></div>
      <div class="aw-copy">
        <span class="aw-kicker">BusinessRate Award</span>
        <p class="aw-big">Best of <b>Greer 2026</b></p>
        <p class="aw-txt">Award winner: Best Cleaners in Greer, South Carolina, November 2026. Based on our Google reviews, not by application or nomination.</p>
        ${link ? '<a class="btn btn-white" href="/awards/">See the award</a>' : '<a class="btn btn-white" href="/#estimate">Get my free estimate</a>'}
      </div>
      <button class="aw-play-btn" type="button" aria-label="Play the client testimonial video"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="#fff"/></svg></button>
      <img class="aw-seal" src="/images/best-cleaners-greer-2026.svg" alt="Best Cleaners in Greer, November 2026, BusinessRate Award winner: Perfect Services Painting &amp; Cleaning" width="320" height="360" loading="lazy">
    </div>
    <script>document.querySelectorAll('.aw-play-btn').forEach(function(b){b.addEventListener('click',function(){var c=b.closest('.aw-play'),v=c.querySelector('video');c.classList.add('playing');v.controls=true;v.play();});});</script>`;
}
// ---------- award page: Best Cleaners in Greer, November 2026 (BusinessRate letter, based on Google reviews) ----------
const AWARD = { name: 'Best Cleaners in Greer', month: 'November 2026', by: 'BusinessRate', seal: 'best-cleaners-greer-2026.svg' };
const RV = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'reviews.json'), 'utf8')); } catch { return { rating: 5, total: 14 }; } })();
function buildAwards() {
  // Institutional page for the BusinessRate award. Keywords (WordStream / Google Ads data, Dec 2026): the city cluster
  // "house cleaning / cleaning company / maid service greer sc" and, in SC, "best cleaning services near me" (110/mo),
  // "best house cleaning companies near me" (110), "local house cleaning services" (70), "professional cleaning company" (50).
  const items = [['Home', '/'], ['Best Cleaners in Greer', null]];
  const seal = (cls = 'aw-seal') => `<img class="${cls}" src="/images/${AWARD.seal}" alt="${AWARD.name}, ${AWARD.month}, ${AWARD.by} Award winner: Perfect Services Painting &amp; Cleaning" width="320" height="360">`;
  const revs = REVIEWS.map((r) => `<figure class="rv"><div class="rv-h"><span class="av" aria-hidden="true">${esc(r.who[0])}</span><div><cite>${esc(r.who)}</cite><span class="stars" aria-label="5 stars">★★★★★</span> <small>Google review</small></div></div><blockquote>${esc(r.text)}</blockquote></figure>`).join('');
  const faqs = [
    ['What award did Perfect Services win?', `Perfect Services Painting &amp; Cleaning was named the ${AWARD.name} for ${AWARD.month} by ${AWARD.by}. The award letter says it was based on verified data from Google Reviews, and that it was earned by customer feedback, not by application or nomination.`],
    ['Why is Perfect Services one of the best house cleaning companies in Greer?', `Clients rate us ${RV.rating.toFixed(1)} stars on Google (${RV.total} reviews). The owners, Regiani and Tony, clean the homes themselves with a Brazilian detail-first method: every surface is hand-wiped, including the baseboards, door frames and corners a rushed clean skips.`],
    ['Do you only clean in Greer?', `No. Greer is our home base and where the award was given. The same team offers house cleaning in Greenville, Spartanburg, Simpsonville, Taylors, Mauldin and other Upstate communities within about 30 miles.`],
    ['Is Perfect Services a local cleaning company?', 'Yes. We are a locally owned, Brazilian-owned cleaning company based in Greer, SC. You talk to the owners directly, not to a call center or a franchise office.'],
    ['How do I book the award-winning team?', `Request a free in-home estimate with the form on our home page, call ${site.phoneDisplay} or text ${site.smsDisplay}. We visit, walk through your home with you and build a cleaning plan made for it, with no commitment.`],
  ];
  write('awards/index.html', layout({
    title: 'Best House Cleaning in Greer, SC | Award-Winning Cleaners',
    description: 'Named the Best Cleaners in Greer (Nov 2026, BusinessRate) from verified Google reviews. 5-star, local, Brazilian-owned house cleaning. Free estimate.',
    canonical: '/awards/', image: 'best-cleaners-greer-2026-post-4x3.jpg', current: 'award',
    jsonld: [{ '@type': 'AboutPage', name: `Best Cleaners in Greer, SC: ${AWARD.month} award`, url: `${D}/awards/`, about: BUSINESS, mainEntity: BUSINESS, primaryImageOfPage: `${D}/images/${AWARD.seal}`, image: [`${D}/images/best-cleaners-greer-2026-award-letter.jpg`, `${D}/images/perfect-services-team.jpg`] }, crumbsLD(items), faqLD(faqs)],
    body: `<section class="aw-hero"><div class="wrap"><div>${crumbs(items)}<span class="aw-kicker" style="display:block;margin-top:18px">${AWARD.by} Award · ${AWARD.month}</span><h1>Best Cleaners in Greer, SC</h1><p class="sub">Perfect Services Painting &amp; Cleaning was named the Best Cleaners in Greer for ${AWARD.month}, based on verified data from our Google reviews. Award-winning, local house cleaning by Regiani and Tony, earned by what our clients say, not by application or nomination.</p><ul class="facts"><li>${RV.rating.toFixed(1)}★ on Google (${RV.total} reviews)</li><li>Locally owned in Greer</li><li>Free in-home estimate</li></ul><div class="hero-actions"><a class="btn btn-white" href="/#estimate">Get my free estimate</a><a class="btn btn-ghost" href="tel:${site.phone.replace(/-/g, '')}">${PHONE_SVG} ${site.phoneDisplay}</a></div></div>${seal()}</div></section>
<section class="lp"><div class="wrap">
<h2>An award earned by real Google reviews</h2>
<p class="lead">BusinessRate scores local businesses from verified Google review data. In ${AWARD.month} it named Perfect Services the best cleaning company in Greer, our home base.</p>
<div class="aw-facts"><div><b>${RV.rating.toFixed(1)} ★</b>Average rating from ${RV.total} Google reviews, the data the award is based on.</div><div><b>Greer, SC</b>The award compares cleaning companies in Greer, where Regiani and Tony live and work.</div><div><b>${AWARD.month}</b>Awarded by ${AWARD.by}, by letter to Perfect Services Painting &amp; Cleaning.</div></div>
</div></section>
<section class="lp alt"><div class="wrap cols"><div class="prose">
<h2>The award letter</h2>
<p>This is the letter we received from ${AWARD.by}: “Perfect Services Painting &amp; Cleaning has been named the Best Cleaners in Greer for November 2026, an honor based on verified data from Google Reviews.”</p>
<p>The letter also says it best: the award was earned “not by application or nomination, but by the authentic feedback of your own customers.” Every one of those reviews came from a real home we cleaned.</p>
<p><a class="blue-link" href="${site.googleBusinessProfile}" target="_blank" rel="noopener">Read the Google reviews behind the award →</a></p>
</div><figure class="team-local aw-letter"><img src="/images/best-cleaners-greer-2026-award-letter.jpg" alt="BusinessRate award letter naming Perfect Services Painting &amp; Cleaning the Best Cleaners in Greer for November 2026" width="834" height="948" loading="lazy"><figcaption><strong>BusinessRate award letter.</strong> Best Cleaners in Greer, ${AWARD.month}.</figcaption></figure></div></section>
<section class="lp"><div class="wrap cols"><div class="prose">
<h2>Local, professional house cleaning by the owners</h2>
<p>Perfect Services is Regiani and Tony, a Brazilian-owned, local cleaning company based in Greer. There is no franchise office and no rotating crew: the owners clean your home, and you talk to them directly.</p>
<p>Our Brazilian detail-first method is the reason clients write about us. Every surface is hand-wiped, including the baseboards, door frames, behind the toilet and the corners a rushed clean skips. Every visit follows a written room-by-room checklist, and we bring all supplies.</p>
<ul class="aw-list"><li><a href="/areas/greer-sc/house-cleaning/">Recurring house cleaning</a> (weekly, every two weeks or monthly)</li><li><a href="/services/deep-cleaning/">Deep cleaning</a> and <a href="/services/move-in-move-out-cleaning/">move-in and move-out cleaning</a></li><li><a href="/services/airbnb-vacation-rental-cleaning/">Airbnb turnovers</a> and <a href="/services/commercial-office-cleaning/">office cleaning</a></li></ul>
</div><figure class="team-local"><img src="/images/perfect-services-team.jpg" alt="Regiani and Tony, the award-winning Perfect Services house cleaning team in Greer, SC" width="768" height="1024" loading="lazy"><figcaption><strong>Regiani and Tony.</strong> Best Cleaners in Greer, ${AWARD.month}.</figcaption></figure></div></section>
<section class="aw"><div class="wrap">
<div class="aw-head"><h2 class="aw-title"><span>What clients say</span><b>after the job is done</b></h2><a class="aw-rating" href="${site.googleBusinessProfile}" target="_blank" rel="noopener"><b>${RV.rating.toFixed(1)}</b><span><span class="stars" aria-label="5 out of 5 stars">★★★★★</span><small>${RV.total} reviews on Google</small></span></a></div>
${awardCard(false)}
<div class="aw-row aw-row3">${REVIEWS.map((r) => `<figure class="rv">${G_ICO}<div class="rv-h"><span class="av" aria-hidden="true">${esc(r.who[0])}</span><div><cite>${esc(r.who)}</cite><span class="stars" aria-label="5 stars">★★★★★</span> <small>Google review</small></div></div><blockquote>${esc(r.text)}</blockquote></figure>`).join('')}</div>
</div></section>
<section class="lp"><div class="wrap"><h2>Award-winning cleaning services near you</h2><p class="lead">The award is for Greer, our home base. The same team, checklist and method serve these Upstate cities every week, ordered by how many people search for house cleaning there.</p><ul class="aw-cities">${coreByVol().map((c) => `<li><a href="${cityServiceUrl(c, services[0])}">House cleaning in ${esc(c.full)}<small>${c.isBase ? 'Our home base' : `${c.distRound} miles from Greer`}</small></a></li>`).join('')}</ul><p style="margin-top:16px"><a class="blue-link" href="/areas/">See all ${cities.length} areas we serve →</a></p></div></section>
<section class="lp alt"><div class="wrap prose">${faqHTML(faqs, 'Questions about the award')}</div></section>
<section class="lp"><div class="wrap">${cta()}</div></section>`,
  }), { priority: 0.8 });
}
// ---------- FAQ hub ----------
function buildFaq() {
  const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  let general = [];
  try {
    const ld = JSON.parse(index.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    general = ld['@graph'].find((x) => x['@type'] === 'FAQPage').mainEntity.map((q) => [q.name, q.acceptedAnswer.text]);
  } catch { general = []; }
  const items = [['Home', '/'], ['FAQ', null]];
  const groups = services.map((s) => {
    const fromPosts = posts.filter((p) => p.service === s.slug).flatMap((p) => (p.faqs || []).map(([q, a]) => [q, `${a} <a href="${postUrl(p)}">Read: ${esc(p.title)}</a>`]));
    const seen = new Set();
    const all = [...s.faqs.map(([q, a]) => [fill(q), `${fill(a)} <a href="${serviceUrl(s)}">See ${esc(s.short.toLowerCase())}</a>`]), ...fromPosts]
      .filter(([q]) => (seen.has(q) ? false : seen.add(q)));
    return { s, all: all.slice(0, 14) };
  });
  const allFaqs = [...general, ...groups.flatMap((g) => g.all)];
  write('faq/index.html', layout({
    title: 'House Cleaning FAQ: Prices, Services & Areas | Perfect Services Greer SC',
    description: 'Answers about house cleaning prices, deep cleaning, move-out, Airbnb, post-construction and office cleaning, and the areas Perfect Services serves around Greer, SC.',
    canonical: '/faq/', current: 'faq', jsonld: [crumbsLD(items), faqLD(allFaqs)],
    body: `<section class="page-hero"><div class="wrap">${crumbs(items)}<span class="tag">Answers before you book</span><h1>House cleaning FAQ</h1><p class="sub">Prices, services, scheduling and the ${cities.length} communities we serve around Greer, SC. Still have a question? Text ${site.smsDisplay}.</p></div></section>
<section class="lp"><div class="wrap prose">
<div class="faq-group">${faqHTML(general, 'General questions')}</div>
${groups.map((g) => `<div class="faq-group" id="${g.s.slug}">${faqHTML(g.all, `${g.s.name} questions`).replace('id="faq"', '')}</div>`).join('')}
<div class="faq-group"><h2>Questions about your city</h2><p>Each city page has answers about ZIP codes, travel time and local services:</p></div>
</div><div class="wrap">${cityLinks(cities, (c) => `${cityUrl(c)}#faq`, (c) => `${esc(c.full)} FAQ`)}</div></section>
<section class="lp alt"><div class="wrap">${cta()}</div></section>`,
  }), { priority: 0.7 });
}

// ---------- patch the existing home page and legacy posts ----------
// Hand-written pages: fit the <title>/og:title, trim the description, and add canonical, og:url and og:image when missing.
function fixHead(html, canonical, image) {
  html = html.replace(/<title>([\s\S]*?)<\/title>/, (m, t) => `<title>${esc(fitTitle(t.trim().replace(/&amp;/g, '&')))}</title>`)
    .replace(/(<meta property="og:title" content=")([^"]*)(")/, (m, a, t, b) => `${a}${esc(fitTitle(t.replace(/&amp;/g, '&')))}${b}`)
    .replace(/(<meta (?:name="description"|property="og:description") content=")([^"]*)(")/g, (m, a, d, b) => `${a}${fitDesc(d)}${b}`);
  const add = [];
  if (!/rel="canonical"/.test(html)) add.push(`<link rel="canonical" href="${D}${canonical}">`);
  if (!/property="og:url"/.test(html)) add.push(`<meta property="og:url" content="${D}${canonical}">`);
  if (image && !/property="og:image"/.test(html)) add.push(`<meta property="og:image" content="${D}/images/${image}">`);
  return add.length ? html.replace(/(<meta name="description"[^>]*>)/, `$1\n${add.join('\n')}`) : html;
}

// 404 page: without it Cloudflare Pages answers unknown URLs with the home page and status 200 (a "soft 404").
function build404() {
  write('404.html', layout({
    title: 'Page not found | Perfect Services', description: 'This page does not exist. See our house cleaning services, the areas we serve around Greer, SC, or book a free estimate.',
    canonical: '/404', robots: 'noindex, follow',
    body: `<section class="lp"><div class="wrap" style="text-align:center;padding:60px 0"><h1>Page not found</h1><p>The page you are looking for does not exist or has moved.</p><p><a class="btn btn-blue" href="/#estimate">Get a free estimate</a></p><p><a href="/services/">Our services</a> · <a href="/areas/">Areas we serve</a> · <a href="/blog">Blog</a> · <a href="/">Home</a></p></div></section>`,
  }), { sitemap: false });
}

function patchExisting() {
  const svcMap = { 'Regular house cleaning': 'house-cleaning', 'Deep cleaning': 'deep-cleaning', 'Move-in / move-out cleaning': 'move-in-move-out-cleaning', 'Post-construction cleaning': 'post-construction-cleaning', 'Commercial and office cleaning': 'commercial-office-cleaning' };
  const fixNav = (html, prefix) => (html.includes('/areas/') ? html : html.replace(/(<li><a href="[^"]*#services">Services<\/a><\/li>)/, `$1<li><a href="/areas/">Areas</a></li>`))
    .replace(/<div><h3>Services<\/h3><ul>[\s\S]*?<\/ul><\/div>/, footerServices());

  const ipath = path.join(ROOT, 'index.html');
  let index = fs.readFileSync(ipath, 'utf8');
  index = fixNav(index);
  index = index.replace(/<!--aw-card-->[\s\S]*?<!--\/aw-card-->/, `<!--aw-card-->${awardCard(true)}<!--/aw-card-->`);
  index = index.replace(/href="css\/style\.css(\?v=[\w]+)?"/, `href="css/style.css?v=${CSSV}"`);
  index = index.replace(/<small data-rv-total>\d+ reviews on Google<\/small>/, `<small data-rv-total>${RV.total} reviews on Google</small>`);
  index = index.replace(/<div class="svc-body"><h3>(.*?)<\/h3><p>(.*?)<\/p><a href="[^"]*">[^<]*<\/a><\/div>/g, (m, h, p) => (svcMap[h] ? `<div class="svc-body"><h3>${h}</h3><p>${p}</p><a href="${serviceUrl(serviceBySlug[svcMap[h]])}">See ${h.toLowerCase()} →</a></div>` : m));
  index = index.replace(/<ul class="city-list">[\s\S]*?<\/ul>(?:\s*<p class="core-links"[^>]*>[\s\S]*?<\/p>)?(\s*<a class="btn btn-blue" href="#estimate")/, `<ul class="city-list">${cities.slice(0, 12).map((c) => `<li><a href="${cityUrl(c)}" style="text-decoration:none">${esc(c.name)}<small>${c.isBase ? esc(c.zips.join(', ')) : `${c.distRound} mi · ${esc(c.st)}`}</small></a></li>`).join('')}<li><a href="/areas/" style="text-decoration:none;color:var(--blue)">${cities.length > 12 ? `+ ${cities.length - 12} more areas` : 'All areas we serve'}<small>See the full list</small></a></li></ul>\n      <p class="core-links" style="margin-top:18px">House cleaning near you: ${coreByVol().map((c) => `<a class="blue-link" href="${cityServiceUrl(c, services[0])}">house cleaning in ${esc(c.full)}</a>`).join(', ')}.</p>$1`);
  index = index.replace(/"areaServed":\[[\s\S]*?\],\n/, `"areaServed":${JSON.stringify(cities.map((c) => ({ '@type': 'City', name: c.full })))},\n`);
  // Link every directory profile the monitor has found (same business, same details everywhere)
  try {
    const cit = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'citations.json'), 'utf8'));
    const same = [...new Set([site.instagram, site.googleBusinessProfile, ...cit.directories.filter((d) => d.status === 'found' && /^https:\/\//.test(d.url || '')).map((d) => d.url)].filter(Boolean))];
    index = index.replace(/"sameAs":\[[^\]]*\]/, `"sameAs":${JSON.stringify(same)}`);
  } catch { /* no citations file yet */ }
  index = index.replace('"@id":"#business",', `"@id":"${D}/#business",\n    "url":"${D}/",`);
  if (!index.includes('rel="canonical"')) index = index.replace('<meta name="keywords"', `<link rel="canonical" href="${D}/">\n<meta name="keywords"`);
  index = fixHead(index, '/', 'open-floor-plan-greer.jpg');
  fs.writeFileSync(ipath, withAnalytics(formMode(index)));
  const ty = path.join(ROOT, 'thank-you.html');
  if (fs.existsSync(ty)) fs.writeFileSync(ty, withAnalytics(fs.readFileSync(ty, 'utf8')));
  urls.unshift({ loc: `${D}/`, priority: 1.0, lastmod: TODAY });

  posts.filter((p) => p.legacy).forEach((p) => {
    const f = path.join(ROOT, 'blog', `${p.slug}.html`);
    let html = fixNav(fs.readFileSync(f, 'utf8')).replace(/<!--ps-links-->[\s\S]*?<!--\/ps-links-->\s*/, '');
    html = fixHead(html, postUrl(p), p.image);
    const svc = serviceBySlug[p.service];
    if (svc) {
      const seed = hash(p.slug);
      const block = `<!--ps-links--><section class="lp alt"><div class="wrap"><h2>${esc(svc.name)} near you</h2><p>Perfect Services offers <a href="${serviceUrl(svc)}">${esc(svc.short.toLowerCase())}</a> in Greer and across the Upstate. Pick your city to see what is included and local answers. Related: ${pairsOf(svc).map((s, k) => `<a href="${serviceUrl(s)}">${esc(anchorKw(s, seed + k))}</a>`).join(', ')}.</p>${cityLinks(coreByVol(), (c) => cityServiceUrl(c, svc), (c) => `${esc(svc.short)} ${esc(c.full)}`)}</div></section><!--/ps-links-->\n`;
      html = html.replace(/(<section class="related")/, `${block}$1`);
    }
    fs.writeFileSync(f, withAnalytics(html));
  });
}

// ---------- sitemap / robots ----------
function buildSitemap() {
  const seen = new Set();
  const body = urls.filter((u) => (seen.has(u.loc) ? false : seen.add(u.loc)))
    .map((u) => `  <url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority.toFixed(1)}</priority></url>`).join('\n');
  fs.writeFileSync(LASTMOD_FILE, `${JSON.stringify(LASTMOD)}\n`);
  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
  // Search engines and AI answer engines are welcome (owner's decision, 2026-12-09). A crawler named in a group
  // ignores the '*' group, so every name shares the same rules: everything allowed except the private paths.
  const BOTS = ['Googlebot', 'Googlebot-Image', 'Google-Extended', 'Bingbot', 'Applebot', 'OAI-SearchBot', 'ChatGPT-User', 'GPTBot',
    'Claude-SearchBot', 'Claude-User', 'ClaudeBot', 'PerplexityBot', 'Perplexity-User', 'DuckAssistBot', 'MistralAI-User', '*'];
  fs.writeFileSync(path.join(ROOT, 'robots.txt'), `${BOTS.map((b) => `User-agent: ${b}`).join('\n')}\nAllow: /\nDisallow: /thank-you.html\nDisallow: /thank-you\nDisallow: /data/\nDisallow: /scripts/\nDisallow: /content/\nDisallow: /functions/\n\nSitemap: ${D}/sitemap.xml\n`);
  return seen.size;
}

// Clean URLs: Cloudflare Pages answers /x.html with a 308 to /x, so every internal link, canonical, JSON-LD url
// and sitemap entry points at the extensionless address (Netlify serves both). index.html links are left alone.
function prettyLinks() {
  const SKIP = new Set(['.git', '.claude', 'node_modules', 'scripts', 'data', 'content', 'painel', 'functions']);
  const dq = D.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rel = /(=")((?!https?:|\/\/)[^"#?\s:]*?)(?<!index)\.html(?=[#?"])/g;
  const abs = new RegExp(`${dq}(/[^"'\\s<]*?)(?<!/index)\\.html(?=[#?"'<\\s])`, 'g');
  const fix = (f) => {
    const s = fs.readFileSync(f, 'utf8');
    const t = s.replace(rel, '$1$2').replace(abs, `${D}$1`);
    if (t !== s) fs.writeFileSync(f, t);
  };
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p); } else if (p.endsWith('.html')) fix(p);
    }
  })(ROOT);
  fix(path.join(ROOT, 'sitemap.xml'));
}

// Remove previously generated folders so only released cities are published
for (const dir of ['areas', 'services', 'faq']) fs.rmSync(path.join(ROOT, dir), { recursive: true, force: true });
for (const d of fs.readdirSync(path.join(ROOT, 'blog'), { withFileTypes: true })) {
  if (d.isDirectory()) fs.rmSync(path.join(ROOT, 'blog', d.name), { recursive: true, force: true });
}
// Remove generated post pages whose JSON source was deleted
const postSlugs = new Set(posts.map((p) => p.slug));
for (const f of fs.readdirSync(path.join(ROOT, 'blog'))) {
  if (f.endsWith('.html') && !postSlugs.has(f.replace(/\.html$/, ''))) fs.rmSync(path.join(ROOT, 'blog', f));
}

patchExisting();
buildServices();
buildAreas();
buildPosts();
buildBlogIndex();
buildFaq();
buildAwards();
build404();
const n = buildSitemap();
prettyLinks();

// ---------- status file for the monitoring panel (/painel/) ----------
function writeStatus(urlCount) {
  const day = (d) => new Date(d).toISOString().slice(0, 10);
  const launch = Date.parse(`${site.launchDate}T00:00:00Z`);
  const atLaunch = site.citiesAtLaunch || 8, perDay = site.citiesPerDay || 3;
  const cityRows = allEligibleCities.map((c, i) => ({
    name: c.name, st: c.st, slug: c.slug, county: c.county, miles: c.distRound,
    releaseDate: day(launch + (i < atLaunch ? 0 : Math.ceil((i - atLaunch + 1) / perDay)) * 86400000),
    live: !!cityBySlug[c.slug],
    posts: posts.filter((p) => p.city === c.slug).length,
  }));
  const published = new Set(posts.map((p) => p.slug));
  const queue = topicQueue().filter((t) => !published.has(t.slug));
  const perService = Number(site.greerDailyPerService || 0);
  const baseLists = Object.values(baseQueue()).map((l) => l.filter((t) => !published.has(t.slug)));
  const baseNext = perService ? baseLists.flatMap((l) => l.slice(0, perService)) : [];
  const greerDaysLeft = perService && baseLists.length ? Math.min(...baseLists.map((l) => Math.floor(l.length / (perService * (site.runsPerDay || 1))))) : null;
  const status = {
    generatedAt: new Date().toISOString(),
    domain: D,
    settings: { dailyPosts: site.dailyPosts, citiesPerDay: perDay, launchDate: site.launchDate, paused: !!site.paused },
    totals: {
      urls: urlCount,
      citiesLive: cities.length, citiesTotal: allEligibleCities.length,
      fixedPagesLive: urlCount - posts.length, fixedPagesTotal: allEligibleCities.length * (services.length + 2) + services.length + 3 + 2,
      posts: posts.length, legacyPosts: posts.filter((p) => p.legacy).length,
      queueRemaining: queue.length,
      articlesPerDay: ((site.dailyPosts || 0) + baseNext.length) * (site.runsPerDay || 1),
      greerDaysLeft,
    },
    cities: cityRows,
    recentPosts: posts.filter((p) => !p.legacy).slice(0, 40).map((p) => ({ title: p.title, slug: p.slug, url: `${D}${postUrl(p)}`, city: cityBySlug[p.city] ? cityBySlug[p.city].full : p.city, service: serviceBySlug[p.service] ? serviceBySlug[p.service].short : p.service, date: p.date })),
    // Order in which to request indexing in Search Console (10 a day): hubs, then cities by distance,
    // then each city's service pages, then city blogs, then articles (Greer first, newest first).
    inspectQueue: [...new Set([
      `${D}/`, `${D}/services/`, `${D}/areas/`, `${D}/faq/`, `${D}/blog`,
      ...cities.map((c) => `${D}${cityUrl(c)}`),
      ...services.map((s) => `${D}${serviceUrl(s)}`),
      ...coreByVol().flatMap((c) => services.map((s) => `${D}${cityServiceUrl(c, s)}`)),
      ...coreByVol().map((c) => `${D}${cityBlogUrl(c)}`),
      ...listPosts.filter((p) => !p.legacy && p.city === 'greer-sc').map((p) => `${D}${postUrl(p)}`),
      ...listPosts.filter((p) => !p.legacy && p.city !== 'greer-sc').map((p) => `${D}${postUrl(p)}`),
      ...posts.filter((p) => p.legacy).map((p) => `${D}${postUrl(p)}`),
    ])],
    nextTopics: [...baseNext, ...queue.slice(0, site.dailyPosts || 4)].map((t) => ({ title: t.title, city: t.cityName, service: t.serviceName })),
  };
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'status.json'), `${JSON.stringify(status, null, 1)}\n`);
}
writeStatus(n);

// Google Business Profile posts: collect content/gbp/*.json into data/gbp.json for the panel
(function writeGbp() {
  const dir = path.join(ROOT, 'content', 'gbp');
  const days = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse().slice(0, 60) : [];
  const out = [];
  for (const f of days) {
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, '')); (j.posts || []).forEach((p) => out.push({ date: j.date || f.slice(0, 10), ...p })); } catch { console.warn(`GBP file skipped (invalid JSON): ${f}`); }
  }
  // One-time setup: the "Services" section of the profile (max 300 characters each)
  const gbpServices = services.map((s) => ({
    name: s.name,
    description: trim(`${s.summary} Serving Greer and the Upstate within 30 miles. Free estimates.`, 300),
    link: `${D}/services/${s.slug}/`,
  }));
  fs.writeFileSync(path.join(ROOT, 'data', 'gbp.json'), `${JSON.stringify({ generatedAt: new Date().toISOString(), dailyPosts: site.gbpDailyPosts || 0, schedule: gbpSchedule(TODAY, 14), services: gbpServices, posts: out }, null, 1)}\n`);
})();
console.log(`Built ${n} URLs: ${services.length} services x ${cities.length} released cities (of ${allEligibleCities.length}), ${posts.length} posts.`);
