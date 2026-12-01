<#
.SYNOPSIS
Harden NTFS ACL permissions on the Gaussian DSH out-of-band approvals directory.

.DESCRIPTION
Restricts access on `<data_dir>\approvals` (which holds `.human_signing_key`,
single-use `grants\`, and `execution_audit.jsonl`) to ONLY the owner/Administrators
or a specified dedicated operator account, preventing accidental cross-account
or broad-group exposure on shared Windows workstations.
#>
param(
    [string]$DataDir = $(if ($env:GAUSSIAN_DATA_DIR) { $env:GAUSSIAN_DATA_DIR } else { Join-Path $env:USERPROFILE ".gaussian-dsh" }),
    [string]$OwnerAccount = "$env:USERDOMAIN\$env:USERNAME",
    [switch]$WhatIf
)

$ErrorActionPreference = "Stop"
$approvalsDir = Join-Path $DataDir "approvals"
if (-not (Test-Path -LiteralPath $approvalsDir)) {
    New-Item -ItemType Directory -Force -Path $approvalsDir | Out-Null
}

Write-Host "Target approvals directory: $approvalsDir" -ForegroundColor Cyan
Write-Host "Granting exclusive Full Control to: $OwnerAccount (+ SYSTEM / Administrators)" -ForegroundColor Cyan

$icaclsArgs = @(
    $approvalsDir,
    "/inheritance:r",
    "/grant:r", "${OwnerAccount}:(OI)(CI)F",
    "/grant:r", "SYSTEM:(OI)(CI)F",
    "/grant:r", "Administrators:(OI)(CI)F"
)

if ($WhatIf) {
    Write-Host "[WhatIf] icacls $($icaclsArgs -join ' ')" -ForegroundColor Yellow
    exit 0
}

& icacls @icaclsArgs
if ($LASTEXITCODE -ne 0) {
    throw "icacls failed with exit code $LASTEXITCODE"
}

Write-Host "NTFS ACL hardening complete. To isolate from same-user AI Agent shells, run the Agent under a separate Windows standard account." -ForegroundColor Green
