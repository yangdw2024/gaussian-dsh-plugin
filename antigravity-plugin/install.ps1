<#
.SYNOPSIS
  Install or live-upgrade the agy-quantchem-suite Antigravity 2.0 plugin in place.
.DESCRIPTION
  Copies plugin files without deleting the running sidecar directory handle,
  auto-detects the user's Python runtime with the gaussian-dsh-plugin backend,
  and writes a machine-local mcp_config.json with zero hardcoded paths in Git.
#>
param(
  [string]$TargetDir = "",
  [string]$PythonExe = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$SourcePluginDir = Join-Path $ScriptDir "agy-quantchem-suite"

if (-not $TargetDir) {
  $TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-quantchem-suite"
}

if (-not $PythonExe) {
  foreach ($cand in @("python", "python3")) {
    $cmd = Get-Command $cand -ErrorAction SilentlyContinue
    if ($cmd) {
      $PythonExe = $cmd.Source
      break
    }
  }
}
if (-not $PythonExe) {
  $PythonExe = "python"
}

Write-Host "[agy-quantchem-suite] Installing into $TargetDir ..."
New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

# In-place recursive copy (preserves running Windows sidecar CWD handle for self-reload)
Copy-Item -Path (Join-Path $SourcePluginDir "*") -Destination $TargetDir -Recurse -Force

# Write machine-local mcp_config.json with detected Python & repo root (never committed to Git)
$McpConfigPath = Join-Path $TargetDir "mcp_config.json"
$McpConfig = @{
  mcpServers = @{
    "agy-quantchem-suite" = @{
      command = $PythonExe
      args = @("-m", "backend.mcp_server")
      env = @{
        PYTHONPATH = $RepoRoot
        QUANTCHEM_REPO_ROOT = $RepoRoot
        PYTHONIOENCODING = "utf-8"
        GAUSSIAN_ALLOW_REAL_EXECUTION = "false"
      }
    }
  }
}
$McpJson = $McpConfig | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText($McpConfigPath, $McpJson + "`n", (New-Object System.Text.UTF8Encoding($false)))

# Also inject QUANTCHEM_REPO_ROOT & QUANTCHEM_PYTHON into sidecar.json env so the Sidecar finds backend/ anywhere
$SidecarJsonPath = Join-Path $TargetDir "sidecars\quantchem_workbench\sidecar.json"
$SidecarObj = Get-Content $SidecarJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
$SidecarObj | Add-Member -NotePropertyName "env" -NotePropertyValue @{
  QUANTCHEM_REPO_ROOT = $RepoRoot
  QUANTCHEM_PYTHON = $PythonExe
} -Force
$SidecarJsonOut = $SidecarObj | ConvertTo-Json -Depth 8
[System.IO.File]::WriteAllText($SidecarJsonPath, $SidecarJsonOut + "`n", (New-Object System.Text.UTF8Encoding($false)))

Write-Host "[agy-quantchem-suite] Installed successfully!"
Write-Host "  Plugin Dir : $TargetDir"
Write-Host "  Repo Root  : $RepoRoot"
Write-Host "  Python     : $PythonExe"
