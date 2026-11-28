$ErrorActionPreference = 'Stop'

# 実行した場所に関係なく、コピー元とコピー先は PSScriptRoot を基準にする / Paths
$source = Join-Path $PSScriptRoot 'photo-resize.html'
$worker = Join-Path $PSScriptRoot 'docs\sw.js'
$androidGradle = Join-Path $PSScriptRoot 'android\app\build.gradle'
$destinations = @('docs\index.html', 'android\app\src\main\assets\index.html')

# UTF-8（BOM なし）と、HTML・ワーカー・Android の版数を確認する / UTF-8, VERSION
$utf8 = [System.Text.UTF8Encoding]::new($false, $true)
$bytes = [IO.File]::ReadAllBytes($source)
if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
  throw 'photo-resize.html: UTF-8 BOM'
}
$html = $utf8.GetString($bytes)
$versionPattern = '(?m)^\s*const VERSION = "([0-9]+(?:\.[0-9]+)+)";'
$htmlVersion = [regex]::Match($html, $versionPattern)
$workerVersion = [regex]::Match([IO.File]::ReadAllText($worker, $utf8), $versionPattern)
$android = [IO.File]::ReadAllText($androidGradle, $utf8)
$androidVersion = [regex]::Match($android, '(?m)^\s*versionName\s*=\s*"([0-9]+(?:\.[0-9]+)+)"\s*$')
$androidCode = [regex]::Match($android, '(?m)^\s*versionCode\s*=\s*([1-9][0-9]*)\s*$')
if (!$htmlVersion.Success -or !$workerVersion.Success -or !$androidVersion.Success -or
    $htmlVersion.Groups[1].Value -ne $workerVersion.Groups[1].Value -or
    $htmlVersion.Groups[1].Value -ne $androidVersion.Groups[1].Value) {
  throw 'VERSION: photo-resize.html / docs/sw.js / android/app/build.gradle'
}
if (!$androidCode.Success) {
  throw 'versionCode: android/app/build.gradle'
}

# 正本をバイト単位でコピーし、各コピーが一致することを確認する / SHA-256
$sourceHash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
foreach ($relativePath in $destinations) {
  $destination = Join-Path $PSScriptRoot $relativePath
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
  Copy-Item -LiteralPath $source -Destination $destination -Force
  if ($sourceHash -ne (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash) {
    throw "SHA-256: photo-resize.html / $relativePath"
  }
  Write-Output ("photo-resize.html -> {0} (v{1}, SHA-256 OK)" -f $relativePath, $htmlVersion.Groups[1].Value)
}
Write-Output ("Android versionCode {0}" -f $androidCode.Groups[1].Value)
