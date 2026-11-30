"""robots.txt parsing and matching per RFC 9309 (the rules Googlebot follows).

urllib.robotparser ignores `*`/`$` wildcards and uses first-match semantics, so we
implement longest-match with "allow wins ties" ourselves.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import unquote, urlsplit

# Crawlers that matter for AI search / AI assistants. `purpose` decides how we score blocks:
# blocking a *search/retrieval* agent removes you from that assistant's answers, while blocking
# a *training* agent is a legitimate policy choice and is reported as information only.
AI_AGENTS: dict[str, dict[str, str]] = {
    "OAI-SearchBot": {"owner": "OpenAI", "purpose": "search", "doc": "https://platform.openai.com/docs/bots"},
    "ChatGPT-User": {"owner": "OpenAI", "purpose": "user-fetch", "doc": "https://platform.openai.com/docs/bots"},
    "GPTBot": {"owner": "OpenAI", "purpose": "training", "doc": "https://platform.openai.com/docs/bots"},
    "Claude-SearchBot": {"owner": "Anthropic", "purpose": "search", "doc": "https://support.claude.com/en/articles/8896518"},
    "Claude-User": {"owner": "Anthropic", "purpose": "user-fetch", "doc": "https://support.claude.com/en/articles/8896518"},
    "ClaudeBot": {"owner": "Anthropic", "purpose": "training", "doc": "https://support.claude.com/en/articles/8896518"},
    "PerplexityBot": {"owner": "Perplexity", "purpose": "search", "doc": "https://docs.perplexity.ai/guides/bots"},
    "Perplexity-User": {"owner": "Perplexity", "purpose": "user-fetch", "doc": "https://docs.perplexity.ai/guides/bots"},
    "Google-Extended": {"owner": "Google", "purpose": "training", "doc": "https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers"},
    "Applebot-Extended": {"owner": "Apple", "purpose": "training", "doc": "https://support.apple.com/en-us/119829"},
    "Bingbot": {"owner": "Microsoft (Bing, Copilot)", "purpose": "search", "doc": "https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0"},
    "CCBot": {"owner": "Common Crawl", "purpose": "training", "doc": "https://commoncrawl.org/ccbot"},
}


@dataclass
class Group:
    agents: list[str] = field(default_factory=list)
    rules: list[tuple[bool, str]] = field(default_factory=list)  # (allow, pattern)


@dataclass
class Robots:
    groups: list[Group] = field(default_factory=list)
    sitemaps: list[str] = field(default_factory=list)
    raw: str = ""
    invalid_lines: list[str] = field(default_factory=list)

    def group_for(self, agent: str) -> Group | None:
        agent_l = agent.lower()
        best: Group | None = None
        best_len = -1
        for g in self.groups:
            for a in g.agents:
                a_l = a.lower()
                if a_l == "*" and best_len < 0:
                    best, best_len = g, 0
                elif a_l != "*" and (agent_l == a_l or agent_l.startswith(a_l)) and len(a_l) > best_len:
                    best, best_len = g, len(a_l)
        if best is None:
            return None
        # RFC 9309: multiple groups for the same agent are merged
        merged = Group(agents=best.agents[:], rules=[])
        target = [a.lower() for a in best.agents]
        for g in self.groups:
            if any(a.lower() in target for a in g.agents):
                merged.rules.extend(g.rules)
        return merged

    def has_specific_group(self, agent: str) -> bool:
        return any(a.lower() == agent.lower() for g in self.groups for a in g.agents)

    def is_allowed(self, url: str, agent: str = "Googlebot") -> bool:
        return self.matching_rule(url, agent)[0]

    def matching_rule(self, url: str, agent: str = "Googlebot") -> tuple[bool, str | None]:
        group = self.group_for(agent)
        if group is None:
            return True, None
        parts = urlsplit(url)
        path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        best: tuple[int, bool, str] | None = None
        for allow, pattern in group.rules:
            if pattern == "":
                continue  # empty Disallow means allow everything
            if _match(pattern, path):
                length = len(pattern)
                if best is None or length > best[0] or (length == best[0] and allow and not best[1]):
                    best = (length, allow, pattern)
        if best is None:
            return True, None
        return best[1], ("Allow: " if best[1] else "Disallow: ") + best[2]


def _match(pattern: str, path: str) -> bool:
    anchored = pattern.endswith("$")
    if anchored:
        pattern = pattern[:-1]
    regex = "".join(".*" if ch == "*" else re.escape(ch) for ch in pattern)
    regex = "^" + regex + ("$" if anchored else "")
    return re.match(regex, unquote(path)) is not None or re.match(regex, path) is not None


def parse_robots(text: str) -> Robots:
    robots = Robots(raw=text)
    current: Group | None = None
    last_was_agent = False
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        if ":" not in line:
            robots.invalid_lines.append(line)
            continue
        key, value = line.split(":", 1)
        key, value = key.strip().lower(), value.strip()
        if key == "user-agent":
            if current is None or not last_was_agent:
                current = Group()
                robots.groups.append(current)
            current.agents.append(value)
            last_was_agent = True
            continue
        last_was_agent = False
        if key in ("allow", "disallow"):
            if current is None:
                robots.invalid_lines.append(line)
                continue
            current.rules.append((key == "allow", value))
        elif key == "sitemap":
            robots.sitemaps.append(value)
        elif key in ("crawl-delay", "host", "clean-param", "noindex", "request-rate"):
            if key == "noindex":
                robots.invalid_lines.append(line)
        else:
            robots.invalid_lines.append(line)
    return robots
