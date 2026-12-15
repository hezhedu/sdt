param([string]$NodePath = 'node', [string]$CliPath = 'playwright-cli')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
& $NodePath --version
if ($LASTEXITCODE -ne 0) { throw 'Use an existing Node executable. Nothing will be installed.' }
if (-not (Test-Path 'config/playwright-cli.local.json')) {
    $config = Get-Content 'config/playwright-cli.example.json' -Raw | ConvertFrom-Json
    $config.command = $CliPath
    $config | ConvertTo-Json -Depth 8 | Set-Content 'config/playwright-cli.local.json' -Encoding UTF8
}
Write-Host 'Local CLI config is ready. Review it locally and fill the target URL.'
Write-Host 'No npm install, browser download, CLI upgrade or version pin was performed.'
Write-Host 'Next: open this project in OpenCode and load spec-driven-testing.'
