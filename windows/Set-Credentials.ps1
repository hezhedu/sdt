$ErrorActionPreference = 'Stop'
$env:SDT_USERNAME = Read-Host 'Test username (stored only in this process environment)'
$secure = Read-Host 'Test password' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $env:SDT_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); $secure.Dispose() }
Write-Host 'Credentials set for this PowerShell process and child processes. Values are not printed.'
Write-Host 'An already-running OpenCode app will not inherit these values; launch it from this process or set them in its own execution environment.'
