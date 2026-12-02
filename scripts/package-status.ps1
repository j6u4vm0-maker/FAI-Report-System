param(
  [string]$RecordRelease = '',
  [string]$RecordExe = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$root = Split-Path -Parent $PSScriptRoot
$stateFile = Join-Path $root '.fai-last-package.json'
$historyFile = Join-Path $root '打包版本紀錄.txt'
$distDir = Join-Path $root 'dist-updates'

function Get-TrackedPackageFiles([string]$BaseDir) {
  $files = New-Object 'System.Collections.Generic.List[IO.FileInfo]'
  $srcDir = Join-Path $BaseDir 'src'
  if (Test-Path -LiteralPath $srcDir -PathType Container) {
    foreach ($f in (Get-ChildItem -LiteralPath $srcDir -File -Recurse)) { $files.Add($f) }
  }
  $rootEntries = @(
    'package.json', 'package-lock.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs',
    'server-https.cjs', 'README.md', 'assets\kst_logo.jpg', 'prisma\schema.prisma',
    '啟動FAI量測報告系統.bat', '停止FAI背景系統.bat', '開通內網防火牆權限.bat', '重建HTTPS憑證.bat'
  )
  foreach ($rel in $rootEntries) {
    $full = Join-Path $BaseDir $rel
    if (Test-Path -LiteralPath $full -PathType Leaf) { $files.Add((Get-Item -LiteralPath $full)) }
  }
  $scriptEntries = @(
    'apply_offline_package.ps1', 'check-offline-update.cjs', 'verify-offline-dependencies.cjs',
    'fai-access.cjs', 'fai_service.ps1', 'package_verified_offline.ps1', 'pdf_to_png.ps1',
    'read_fai_word.ps1', 'setup_https_cert.ps1', 'show_lan_and_open.ps1', 'stop_fai.ps1',
    'OfflineUpdateLauncher.cs'
  )
  foreach ($name in $scriptEntries) {
    $full = Join-Path $BaseDir (Join-Path 'scripts' $name)
    if (Test-Path -LiteralPath $full -PathType Leaf) { $files.Add((Get-Item -LiteralPath $full)) }
  }
  return ,$files.ToArray()
}

$tracked = Get-TrackedPackageFiles $root
$latestSourceUtc = ($tracked | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).LastWriteTimeUtc
$nowLocal = [DateTimeOffset]::UtcNow.ToOffset([TimeSpan]::FromHours(8))

if ($RecordRelease) {
  $record = [ordered]@{
    release = $RecordRelease
    exeName = $RecordExe
    packagedAtUtc = [DateTime]::UtcNow.ToString('o')
    packagedAtLocal = $nowLocal.ToString('yyyy-MM-dd HH:mm:ss')
    latestSourceUtc = $latestSourceUtc.ToString('o')
  }
  $utf8NoBom = [Text.UTF8Encoding]::new($false)
  [IO.File]::WriteAllText($stateFile, ($record | ConvertTo-Json -Depth 3), $utf8NoBom)

  $line = '{0} | 版本 {1} | 產出 {2} | 程式碼最新修改 {3}' -f `
    $nowLocal.ToString('yyyy-MM-dd HH:mm:ss'), `
    $RecordRelease, `
    $RecordExe, `
    ([DateTimeOffset]::new($latestSourceUtc, [TimeSpan]::Zero).ToOffset([TimeSpan]::FromHours(8)).ToString('yyyy-MM-dd HH:mm:ss'))
  $utf8Bom = [Text.UTF8Encoding]::new($true)
  $existingLines = if (Test-Path -LiteralPath $historyFile -PathType Leaf) {
    [IO.File]::ReadAllText($historyFile, $utf8Bom).TrimEnd("`r", "`n")
  } else { '' }
  $newContent = if ($existingLines) { "$existingLines`r`n$line`r`n" } else { "$line`r`n" }
  [IO.File]::WriteAllText($historyFile, $newContent, $utf8Bom)
  exit 0
}

Write-Host '================================================================'
Write-Host '  FAI 離線更新包狀態檢查'
Write-Host '================================================================'

$pendingExes = if (Test-Path -LiteralPath $distDir -PathType Container) {
  @(Get-ChildItem -LiteralPath $distDir -File -Filter 'FAI-Offline-Update-*.exe' | Sort-Object LastWriteTimeUtc -Descending)
} else { @() }

$baselineUtc = $null
$lastLabel = ''
if (Test-Path -LiteralPath $stateFile -PathType Leaf) {
  $last = Get-Content -LiteralPath $stateFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $baselineUtc = [DateTime]::Parse($last.latestSourceUtc, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)
  $lastLabel = "$($last.release)（打包時間：$($last.packagedAtLocal)，檔名：$($last.exeName)）"
} elseif ($pendingExes.Count -gt 0) {
  $newest = $pendingExes[0]
  $baselineUtc = $newest.LastWriteTimeUtc
  $lastLabel = "$($newest.Name)（尚未建立打包紀錄檔，以 .exe 檔案時間推算）"
}

if ($lastLabel) {
  Write-Host "上次打包紀錄：$lastLabel"
} else {
  Write-Host '上次打包紀錄：尚無紀錄（首次建立紀錄後即可自動追蹤）' -ForegroundColor Yellow
}

if ($pendingExes.Count -gt 0) {
  Write-Host "待拿取補丁匣 (dist-updates)：目前有 $($pendingExes[0].Name) 等待剪下帶往離線電腦。" -ForegroundColor Cyan
} else {
  Write-Host '待拿取補丁匣 (dist-updates)：目前為空（最新包已被剪下帶走）。'
}

if ($null -ne $baselineUtc) {
  $changed = @($tracked | Where-Object { $_.LastWriteTimeUtc -gt $baselineUtc } | Sort-Object LastWriteTimeUtc -Descending)
  if ($changed.Count -gt 0) {
    Write-Host ''
    Write-Host "【提醒】自上次打包後共有 $($changed.Count) 個系統檔案已更新，尚未包進補丁：" -ForegroundColor Yellow
    $changed | Select-Object -First 8 | ForEach-Object {
      $rel = $_.FullName.Substring($root.Length + 1)
      $t = [DateTimeOffset]::new($_.LastWriteTimeUtc, [TimeSpan]::Zero).ToOffset([TimeSpan]::FromHours(8)).ToString('yyyy-MM-dd HH:mm:ss')
      Write-Host "  - $rel ($t)" -ForegroundColor Yellow
    }
    if ($changed.Count -gt 8) { Write-Host "  … 其餘 $($changed.Count - 8) 個檔案已省略" -ForegroundColor Yellow }
    Write-Host '建議執行「一鍵打包更新檔.bat」產生最新離線補丁包。' -ForegroundColor Yellow
  } else {
    Write-Host ''
    Write-Host '【狀態】程式碼自上次打包後無新異動，無須重新打包。' -ForegroundColor Green
  }
}
Write-Host '================================================================'
