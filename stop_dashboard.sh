#!/bin/bash
# SPEARHEAD Dashboard Stop Script
# Kills backend (port 8000) and dashboard (port 3000) processes

RED='\033[0;31m'
GREEN='\033[0;32m'
GRAY='\033[0;90m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="$SCRIPT_DIR/logs/dashboard.pids"

echo -e "${RED}========================================${NC}"
echo -e "${RED}       SPEARHEAD Dashboard Stopper${NC}"
echo -e "${RED}========================================${NC}"
echo ""

stop_port() {
    local port=$1
    local name=$2
    local pid

    pid=$(lsof -ti:"$port" 2>/dev/null | head -1)

    if [ -z "$pid" ]; then
        echo -e "   ${GRAY}[--] $name (port $port) was not running.${NC}"
        return 0
    fi

    if kill "$pid" 2>/dev/null; then
        echo -e "   ${GREEN}[OK] $name (port $port, PID $pid) stopped.${NC}"
        return 1
    else
        echo -e "   ${RED}[ERROR] Could not stop $name (PID $pid). Try: sudo kill $pid${NC}"
        return 0
    fi
}

STOPPED=0
stop_port 8000 "FastAPI Backend"  && : || ((STOPPED++))
stop_port 3000 "Next.js Dashboard" && : || ((STOPPED++))

# Clean up PID file if present
[ -f "$PID_FILE" ] && rm -f "$PID_FILE"

echo ""
if [ "$STOPPED" -gt 0 ]; then
    echo -e "  $STOPPED service(s) stopped."
else
    echo -e "  ${GRAY}Nothing to stop.${NC}"
fi
echo -e "${RED}========================================${NC}"
