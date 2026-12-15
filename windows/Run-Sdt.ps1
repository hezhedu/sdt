param(
    [ValidateSet('Doctor','Plan','Run')][string]$Stage = 'Doctor',
    [string]$EnvironmentFile = 'config/intranet.local.json'
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path $EnvironmentFile)) { throw 'Environment file missing. Run Install.ps1 or copy the example first.' }
if (-not $env:SDT_USERNAME -or -not $env:SDT_PASSWORD) {
    . (Join-Path $PSScriptRoot 'Set-Credentials.ps1')
}
switch ($Stage) {
    'Doctor' { & npm.cmd run sdt:doctor -- --env $EnvironmentFile }
    'Plan' { & npm.cmd run sdt:review -- plan --env $EnvironmentFile }
    'Run' { & npm.cmd run sdt:run -- --env $EnvironmentFile }
}
exit $LASTEXITCODE
