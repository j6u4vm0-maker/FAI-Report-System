$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$root = Split-Path -Parent $PSScriptRoot
$temp = Join-Path ([IO.Path]::GetTempPath()) ('fai-package-' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $temp 'app'
$delivery = Join-Path $temp 'delivery'
$payload = Join-Path $delivery 'FAI-Secure-Update-Payload.zip'
$release = 'FAI-' + [DateTimeOffset]::UtcNow.ToOffset([TimeSpan]::FromHours(8)).ToString('yyyyMMdd-HHmmss')
$outputDir = Join-Path $root 'dist-updates'
New-Item -ItemType Directory -Path @($stage, $delivery, $outputDir) -Force | Out-Null
$output = Join-Path $outputDir ('FAI-Offline-Update-' + $release + '.exe')
$partial = "$output.partial"
$node = (Get-Command node.exe -ErrorAction Stop).Source
$tar = (Get-Command tar.exe -ErrorAction Stop).Source
$verify = Join-Path $PSScriptRoot 'verify-offline-dependencies.cjs'

try {
  $items = @('src', 'package.json', 'package-lock.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs',
    'server-https.cjs', 'README.md', '啟動FAI量測報告系統.bat', '停止FAI背景系統.bat', '開通內網防火牆權限.bat',
    '重建HTTPS憑證.bat')
  foreach ($name in $items) { Copy-Item -LiteralPath (Join-Path $root $name) -Destination $stage -Recurse }

  $assetDir = Join-Path $stage 'assets'
  New-Item -ItemType Directory -Path $assetDir -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $root 'assets\kst_logo.jpg') -Destination $assetDir
  $schemaDir = Join-Path $stage 'prisma'
  New-Item -ItemType Directory -Path $schemaDir -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $root 'prisma\schema.prisma') -Destination $schemaDir
  $stagedScripts = Join-Path $stage 'scripts'
  New-Item -ItemType Directory -Path $stagedScripts -Force | Out-Null
  $scripts = @('apply_offline_package.ps1', 'check-offline-update.cjs', 'verify-offline-dependencies.cjs',
    'fai-access.cjs', 'fai_service.ps1', 'package_verified_offline.ps1', 'pdf_to_png.ps1', 'read_fai_word.ps1',
    'setup_https_cert.ps1', 'show_lan_and_open.ps1', 'stop_fai.ps1', 'OfflineUpdateLauncher.cs')
  foreach ($name in $scripts) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $stagedScripts
  }
  $utf8 = [Text.UTF8Encoding]::new($true)
  foreach ($file in Get-ChildItem -LiteralPath $stagedScripts -Filter '*.ps1' -File) {
    [IO.File]::WriteAllText($file.FullName, [IO.File]::ReadAllText($file.FullName), $utf8)
  }

  $tsc = Join-Path $root 'node_modules\typescript\bin\tsc'
  if (Test-Path -LiteralPath $tsc -PathType Leaf) {
    Write-Host '正在執行打包前 TypeScript 型別檢查…'
    & $node $tsc --noEmit -p (Join-Path $root 'tsconfig.json')
    if ($LASTEXITCODE -ne 0) { throw 'TypeScript 型別檢查失敗，已中止離線更新檔打包。' }
  }

  $moduleRoot = $root
  $verified = & $node $verify $moduleRoot
  $dependencyCheckPassed = $LASTEXITCODE -eq 0
  $generatedSchema = Join-Path $root 'node_modules\.prisma\client\schema.prisma'
  $targetSchema = Join-Path $schemaDir 'schema.prisma'
  $schemaMatches = (Test-Path -LiteralPath $generatedSchema -PathType Leaf) -and (
    ((Get-FileHash -LiteralPath $generatedSchema).Hash -eq (Get-FileHash -LiteralPath $targetSchema).Hash) -or
    (([IO.File]::ReadAllText($generatedSchema) -replace '\s+', ' ').Trim() -eq ([IO.File]::ReadAllText($targetSchema) -replace '\s+', ' ').Trim())
  )

  if (-not $dependencyCheckPassed -or -not $schemaMatches) {
    $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
    $lockedEngineVersion = & $node -p "require(process.argv[1]).packages['node_modules/@prisma/engines-version']?.version || ''" (Join-Path $stage 'package-lock.json')
    $engineVersionFile = Join-Path $root 'node_modules\@prisma\engines-version\package.json'
    $engineDir = Join-Path $root 'node_modules\@prisma\engines'
    $schemaEngine = Join-Path $engineDir 'schema-engine-windows.exe'
    $queryEngine = Join-Path $engineDir 'query_engine-windows.dll.node'
    $canReuseEngines = $lockedEngineVersion -and (Test-Path -LiteralPath $engineVersionFile -PathType Leaf) -and
      ((Get-Content -LiteralPath $engineVersionFile -Raw | ConvertFrom-Json).version -eq $lockedEngineVersion) -and
      (Test-Path -LiteralPath $schemaEngine -PathType Leaf) -and (Test-Path -LiteralPath $queryEngine -PathType Leaf)
    Push-Location -LiteralPath $stage
    try {
      $previousSchema = $env:PRISMA_SCHEMA_ENGINE_BINARY
      $previousQuery = $env:PRISMA_QUERY_ENGINE_LIBRARY
      $previousSkip = $env:PRISMA_SKIP_POSTINSTALL_GENERATE
      try {
        if ($canReuseEngines) {
          $env:PRISMA_SCHEMA_ENGINE_BINARY = $schemaEngine
          $env:PRISMA_QUERY_ENGINE_LIBRARY = $queryEngine
          $env:PRISMA_SKIP_POSTINSTALL_GENERATE = '1'
        }
        if ($dependencyCheckPassed -and $canReuseEngines) {
          Write-Host '套件版本已符合鎖定檔，正在離線重新產生 Prisma Client…'
          Copy-Item -LiteralPath (Join-Path $root 'node_modules') -Destination (Join-Path $stage 'node_modules') -Recurse
        } else {
          Write-Host '正在暫存區嘗試從本機快取離線安裝鎖定套件…'
          & $npm ci --offline --include=dev --include=optional --no-audit --no-fund
          if ($LASTEXITCODE -ne 0) {
            Write-Host '本機離線快取不足，改從網路安裝鎖定版本的 Windows 套件…'
            & $npm ci --include=dev --include=optional --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { throw '暫存區套件安裝失敗。請確認網路連線後先在本機執行 npm ci。' }
          }
        }
        if ($canReuseEngines) {
          Copy-Item -LiteralPath @($schemaEngine, $queryEngine) -Destination (Join-Path $stage 'node_modules\@prisma\engines') -Force
        }
        & $node (Join-Path $stage 'node_modules\prisma\build\index.js') generate
        if ($LASTEXITCODE -ne 0) { throw '暫存區 Prisma Client 產生失敗。' }
        if ($canReuseEngines) {
          Copy-Item -LiteralPath $queryEngine -Destination (Join-Path $stage 'node_modules\.prisma\client') -Force
        }
      } finally {
        $env:PRISMA_SCHEMA_ENGINE_BINARY = $previousSchema
        $env:PRISMA_QUERY_ENGINE_LIBRARY = $previousQuery
        $env:PRISMA_SKIP_POSTINSTALL_GENERATE = $previousSkip
      }
    } finally { Pop-Location }
    $moduleRoot = $stage
    $verified = & $node $verify $moduleRoot
    $dependencyCheckPassed = $LASTEXITCODE -eq 0
  }
  if (-not $dependencyCheckPassed) { throw 'Windows x64 套件驗證失敗。' }
  $patches = $verified | ConvertFrom-Json

  @{
    release = $release
    createdAt = [DateTime]::UtcNow.ToString('o')
    platform = 'win32:x64'
    buildNode = (& $node --version)
    securityPatches = $patches
  } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $stage 'FAI-Release.json') -Encoding UTF8

  $modules = Join-Path $moduleRoot 'node_modules'
  foreach ($package in Get-ChildItem -LiteralPath $modules -Force) {
    if ($package.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "套件目錄不可包含連結：$($package.Name)" }
  }
  $entries = @(Get-ChildItem -LiteralPath $stage -Name -Force | Where-Object { $_ -ne 'node_modules' })
  Write-Host '正在壓縮程式與離線套件。'
  & $tar --options 'zip:hdrcharset=UTF-8,zip:compression-level=1' -a -cf $payload --exclude 'node_modules/.cache' -C $stage @entries -C $moduleRoot 'node_modules'
  if ($LASTEXITCODE -ne 0) { throw '無法建立離線更新內容。' }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [IO.Compression.ZipFile]::OpenRead($payload)
  try {
    foreach ($entry in $entries) {
      if (-not ($archive.Entries | Where-Object { $_.FullName.TrimEnd('/') -ceq $entry } | Select-Object -First 1)) {
        throw "更新內容缺少檔案：$entry"
      }
    }
  } finally { $archive.Dispose() }

  $expected = (Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash
  $framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
  $compiler = Join-Path $framework 'csc.exe'
  if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw '找不到 Windows .NET Framework 的 C# 編譯器。' }
  $metadata = Join-Path $temp 'PayloadHash.cs'
  [IO.File]::WriteAllText($metadata, ('internal static class PayloadHash { internal const string Value = "' + $expected + '"; }'))
  $compiled = Join-Path $temp 'FAI-Offline-Update.exe'
  & $compiler /nologo /target:exe /platform:x64 /codepage:65001 /optimize+ "/out:$compiled" "/resource:$payload,FAI.Payload.zip" /reference:System.Windows.Forms.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll (Join-Path $PSScriptRoot 'OfflineUpdateLauncher.cs') $metadata
  if ($LASTEXITCODE -ne 0) { throw '更新執行檔編譯失敗。' }
  [IO.File]::Copy($compiled, $partial)
  [IO.File]::Move($partial, $output)

  Get-ChildItem -LiteralPath $outputDir -File -Filter 'FAI-Offline-Update-*.exe' |
    Where-Object { $_.FullName -ne $output } | Remove-Item -Force
  $statusScript = Join-Path $PSScriptRoot 'package-status.ps1'
  if (Test-Path -LiteralPath $statusScript -PathType Leaf) {
    & $statusScript -RecordRelease $release -RecordExe (Split-Path -Leaf $output)
  }
  Write-Output $output
} finally {
  if (Test-Path -LiteralPath $partial -PathType Leaf) { Remove-Item -LiteralPath $partial -Force }
  if (Test-Path -LiteralPath $temp -PathType Container) {
    $resolved = (Resolve-Path -LiteralPath $temp).ProviderPath
    if ((Split-Path -Parent $resolved) -eq ([IO.Path]::GetTempPath().TrimEnd('\')) -and
      (Split-Path -Leaf $resolved) -match '^fai-package-[a-f0-9]{32}$') {
      Remove-Item -LiteralPath $resolved -Recurse -Force
    }
  }
}
