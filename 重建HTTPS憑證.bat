@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup_https_cert.ps1" -Recreate
if errorlevel 1 (
  echo.
  echo HTTPS 憑證建立失敗，請將畫面內容提供給系統維護人員。
  pause
  exit /b 1
)
echo.
echo HTTPS 憑證已重建。請重新執行「啟動FAI量測報告系統.bat」。
pause
