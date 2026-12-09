// Renders the Google Business Profile post image (1200x900, the 4:3 shape Google shows) for each post of a day:
// a real photo from the site, the post headline, the city and service, the free estimate and the award seal.
// Usage: node scripts/gbp-images.mjs [YYYY-MM-DD]   (default: today). Needs Playwright (pre-installed in the routine).
// Writes images/gbp/<post id>.jpg; the post's "image" field already points there.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, gbpPlan } from './lib.mjs';

const day = process.argv[2] || new Date().toISOString().slice(0, 10);
const file = path.join(ROOT, 'content', 'gbp', `${day}.json`);
const plan = gbpPlan(day);
const posts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).posts : plan;
if (!posts.length) { console.log('No GBP posts for', day); process.exit(0); }

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const img = (f) => `file://${path.join(ROOT, 'images', f)}`;
const html = (p) => {
  const plan1 = plan.find((x) => x.id === p.id) || {};
  const photo = p.photo || plan1.photo || 'living-kitchen-open-plan.jpg';
  const svc = (p.serviceName || '').replace(' & Maid Service', '');
  return `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@300;700;800;900&family=Inter:wght@600;700&display=swap" rel="stylesheet"><style>
*{margin:0;box-sizing:border-box}body{width:1200px;height:900px;overflow:hidden;position:relative;font-family:Montserrat;color:#fff;background:#062A48}
.ph{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.sh{position:absolute;inset:0;background:linear-gradient(90deg,rgba(6,42,72,.97) 0%,rgba(6,42,72,.9) 46%,rgba(6,42,72,.35) 78%,rgba(6,42,72,.15) 100%)}
.c{position:absolute;left:70px;top:90px;width:640px}
.k{font:800 21px/1 Montserrat;letter-spacing:.18em;color:#F2C95C;text-transform:uppercase}
h1{font:900 60px/1.04 Montserrat;margin:22px 0 22px;letter-spacing:-1px}
.w{font:700 30px/1.25 Inter;color:#6FE7F2}
.cta{display:inline-block;margin-top:34px;background:#1273BE;border-radius:999px;padding:18px 32px;font:800 26px/1 Montserrat}
.st{margin-top:26px;font:700 22px/1.3 Inter;color:#DCE9F5}.st b{color:#F2C95C;letter-spacing:3px}
.seal{position:absolute;right:56px;bottom:46px;width:190px;filter:drop-shadow(0 16px 26px rgba(0,0,0,.55))}
.logo{position:absolute;left:70px;bottom:48px;background:#0D0D0D;border:1px solid rgba(255,255,255,.25);border-radius:16px;padding:8px 16px}.logo img{height:60px;display:block}
</style></head><body><img class="ph" src="${img(photo)}"><div class="sh"></div>
<div class="c"><div class="k">${esc(p.cityName || '')}</div><h1>${esc(p.title || `${svc} in ${p.cityName}`)}</h1>
${p.title ? `<div class="w">${esc(svc)} in ${esc((p.cityName || '').replace(', SC', ''))}</div>` : ''}
<div class="cta">Free in-home estimate</div>
<div class="st"><b>★★★★★</b> 5.0 on Google · Best Cleaners in Greer 2026</div></div>
<img class="seal" src="${img('best-cleaners-greer-2026.svg')}"><div class="logo"><img src="${img('logo.png')}"></div></body></html>`;
};

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
fs.mkdirSync(path.join(ROOT, 'images', 'gbp'), { recursive: true });
for (const p of posts) {
  const tmp = path.join(ROOT, 'images', 'gbp', `.${p.id}.html`);
  fs.writeFileSync(tmp, html(p));
  await page.goto(`file://${tmp}`, { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(700);
  const out = path.join(ROOT, 'images', 'gbp', `${p.id}.jpg`);
  await page.screenshot({ path: out, type: 'jpeg', quality: 88 });
  fs.unlinkSync(tmp);
  console.log('wrote', path.relative(ROOT, out));
}
await browser.close();
