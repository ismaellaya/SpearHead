# SPEARHEAD Dashboard Startup Script
# Run this script to start both the backend API and frontend dashboard
#
# Usage:
#   .\run_dashboard.ps1            # silent mode — no console windows (logs go to logs/)
#   .\run_dashboard.ps1 -Console   # show console windows for backend and frontend

param(
    [switch]$Console
)

Write-Host "========================================" -ForegroundColor Red
Write-Host "       SPEARHEAD Dashboard Launcher       " -ForegroundColor Red
Write-Host "========================================" -ForegroundColor Red
Write-Host ""

# Check and start Neo4j
Write-Host "[*] Checking Neo4j status..." -ForegroundColor Yellow
$neo4jStatus = docker ps --filter "name=neo4j" --format "{{.Status}}"
if ($neo4jStatus -like "*Up*") {
    Write-Host "   [OK] Neo4j is running." -ForegroundColor Green
} else {
    Write-Host "   [!] Neo4j is not running. Attempting to start..." -ForegroundColor Yellow
    try {
        docker-compose up -d neo4j
        Start-Sleep -Seconds 5
        Write-Host "   [OK] Neo4j started." -ForegroundColor Green
    } catch {
        Write-Host "   [ERROR] Failed to start Neo4j. Please start it manually." -ForegroundColor Red
    }
}
Write-Host ""

if ($Console) {
    # -Console flag: open visible console windows (useful for debugging)
    Write-Host "[+] Starting FastAPI Backend on http://localhost:8000..." -ForegroundColor Cyan
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot'; .\.venv\Scripts\Activate.ps1; uvicorn src.api:app --host 0.0.0.0 --port 8000 --reload"

    Start-Sleep -Seconds 3

    Write-Host "[+] Starting Next.js Dashboard on http://localhost:3000..." -ForegroundColor Green
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\dashboard'; npm run dev"
} else {
    # Default: silent mode — processes run in background, logs saved to files
    $logsDir = "$PSScriptRoot\logs"
    if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Path $logsDir | Out-Null }

    Write-Host "[+] Starting FastAPI Backend on http://localhost:8000..." -ForegroundColor Cyan
    Write-Host "    Logs: logs\backend.log" -ForegroundColor DarkGray
    # Redirect through cmd, not PowerShell: in PowerShell 5.1 "*>" writes UTF-16,
    # which breaks grep and garbles accents. PYTHONUTF8 makes Python emit UTF-8
    # when its output is a file instead of a console.
    Start-Process cmd -WindowStyle Hidden -WorkingDirectory $PSScriptRoot -ArgumentList "/c", "set PYTHONUTF8=1&& .venv\Scripts\python.exe -m uvicorn src.api:app --host 0.0.0.0 --port 8000 --reload > logs\backend.log 2>&1"

    Start-Sleep -Seconds 3

    Write-Host "[+] Starting Next.js Dashboard on http://localhost:3000..." -ForegroundColor Green
    Write-Host "    Logs: logs\frontend.log" -ForegroundColor DarkGray
    Start-Process cmd -WindowStyle Hidden -WorkingDirectory "$PSScriptRoot\dashboard" -ArgumentList "/c", "npm run dev > ..\logs\frontend.log 2>&1"
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Red
Write-Host "  Dashboard starting..." -ForegroundColor White
Write-Host "  Backend:  http://localhost:8000" -ForegroundColor Cyan
Write-Host "  Frontend: http://localhost:3000" -ForegroundColor Green
Write-Host "  API Docs: http://localhost:8000/docs" -ForegroundColor Yellow
if (-not $Console) {
    Write-Host ""
    Write-Host "  Tip: use -Console to show log windows" -ForegroundColor DarkGray
}
Write-Host "========================================" -ForegroundColor Red
Write-Host ""
Write-Host "Press Enter to open the dashboard in your browser..."
Read-Host

# Open the dashboard in the default browser
Start-Process "http://localhost:3000"
