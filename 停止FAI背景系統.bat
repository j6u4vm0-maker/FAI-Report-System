@echo off
cd /d "%~dp0"
title Stop KST FAI Server
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop_fai.ps1"
