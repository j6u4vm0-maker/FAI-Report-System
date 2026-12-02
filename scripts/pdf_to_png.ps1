param(
    [Parameter(Mandatory=$true)][string]$PdfPath,
    [Parameter(Mandatory=$true)][string]$OutPrefix
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]

function Await($WinRtTask, $ResultType) {
    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
}
function AwaitAction($WinRtAction) {
    $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
    })[0]
    $netTask = $asTask.Invoke($null, @($WinRtAction))
    $netTask.Wait(-1) | Out-Null
}

$fileStream = [System.IO.File]::OpenRead($PdfPath)
try {
    $winrtStream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fileStream)
    $pdf = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($winrtStream)) ([Windows.Data.Pdf.PdfDocument])
    $count = [int]$pdf.PageCount
    if ($count -lt 1 -or $count -gt 40) { throw 'Unsupported PDF page count.' }
    $pages = @()
    for ($i = 0; $i -lt $count; $i++) {
        $page = $pdf.GetPage($i)
        $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
        $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
        $scale = [Math]::Min(2.2, 3200.0 / [Math]::Max($page.Size.Width, $page.Size.Height))
        $opts.DestinationWidth = [uint32]([Math]::Round($page.Size.Width * $scale))
        $opts.DestinationHeight = [uint32]([Math]::Round($page.Size.Height * $scale))
        AwaitAction ($page.RenderToStreamAsync($stream, $opts))
        $outFile = "${OutPrefix}_page$($i + 1).png"
        $fs = [System.IO.File]::OpenWrite($outFile)
        $inStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
        $inStream.Seek(0, [System.IO.SeekOrigin]::Begin) | Out-Null
        $inStream.CopyTo($fs)
        $fs.Close()
        $stream.Dispose()
        $page.Dispose()
        $pages += $outFile
    }
    Write-Output ("JSON_RESULT:" + ($pages | ConvertTo-Json -Compress))
} finally {
    $fileStream.Close()
}
