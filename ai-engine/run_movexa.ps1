<#
.SYNOPSIS
    One-click launcher for Movexa AI Engine (FastAPI backend + 1080p live camera HUD).
    Automatically chooses a free port starting at 8000 (skips busy ports safely).
#>
param(
    [int]$PreferredPort = 8000,
    [string]$Exercise = "Squat",
    [string]$RenderSize = ""
)

$ErrorActionPreference = "Stop"
$EngineDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $EngineDir

function Test-PortFree([int]$Port) {
    $listener = $null
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
        $listener.Start()
        return $true
    } catch {
        return $false
    } finally {
        if ($listener) { $listener.Stop() }
    }
}

$Port = $PreferredPort
while (-not (Test-PortFree $Port) -and $Port -lt ($PreferredPort + 10)) {
    Write-Host "Port $Port is already in use, trying $($Port + 1)..." -ForegroundColor Yellow
    $Port++
}

Write-Host "Starting Movexa FastAPI backend on http://127.0.0.1:$Port ..." -ForegroundColor Cyan
$apiProc = Start-Process -FilePath "python" `
    -ArgumentList @("-m", "uvicorn", "api:app", "--host", "127.0.0.1", "--port", "$Port") `
    -WorkingDirectory $EngineDir `
    -PassThru `
    -NoNewWindow

try {
    # Wait briefly until FastAPI responds on /api/ai/status
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 250
        try {
            $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/ai/status" -TimeoutSec 1
            if ($resp) { $ready = $true; break }
        } catch {}
    }
    if (-not $ready) {
        Write-Host "Warning: backend did not respond yet; starting camera anyway." -ForegroundColor Yellow
    } else {
        Write-Host "Backend ready on port $Port." -ForegroundColor Green
    }

    $env:MOVEXA_API_URL = "http://127.0.0.1:$Port/api/ai/results"
    $env:MOVEXA_WS_URL = "ws://127.0.0.1:$Port/ws/ai/live"
    $env:MOVEXA_EXERCISE = $Exercise
    if ($RenderSize) { $env:MOVEXA_RENDER_SIZE = $RenderSize }

    Write-Host "Launching Movexa camera HUD (exercise: $Exercise)..." -ForegroundColor Cyan
    python camera.py
} finally {
    if ($apiProc -and -not $apiProc.HasExited) {
        Write-Host "Stopping Movexa FastAPI backend (PID $($apiProc.Id))..." -ForegroundColor DarkGray
        Stop-Process -Id $apiProc.Id -Force -ErrorAction SilentlyContinue
    }
}
