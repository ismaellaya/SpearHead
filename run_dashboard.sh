#!/bin/bash
# SPEARHEAD Dashboard Startup Script
#
# Usage:
#   ./run_dashboard.sh            # silent mode — no output windows (logs go to logs/)
#   ./run_dashboard.sh --console  # foreground mode — logs printed inline, Ctrl+C stops all

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
GRAY='\033[0;90m'
NC='\033[0m'

CONSOLE=false
[[ "$1" == "--console" ]] && CONSOLE=true

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo -e "${RED}========================================${NC}"
echo -e "${RED}       SPEARHEAD Dashboard Launcher${NC}"
echo -e "${RED}========================================${NC}"
echo ""

# Check Docker / Neo4j
echo -e "${YELLOW}[*] Checking Docker access...${NC}"
if ! docker info > /dev/null 2>&1; then
    echo -e "${YELLOW}   [!] Cannot access Docker daemon. Run: sudo usermod -aG docker \$USER${NC}"
    echo -e "${YELLOW}       Continuing without Neo4j (backend will retry automatically)...${NC}"
    DOCKER_OK=false
else
    DOCKER_OK=true
fi
echo ""

if [ "$DOCKER_OK" = true ]; then
    echo -e "${YELLOW}[*] Checking Neo4j status...${NC}"
    if docker ps --filter "name=neo4j" --format "{{.Status}}" | grep -q "Up"; then
        echo -e "${GREEN}   [OK] Neo4j is running.${NC}"
    else
        echo -e "${YELLOW}   [!] Starting Neo4j...${NC}"
        docker compose up -d neo4j && echo -e "${GREEN}   [OK] Neo4j started.${NC}" && sleep 5 \
            || echo -e "${RED}   [ERROR] Failed to start Neo4j.${NC}"
    fi
    echo ""
fi

# Activate virtualenv
if [ -f "$SCRIPT_DIR/.venv/bin/activate" ]; then
    source "$SCRIPT_DIR/.venv/bin/activate"
elif [ -f "$SCRIPT_DIR/venv/bin/activate" ]; then
    source "$SCRIPT_DIR/venv/bin/activate"
else
    echo -e "${YELLOW}[!] Virtual environment not found — running without activation.${NC}"
fi

if [ "$CONSOLE" = true ]; then
    # --console: foreground mode, Ctrl+C stops everything
    cleanup() {
        echo ""
        echo -e "${RED}[*] Stopping services...${NC}"
        kill "$BACKEND_PID" 2>/dev/null
        kill "$FRONTEND_PID" 2>/dev/null
        exit 0
    }
    trap cleanup SIGINT

    echo -e "${CYAN}[+] Starting FastAPI Backend on http://localhost:8000...${NC}"
    uvicorn src.api:app --host 0.0.0.0 --port 8000 --reload &
    BACKEND_PID=$!

    sleep 3

    echo -e "${GREEN}[+] Starting Next.js Dashboard on http://localhost:3000...${NC}"
    cd "$SCRIPT_DIR/dashboard"
    [ ! -d "node_modules" ] && npm install
    npm run dev &
    FRONTEND_PID=$!
    cd "$SCRIPT_DIR"

    echo ""
    echo -e "${RED}========================================${NC}"
    echo -e "  ${CYAN}Backend:  http://localhost:8000${NC}"
    echo -e "  ${GREEN}Frontend: http://localhost:3000${NC}"
    echo -e "  ${YELLOW}API Docs: http://localhost:8000/docs${NC}"
    echo -e "${RED}========================================${NC}"
    echo ""
    echo "Press Ctrl+C to stop all services..."
    wait "$BACKEND_PID" "$FRONTEND_PID"

else
    # Default: silent mode — background processes, logs saved to files
    mkdir -p "$SCRIPT_DIR/logs"
    BACKEND_LOG="$SCRIPT_DIR/logs/backend.log"
    FRONTEND_LOG="$SCRIPT_DIR/logs/frontend.log"
    PID_FILE="$SCRIPT_DIR/logs/dashboard.pids"

    echo -e "${CYAN}[+] Starting FastAPI Backend on http://localhost:8000...${NC}"
    echo -e "${GRAY}    Logs: logs/backend.log${NC}"
    nohup uvicorn src.api:app --host 0.0.0.0 --port 8000 --reload > "$BACKEND_LOG" 2>&1 &
    BACKEND_PID=$!

    sleep 3

    echo -e "${GREEN}[+] Starting Next.js Dashboard on http://localhost:3000...${NC}"
    echo -e "${GRAY}    Logs: logs/frontend.log${NC}"
    cd "$SCRIPT_DIR/dashboard"
    [ ! -d "node_modules" ] && npm install
    nohup npm run dev > "$FRONTEND_LOG" 2>&1 &
    FRONTEND_PID=$!
    cd "$SCRIPT_DIR"

    echo "$BACKEND_PID $FRONTEND_PID" > "$PID_FILE"

    echo ""
    echo -e "${RED}========================================${NC}"
    echo -e "  ${CYAN}Backend:  http://localhost:8000${NC}"
    echo -e "  ${GREEN}Frontend: http://localhost:3000${NC}"
    echo -e "  ${YELLOW}API Docs: http://localhost:8000/docs${NC}"
    echo -e "${GRAY}  Tip: use --console to see logs inline${NC}"
    echo -e "${RED}========================================${NC}"
fi
