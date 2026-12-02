@echo off
chcp 65001 >nul
:: 檢查是否具備系統管理員權限，若無則自動要求提權
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo 正在請求系統管理員權限以開通 Windows 防火牆 3080 連接埠...
    powershell -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

echo ================================================================
echo   正在設定 Windows 防火牆規則 (允許內網電腦連入 Port 3080)...
echo ================================================================
netsh advfirewall firewall delete rule name="KST_FAI_Report_System_3080" >nul 2>&1
netsh advfirewall firewall delete rule name="KST_FAI_Report_3080" >nul 2>&1
netsh advfirewall firewall add rule name="KST_FAI_Report_System_3080" dir=in action=allow protocol=TCP localport=3080 remoteip=localsubnet

echo.
echo ✓ 防火牆規則設定完成！僅允許同一子網的電腦連線進入本系統。
echo.
pause
