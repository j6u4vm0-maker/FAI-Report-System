@echo off
setlocal
cd /d "%~dp0"
title Package FAI Offline Update EXE
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\package-status.ps1"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\package_verified_offline.ps1"
set "FAI_PACKAGE_RC=%errorlevel%"
if "%FAI_PACKAGE_RC%"=="0" explorer.exe "%~dp0dist-updates"
pause
exit /b %FAI_PACKAGE_RC%
