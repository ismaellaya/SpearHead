'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { sileo } from "sileo";
import {
  Terminal,
  Minimize2,
  Maximize2,
  Trash2,
  Download,
  Copy,
  Check,
  BarChart2,
  Search,
  X as XIcon,
} from 'lucide-react';
import TokenUsageWidget from './TokenUsageWidget';
import { API_URL, apiFetch } from '@/lib/config';
import { useWebSocket, useWSMessage } from '@/lib/WebSocketProvider';
import { useResizableHeight } from '@/lib/useResizableHeight';

interface LogEntry {
  timestamp: string;
  message: string;
  type: 'info' | 'success' | 'error' | 'warning' | 'phase';
}

interface TokenUsage {
  phases: Record<string, { agent: string; prompt: number; completion: number; total: number }>;
  total: { prompt: number; completion: number; total: number };
  provider: string;
}

interface AgentConsoleProps {
  isMinimized?: boolean;
  onToggle?: () => void;
}

// Parse log message to determine type
function parseLogEntry(rawLog: string): LogEntry {
  const timestampMatch = rawLog.match(/^\[(\d{2}:\d{2}:\d{2})\]/);
  const timestamp = timestampMatch ? timestampMatch[1] : new Date().toLocaleTimeString();
  const body = timestampMatch ? rawLog.substring(timestampMatch[0].length).trim() : rawLog;

  // Backend tags WARNING+ records as "[LEVEL] message" — trust it over text heuristics
  const levelMatch = body.match(/^\[(WARNING|ERROR|CRITICAL)\]\s*/);
  const message = levelMatch ? body.substring(levelMatch[0].length) : body;
  if (levelMatch) {
    return { timestamp, message, type: levelMatch[1] === 'WARNING' ? 'warning' : 'error' };
  }

  let type: LogEntry['type'] = 'info';
  if (message.includes('Phase')) type = 'phase';
  else if (message.includes('✓') || message.includes('completed') || message.includes('[+]')) type = 'success';
  else if (message.includes('✗') || message.includes('error') || message.includes('Error') || message.includes('[!]')) type = 'error';
  else if (message.includes('warning') || message.includes('Warning')) type = 'warning';

  return { timestamp, message, type };
}

export default function AgentConsole({ isMinimized = false, onToggle }: AgentConsoleProps) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const { isConnected } = useWebSocket();
  const { height, isResizing, handleProps } = useResizableHeight({
    storageKey: 'console_height',
    defaultHeight: 256,
    minHeight: 120,
    maxViewportRatio: 0.85,
  });
  const [copied, setCopied] = useState(false);
  const [isScrolledToBottom, setIsScrolledToBottom] = useState(true);
  const [logFilter, setLogFilter] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const [tokenUsage, setTokenUsage] = useState<TokenUsage | null>(null);
  const [showTokens, setShowTokens] = useState(false);
  const [llmStream, setLlmStream] = useState('');
  const logsEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const hasAutoOpenedTokens = useRef(false);
  const prevConnected = useRef(false);

  // Show connection/disconnection messages
  useEffect(() => {
    if (isConnected && !prevConnected.current) {
      setLogs(prev => [...prev, parseLogEntry(`[${new Date().toLocaleTimeString()}] ● Connected to SPEARHEAD backend`)]);
    } else if (!isConnected && prevConnected.current) {
      setLogs(prev => [...prev, parseLogEntry(`[${new Date().toLocaleTimeString()}] ○ Disconnected from backend`)]);
    }
    prevConnected.current = isConnected;
  }, [isConnected]);

  // Subscribe to log messages via shared WebSocket (cap at 2000 entries)
  const handleLog = useCallback((data: string) => {
    setLogs(prev => {
      const next = [...prev, parseLogEntry(data)];
      return next.length > 2000 ? next.slice(next.length - 2000) : next;
    });
  }, []);
  useWSMessage('log', handleLog);

  // Subscribe to status messages for token usage; clear stream when pipeline stops
  const handleStatus = useCallback((data: any) => {
    if (data.token_usage) {
      setTokenUsage(data.token_usage);
    }
    if (!data.is_running) {
      setLlmStream('');
    }
  }, []);
  useWSMessage('status', handleStatus);

  // Subscribe to streaming LLM tokens
  const handleLlmToken = useCallback((data: string) => {
    setLlmStream(prev => prev + data);
  }, []);
  useWSMessage('llm_token', handleLlmToken);

  // Fetch existing logs once on mount (for page reload mid-pipeline)
  useEffect(() => {
    const fetchInitialLogs = async () => {
      try {
        const response = await apiFetch(`${API_URL}/pipeline-status`);
        if (response.ok) {
          const data = await response.json();
          if (data.logs && data.logs.length > 0) {
            setLogs(data.logs.map(parseLogEntry));
          }
          if (data.token_usage) {
            setTokenUsage(data.token_usage);
          }
        }
      } catch {
        // Silently fail
      }
    };
    fetchInitialLogs();
  }, []);

  // Ctrl+F to toggle log filter
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'f' && (e.ctrlKey || e.metaKey) && !isMinimized) {
        e.preventDefault();
        setShowFilter(v => {
          if (!v) setTimeout(() => filterInputRef.current?.focus(), 50);
          else setLogFilter('');
          return !v;
        });
      }
      if (e.key === 'Escape' && showFilter) {
        setLogFilter('');
        setShowFilter(false);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isMinimized, showFilter]);

  const filteredLogs = logFilter
    ? logs.filter(l => l.message.toLowerCase().includes(logFilter.toLowerCase()))
    : logs;

  // Auto-open token panel only once when data first arrives
  useEffect(() => {
    if (tokenUsage && tokenUsage.total.total > 0 && !hasAutoOpenedTokens.current) {
      hasAutoOpenedTokens.current = true;
      setShowTokens(true);
    }
  }, [tokenUsage]);

  // Auto-scroll to bottom only if user is already at bottom
  useEffect(() => {
    if (isScrolledToBottom && logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, isScrolledToBottom]);

  const clearLogs = () => {
    setLogs([]);
    setLlmStream('');
  };

  const handleScroll = () => {
    if (scrollContainerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
      // Consider the user at the bottom if within 100px of the bottom
      const atBottom = scrollHeight - scrollTop - clientHeight < 100;
      setIsScrolledToBottom(atBottom);
    }
  };

  const copyLogs = () => {
    const logText = logs.map(l => `[${l.timestamp}] ${l.message}`).join('\n');
    navigator.clipboard.writeText(logText);
    sileo.success({ title: "Logs copied to clipboard" });
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadLogs = () => {
    const logText = logs.map(l => `[${l.timestamp}] ${l.message}`).join('\n');
    const blob = new Blob([logText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spearhead-logs-${new Date().toISOString().split('T')[0]}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    sileo.success({ title: "Logs downloaded successfully" });
  };

  const getLogColor = (type: LogEntry['type']) => {
    switch (type) {
      case 'success': return 'text-green-400';
      case 'error': return 'text-red-500';
      case 'warning': return 'text-orange-400';
      case 'phase': return 'text-cyan-400 font-semibold';
      default: return 'text-spear-text';
    }
  };

  if (isMinimized) {
    return (
      <div 
        className="h-10 bg-spear-bg-card border-t border-spear-border flex items-center justify-between px-4 cursor-pointer"
        onClick={onToggle}
      >
        <div className="flex items-center gap-2">
          <Terminal size={16} className="text-green-400" />
          <span className="text-sm text-spear-text-muted">Agent Console</span>
          <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500'}`} />
        </div>
        <div className="flex items-center gap-1 text-xs text-spear-text-muted">
          <span>{logs.length} log entries</span>
          <Maximize2 size={14} />
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative shrink-0 bg-spear-bg-card border-t border-spear-border flex flex-col"
      style={{ height }}
    >
      {/* Resize handle — drag the top edge; double-click resets */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize agent console"
        aria-valuenow={height}
        tabIndex={0}
        title="Drag to resize · double-click to reset"
        {...handleProps}
        className="group absolute -top-1.5 inset-x-0 h-3 z-10 cursor-row-resize touch-none flex items-center justify-center outline-none"
      >
        <div
          className={`h-0.5 w-full transition-colors ${
            isResizing ? 'bg-spear-neon-cyan' : 'bg-transparent group-hover:bg-spear-neon-cyan/60 group-focus-visible:bg-spear-neon-cyan'
          }`}
        />
      </div>
      {/* Console Header */}
      <div className="h-10 flex items-center justify-between px-4 border-b border-spear-border bg-spear-bg-dark">
        <div className="flex items-center gap-3">
          <Terminal size={16} className="text-green-400" />
          <span className="text-sm font-medium text-spear-text">Agent Console</span>
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
            <span className="text-xs text-spear-text-muted">
              {isConnected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              setShowFilter(v => {
                if (!v) setTimeout(() => filterInputRef.current?.focus(), 50);
                else setLogFilter('');
                return !v;
              });
            }}
            className={`p-1.5 rounded transition-colors ${showFilter ? 'bg-spear-neon-cyan/20 text-spear-neon-cyan' : 'hover:bg-spear-bg-elevated text-spear-text-muted hover:text-spear-neon-cyan'}`}
            title="Search logs (Ctrl+F)"
          >
            <Search size={14} />
          </button>
          {tokenUsage && tokenUsage.total.total > 0 && (
            <button
              onClick={() => setShowTokens(p => !p)}
              className={`p-1.5 rounded transition-colors ${showTokens ? 'bg-spear-neon-cyan/20 text-spear-neon-cyan' : 'hover:bg-spear-bg-elevated text-spear-text-muted hover:text-spear-neon-cyan'}`}
              title="Toggle token usage"
            >
              <BarChart2 size={14} />
            </button>
          )}
          <button
            onClick={copyLogs}
            className="p-1.5 rounded hover:bg-spear-bg-elevated transition-colors"
            title="Copy logs"
          >
            {copied ? (
              <Check size={14} className="text-green-400" />
            ) : (
              <Copy size={14} className="text-spear-text-muted hover:text-spear-text" />
            )}
          </button>
          <button
            onClick={downloadLogs}
            className="p-1.5 rounded hover:bg-spear-bg-elevated transition-colors"
            title="Download logs"
          >
            <Download size={14} className="text-spear-text-muted hover:text-spear-text" />
          </button>
          <button
            onClick={clearLogs}
            className="p-1.5 rounded hover:bg-spear-bg-elevated transition-colors"
            title="Clear logs"
          >
            <Trash2 size={14} className="text-spear-text-muted hover:text-red-500" />
          </button>
          <button
            onClick={onToggle}
            className="p-1.5 rounded hover:bg-spear-bg-elevated transition-colors"
            title="Minimize"
          >
            <Minimize2 size={14} className="text-spear-text-muted hover:text-spear-text" />
          </button>
        </div>
      </div>

      {/* Log Filter Bar */}
      {showFilter && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-b border-spear-border bg-spear-bg-elevated">
          <Search size={12} className="text-spear-neon-cyan shrink-0" />
          <input
            ref={filterInputRef}
            type="text"
            value={logFilter}
            onChange={e => setLogFilter(e.target.value)}
            placeholder="Filter logs..."
            className="flex-1 bg-transparent text-xs text-spear-text outline-none placeholder-spear-text-muted"
          />
          {logFilter && (
            <span className="text-[10px] text-spear-text-muted shrink-0">
              {filteredLogs.length}/{logs.length}
            </span>
          )}
          <button onClick={() => { setLogFilter(''); setShowFilter(false); }} className="text-spear-text-muted hover:text-spear-text">
            <XIcon size={12} />
          </button>
        </div>
      )}

      {/* Token Usage Panel (toggleable, auto-opens when data arrives) */}
      {showTokens && <TokenUsageWidget tokenUsage={tokenUsage} />}

      {/* Console Output */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-auto p-3 terminal-text bg-spear-bg-dark/50 font-mono"
      >
        {logs.length === 0 ? (
          <div className="text-spear-text-muted text-center py-8">
            <Terminal size={32} className="mx-auto mb-2 opacity-50" />
            <p>Waiting for pipeline execution...</p>
            <p className="text-xs mt-1">Run the pipeline to see logs here</p>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="text-spear-text-muted text-center py-8 text-xs">
            No logs match &quot;{logFilter}&quot;
          </div>
        ) : (
          filteredLogs.map((log, index) => (
            <div key={index} className="flex gap-2 py-0.5 hover:bg-spear-bg-elevated/30">
              <span className="text-spear-text-muted shrink-0">[{log.timestamp}]</span>
              <span className={getLogColor(log.type)}>{log.message}</span>
            </div>
          ))
        )}
        {llmStream && (
          <div className="flex gap-2 py-0.5 mt-1 border-t border-spear-border/30">
            <span className="text-spear-text-muted shrink-0 text-[10px] mt-0.5 uppercase tracking-wider">LLM</span>
            <span className="text-amber-300/90 whitespace-pre-wrap break-all leading-relaxed">
              {llmStream}
              <span className="inline-block w-1.5 h-3.5 bg-amber-300/90 ml-0.5 animate-pulse align-middle" />
            </span>
          </div>
        )}
        <div ref={logsEndRef} />
      </div>

      {/* Console Footer */}
      <div className="h-6 flex items-center justify-between px-4 border-t border-spear-border bg-spear-bg-dark text-xs text-spear-text-muted">
        <span>{logFilter ? `${filteredLogs.length}/${logs.length} entries` : `${logs.length} entries`}</span>
        <span>SPEARHEAD v1.0.0</span>
      </div>
    </div>
  );
}
