# Run immediately after the production NSIS build, before any debug smoke build.
param([string]$GitHubOutput)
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
# Build from an explicit allowlist. Never archive a working profile or release directory.
$notices = @{
    'LICENSE.txt' = "$repo/LICENSE"
    'PIXEL.md' = "$repo/PIXEL.md"
    'notices/README.txt' = "$repo/src-tauri/notices/README.txt"
    'notices/THIRD-PARTY.txt' = "$repo/src-tauri/notices/THIRD-PARTY.txt"
}
function Write-TuberPackage([string]$zip, [hashtable]$payload) {
    $files = $notices + $payload
    if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
    $archive = [IO.Compression.ZipFile]::Open($zip, 'Create')
    try {
        foreach ($item in $files.GetEnumerator()) {
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $item.Value, $item.Key) | Out-Null
        }
    } finally {
        $archive.Dispose()
    }
    # Verify the compressed payload while the production executable is still on disk.
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        if ($archive.Entries.Count -ne $files.Count) { throw "Unexpected contents in $zip" }
        foreach ($item in $files.GetEnumerator()) {
            $stream = $archive.GetEntry($item.Key).Open()
            try {
                $actual = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash
            } finally {
                $stream.Dispose()
            }
            if ($actual -ne (Get-FileHash -LiteralPath $item.Value -Algorithm SHA256).Hash) {
                throw "Invalid ZIP entry $($item.Key) in $zip"
            }
        }
    } finally {
        $archive.Dispose()
    }
}
$portable = "$output/$base-portable.zip"
$setup = "$output/$base-unsigned-installer.zip"
Write-TuberPackage $portable @{
    'local-tuber.exe' = $exe
    'LocalTuber.portable' = "$repo/docs/LocalTuber.portable"
}
Write-TuberPackage $setup @{ "$base-setup.exe" = $installer }
# Git Bash sha256sum treats CR as part of the filename.
$lines = Get-FileHash -LiteralPath $setup, $portable -Algorithm SHA256 |
    ForEach-Object { "$($_.Hash.ToLowerInvariant())  $(Split-Path -Leaf $_.Path)" }
[IO.File]::WriteAllText("$output/SHA256SUMS", ($lines -join "`n") + "`n", [Text.Encoding]::ASCII)
Get-Content "$output/SHA256SUMS"
if ($GitHubOutput) {
    $paths = @(
        "first=windows/$(Split-Path -Leaf $setup)"
        "second=windows/$(Split-Path -Leaf $portable)"
        'sums=windows/SHA256SUMS'
    )
    [IO.File]::AppendAllLines($GitHubOutput, [string[]]$paths)
}
