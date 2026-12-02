param(
  [Parameter(Mandatory = $true)][string]$ExtractDir,
  [Parameter(Mandatory = $true)][string]$TargetDir,
  [switch]$LoopbackOnly,
  [ValidateRange(1024,65535)][int]$PublicPort = 3080
)

$ErrorActionPreference = 'Stop'
$target = (Resolve-Path -LiteralPath $TargetDir).ProviderPath.TrimEnd('\')
$source = (Resolve-Path -LiteralPath $ExtractDir).ProviderPath.TrimEnd('\')
function AtTarget([string]$Name) { Join-Path $target $Name }
function Make-Parent([string]$File) {
  New-Item -ItemType Directory -Path (Split-Path -Parent $File) -Force | Out-Null
}
function Require-File([string]$File) {
  if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { throw "找不到必要檔案：$File" }
}
function Get-Sha256([string]$File) {
  $stream = [IO.File]::OpenRead($File)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { [BitConverter]::ToString($sha.ComputeHash($stream)) } finally { $sha.Dispose(); $stream.Dispose() }
}
function Get-FreeLocalPort {
  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  try { $listener.Start(); return $listener.LocalEndpoint.Port } finally { $listener.Stop() }
}
function Start-Node([string]$Entry, [string[]]$Arguments, [string]$WorkingDir, [string]$LogBase, [switch]$Wait) {
  Start-Process -FilePath $node -WorkingDirectory $WorkingDir -WindowStyle Hidden -PassThru -Wait:$Wait `
    -ArgumentList (@('"' + $Entry + '"') + $Arguments) `
    -RedirectStandardOutput "$LogBase.log" -RedirectStandardError "$LogBase.err"
}
function Wait-Local([System.Diagnostics.Process]$Process, [int]$Port) {
  for ($i = 0; $i -lt 100; $i++) {
    if ($Process.HasExited) { throw '新版服務提早停止，請查看服務錯誤紀錄。' }
    $tcp = New-Object Net.Sockets.TcpClient
    try { $tcp.Connect('127.0.0.1', $Port); return } catch {} finally { $tcp.Dispose() }
    Start-Sleep -Milliseconds 250
  }
  throw "無法啟動本機連接埠 $Port。"
}
function Invoke-Check([string]$Mode, [string]$BackupFile, [string]$Address = '', [string]$Certificate = '') {
  & $node $checker $Mode $target $BackupFile $Address $Certificate
  if ($LASTEXITCODE -ne 0) { throw "資料檢查失敗：$Mode" }
}

$backup = $null
$stage = $null
$migrationProcess = $null
$productionProcess = $null
$ready = $false
$transcript = $false
$previousServiceWasHttps = $false
$releasedFiles = New-Object 'System.Collections.Generic.List[string]'
$migrationStarted = $false
try {
  $node = (Get-Command node.exe -ErrorAction Stop).Source
  $next = AtTarget 'node_modules\next\dist\bin\next'
  $db = AtTarget 'prisma\dev.db'
  $drawings = AtTarget 'drawings'
  $checker = Join-Path $source 'scripts\check-offline-update.cjs'
  foreach ($file in @((AtTarget 'package.json'), (AtTarget '.env'), $db, $checker)) { Require-File $file }
  foreach ($pathToCheck in @((AtTarget 'prisma'), $db, $drawings)) {
    if ((Get-Item -LiteralPath $pathToCheck -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
      throw "資料位置使用連結，已停止：$pathToCheck"
    }
  }
  $pkg = Get-Content -LiteralPath (AtTarget 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($pkg.name -ne 'fai-report-next') { throw '請把更新檔放在原本的 FAI 系統資料夾。' }
  $databaseLine = @(Get-Content -LiteralPath (AtTarget '.env') -Encoding UTF8 | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' })
  if ($databaseLine.Count -ne 1 -or $databaseLine[0] -notmatch '^\s*DATABASE_URL\s*=\s*["'']?file:\./dev\.db["'']?\s*(#.*)?$') {
    throw '此更新包需要使用原本的 prisma\dev.db。偵測到自訂資料庫路徑，已停止。'
  }
  if ($env:DATABASE_URL -and $env:DATABASE_URL -ne 'file:./dev.db') { throw '目前 Windows 帳號設定了其他 DATABASE_URL，已停止。' }
  $portLine = @(Get-Content -LiteralPath (AtTarget '.env') -Encoding UTF8 | Where-Object { $_ -match '^\s*PORT\s*=' })
  if (-not $LoopbackOnly -and (($portLine.Count -gt 0 -and ($portLine.Count -ne 1 -or $portLine[0] -notmatch '^\s*PORT\s*=\s*["'']?3080["'']?\s*(#.*)?$')) -or ($env:PORT -and $env:PORT -ne '3080'))) {
    throw '偵測到自訂連接埠，已停止。'
  }
  if (-not (Test-Path -LiteralPath $drawings -PathType Container)) { throw '找不到原有 drawings 圖面資料夾，已停止。' }
  foreach ($name in @('.env.local', '.env.production', '.env.production.local')) {
    $override = AtTarget $name
    if ((Test-Path -LiteralPath $override) -and (Select-String -LiteralPath $override -Pattern '^\s*(DATABASE_URL|PORT)\s*=' -Quiet)) {
      throw "找到可能改變資料庫或連接埠的設定檔：$name"
    }
  }

  $tag = (Get-Date -Format 'yyyyMMdd_HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8)
  $stage = AtTarget ('.fai-stage-' + [guid]::NewGuid().ToString('N').Substring(0,8))
  New-Item -ItemType Directory -Path $stage | Out-Null
  $files = @('src', 'scripts', 'assets\kst_logo.jpg', 'package.json', 'package-lock.json', 'prisma\schema.prisma', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs', 'FAI-Release.json',
    'server-https.cjs', 'README.md', '啟動FAI量測報告系統.bat', '停止FAI背景系統.bat', '開通內網防火牆權限.bat',
    '重建HTTPS憑證.bat')
  foreach ($entry in $files) {
    $file = Join-Path $source $entry
    if (-not (Test-Path -LiteralPath $file)) { throw "更新包缺少：$entry" }
    $stagedFile = Join-Path $stage $entry
    Make-Parent $stagedFile
    Copy-Item -LiteralPath $file -Destination $stagedFile -Recurse
  }
  $release = Get-Content -LiteralPath (Join-Path $stage 'FAI-Release.json') -Raw | ConvertFrom-Json
  Write-Host "FAI 發布版本：$($release.release)"
  $platform = & $node -p 'process.platform+String.fromCharCode(58)+process.arch'
  if ($LASTEXITCODE -ne 0 -or $platform -ne $release.platform) {
    throw "此更新包需要 $($release.platform) 的 Node.js，偵測到 $platform。"
  }
  $bundled = Join-Path $source 'node_modules'
  $modules = Get-Item -LiteralPath $bundled -Force
  if (-not $modules.PSIsContainer -or $modules.FullName -ne $bundled -or
      ($modules.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw '更新包的套件目錄不正確。' }
  $resolvedStage = (Resolve-Path -LiteralPath $stage).ProviderPath
  if ((Split-Path -Parent $resolvedStage) -ne $target -or (Split-Path -Leaf $resolvedStage) -notmatch '^\.fai-stage-[a-f0-9]{8}$') {
    throw '無法驗證更新暫存位置。'
  }
  Move-Item -LiteralPath $bundled -Destination (Join-Path $resolvedStage 'node_modules')
  $stageNext = Join-Path $stage 'node_modules\next\dist\bin\next'
  Require-File $stageNext
  Write-Host '[1/5] 檢查隨附的 Windows 套件及 SQLite 引擎，並在暫存區建置。'
  $env:NEXT_TELEMETRY_DISABLED = '1'
  $env:npm_config_offline = 'true'
  $env:PRISMA_HIDE_UPDATE_MESSAGE = '1'
  $env:DATABASE_URL = 'file:' + ((Join-Path $stage 'unused-build.db').Replace('\','/'))
  & $node $checker preflight $stage (Join-Path $stage 'engine-check.db')
  if ($LASTEXITCODE -ne 0) { throw '隨附的套件與這台電腦的 Node.js 不相容，原系統仍在。' }
  $build = Start-Node $stageNext @('build') $stage (Join-Path $stage 'build') -Wait
  if ($build.ExitCode -ne 0) { throw "新版建置失敗，結束代碼：$($build.ExitCode)。請查看：$stage\build.err" }
  Require-File (Join-Path $stage '.next\BUILD_ID')
  $env:DATABASE_URL = 'file:' + $db.Replace('\','/')

  $listeners = @(Get-NetTCPConnection -LocalPort $PublicPort -State Listen -ErrorAction SilentlyContinue)
  $pids = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
  foreach ($serviceId in $pids) {
    $service = Get-CimInstance Win32_Process -Filter "ProcessId=$serviceId"
    $argsText = $service.CommandLine
    if ($service.Name -ne 'node.exe' -or -not $argsText -or $argsText.IndexOf($target + '\', [StringComparison]::OrdinalIgnoreCase) -lt 0 -or
        ($argsText -notmatch '(?i)(server-https\.cjs|node_modules\\next\\dist)')) {
      throw "連接埠 $PublicPort 正由無法辨識的程式使用，已停止。"
    }
    if ($argsText -match '(?i)server-https\.cjs') { $previousServiceWasHttps = $true }
  }
  foreach ($serviceId in $pids) {
    $serviceProcess = Get-Process -Id $serviceId
    Stop-Process -InputObject $serviceProcess
    if (-not $serviceProcess.WaitForExit(10000)) { throw '原服務未能停止。' }
  }
  if (Get-NetTCPConnection -LocalPort $PublicPort -State Listen -ErrorAction SilentlyContinue) {
    throw '原服務仍在運行，請先停止 FAI。'
  }

  Write-Host '[2/5] 備份 SQLite 與圖面，驗證資料庫及每個圖面檔。'
  $backup = AtTarget ("backups\before-offline-update-$tag")
  New-Item -ItemType Directory -Path $backup -Force | Out-Null
  Start-Transcript -LiteralPath (Join-Path $backup 'update.log') | Out-Null
  $transcript = $true
  Copy-Item -LiteralPath (Join-Path $stage 'build.log') -Destination $backup
  Copy-Item -LiteralPath (Join-Path $stage 'build.err') -Destination $backup
  $backupDb = Join-Path $backup 'dev.db'
  # Windows PowerShell 5.1 會省略空字串，必須保留網址及憑證欄位給暫存套件路徑定位。
  & $node $checker backup $target $backupDb '-' '-' $stage
  if ($LASTEXITCODE -ne 0) { throw '資料庫備份驗證失敗。' }
  $backupDrawings = Join-Path $backup 'drawings'
  Copy-Item -LiteralPath $drawings -Destination $backupDrawings -Recurse
  $drawingFiles = @(Get-ChildItem -LiteralPath $drawings -File -Recurse -Force)
  $copies = @(Get-ChildItem -LiteralPath $backupDrawings -File -Recurse -Force)
  if ($drawingFiles.Count -ne $copies.Count) { throw '圖面備份檔案數不符。' }
  foreach ($file in $drawingFiles) {
    $copy = Join-Path $backupDrawings ($file.FullName.Substring($drawings.Length + 1))
    if ((Get-Sha256 $file.FullName) -ne (Get-Sha256 $copy)) { throw "圖面備份驗證失敗：$copy" }
  }
  Write-Host "備份已驗證：$backup（$($copies.Count) 個圖面檔）"
  if (-not $LoopbackOnly) {
    & (Join-Path $stage 'scripts\setup_https_cert.ps1')
    $accounts = & $node (Join-Path $stage 'scripts\fai-access.cjs') $target
    if ($LASTEXITCODE -ne 0) { throw '無法建立或讀取 FAI 帳號設定。' }
  }

  Write-Host '[3/5] 更新程式，保留現場資料、圖面和原有設定。'
  $oldProgram = Join-Path $backup 'previous-program'
  New-Item -ItemType Directory -Path $oldProgram | Out-Null
  $files += @('.next', 'node_modules')
  $legacyPackagers = @('打包輕量更新檔.bat', '打包單檔一鍵更新包.bat')
  $files += $legacyPackagers
  foreach ($entry in $files) {
    $destination = AtTarget $entry
    Make-Parent $destination
    if (Test-Path -LiteralPath $destination) {
      $item = Get-Item -LiteralPath $destination -Force
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "程式路徑是連結，已停止：$destination" }
      $previous = Join-Path $oldProgram $entry
      Make-Parent $previous
      Move-Item -LiteralPath $destination -Destination $previous
    }
    $releasedFiles.Add($entry)
    if ($entry -notin $legacyPackagers) {
      Move-Item -LiteralPath (Join-Path $stage $entry) -Destination $destination
    }
  }

  Write-Host '[4/5] 在本機移轉，逐份核對原有報告、批號、量測值和圖面。'
  $privatePort = Get-FreeLocalPort
  $migrationStarted = $true
  $migrationProcess = Start-Node $next @('start','-H','127.0.0.1','-p',"$privatePort") $target (Join-Path $backup 'migration')
  Wait-Local $migrationProcess $privatePort
  Invoke-Check 'verify' $backupDb "http://127.0.0.1:$privatePort"
  Stop-Process -Id $migrationProcess.Id
  $migrationProcess.WaitForExit()
  $migrationProcess = $null

  if (-not $LoopbackOnly) {
    Write-Host '[5/5] 啟動 HTTPS 正式服務並確認報告清單可讀。'
    $env:PORT = "$PublicPort"
    $productionProcess = Start-Node (AtTarget 'server-https.cjs') @() $target (AtTarget 'server_runtime')
    Wait-Local $productionProcess $PublicPort
    $cer = $env:KST_FAI_HTTPS_CER
    Invoke-Check 'https' $backupDb "https://127.0.0.1:$PublicPort" $cer
    $urls = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object {
      $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.AddressState -eq 'Preferred'
    } | ForEach-Object { "https://$($_.IPAddress):$PublicPort" } | Sort-Object -Unique)
    $summary = @("系統版本：$($release.release)", "啟動主機名稱：$env:COMPUTERNAME", "備份：$backup", "本機：https://localhost:$PublicPort", '內網連線網址：') + $urls
    $summary | Set-Content -LiteralPath (AtTarget '連線網址紀錄.txt') -Encoding UTF8
    $summary | ForEach-Object { Write-Host $_ }
    if ($accounts) { Write-Host "管理者／填報者帳號設定檔：$accounts" }
    else { Write-Host '目前為測試模式，可直接使用。' }
  }
  $ready = $true
  Write-Host '更新與移轉驗證完成。' -ForegroundColor Green

  try {
    $backupsRoot = AtTarget 'backups'
    if (Test-Path -LiteralPath $backupsRoot -PathType Container) {
      $oldUpdateBackups = @(Get-ChildItem -LiteralPath $backupsRoot -Directory |
        Where-Object { $_.Name -match '^before-offline-update-\d{8}_\d{6}-[a-f0-9]{8}$' } |
        Sort-Object Name -Descending |
        Select-Object -Skip 5)
      if ($oldUpdateBackups.Count -gt 0) {
        foreach ($oldDir in $oldUpdateBackups) {
          Remove-Item -LiteralPath $oldDir.FullName -Recurse -Force
        }
        Write-Host "已清理 $($oldUpdateBackups.Count) 份較舊的更新前備份（保留最近 5 份）。"
      }
    }
  } catch {
    Write-Warning "清理較舊更新前備份時略過部分檔案：$($_.Exception.Message)"
  }
} catch {
  $updateError = $_
  Write-Host "更新已停止：$($_.Exception.Message)" -ForegroundColor Red
  try {
    foreach ($process in @($migrationProcess, $productionProcess)) {
      if ($process -and -not $process.HasExited) {
        Stop-Process -InputObject $process
        if (-not $process.WaitForExit(10000)) { throw '新版服務仍在運作，暫停還原。' }
      }
    }
    if ($releasedFiles.Count -or $migrationStarted) {
      $failed = Join-Path $backup 'failed-program'
      New-Item -ItemType Directory -Path $failed | Out-Null
      foreach ($entry in $releasedFiles) {
        $destination = AtTarget $entry
        if (Test-Path -LiteralPath $destination) {
          $failedFile = Join-Path $failed $entry
          Make-Parent $failedFile
          Move-Item -LiteralPath $destination -Destination $failedFile
        }
        $previous = Join-Path $oldProgram $entry
        if (Test-Path -LiteralPath $previous) { Move-Item -LiteralPath $previous -Destination $destination }
      }
      if ($migrationStarted) {
        foreach ($suffix in @('-wal', '-shm', '-journal')) {
          $sidecar = $db + $suffix
          if (Test-Path -LiteralPath $sidecar) { Move-Item -LiteralPath $sidecar -Destination (Join-Path $failed ('dev.db' + $suffix)) }
        }
        $restoredDb = $db + '.restore-' + $tag
        Copy-Item -LiteralPath $backupDb -Destination $restoredDb
        [IO.File]::Replace($restoredDb, $db, (Join-Path $failed 'dev.db'))
      }
      Write-Host '已還原更新前的程式與資料庫，圖面保留在原位置。' -ForegroundColor Yellow
    }
    if ($previousServiceWasHttps -and -not $LoopbackOnly -and
        -not (Get-NetTCPConnection -LocalPort $PublicPort -State Listen -ErrorAction SilentlyContinue)) {
      $env:DATABASE_URL = 'file:' + $db.Replace('\','/')
      $env:PORT = "$PublicPort"
      & (Join-Path $target 'scripts\setup_https_cert.ps1')
      $previousProcess = Start-Node (AtTarget 'server-https.cjs') @() $target (AtTarget 'server_runtime')
      Wait-Local $previousProcess $PublicPort
      Write-Host '原 HTTPS 服務已重新啟動。'
    }
  } catch {
    Write-Host "還原或恢復服務未完成：$($_.Exception.Message)" -ForegroundColor Red
  }
  if ($backup) { Write-Host "備份及移轉紀錄：$backup" }
  if ($stage) { Write-Host "暫存及建置紀錄：$stage" }
  throw $updateError
} finally {
  if ($migrationProcess -and -not $migrationProcess.HasExited) { Stop-Process -Id $migrationProcess.Id -ErrorAction SilentlyContinue }
  if (-not $ready -and $productionProcess -and -not $productionProcess.HasExited) { Stop-Process -Id $productionProcess.Id -ErrorAction SilentlyContinue }
  if ($transcript) { Stop-Transcript | Out-Null }
  if ($ready -and $stage) {
    $resolved = (Resolve-Path -LiteralPath $stage).ProviderPath
    if ((Split-Path -Parent $resolved) -eq $target -and (Split-Path -Leaf $resolved) -match '^\.fai-stage-[a-f0-9]{8}$') {
      try { Remove-Item -LiteralPath $resolved -Recurse -Force }
      catch { Write-Warning "更新已完成。暫存資料夾尚未移除：$resolved" }
    }
  }
}
