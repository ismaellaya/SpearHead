# SPEARHEAD Dashboard Stop Script
# Kills the backend (port 8000) and dashboard (port 3000) processes

Write-Host "========================================" -ForegroundColor Red
Write-Host "       SPEARHEAD Dashboard Stopper        " -ForegroundColor Red
Write-Host "========================================" -ForegroundColor Red
Write-Host ""

function Stop-Port {
    param([int]$Port, [string]$Name)

    $line = netstat -ano | Where-Object { $_ -match "[:.]$Port\s+.*LISTENING" } | Select-Object -First 1
    if (-not $line) {
        Write-Host "   [--] $Name (port $Port) was not running." -ForegroundColor DarkGray
        return 0
    }

    $procId = ($line.Trim() -split '\s+')[-1]
    try {
        Stop-Process -Id ([int]$procId) -Force -ErrorAction Stop
        Write-Host "   [OK] $Name (port $Port, PID $procId) stopped." -ForegroundColor Green
        return 1
    } catch {
        Write-Host "   [ERROR] Could not stop $Name (PID $procId): $_" -ForegroundColor Red
        return 0
    }
}

$stopped  = 0
$stopped += Stop-Port -Port 8000 -Name "FastAPI Backend"
$stopped += Stop-Port -Port 3000 -Name "Next.js Dashboard"

Write-Host ""
if ($stopped -gt 0) {
    Write-Host "  $stopped service(s) stopped." -ForegroundColor White
} else {
    Write-Host "  Nothing to stop." -ForegroundColor DarkGray
}
Write-Host "========================================" -ForegroundColor Red
