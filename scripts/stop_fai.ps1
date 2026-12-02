$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'fai_service.ps1')
try {
  Stop-FaiService (Split-Path -Parent $PSScriptRoot) 3080
  Write-Host 'FAI 服務已停止。'
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  Read-Host '按 Enter 結束'
  exit 1
}
