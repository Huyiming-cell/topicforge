param([switch]$ClaudeProfile)
$ErrorActionPreference = 'Stop'
$port = if ($env:TOPICFORGE_PORT) { [int]$env:TOPICFORGE_PORT } else { 4317 }
$address = "http://127.0.0.1:$port"
function Read-Status {
    try { Invoke-RestMethod -Uri "$address/api/status" -TimeoutSec 2 } catch { $null }
}
$status = Read-Status
if (!$status) {
    $arguments = @('serve.js')
    if ($ClaudeProfile) { $arguments += '--claude-profile' }
    $server = Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList $arguments -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 250
        $status = Read-Status
        if ($status -or $server.HasExited) { break }
    }
}
if ($status.app -ne 'TopicForge') { throw 'TopicForge could not start. Check the local port and model settings.' }
Start-Process "$address/#literature"
