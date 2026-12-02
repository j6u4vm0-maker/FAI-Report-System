@echo off
setlocal
cd /d "%~dp0"
title FAI 離線更新包狀態檢查
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\package-status.ps1"
pause
