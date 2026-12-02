param([switch]$Stop, [switch]$Status)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskConfig = Get-Content -LiteralPath (Join-Path $taskRoot 'internal-update.json') -Encoding UTF8 -Raw | ConvertFrom-Json
$taskStateDir = Join-Path $taskRoot '.local'
$taskPidFile = Join-Path $taskStateDir 'local-update.pid'
$taskServerFile = Join-Path $PSScriptRoot 'local-update-server.cjs'
$taskHealthURL = $taskConfig.baseURL + 'health.json'

if ($Stop) {
    if (Test-Path -LiteralPath $taskPidFile) {
        $taskServerPid = [int](Get-Content -LiteralPath $taskPidFile -Raw)
        $taskProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$taskServerPid"
        if ($taskProcess -and $taskProcess.CommandLine.Contains($taskServerFile)) {
            Stop-Process -Id $taskServerPid
        } elseif ($taskProcess) {
            throw 'PID belongs to another process; no process was stopped.'
        }
        Remove-Item -LiteralPath $taskPidFile
    }
    Write-Output 'Local internal update server stopped.'
    return
}
try {
    $taskHealth = Invoke-RestMethod -Uri $taskHealthURL -TimeoutSec 2
    if ($taskHealth.branch -ne $taskConfig.branch -or $taskHealth.channel -ne 'internal') {
        throw 'The port is serving another application.'
    }
    $taskHealth
    return
} catch {
    if ($Status) { throw 'Local update server is unavailable or the branch/metadata differs.' }
}
$taskNode = (Get-Command node -ErrorAction Stop).Source
New-Item -ItemType Directory -Path $taskStateDir -Force | Out-Null
$taskProcess = Start-Process -FilePath $taskNode -ArgumentList @('"' + $taskServerFile + '"') `
    -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $taskStateDir 'local-update.stdout.log') `
    -RedirectStandardError (Join-Path $taskStateDir 'local-update.stderr.log')
[System.IO.File]::WriteAllText($taskPidFile, [string]$taskProcess.Id)
for ($taskAttempt = 0; $taskAttempt -lt 12; $taskAttempt++) {
    Start-Sleep -Milliseconds 250
    if ($taskProcess.HasExited) {
        throw (Get-Content -LiteralPath (Join-Path $taskStateDir 'local-update.stderr.log') -Raw)
    }
    try {
        $taskHealth = Invoke-RestMethod -Uri $taskHealthURL -TimeoutSec 1
        if ($taskHealth.channel -eq 'internal' -and $taskHealth.branch -eq $taskConfig.branch) {
            $taskHealth
            return
        }
    } catch { }
}
throw 'Local update server did not become ready. Inspect .local/local-update.stderr.log.'
