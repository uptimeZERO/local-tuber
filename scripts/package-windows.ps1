# Run immediately after the production NSIS build, before any debug smoke build.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$repo = Split-Path $PSScriptRoot
$version = (Get-Content -Raw "$repo/package.json" | ConvertFrom-Json).version
$release = "$repo/src-tauri/target/release"
$base = "Local-Tuber_${version}_x64"
$installer = "$release/bundle/nsis/Local Tuber_${version}_x64-setup.exe"
$exe = "$release/local-tuber.exe"
$output = "$release/bundle/windows"
New-Item -ItemType Directory -Force -Path $output | Out-Null
if ((Get-Item $exe).VersionInfo.FileVersion -notin @($version, "$version.0") -or
    (Get-Item $installer).VersionInfo.FileVersion -notin @($version, "$version.0")) {
    throw 'Rebuild the production executable and installer together.'
}
node -e "if(require('node:fs').readFileSync(process.argv[1]).includes('--remote-debugging-port=19238'))process.exit(1)" $exe
if ($LASTEXITCODE) { throw 'Refusing to package the debug smoke executable.' }
Copy-Item -LiteralPath $installer -Destination "$output/$base-setup.exe" -Force
$zip = "$output/$base-portable.zip"
# Build from an explicit allowlist. Never archive a working profile or release directory.
$files = @{
    'local-tuber.exe' = $exe
    'LICENSE.txt' = "$repo/LICENSE"
    'PIXEL.md' = "$repo/PIXEL.md"
    'notices/README.txt' = "$repo/src-tauri/notices/README.txt"
    'notices/THIRD-PARTY.txt' = "$repo/src-tauri/notices/THIRD-PARTY.txt"
    'LocalTuber.portable' = "$repo/docs/LocalTuber.portable"
}
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
$archive = [IO.Compression.ZipFile]::Open($zip, 'Create')
try {
    foreach ($item in $files.GetEnumerator()) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $item.Value, $item.Key) | Out-Null
    }
} finally {
    $archive.Dispose()
}
Get-FileHash -LiteralPath "$output/$base-setup.exe", $zip -Algorithm SHA256 |
    ForEach-Object { "$($_.Hash.ToLowerInvariant())  $(Split-Path -Leaf $_.Path)" } |
    Set-Content -Encoding ascii "$output/SHA256SUMS"
Get-Content "$output/SHA256SUMS"
