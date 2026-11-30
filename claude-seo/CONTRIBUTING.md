# Contributing

Thanks for helping! The project has two halves:

- `skills/seo/SKILL.md` + `skills/seo/references/*.md` — instructions Claude follows (workflow, judgement, answer format).
- `skills/seo/scripts/seo_toolkit/` — the deterministic Python engine (stdlib only, Python 3.9+).

## Add or change a check

1. Add an entry to `CHECKS` in `seo_toolkit/catalog.py`: category, default severity, effort, evidence `basis`, a `source` URL,
   and plain-English `title`, `why`, `fix` and `verify` text. Write for a non-expert. Use `{url}` in `verify` for the page URL.
   Only use *Google documentation* / *Web standard* when the source really says so; otherwise it's a *Heuristic*.
2. Raise it from a module in `seo_toolkit/checks/` with `c.add("YOUR-ID", "what we found", ["evidence line", …])`,
   and record passes with `c.ok("YOUR-ID", "evidence")`. Evidence should be the concrete thing observed (tag, header, URL, count).
3. Plant the problem in the demo site (`tests/fixtures/site/`, served by `tests/fixture_server.py`) and assert it in `tests/`.
4. Run `python3 -m pytest` and `python3 tools/generate_docs.py` (updates docs/CHECKS.md and examples/).

## Rules of thumb

- No new runtime dependencies in the engine. Optional features may import optional packages lazily.
- Don't overstate: training-bot blocks are policy choices; llms.txt is optional; retired rich results are flagged as retired.
- Keep network use bounded (`max_resource_checks`) and stay on the audited host.
- Keep output deterministic so `verify` comparisons are meaningful.
- Bump the version in `seo_toolkit/__init__.py`, `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` together.

## Release checklist

`python3 -m pytest` · `claude plugin validate .` · `python3 tools/generate_docs.py` · update CHANGELOG.md.
