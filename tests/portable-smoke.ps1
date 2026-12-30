$ErrorActionPreference = 'Stop'
if (Get-Process -Name local-tuber -ErrorAction SilentlyContinue) { throw 'Close Local Tuber before this test.' }
$repo = Split-Path $PSScriptRoot
$version = (Get-Content -Raw "$repo/package.json" | ConvertFrom-Json).version
$zip = "$repo/src-tauri/target/release/bundle/windows/Local Tuber_${version}_x64-portable.zip"
$temp = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
$folder = Join-Path $temp.FullName 'Portable test'
function Get-InstalledProfileHashes {
    $root = Join-Path $env:APPDATA 'app.localtuber.desktop'
    if (Test-Path -LiteralPath $root) {
        Get-ChildItem -LiteralPath $root -File -Filter '*.json' | Sort-Object Name |
            ForEach-Object { $_.Name + (Get-FileHash -LiteralPath $_.FullName).Hash }
    }
}
function Test-PortableLaunch($folder) {
    $app = Start-Process -FilePath "$folder/local-tuber.exe" -WorkingDirectory $repo -PassThru
    try {
        $timer = [Diagnostics.Stopwatch]::StartNew()
        while ($true) {
            $app.Refresh()
            if ($app.HasExited) { throw 'Portable app exited early' }
            if ($timer.Elapsed.TotalSeconds -gt 60) { throw 'Portable startup timed out' }
            if ($app.MainWindowHandle -and (Test-Path -LiteralPath "$folder/Data/presets.json")) {
                try {
                    Invoke-WebRequest 'http://127.0.0.1:17831/overlay' -UseBasicParsing -TimeoutSec 2 | Out-Null
                    break
                } catch { Write-Verbose $_ }
            }
            Start-Sleep -Milliseconds 250
        }
        if (!$app.CloseMainWindow() -or !$app.WaitForExit(15000) -or $app.ExitCode -ne 0) {
            throw 'Portable shutdown failed'
        }
    } finally {
        if (!$app.HasExited) { $app.Kill() }
    }
    if (!(Test-Path -LiteralPath "$folder/Data/windows.json")) { throw 'Missing portable window state' }
    return (Get-Content -Raw "$folder/Data/presets.json" | ConvertFrom-Json).presets[0].id
}
$before = @(Get-InstalledProfileHashes) -join ','
Expand-Archive -LiteralPath $zip -DestinationPath $folder
foreach ($file in 'LocalTuber.portable','LICENSE.txt','PIXEL.md','notices/THIRD-PARTY.txt','notices/README.txt') {
    if (!(Test-Path -LiteralPath "$folder/$file")) { throw "Missing $file" }
}
if (Test-Path -LiteralPath "$folder/Data") { throw 'Portable package contains profile data' }
$id = Test-PortableLaunch $folder
if (Test-Path -LiteralPath "$folder/Data/Backups") { throw 'Unexpected fresh profile backup' }
# Simulate the previous release before unpacking a new build over this isolated profile.
Set-Content -LiteralPath "$folder/Data/profile-version" -Value '0.6.7' -Encoding ascii
$moved = Join-Path $temp.FullName 'Moved portable'
for ($i = 0; ; $i++) {
    try { Rename-Item -LiteralPath $folder -NewName 'Moved portable'; break }
    catch { if ($i -ge 20) { throw }; Start-Sleep -Milliseconds 500 }
}
Expand-Archive -LiteralPath $zip -DestinationPath $moved -Force
if (!$id -or (Test-PortableLaunch $moved) -ne $id) { throw 'Lost portable preset after moving and updating' }
if ((@(Get-InstalledProfileHashes) -join ',') -ne $before) { throw 'Installed profile changed' }
$backup = "$moved/Data/Backups/Before-$version.ltbackup"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zipFile = [IO.Compression.ZipFile]::OpenRead($backup)
try {
    $reader = [IO.StreamReader]::new($zipFile.GetEntry('manifest.json').Open())
    try { $snapshot = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
    if ($snapshot.book.presets[0].id -ne $id) { throw 'Upgrade backup lost preset' }
} finally { $zipFile.Dispose() }
Write-Output "Portable launch, relocation, update and profile isolation passed in $moved"
