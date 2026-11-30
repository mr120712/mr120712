#!/usr/bin/env bash
# Remove the /seo skill or plugin from Claude Code (macOS and Linux).
#
#   ./uninstall.sh                 # remove the personal skill (~/.claude/skills/seo)
#   ./uninstall.sh --plugin        # uninstall the plugin and its marketplace
#   ./uninstall.sh --project DIR   # remove DIR/.claude/skills/seo
#   ./uninstall.sh --all           # all of the above that exist (personal + plugin)
#
# Saved reports in ./seo-reports folders are never touched.
set -euo pipefail

MODE="personal"
PROJECT_DIR=""
DRY_RUN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --plugin) MODE="plugin" ;;
    --project) MODE="project"; PROJECT_DIR="${2:?--project needs a directory}"; shift ;;
    --all) MODE="all" ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
run() { if [ "$DRY_RUN" = 1 ]; then say "  [dry-run] $*"; else "$@"; fi; }
CLAUDE_HOME="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"

remove_copy() {
  local dest="$1"
  if [ ! -e "$dest" ]; then
    say "• Nothing at $dest"
  elif [ ! -f "$dest/.open-seo" ]; then
    say "⚠  $dest wasn't installed by install.sh — leaving it alone. Delete it by hand if you're sure."
  else
    run rm -rf "$dest"
    say "✓ Removed $dest"
  fi
}

remove_plugin() {
  if ! command -v claude >/dev/null 2>&1; then
    say "• 'claude' command not found; skipping plugin removal"
    return
  fi
  run claude plugin uninstall seo@open-seo || say "• Plugin seo@open-seo was not installed"
  run claude plugin marketplace remove open-seo || say "• Marketplace open-seo was not registered"
}

case "$MODE" in
  personal) remove_copy "$CLAUDE_HOME/skills/seo" ;;
  project) remove_copy "$(cd "$PROJECT_DIR" && pwd)/.claude/skills/seo" ;;
  plugin) remove_plugin ;;
  all) remove_copy "$CLAUDE_HOME/skills/seo"; remove_plugin ;;
esac
say "Done. Restart Claude Code (or run /reload-plugins) to finish."
