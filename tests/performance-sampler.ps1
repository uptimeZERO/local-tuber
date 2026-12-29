# The test app and its WebView2 descendants only. Other browser clients and
# the test driver are outside the desktop CPU and memory measurements.
$ErrorActionPreference = 'Stop'
$root = @(Get-Process local-tuber | Where-Object Path -eq $env:TUBER_TEST_EXE)
if ($root.Count -ne 1) { throw 'Expected one isolated test app' }
$ids = @($root[0].Id)
$tree = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'"
do {
    $previous = $ids.Count
    $ids += @($tree | Where-Object {
        $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids
    } | ForEach-Object ProcessId)
} while ($ids.Count -gt $previous)

# Keep handles open. Re-enumerating processes can cost more than the burst itself.
$processes = Get-Process -Id $ids
foreach ($process in $processes) { $null = $process.Handle }
$watch = [Diagnostics.Stopwatch]::StartNew()
while ($null -ne ($request = [Console]::ReadLine())) {
    $private = -1
    if ($request -eq 'memory') {
        $private = 0
        foreach ($process in $processes) {
            $process.Refresh()
            $private += $process.PrivateMemorySize64 / 1MB
        }
    }
    $cpu = 0
    foreach ($process in $processes) {
        if ($process.HasExited) { throw 'Process tree changed during measurement' }
        $cpu += $process.TotalProcessorTime.TotalSeconds
    }
    $sample = @($watch.Elapsed.TotalSeconds, $cpu, $private, $processes.Count)
    [Console]::WriteLine(($sample | ConvertTo-Json -Compress))
}
