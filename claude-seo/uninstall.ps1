<#
.SYNOPSIS
  Remove the /seo skill or plugin from Claude Code on Windows.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\uninstall.ps1            # personal skill
  powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -Plugin    # plugin + marketplace
  powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -All       # both
  powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -Project C:\code\my-site

  Saved reports in seo-reports folders are never touched.
#>
[CmdletBinding()]
param(
  [switch]$Plugin,
  [string]$Project,
  [switch]$All,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$ClaudeHome = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME '.claude' }

function Remove-Copy([string]$Dest) {
  if (-not (Test-Path $Dest)) { Write-Host "-   Nothing at $Dest"; return }
  if (-not (Test-Path (Join-Path $Dest '.open-seo'))) {
    Write-Host "WARNING: $Dest wasn't installed by install.ps1 - leaving it alone. Delete it by hand if you're sure."
    return
  }
  if ($DryRun) { Write-Host "  [dry-run] remove $Dest" } else { Remove-Item -Recurse -Force $Dest }
  Write-Host "OK  Removed $Dest"
}

function Remove-Plugin {
  if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
    Write-Host "-   'claude' command not found; skipping plugin removal"; return
  }
  if ($DryRun) {
    Write-Host "  [dry-run] claude plugin uninstall seo@open-seo"
    Write-Host "  [dry-run] claude plugin marketplace remove open-seo"
    return
  }
  claude plugin uninstall seo@open-seo
  if ($LASTEXITCODE -ne 0) { Write-Host "-   Plugin seo@open-seo was not installed" }
  claude plugin marketplace remove open-seo
  if ($LASTEXITCODE -ne 0) { Write-Host "-   Marketplace open-seo was not registered" }
}

if ($All) {
  Remove-Copy (Join-Path $ClaudeHome 'skills\seo')
  Remove-Plugin
} elseif ($Plugin) {
  Remove-Plugin
} elseif ($Project) {
  Remove-Copy (Join-Path (Resolve-Path $Project).Path '.claude\skills\seo')
} else {
  Remove-Copy (Join-Path $ClaudeHome 'skills\seo')
}
Write-Host "Done. Restart Claude Code (or run /reload-plugins) to finish."
