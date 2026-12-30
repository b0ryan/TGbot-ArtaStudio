# LOCAL DEV ONLY — запуск бота на Windows с VPN/Hiddify. На сервере не использовать.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$env:POLINA_LOCAL = '1'
Remove-Item Env:BOT_TOKEN -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "name = 'node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*bot.mjs*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 400
if (Test-Path (Join-Path $PWD '.polina-bot.lock')) {
  Remove-Item (Join-Path $PWD '.polina-bot.lock') -Force -ErrorAction SilentlyContinue
}
Write-Host '[LOCAL DEV] POLINA_LOCAL=1 — токен из .env / .env_test, прокси из .env.local'
Write-Host '[LOCAL DEV] Hiddify должен быть включён'
node bot.mjs