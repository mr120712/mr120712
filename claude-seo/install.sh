#!/usr/bin/env bash
# Install the /seo skill for Claude Code (macOS and Linux).
#
#   ./install.sh                 # personal skill → type /seo audit <url> in any project
#   ./install.sh --plugin        # install as a Claude Code plugin instead → /seo:audit <url>
#   ./install.sh --project DIR   # install into one project only (DIR/.claude/skills/seo)
#   ./install.sh --with-reports  # also pip-install openpyxl + reportlab for Excel/PDF export
#   ./install.sh --dry-run       # show what would happen
set -euo pipefail

MODE="personal"
PROJECT_DIR=""
WITH_REPORTS=0
DRY_RUN=0
FORCE=0

usage() { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --plugin) MODE="plugin" ;;
    --project) MODE="project"; PROJECT_DIR="${2:?--project needs a directory}"; shift ;;
    --with-reports) WITH_REPORTS=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --force) FORCE=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 1 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
run() { if [ "$DRY_RUN" = 1 ]; then say "  [dry-run] $*"; else "$@"; fi; }

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ ! -f "$SRC_DIR/skills/seo/SKILL.md" ]; then
  say "Can't find skills/seo/SKILL.md next to this script. Run install.sh from a checkout of the repository." >&2
  exit 1
fi

# --- Python ---------------------------------------------------------------
PY=""
for cand in python3 python; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' 2>/dev/null; then
    PY="$cand"; break
  fi
done
if [ -z "$PY" ]; then
  say "⚠  Python 3.9+ was not found. The /seo skill needs it to run its checks."
  say "   macOS: brew install python   ·   Debian/Ubuntu: sudo apt install python3"
  [ "$FORCE" = 1 ] || exit 1
else
  say "✓ Found $($PY --version 2>&1)"
fi

CLAUDE_HOME="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"

install_copy() {
  local dest="$1"
  if [ -e "$dest" ] && [ ! -f "$dest/.open-seo" ] && [ "$FORCE" != 1 ]; then
    say "✗ $dest already exists and wasn't installed by this script. Re-run with --force to replace it (a backup is kept)." >&2
    exit 1
  fi
  if [ -e "$dest" ] && [ ! -f "$dest/.open-seo" ]; then
    run mv "$dest" "$dest.backup-$(date +%Y%m%d%H%M%S)"
  fi
  run mkdir -p "$(dirname "$dest")"
  run rm -rf "$dest"
  run cp -R "$SRC_DIR/skills/seo" "$dest"
  run find "$dest" -name '__pycache__' -type d -prune -exec rm -rf {} +
  if [ "$DRY_RUN" != 1 ]; then
    printf 'installed=%s\nsource=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$SRC_DIR" > "$dest/.open-seo"
    chmod +x "$dest/scripts/seo.py" || true
  fi
  say "✓ Installed the seo skill to $dest"
}

case "$MODE" in
  personal)
    install_copy "$CLAUDE_HOME/skills/seo"
    USAGE="/seo audit https://example.com"
    ;;
  project)
    install_copy "$(cd "$PROJECT_DIR" && pwd)/.claude/skills/seo"
    USAGE="/seo audit https://example.com   (inside that project)"
    ;;
  plugin)
    if ! command -v claude >/dev/null 2>&1; then
      say "✗ The 'claude' command wasn't found. Install Claude Code first, or use the default personal install." >&2
      exit 1
    fi
    run claude plugin marketplace add "$SRC_DIR"
    run claude plugin install seo@open-seo
    say "✓ Installed the seo plugin"
    USAGE="/seo:audit https://example.com   (or /seo:seo audit https://example.com)"
    ;;
esac

if [ "$WITH_REPORTS" = 1 ] && [ -n "$PY" ]; then
  say "Installing optional report libraries (openpyxl, reportlab)…"
  if ! run "$PY" -m pip install --user --quiet openpyxl reportlab; then
    run "$PY" -m pip install --user --quiet --break-system-packages openpyxl reportlab || \
      say "⚠  Couldn't pip-install them. Excel/PDF export will be unavailable; HTML and CSV still work."
  fi
fi

cat <<EOF

Done! Restart Claude Code (or run /reload-plugins), then try:

  $USAGE
  /seo page https://example.com/some-page
  /seo help

Optional: export FIRECRAWL_API_KEY=… for JavaScript-rendered pages,
DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD for live SERP and backlink data.
Uninstall any time with ./uninstall.sh
EOF
