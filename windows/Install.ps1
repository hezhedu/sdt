param([Parameter(Mandatory=$true)][string]$Registry)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not [Environment]::Is64BitOperatingSystem) { throw '64-bit Windows is required.' }
$arch = & node -p 'process.arch'
if ($LASTEXITCODE -ne 0 -or $arch.Trim() -ne 'x64') { throw 'Install x64 Node.js first.' }
$major = & node -p 'parseInt(process.versions.node)'
if ([int]$major -lt 22) { throw 'Use supported Node.js 22+ (x64).' }
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
& node scripts/prepare-lock.mjs $Registry
if ($LASTEXITCODE -ne 0) { throw 'Cannot prepare the internal lockfile.' }
& npm.cmd ci --include=dev --registry=$Registry --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Dependency install failed. Check internal registry access and authentication.' }
if (-not (Test-Path 'config/intranet.local.json')) {
    Copy-Item 'config/intranet.example.json' 'config/intranet.local.json'
}
Write-Host 'Installed. Edit config/intranet.local.json, set credentials, then run the doctor command.'
Write-Host 'No browser download was requested. Chrome must already be installed.'
