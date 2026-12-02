@echo off
setlocal DisableDelayedExpansion
chcp 932 >nul
set "PHOTO_RESIZE_FOLDER=%~dp0"

rem Edge の場所を探し、写真リサイズを専用ウィンドウで開く。
powershell -NoProfile -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$folder = $env:PHOTO_RESIZE_FOLDER;" ^
  "$html = Join-Path $folder 'photo-resize.html';" ^
  "if (-not (Test-Path -LiteralPath $html -PathType Leaf)) { exit 1 };" ^
  "$appUrl = [Uri]::new($html).AbsoluteUri; $app = '--app=' + $appUrl;" ^
  "$edge = @(${env:ProgramFiles(x86)}, $env:ProgramFiles) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1;" ^
  "if (-not $edge) {" ^
  "  foreach ($root in @('HKCU:\SOFTWARE', 'HKLM:\SOFTWARE', 'HKLM:\SOFTWARE\WOW6432Node')) {" ^
  "    $key = Get-Item -LiteralPath ($root + '\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe') -ErrorAction SilentlyContinue;" ^
  "    $path = if ($key) { ([string]$key.GetValue('')).Trim([char]34) }; if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { $edge = $path; break }" ^
  "  }" ^
  "};" ^
  "try { $launcher = if ($edge) { $edge } else { 'msedge.exe' }; Start-Process -FilePath $launcher -ArgumentList $app -WorkingDirectory $folder } catch { exit 1 };" ^
  "try {" ^
  "  $desktop = [Environment]::GetFolderPath('Desktop');" ^
  "  $shortcutPath = Join-Path $desktop '写真リサイズ.lnk';" ^
  "  $shell = New-Object -ComObject WScript.Shell;" ^
  "  $shortcut = $shell.CreateShortcut($shortcutPath);" ^
  "  if ($shortcut.Arguments -cmatch '(?:^|\s)\x22?--app=\x22?(file://[^\s\x22]+)' -and $Matches[1] -ceq $appUrl) { exit 0 };" ^
  "  if (-not $edge) { exit 2 };" ^
  "  $icon = Join-Path $folder 'photo-resize.ico';" ^
  "  if (-not (Test-Path -LiteralPath $icon -PathType Leaf)) { $icon = $edge };" ^
  "  $shortcut.TargetPath = $edge;" ^
  "  $shortcut.Arguments = $app;" ^
  "  $shortcut.WorkingDirectory = $folder;" ^
  "  $shortcut.IconLocation = $icon + ',0';" ^
  "  $shortcut.Save();" ^
  "} catch { exit 2 }"
if errorlevel 2 (
  echo ショートカットは作れませんでした
  pause
  exit /b 2
)
if errorlevel 1 (
  echo 写真リサイズを開けませんでした。同じフォルダに photo-resize.html があり、Edge を起動できることを確認してください。
  pause
  exit /b 1
)
exit /b 0
