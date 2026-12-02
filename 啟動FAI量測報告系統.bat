@echo off
cd /d "%~dp0"
title KST FAI Server Launcher
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\show_lan_and_open.ps1"
