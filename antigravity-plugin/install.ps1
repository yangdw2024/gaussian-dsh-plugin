<#
.SYNOPSIS
  Install or live-upgrade the agy-quantchem-suite Antigravity 2.0 plugin in place.
.DESCRIPTION
  Copies plugin files without deleting the running sidecar directory handle,
  auto-detects the best Python runtime (preferring mcp 1.x FastMCP for 17/17
  Antigravity MCP tool schemas), and writes machine-local mcp_config.json and
  sidecar.json with zero hardcoded paths in Git.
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

function Find-BestPython {
  param([string]$ExplicitExe)
  if ($ExplicitExe) { return $ExplicitExe }
  if ($env:QUANTCHEM_PYTHON) { return $env:QUANTCHEM_PYTHON }

  $candidates = New-Object System.Collections.Generic.List[string]
  if (Get-Command py -ErrorAction SilentlyContinue) {
    foreach ($ver in @("-3.12", "-3.11", "-3.10")) {
      try {
        $p = (& py $ver -c "import sys; print(sys.executable)" 2>$null | Select-Object -First 1)
        if ($LASTEXITCODE -eq 0 -and $p -and (Test-Path $p) -and -not $candidates.Contains($p)) { $candidates.Add($p) }
      } catch {}
    }
  }
  foreach ($sub in @("Python312", "Python311", "Python310")) {
    if ($env:LOCALAPPDATA) {
      $lp = Join-Path $env:LOCALAPPDATA "Programs\Python\$sub\python.exe"
      if ((Test-Path $lp) -and -not $candidates.Contains($lp)) { $candidates.Add($lp) }
    }
  }
  foreach ($name in @("python", "python3")) {
    try {
      Get-Command $name -All -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.Source -and (Test-Path $_.Source) -and -not $candidates.Contains($_.Source)) {
          $candidates.Add($_.Source)
        }
      }
    } catch {}
  }

  # Tier 1: Python with mcp 1.x FastMCP (guarantees 17/17 full parameter schemas in Antigravity)
  foreach ($cand in $candidates) {
    try {
      $chk = (& $cand -c "from mcp.server.fastmcp import FastMCP; print('OK')" 2>$null | Select-Object -First 1)
      if ($chk -eq "OK") { return $cand }
    } catch {}
  }
  # Tier 2: Any Python with mcp installed
  foreach ($cand in $candidates) {
    try {
      $chk = (& $cand -c "import mcp; print('OK')" 2>$null | Select-Object -First 1)
      if ($chk -eq "OK") { return $cand }
    } catch {}
  }
  if ($candidates.Count -gt 0) { return $candidates[0] }
  return "python"
}

$ResolvedPython = Find-BestPython -ExplicitExe $PythonExe

Write-Host "[agy-quantchem-suite] Installing into $TargetDir ..."
New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

# In-place recursive copy (preserves running Windows sidecar CWD handle for self-reload)
Copy-Item -Path (Join-Path $SourcePluginDir "*") -Destination $TargetDir -Recurse -Force

# Write machine-local mcp_config.json with detected Python & repo root (never committed to Git)
$McpConfigPath = Join-Path $TargetDir "mcp_config.json"
$McpConfig = @{
  mcpServers = @{
    "agy-quantchem-suite" = @{
      command = $ResolvedPython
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

# Inject QUANTCHEM_REPO_ROOT & QUANTCHEM_PYTHON into sidecar.json env
$SidecarJsonPath = Join-Path $TargetDir "sidecars\quantchem_workbench\sidecar.json"
$SidecarObj = Get-Content $SidecarJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
$SidecarObj | Add-Member -NotePropertyName "env" -NotePropertyValue @{
  QUANTCHEM_REPO_ROOT = $RepoRoot
  QUANTCHEM_PYTHON = $ResolvedPython
} -Force
$SidecarJsonOut = $SidecarObj | ConvertTo-Json -Depth 8
[System.IO.File]::WriteAllText($SidecarJsonPath, $SidecarJsonOut + "`n", (New-Object System.Text.UTF8Encoding($false)))

Write-Host "[agy-quantchem-suite] Installed successfully!"
Write-Host "  Plugin Dir : $TargetDir"
Write-Host "  Repo Root  : $RepoRoot"
Write-Host "  Python     : $ResolvedPython"
$global:LASTEXITCODE = 0
exit 0
