function Get-FaiListenerIds([string]$Root, [int]$Port) {
  $resolved = (Resolve-Path -LiteralPath $Root).ProviderPath.TrimEnd('\')
  $listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
  foreach ($serviceId in @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)) {
    $service = Get-CimInstance Win32_Process -Filter "ProcessId=$serviceId"
    if (-not $service -or $service.Name -ne 'node.exe' -or
        $service.CommandLine -notmatch [regex]::Escape((Join-Path $resolved 'server-https.cjs'))) {
      throw "連接埠 $Port 正由其他程式使用（PID $serviceId）。"
    }
    $serviceId
  }
}

function Stop-FaiService([string]$Root, [int]$Port) {
  foreach ($serviceId in @(Get-FaiListenerIds $Root $Port)) {
    $process = Get-Process -Id $serviceId -ErrorAction SilentlyContinue
    if ($process) {
      Stop-Process -InputObject $process -ErrorAction Stop
      if (-not $process.WaitForExit(10000)) { throw 'FAI 服務尚未停止。' }
    }
  }
}
