param([switch]$Recreate)

$ErrorActionPreference = 'Stop'
$certDir = Join-Path $env:LOCALAPPDATA 'KST\FAI\https'
$activeFile = Join-Path $certDir 'active-cert.txt'
New-Item -ItemType Directory -Path $certDir -Force | Out-Null

# 私鑰只存放在目前 Windows 使用者的設定檔。
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$rule = New-Object System.Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
$acl.SetAccessRule($rule)
Set-Acl -LiteralPath $certDir -AclObject $acl

$requiredIPs = @('127.0.0.1') + @(
  [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
    Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' } |
    ForEach-Object { $_.GetIPProperties().UnicastAddresses } |
    Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' -and $_.Address.ToString() -notlike '127.*' -and $_.Address.ToString() -notlike '169.254.*' } |
    ForEach-Object { $_.Address.ToString() } |
    Sort-Object -Unique
)

function Read-CertificateFiles([string]$directory) {
  $pfx = Join-Path $directory 'server.pfx'
  $cer = Join-Path $directory 'server.cer'
  $secretFile = Join-Path $directory 'pfx-password.dpapi'
  foreach ($file in @($pfx, $cer, $secretFile)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $null }
  }
  $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($cer)
  try {
    $san = ($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.17' } | ForEach-Object { $_.Format($false) }) -join ' '
    $missing = @($requiredIPs | Where-Object {
      $san -notmatch ('(?<![0-9.])' + [regex]::Escape($_) + '(?![0-9.])')
    })
    if ($cert.NotBefore -gt (Get-Date) -or $cert.NotAfter -le (Get-Date).AddDays(30) -or $missing.Count -gt 0) { return $null }
  } finally {
    $cert.Dispose()
  }
  $secret = ConvertTo-SecureString -String (Get-Content -Raw -LiteralPath $secretFile).Trim()
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  try {
    [pscustomobject]@{ Pfx = $pfx; Certificate = $cer; Password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  }
}

function Use-CertificateFiles($files) {
  $env:KST_FAI_HTTPS_PFX = $files.Pfx
  $env:KST_FAI_HTTPS_CER = $files.Certificate
  $env:KST_FAI_HTTPS_PFX_PASSWORD = $files.Password
  'require("node:tls").createSecureContext({pfx:require("node:fs").readFileSync(process.env.KST_FAI_HTTPS_PFX),passphrase:process.env.KST_FAI_HTTPS_PFX_PASSWORD});' | & node.exe
  if ($LASTEXITCODE -ne 0) { throw 'Node.js 無法載入 FAI HTTPS 憑證。' }
}

$currentDir = $certDir
if (Test-Path -LiteralPath $activeFile -PathType Leaf) {
  $name = (Get-Content -Raw -LiteralPath $activeFile).Trim()
  if ($name -match '^cert-[0-9a-f]{32}$') { $currentDir = Join-Path $certDir $name }
}

if (-not $Recreate) {
  try {
    $existing = Read-CertificateFiles $currentDir
    if ($existing) {
      Use-CertificateFiles $existing
      Write-Output ("HTTPS certificate ready: " + ($requiredIPs -join ', '))
      return
    }
  } catch {
    Write-Host '原有 FAI 憑證無法使用，正在建立新的憑證。' -ForegroundColor Yellow
  }
}

# 新憑證驗證完成後才切換，舊檔案留在原位置。
$generation = 'cert-' + [guid]::NewGuid().ToString('N')
$newDir = Join-Path $certDir $generation
New-Item -ItemType Directory -Path $newDir | Out-Null
$pfxPath = Join-Path $newDir 'server.pfx'
$secretPath = Join-Path $newDir 'pfx-password.dpapi'
$certPath = Join-Path $newDir 'server.cer'
$sanParts = @('DNS=localhost') + @($requiredIPs | ForEach-Object { "IPAddress=$_" })
$certParams = @{
  Type = 'SSLServerAuthentication'
  Subject = "CN=$env:COMPUTERNAME"
  FriendlyName = 'KST FAI HTTPS (self-signed)'
  CertStoreLocation = 'Cert:\CurrentUser\My'
  KeyAlgorithm = 'RSA'
  KeyLength = 2048
  HashAlgorithm = 'SHA256'
  NotAfter = (Get-Date).AddYears(5)
  TextExtension = @('2.5.29.17={text}' + ($sanParts -join '&'))
}
$cert = New-SelfSignedCertificate @certParams
$randomBytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
$randomPassword = [Convert]::ToBase64String($randomBytes)
$securePassword = ConvertTo-SecureString -String $randomPassword -AsPlainText -Force
Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $securePassword | Out-Null
Export-Certificate -Cert $cert -FilePath $certPath -Type CERT | Out-Null
$securePassword | ConvertFrom-SecureString | Set-Content -LiteralPath $secretPath -Encoding ASCII

$newFiles = Read-CertificateFiles $newDir
if (-not $newFiles) { throw '新憑證未通過 IP 或有效期限檢查。' }
Use-CertificateFiles $newFiles
$pending = Join-Path $certDir ($generation + '.txt')
[IO.File]::WriteAllText($pending, $generation, [Text.Encoding]::ASCII)
if (Test-Path -LiteralPath $activeFile -PathType Leaf) {
  [IO.File]::Replace($pending, $activeFile, (Join-Path $newDir 'previous-active.txt'))
} else {
  [IO.File]::Move($pending, $activeFile)
}
Write-Host '已建立符合目前 IP 的 FAI HTTPS 自簽憑證。' -ForegroundColor Green
Write-Output ("HTTPS certificate ready: " + ($requiredIPs -join ', '))
