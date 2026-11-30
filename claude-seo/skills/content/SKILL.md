---
description: Content quality review for a URL: headings, depth, readability, duplication, links, E-E-A-T and search intent.
argument-hint: "<url>"
disable-model-invocation: true
allowed-tools: Bash(python3 ${CLAUDE_PLUGIN_ROOT}/skills/seo/scripts/seo.py *), Bash(python ${CLAUDE_PLUGIN_ROOT}/skills/seo/scripts/seo.py *), Bash(py -3 ${CLAUDE_PLUGIN_ROOT}/skills/seo/scripts/seo.py *), Read, Glob, WebFetch
---

This is the `content` shortcut of the SEO plugin.

Read `${CLAUDE_PLUGIN_ROOT}/skills/seo/SKILL.md` and follow it exactly, treating the user's command as:

`/seo content $ARGUMENTS`

In that file, `${CLAUDE_SKILL_DIR}` means `${CLAUDE_PLUGIN_ROOT}/skills/seo`, so the engine is
`${CLAUDE_PLUGIN_ROOT}/skills/seo/scripts/seo.py` and the guides are in `${CLAUDE_PLUGIN_ROOT}/skills/seo/references/`.
