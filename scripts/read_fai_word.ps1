param([Parameter(Mandatory = $true)][string]$InputFile)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression.FileSystem

$source = $InputFile
if ([IO.Path]::GetExtension($InputFile) -eq '.doc') {
  $word = $null
  $document = $null
  $updateLinks = $null
  try {
    $word = New-Object -ComObject Word.Application
    $word.AutomationSecurity = 3
    $word.DisplayAlerts = 0
    $word.Visible = $false
    $updateLinks = $word.Options.UpdateLinksAtOpen
    $word.Options.UpdateLinksAtOpen = $false
    $document = $word.Documents.Open($InputFile, $false, $true, $false)
    $source = [IO.Path]::ChangeExtension($InputFile, '.docx')
    $document.SaveAs2($source, 16)
  } finally {
    if ($document) { $document.Close(0) }
    if ($word) {
      if ($null -ne $updateLinks) { $word.Options.UpdateLinksAtOpen = $updateLinks }
      $word.Quit(0)
    }
  }
}

$archive = [IO.Compression.ZipFile]::OpenRead($source)
$standardMetadata = $null
try {
  # Word renames custom XML parts to item1.xml when saving. Identify our namespace, not a fixed filename.
  foreach ($metadataEntry in @($archive.Entries | Where-Object { $_.FullName -match '^customXml/[^/]+\.xml$' -and $_.Length -le 1MB } | Select-Object -First 32)) {
    $metadataStream = $metadataEntry.Open()
    try {
      $metadataSettings = [Xml.XmlReaderSettings]::new()
      $metadataSettings.DtdProcessing = [Xml.DtdProcessing]::Prohibit
      $metadataSettings.MaxCharactersInDocument = 1MB
      $metadataReader = [Xml.XmlReader]::Create($metadataStream, $metadataSettings)
      try {
        $metadataXml = [Xml.XmlDocument]::new()
        $metadataXml.XmlResolver = $null
        $metadataXml.Load($metadataReader)
        if ($metadataXml.DocumentElement.NamespaceURI -eq 'urn:kst:fai:standard' -and $metadataXml.DocumentElement.LocalName -eq 'faiStandard') {
          $standardMetadata = $metadataXml.DocumentElement.InnerText | ConvertFrom-Json
        }
      } finally { $metadataReader.Dispose() }
    } catch { $standardMetadata = $null }
    finally { $metadataStream.Dispose() }
    if ($null -ne $standardMetadata) { break }
  }
  $entry = $archive.GetEntry('word/document.xml')
  if (-not $entry -or $entry.Length -gt 8MB) { throw 'Invalid Word document body.' }
  $stream = $entry.Open()
  try {
    $settings = [Xml.XmlReaderSettings]::new()
    $settings.DtdProcessing = [Xml.DtdProcessing]::Prohibit
    $settings.MaxCharactersInDocument = 8MB
    $reader = [Xml.XmlReader]::Create($stream, $settings)
    try {
      $xml = [Xml.XmlDocument]::new()
      $xml.XmlResolver = $null
      $xml.Load($reader)
    } finally { $reader.Dispose() }
  } finally { $stream.Dispose() }
} finally { $archive.Dispose() }

$ns = [Xml.XmlNamespaceManager]::new($xml.NameTable)
$uri = $xml.DocumentElement.NamespaceURI
$ns.AddNamespace('w', $uri)

function Read-Cell($cell) {
  $paragraphs = foreach ($paragraph in $cell.SelectNodes('w:p', $ns)) {
    $segments = foreach ($token in $paragraph.SelectNodes('.//w:t|.//w:sym|.//w:tab|.//w:br|.//w:drawing|.//w:pict', $ns)) {
      switch ($token.LocalName) {
        't' { $token.InnerText }
        'sym' {
          $font = $token.GetAttribute('font', $uri)
          $code = $token.GetAttribute('char', $uri)
          if ($font -eq 'CommercialPi BT' -and $code -eq 'F045') { [string][char]0x2300 }
          else { "[Symbol $font $code]" }
        }
        'drawing' { '[Image]' }
        'pict' { '[Image]' }
        default { " " }
      }
    }
    $segments -join ''
  }
  ($paragraphs -join "`n").Trim()
}

function Has-BoxedNumber($cell) {
  foreach ($run in $cell.SelectNodes('w:p/w:r', $ns)) {
    $text = ($run.SelectNodes('w:t', $ns) | ForEach-Object { $_.InnerText }) -join ''
    if ($text -notmatch '\d') { continue }
    $border = $run.SelectSingleNode('w:rPr/w:bdr', $ns)
    if ($border -and $border.GetAttribute('val', $uri) -notin @('', 'nil', 'none')) { return $true }
  }
  return $false
}

$tables = foreach ($table in $xml.SelectNodes('/w:document/w:body/w:tbl', $ns)) {
  $rows = @()
  $keyRows = @()
  foreach ($row in $table.SelectNodes('w:tr', $ns)) {
    $cells = @()
    # Standard import uses the visible cells, including merged item-number cells.
    foreach ($cell in $row.SelectNodes('w:tc', $ns)) {
      $cells += [string](Read-Cell $cell)
    }
    $rows += ,$cells
    $firstCell = $row.SelectSingleNode('w:tc[1]', $ns)
    $keyRows += [bool]($firstCell -and (Has-BoxedNumber $firstCell))
  }
  @{ rows = $rows; keyRows = $keyRows }
}
$paragraphs = @($xml.SelectNodes('/w:document/w:body/w:p', $ns) | ForEach-Object {
  ($_.SelectNodes('.//w:t', $ns) | ForEach-Object { $_.InnerText }) -join ''
} | Where-Object { $_.Trim() })
@{ tables = @($tables); paragraphs = $paragraphs; standardMetadata = $standardMetadata } | ConvertTo-Json -Depth 12 -Compress
