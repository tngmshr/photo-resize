$ErrorActionPreference = 'Stop'

# 実行した場所に関係なく、コピー元とコピー先は PSScriptRoot を基準にする / Paths
$source = Join-Path $PSScriptRoot 'photo-resize.html'
$destination = Join-Path $PSScriptRoot 'docs\index.html'
$worker = Join-Path $PSScriptRoot 'docs\sw.js'

# UTF-8（BOM なし）と、設定値ブロック・ワーカーの版数を確認する / UTF-8, VERSION
$utf8 = [System.Text.UTF8Encoding]::new($false, $true)
$bytes = [IO.File]::ReadAllBytes($source)
if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
  throw 'photo-resize.html: UTF-8 BOM'
}
$html = $utf8.GetString($bytes)
$versionPattern = '(?m)^\s*const VERSION = "([0-9]+(?:\.[0-9]+)+)";'
$htmlVersion = [regex]::Match($html, $versionPattern)
$workerVersion = [regex]::Match([IO.File]::ReadAllText($worker, $utf8), $versionPattern)
if (!$htmlVersion.Success -or !$workerVersion.Success -or $htmlVersion.Groups[1].Value -ne $workerVersion.Groups[1].Value) {
  throw 'VERSION: photo-resize.html / docs/sw.js'
}

# コピー元のバイト列をそのまま保存し、両ファイルが一致することを確認する / SHA-256
Copy-Item -LiteralPath $source -Destination $destination -Force
$sourceHash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
$destinationHash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
if ($sourceHash -ne $destinationHash) {
  throw 'SHA-256: photo-resize.html / docs/index.html'
}

Write-Output ("photo-resize.html -> docs/index.html (v{0}, SHA-256 OK)" -f $htmlVersion.Groups[1].Value)
