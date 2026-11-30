<#
.SYNOPSIS
  Install the /seo skill for Claude Code on Windows.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install.ps1
  # personal skill -> type /seo audit <url> in any project

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install.ps1 -Plugin
  # install as a Claude Code plugin instead -> /seo:audit <url>

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install.ps1 -Project C:\code\my-site -WithReports
#>
[CmdletBinding()]
param(
  [switch]$Plugin,
  [string]$Project,
  [switch]$WithReports,
  [switch]$Force,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$SrcDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$SkillSrc = Join-Path $SrcDir 'skills\seo'

function Step($msg) { Write-Host $msg }
function Do-It([scriptblock]$Action, [string]$Description) {
  if ($DryRun) { Write-Host "  [dry-run] $Description" } else { & $Action }
}

if (-not (Test-Path (Join-Path $SkillSrc 'SKILL.md'))) {
  Write-Error "Can't find skills\seo\SKILL.md next to this script. Run install.ps1 from a checkout of the repository."
  exit 1
}

# --- Python -----------------------------------------------------------------
$PyExe = $null
$PyArgs = @()
foreach ($cand in @('py -3', 'python', 'python3')) {
  $parts = $cand -split ' '
  if (Get-Command $parts[0] -ErrorAction SilentlyContinue) {
    $extra = @($parts | Select-Object -Skip 1)
    & $parts[0] @extra -c "import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)" 2>$null
    if ($LASTEXITCODE -eq 0) { $PyExe = $parts[0]; $PyArgs = $extra; break }
  }
}
if (-not $PyExe) {
  Step "WARNING: Python 3.9+ was not found. The /seo skill needs it to run its checks."
  Step "         Install it from https://www.python.org/downloads/ or: winget install Python.Python.3.12"
  if (-not $Force) { exit 1 }
} else {
  $ver = & $PyExe @PyArgs --version 2>&1
  Step "OK  Found $ver"
}

$ClaudeHome = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME '.claude' }

function Install-Copy([string]$Dest) {
  $marker = Join-Path $Dest '.open-seo'
  if ((Test-Path $Dest) -and -not (Test-Path $marker)) {
    if (-not $Force) {
      Write-Error "$Dest already exists and wasn't installed by this script. Re-run with -Force to replace it (a backup is kept)."
      exit 1
    }
    $backup = "$Dest.backup-$(Get-Date -Format yyyyMMddHHmmss)"
    Do-It { Move-Item $Dest $backup } "move $Dest -> $backup"
  }
  Do-It { New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dest) | Out-Null } "mkdir $(Split-Path -Parent $Dest)"
  if (Test-Path $Dest) { Do-It { Remove-Item -Recurse -Force $Dest } "remove old $Dest" }
  Do-It { Copy-Item -Recurse $SkillSrc $Dest } "copy $SkillSrc -> $Dest"
  Do-It {
    Get-ChildItem -Path $Dest -Recurse -Directory -Filter '__pycache__' | Remove-Item -Recurse -Force
    "installed=$((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))`nsource=$SrcDir" | Set-Content -Encoding UTF8 $marker
  } "write marker"
  Step "OK  Installed the seo skill to $Dest"
}

if ($Plugin) {
  if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
    Write-Error "The 'claude' command wasn't found. Install Claude Code first, or use the default personal install."
    exit 1
  }
  Do-It { claude plugin marketplace add "$SrcDir" } "claude plugin marketplace add $SrcDir"
  Do-It { claude plugin install seo@open-seo } "claude plugin install seo@open-seo"
  Step "OK  Installed the seo plugin"
  $Usage = "/seo:audit https://example.com   (or /seo:seo audit https://example.com)"
} elseif ($Project) {
  $projPath = (Resolve-Path $Project).Path
  Install-Copy (Join-Path $projPath '.claude\skills\seo')
  $Usage = "/seo audit https://example.com   (inside that project)"
} else {
  Install-Copy (Join-Path $ClaudeHome 'skills\seo')
  $Usage = "/seo audit https://example.com"
}

if ($WithReports -and $PyExe) {
  Step "Installing optional report libraries (openpyxl, reportlab)..."
  Do-It {
    & $PyExe @PyArgs -m pip install --user --quiet openpyxl reportlab
    if ($LASTEXITCODE -ne 0) { Step "WARNING: pip install failed. Excel/PDF export will be unavailable; HTML and CSV still work." }
  } "pip install --user openpyxl reportlab"
}

@"

Done! Restart Claude Code (or run /reload-plugins), then try:

  $Usage
  /seo page https://example.com/some-page
  /seo help

Optional: set FIRECRAWL_API_KEY for JavaScript-rendered pages,
DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD for live SERP and backlink data.
Uninstall any time with .\uninstall.ps1
"@ | Write-Host
