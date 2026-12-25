@echo off
rem Double-click to publish the package. The token is asked for, hidden, and not saved anywhere.
cd /d "%~dp0.."
powershell -NoProfile -Command "$s = Read-Host 'Paste your npm token, then press Enter (it stays hidden)' -AsSecureString; $t = (New-Object Net.NetworkCredential('', $s)).Password.Trim(); if (-not $t) { Write-Host 'No token given.'; exit 1 }; npm.cmd publish ('--//registry.npmjs.org/:_authToken=' + $t) %*; exit $LASTEXITCODE"
if errorlevel 1 (echo. & echo Not published. Read the lines above.) else (echo. & echo Published.)
pause
