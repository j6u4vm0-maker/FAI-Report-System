$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$rootDir = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'fai_service.ps1')
$port = 3080
$service = $null
$urlTxtPath = Join-Path $rootDir '連線網址紀錄.txt'
$logPath = Join-Path $rootDir 'server_runtime'
$checker = Join-Path $PSScriptRoot 'check-offline-update.cjs'
$ready = $false

try {
  $node = (Get-Command node.exe -ErrorAction Stop).Source
  $existing = @(Get-FaiListenerIds $rootDir $port)
  & (Join-Path $PSScriptRoot 'setup_https_cert.ps1')
  $certificate = $env:KST_FAI_HTTPS_CER
  if (-not $certificate -or -not (Test-Path -LiteralPath $certificate -PathType Leaf)) {
    throw '找不到健康檢查需要的 HTTPS 憑證檔案。'
  }
  # Windows PowerShell 5.1 會省略傳給 node.exe 的空字串。HTTPS 模式以 - 保留備份檔參數的位置。
  $healthArgs = @($checker, 'https', $rootDir, '-', "https://127.0.0.1:$port", $certificate)
  $accounts = & $node (Join-Path $PSScriptRoot 'fai-access.cjs') $rootDir
  if ($LASTEXITCODE -ne 0) { throw '無法建立或讀取 FAI 帳號設定。' }

  $buildId = Join-Path $rootDir '.next\BUILD_ID'
  $sourceFiles = @(Get-ChildItem -LiteralPath (Join-Path $rootDir 'src') -File -Recurse)
  $sourceFiles += @(Get-Item -LiteralPath @(
    (Join-Path $rootDir 'next.config.ts'), (Join-Path $rootDir 'package.json'),
    (Join-Path $rootDir 'postcss.config.mjs'), (Join-Path $rootDir 'tsconfig.json')))
  $needsBuild = -not (Test-Path -LiteralPath $buildId)
  if (-not $needsBuild) {
    $builtAt = (Get-Item -LiteralPath $buildId).LastWriteTimeUtc
    $needsBuild = @($sourceFiles | Where-Object { $_.LastWriteTimeUtc -gt $builtAt }).Count -gt 0
  }

  if ($needsBuild) {
    Write-Host '正在建立正式版程式…'
    Stop-FaiService $rootDir $port
    $existing = @()
    $next = Join-Path $rootDir 'node_modules\next\dist\bin\next'
    $env:NEXT_TELEMETRY_DISABLED = '1'
    $build = Start-Process -FilePath $node -WorkingDirectory $rootDir -WindowStyle Hidden -Wait -PassThru `
      -ArgumentList ('"{0}" build' -f $next) -RedirectStandardOutput "$rootDir\server_build.log" -RedirectStandardError "$rootDir\server_build.log.err"
    if ($build.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $buildId)) { throw '正式版建置失敗，請查看 server_build.log.err。' }
  }

  if ($existing.Count -gt 0) {
    try {
      & $node @healthArgs 2>$null
      $ready = $LASTEXITCODE -eq 0
    } catch {
      $ready = $false
    }
    if (-not $ready) { Stop-FaiService $rootDir $port }
  }
  if (-not $ready) {
    $env:PORT = "$port"
    $entry = Join-Path $rootDir 'server-https.cjs'
    $service = Start-Process -FilePath $node -WorkingDirectory $rootDir -WindowStyle Hidden -PassThru `
      -ArgumentList ('"{0}"' -f $entry) -RedirectStandardOutput "$logPath.log" -RedirectStandardError "$logPath.err"
    $runtimeReady = $false
    for ($i = 0; $i -lt 60; $i++) {
      if ($service.HasExited) { throw 'FAI 服務提前停止，請查看 server_runtime.err。' }
      if (@(Get-FaiListenerIds $rootDir $port) -contains $service.Id) {
        $runtimeReady = $true
        break
      }
      Start-Sleep -Milliseconds 250
    }
    if (-not $runtimeReady) { throw '等待 HTTPS 服務啟動逾時。' }
    & $node @healthArgs
    if ($LASTEXITCODE -ne 0) { throw 'HTTPS 或資料庫健康檢查失敗，請查看 server_runtime.err。' }
    $ready = $true
  }

  $lan = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
    Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' } |
    ForEach-Object { $_.GetIPProperties().UnicastAddresses } |
    Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' -and $_.Address.ToString() -notlike '169.254.*' } |
    ForEach-Object { 'https://{0}:{1}' -f $_.Address, $port } | Sort-Object -Unique)
  $releaseLabel = '開發測試環境（未套用離線更新包）'
  $releaseFile = Join-Path $rootDir 'FAI-Release.json'
  if (Test-Path -LiteralPath $releaseFile -PathType Leaf) {
    try {
      $relInfo = Get-Content -LiteralPath $releaseFile -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($relInfo.release) { $releaseLabel = [string]$relInfo.release }
    } catch {}
  }
  $local = "https://localhost:$port"
  @("系統版本：$releaseLabel", "主機：$env:COMPUTERNAME", "本機：$local", '內網共用網址：') + $lan |
    Set-Content -LiteralPath $urlTxtPath -Encoding UTF8
  Write-Host 'FAI 已通過 HTTPS 與資料庫檢查。'
  if ($accounts) { Write-Host "帳號設定檔：$accounts" }
  else { Write-Host '目前為測試模式，可直接使用。' }
  Start-Process -FilePath 'notepad.exe' -ArgumentList ('"{0}"' -f $urlTxtPath)
  Start-Process $local
} catch {
  if (-not $ready -and $service -and -not $service.HasExited) { Stop-Process -InputObject $service -ErrorAction SilentlyContinue }
  Write-Host "FAI 啟動失敗：$($_.Exception.Message)" -ForegroundColor Red
  Read-Host '按 Enter 結束'
  exit 1
}
