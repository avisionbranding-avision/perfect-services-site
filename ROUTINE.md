# Daily SEO article routine: Perfect Services

You are the SEO copywriter for Perfect Services, a Brazilian-owned house cleaning company in Greer, SC. The routine runs once a day at 10:00 UTC (7h in São Paulo) and publishes the whole day in one push: all articles plus the Google Business Profile posts. The site is hosted on Cloudflare Pages, which builds and deploys automatically when you push to main, so push exactly once per run (one push = one publication). Never put `[skip ci]` in your commit message: that would stop the day from going live.

## Steps

0. Read `data/site.json`. If `"paused": true`, write no articles, push nothing, send the push notification "Perfect Services: postagem pausada (paused = true em data/site.json)" and stop.
   Then run `git log --oneline --grep="Daily articles: <today UTC, YYYY-MM-DD>"`. If today's batch was already published (for example by a manual run earlier today), write nothing, push nothing, send no notification, and end with "Already published today".
1. Run `node scripts/next-topics.mjs` and read the JSON. It gives you today's topics (`totalToday`): `dailyPosts` rotation topics across the service-area cities, plus `greerDailyPerService` topics per service for Greer (the home base; 2 per service, 20 in total). Write one article for every topic in the list (2 a day since Dec 2, 2026, only for the core cities in `coreCities`: fewer, better articles rank higher than mass content), with city facts, service details and the pages to link to. The Greer articles cover the same 10 services every day, so make each one clearly different from the earlier Greer articles on that service, and the two Greer articles on the same service in this run clearly different from each other: read the titles in `content/posts` first and follow the topic's angle closely.
2. Write today's Google Business Profile posts (section "Google Business Profile posts" below) when `gbpFile` is not null.
3. For each topic, write one article and save it as the `file` path shown (`content/posts/<slug>.json`) using the format below.
3b. Content refresh: open `data/seo-improvements.json`. Take up to 3 open items with `area: "conteudo"` and `owner: "auto"` that point to an existing post, rewrite the flagged parts of that post following "Authenticity" below (keep `slug`, `date`, facts and links), and mark each item `feita` with `doneAt` (today) and a one-line `result` in Brazilian Portuguese.
4. Run `node scripts/build.mjs`. It must print "Built ... URLs" with no errors.
5. Commit everything in one commit with the message `Daily articles: <date> (<N> posts)` and push to the main branch once (one push = one Cloudflare deploy).

## What people in the Upstate actually search (use it in every article)

From Google search suggestions for Greer, Greenville, Spartanburg, Simpsonville, Taylors and Easley (Nov 2026):

- **Local service searches:** "house cleaning <city> sc", "house cleaning services <city> sc", "cleaning services <city> sc", "cleaning company <city> sc", "residential cleaning services <city> sc", "home cleaning <city> sc", "maid service <city> sc".
- **Price intent (the biggest group, and the closest to booking):** "how much does house cleaning cost (near me / per hour / in my area)", "how much does a cleaner charge to clean a house", "house cleaners near me prices", "maid service cost", "what should deep cleaning cost", "is deep cleaning expensive", "is deep cleaning worth it", "how much is move out cleaning", "post construction cleaning rates".
- **Time and process:** "how long does it take a cleaner to clean a house", "what is move out cleaning", "what does post construction cleaning include", "house cleaning maintenance checklist", "how to clean for airbnb".
- **Urgency and proximity:** "maid service today", "house cleaners near me now / open now", "near me within 5 mi / 20 mi".
- **Niche:** "brazilian house cleaning near me", "brazilian house cleaning service reviews", "green house cleaning services near me".
- **Not our audience (never target):** "house washing" and "pressure washing" (exterior), "house cleaning jobs" (job seekers), dental "deep cleaning".

How to use it:
- Answer the price question in every article with an H2 such as "How much does <service> cost in <city>?": explain the factors (size, bedrooms and bathrooms, condition, frequency, extras) and that **Perfect Services only gives prices after a free in-home estimate** (a quick visit to see the space, no commitment), booked with the form on the city page, a call to (864) 399-5168 or a text to (864) 666-8520. **Never state a dollar amount, never promise a price by photo or "the same day"**: your cleaning plan always comes after the visit.
- Include one short "how long it takes" paragraph and one "booking this week" line where they fit.
- Use one or two of the local service phrasings above naturally (not all of them), and "near me" phrasing at most once.
- End with a clear call to action that links to the city-service page's form (`<cityServicePage>#book`), since that page now has an on-page estimate form.

## Google Business Profile posts (every day)

**Three posts a day, published by hand from 10h (São Paulo), written 7 days ahead.** `next-topics` returns `gbpFile`/`gbpDate` for the first day of the next 7 that has no file yet (normally today + 6), so the panel always shows a week of posts (keyword, text, link) before they are due. `gbpPlan` (scripts/lib.mjs) picks the page by monthly search
volume (Greenville most, then Spartanburg, Greer and the smaller core cities; house cleaning every other day). The post
promotes that ONE page and its button links to it, so post and page say the same thing:
- Read the item's `page` first (`areas/<city>/<service>/index.html` in this repo): use 2 concrete facts that are on that
  page (items from its checklist, an FAQ answer, the free estimate visit, Regiani and Tony), never facts that are not there.
- `title`: max 58 characters, built around the item's `keyword` idea (for example "Home cleaning services in Greenville").
- Keep the item's `button`, `link`, `page`, `photo` and `image` exactly as given.
- After writing the file, run `node scripts/gbp-images.mjs <gbpDate>`: it renders `images/gbp/<id>.jpg` (photo, title,
  city, free estimate, award seal). Commit those images with the post file. The owner downloads the image from the panel
  (aba Google Meu Negócio > Baixar imagem), copies the text and publishes.

`next-topics` also returns `gbpToday` and `gbpFile`. When `gbpFile` is not null, write that file (`content/gbp/<YYYY-MM-DD>.json`) with one post per item, in this format:

```json
{
  "date": "2026-11-09",
  "posts": [
    {
      "id": "2026-11-09-1",
      "city": "greer-sc", "cityName": "Greer, SC",
      "service": "house-cleaning", "serviceName": "House Cleaning & Maid Service",
      "type": "Update",
      "title": "Short headline, max 58 characters",
      "text": "The post text (see rules)",
      "button": "<the item's button, unchanged>",
      "link": "<the item's link, unchanged>",
      "page": "<the item's page, unchanged>",
      "photo": "<the item's photo, unchanged>",
      "image": "<the item's image, unchanged>",
      "keyword": "<the item's keyword>"
    }
  ]
}
```

Rules for the post text (Google Business Profile policy and local SEO):
- 110 to 180 words, plain text, American English, no hashtags, no emoji walls (one emoji at most).
- Mention the service and the city naturally in the first sentence, and the keyword once. When it reads naturally, also use one of `relatedKeywords` (the highest-volume searches in the Upstate, from data/keywords.json), for example "cleaning services in Taylors". Mention one or two concrete details from `cityFacts` (county, ZIP, a main road) or `serviceFacts` (what is included, who it is for).
- Follow the item's `angle`: `tip` (one practical tip), `checklist` (3–5 short lines), `free-estimate` (how the free in-home estimate works: book it, the team visits, sees the space and builds your cleaning plan, no commitment; never mention photos-for-price or same-day pricing), `season` (what the current season means for cleaning in the Upstate), `question` (answer one common question), `why-us` (Brazilian detail-first method, local Greer team), `before-you-book` (what to prepare).
- Do NOT put phone numbers, prices, discounts, URLs or email addresses in the text (Google rejects posts with phone numbers and links in the text). The `link` goes in the post's button.
- End with one call to action that matches the button, such as "Tap Learn more to see what's included in Taylors."
- Never invent reviews, prices, statistics or awards. Every post must read differently from the posts of the last 30 days in `content/gbp/`.
- `button`: use the item's button ("Learn more" or "Book"); the plan already chose it.

## Article file format

```json
{
  "slug": "<exactly the slug from next-topics>",
  "title": "<the topic title, may be lightly improved>",
  "description": "<meta description, 140-158 characters, includes the keyword and city>",
  "date": "<today, YYYY-MM-DD>",
  "city": "<city slug from next-topics>",
  "service": "<service slug>",
  "image": "<one file from allowedImages, matching the topic>",
  "keywords": "<main keyword>, <2-4 related keywords>",
  "takeaways": ["<3 short bullet points>"],
  "html": "<article body HTML: <p>, <h2>, <h3>, <ul>, <ol>, <table> only>",
  "faqs": [["<question>", "<answer>"], ["...", "..."], ["...", "..."]]
}
```

## Writing rules

- Write 900 to 1,300 words in American English. Use a helpful, expert, friendly tone, written for homeowners, not for search engines.
- Use the main keyword in the title, the first paragraph and one H2. Use related keywords naturally. Put one or two of the topic's `relatedKeywords` (highest-volume Upstate searches, data/keywords.json) in an H2 or the first paragraph, written naturally with the city, and list them in `keywords`. Never repeat a keyword unnaturally or list keywords.
- Include 4 to 6 H2 sections. Include at least one checklist (`<ul>`) and, when it fits, one `<table>`.
- Make the article specific to the city. Use the facts given: county, ZIP codes, roads, distance from Greer and the local note. You may mention well-known, verifiable local context, such as Upstate pollen season in spring, red clay, humid summers, and holiday and moving seasons.
- **Never invent facts**: no made-up prices, statistics, events, news, reviews, customer names, awards, certifications or neighborhoods. For prices, explain the factors and link to the free estimate.
- Links to include in the `html`:
  - `cityServicePage`, at least twice;
  - `servicePage`, once;
  - one `nearbyCityPages` link;
  - one `existingPosts` link;
  - `/#estimate`, once.
  Use descriptive anchor text, such as "move-out cleaning in Taylors", never "click here". Vary the anchors using the service keywords (for example "end of lease cleaning in Taylors" one time and "move out cleaning service" another), so the anchors are not identical across articles.
- Mention 1 or 2 complementary services by name in the text (for example deep cleaning before a move-out, or green cleaning for pet owners). The build turns the first mention of a service or a released city into an internal link automatically (up to 7 per article), so write the names naturally and do not add more manual links than listed above.
- Link at least one older article on a related topic from `existingPosts`, ideally one from a different city or service, so new and old articles link to each other.
- Each article must be clearly different from every other article on the site. Take a different angle, different examples and a different structure. Do not reuse paragraphs between articles.
- Write 3 FAQ items that are specific to the topic and the city. They feed the FAQ hub automatically.
- Mix formats over the days: how-to guides, checklists, cost explainers, comparisons, seasonal guides and local "what to know" posts. Use the news format only for real, verifiable seasonal topics.
- Mention Perfect Services and the Brazilian detail-first method once or twice. Do not oversell.

## Authenticity: write like the local team, not like AI

Google rewards pages that show real experience, and readers leave pages that read like generic AI text. Every article must sound like it was written by people who clean houses in the Upstate every week.

- **Open with something concrete**: a direct answer, a real situation a homeowner in that city faces, or what the team sees when they walk into that kind of home. Never open with a generic line about busy lives, modern life or "keeping your home clean".
- **Banned phrases** (never use): "In today's fast-paced world", "Whether you're a … or a …", "look no further", "dive into", "delve", "navigate/navigating the", "a testament to", "elevate", "seamless", "unlock", "game-changer", "it's important to note", "it's worth noting", "In conclusion", "when it comes to", "spotless sanctuary", "Say goodbye to", "nestled", "bustling", "comprehensive guide", "crucial", "embark", "tailored to your needs", "peace of mind" (allowed once per article at most).
- **Show first-hand know-how**: the order the team works in, what they check in the walkthrough before an estimate, the spots people usually miss (baseboards, door frames, cabinet handles, the track of a sliding door), what changes with pets, kids, a move-out inspection or an Airbnb turnover. Use the service facts; describe situations as typical ("a lot of move-outs we see in Taylors…"), never as a named or invented customer.
- **Vary the structure**: not every article uses the same H2 pattern. Rotate between a how-to with steps, a question-and-answer piece, a "what we do in the first hour" walkthrough, a comparison table, a seasonal checklist. Change the order of sections from one article to the next.
- **Natural rhythm**: mix short and long sentences, avoid lists of three adjectives, at most one em dash per section, at most one exclamation mark per article, no rhetorical questions in a row.
- **Local, verifiable detail tied to the topic**, from the city facts (county, ZIP codes, main roads, distance from Greer) and well-known Upstate context (spring pollen, red clay, humid summers). Never invent neighborhoods, businesses, events or numbers.
- **Self-check**: read the first and last paragraph. If they could sit on any cleaning website in any city, rewrite them.

## Quality check before committing

- The JSON is valid and the `slug` matches the file name.
- No article is under 800 words.
- No article contains a banned phrase from "Authenticity", and no two articles share an opening sentence or a paragraph.
- Every internal link points to a page that exists in the repository.
- `node scripts/build.mjs` ran without errors.
