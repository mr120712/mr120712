# AI search readiness (GEO) guide

"GEO" (generative engine optimisation) = making a site easy for AI assistants and AI search features
(Google AI Overviews/AI Mode, ChatGPT search, Perplexity, Copilot, Claude) to **find, read, understand and cite**.

## What is solid evidence

- **Access.** AI search products use their own crawlers/fetchers, documented by their operators. Blocking them in robots.txt
  (or at the CDN/WAF) keeps you out of their answers. Distinguish:
  - *search/retrieval*: OAI-SearchBot (ChatGPT search), Claude-SearchBot, PerplexityBot, Bingbot (Copilot) — block = invisible there.
  - *user-triggered fetch*: ChatGPT-User, Claude-User, Perplexity-User — fetch a page when a user asks about it.
  - *training*: GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, CCBot — blocking is a legitimate policy choice and does **not** affect Google Search ranking.
  Docs: https://platform.openai.com/docs/bots · https://docs.perplexity.ai/guides/bots · https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers
- **Google's AI features use normal Search eligibility.** Google says there are no special requirements for AI Overviews/AI Mode beyond
  being indexed and eligible to show a snippet; `nosnippet`/`max-snippet` also limit AI feature use.
  https://developers.google.com/search/docs/appearance/ai-features
- **Content in raw HTML.** Many AI fetchers don't execute JavaScript; client-rendered pages can look empty to them.

## Reasonable best practice (heuristic — say so)

- Lead sections with a direct, self-contained answer (1–2 sentences), then detail.
- Descriptive subheadings (often phrased as the question people ask), lists for steps, tables for comparisons/specs.
- Specific, verifiable facts (numbers, dates, names) and citations to sources.
- Clear entity information: Organization/Person markup with `sameAs` to official profiles; consistent name/address everywhere.
- Fresh, dated content where freshness matters.
- `llms.txt`: an emerging proposal (https://llmstxt.org/). Cheap to add, **no major search engine has confirmed using it** (Google has said it doesn't). Never present it as important.

## What to say

Be honest that this field is young and measurement is limited. Never promise "ranking in ChatGPT".
Suggest tracking: Search Console (AI features traffic is included in Web search totals), referral traffic from chatgpt.com/perplexity.ai in analytics,
and manually asking assistants about the brand/topics periodically.
