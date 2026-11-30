# Content review guide (Claude's judgement layer)

The engine measures structure (headings, length, readability, duplication, links, bylines). You judge **quality**.
Base this on Google's own self-assessment questions: https://developers.google.com/search/docs/fundamentals/creating-helpful-content

Fetch the page text (WebFetch) and assess, briefly and specifically:

1. **Search intent** — What would someone have typed to land here? Does the page satisfy it in the first screen?
   (Informational → answer first; commercial → comparisons, pros/cons, prices; transactional → price, availability, trust, clear CTA; local → address, hours, phone.)
2. **Helpfulness** — Does it contain original information, analysis or first-hand experience, or does it restate what everyone else says?
   Would a reader leave satisfied, or need to search again?
3. **E-E-A-T signals** (Experience, Expertise, Authoritativeness, Trust) — Who wrote it and why should we trust them?
   Look for: author byline + bio, credentials relevant to the topic, real photos/examples, sources cited, contact/about info,
   reviews/testimonials, dates. For YMYL topics (health, money, legal, safety) the bar is much higher — say so.
4. **Gaps** — List the 3–5 most obvious questions/subtopics a reader would expect that are missing (e.g. "how long does it take", "cost", "alternatives").
   Don't claim these come from keyword data unless you actually have it (e.g. via `/seo serp`).
5. **Clarity** — Is the main point obvious from the title, H1 and first paragraph? Are there walls of text, vague claims, or fluff?
6. **Title & description rewrite** — If they're weak, propose 1–2 alternatives (title ~30–60 chars, description ~70–160 chars), front-loading the topic.

Output as "Claude's review" with short bullets and one rewritten example where it helps. Be kind but direct.
Never recommend padding to hit a word count; recommend adding what's missing.
