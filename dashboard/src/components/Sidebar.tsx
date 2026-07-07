'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { usePersistentState } from '@/lib/usePersistentState';
import { sileo } from 'sileo';
import { Search, Database, Settings, X } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { API_URL, apiFetch } from '../lib/config';
import { useWSMessage } from '@/lib/WebSocketProvider';
import { TargetInput, BatchInfo } from './sidebar/TargetInput';
import { PhaseTimeline } from './sidebar/PhaseTimeline';
import { SettingsModal } from './sidebar/SettingsModal';
import { EngagementContextPanel, OrgContext, DEFAULT_ORG_CONTEXT } from './sidebar/EngagementContextPanel';

interface SidebarProps {
  onSearch: (query: string) => void;
  onNodeSelect?: (node: any) => void;
  onViewResults: () => void;
  selectedNode?: any;
}

// ─── Node selection indicator ─────────────────────────────────────────────────
// Compact banner — full details are in NodeDetailPanel (over the graph canvas).

function NodeInspector({ node, onClose }: { node: any; onClose: () => void }) {
  const color: string = node.color ?? '#aaaaaa';
  return (
    <div
      className="shrink-0 border-b border-spear-border animate-in slide-in-from-top-1 fade-in duration-150 px-3 py-2 flex items-center gap-2.5"
      style={{ borderLeft: `3px solid ${color}`, background: `${color}08` }}
    >
      <div
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }}
      />
      <div className="flex-1 min-w-0">
        <p className="text-[9px] uppercase tracking-widest font-semibold" style={{ color: `${color}80` }}>
          {node.label}
        </p>
        <p className="text-xs font-medium truncate leading-tight" style={{ color }} title={node.name}>
          {node.name}
        </p>
      </div>
      <button
        onClick={onClose}
        className="p-1 rounded transition-colors shrink-0 text-spear-text-muted hover:text-spear-text"
        title="Deselect node"
      >
        <X size={12} />
      </button>
    </div>
  );
}

function parseTargets(raw: string): string[] {
  return [...new Set(raw.split(/[\n,]+/).map(t => t.trim()).filter(Boolean))];
}

export default function Sidebar({ onSearch, onNodeSelect, onViewResults, selectedNode }: SidebarProps) {
  const [targetInput, setTargetInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [hasResults, setHasResults] = useState(false);
  const [currentPhase, setCurrentPhase] = useState(0);
  const [cleanDb, setCleanDb] = useState(false);
  const [detectionMethod, setDetectionMethod] = useState('entropy');
  const [dbStats, setDbStats] = useState<{ total_nodes: number; total_relationships: number } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const [orgContext, setOrgContext] = usePersistentState<OrgContext>('spearhead:orgContext', DEFAULT_ORG_CONTEXT);
  const [deepSearch, setDeepSearch] = useState(false);
  const [variationsCount, setVariationsCount] = useState<1 | 2 | 3>(1);
  const [batchInfo, setBatchInfo] = useState<BatchInfo | null>(null);

  // Track running state in a ref so handleStatus can read it without stale closure
  const isRunningRef = useRef(false);

  // Subscribe to real-time status updates via shared WebSocket
  const handleStatus = useCallback((data: any) => {
    const wasRunning = isRunningRef.current;
    // Only sync phase while a run is active or just finishing — never from stale backend state.
    if (data.is_running || wasRunning) setCurrentPhase(data.current_phase);
    if (data.batch_info) setBatchInfo(data.batch_info);
    if (!data.is_running && wasRunning) {
      if (data.results_available) {
        sileo.success({ title: 'Pipeline completed successfully!' });
        setHasResults(true);
      }
      isRunningRef.current = false;
      setIsRunning(false);
      setBatchInfo(null);
    } else if (data.is_running && !wasRunning) {
      isRunningRef.current = true;
      setIsRunning(true);
    }
  }, []);
  useWSMessage('status', handleStatus);

  const handleDbStats = useCallback((data: any) => setDbStats(data), []);
  useWSMessage('db_stats', handleDbStats);

  // Check initial pipeline status and DB stats on mount
  useEffect(() => {
    const checkInitial = async () => {
      try {
        const res = await apiFetch(`${API_URL}/pipeline-status`);
        if (res.ok) {
          const data = await res.json();
          setIsRunning(data.is_running);
          // Only restore phase/results state mid-run; a finished pipeline should not bleed into a fresh page load.
          if (data.is_running) {
            setCurrentPhase(data.current_phase);
            if (data.results_available) setHasResults(true);
          }
        }
      } catch {}
      try {
        const res = await apiFetch(`${API_URL}/db-stats`);
        if (res.ok) setDbStats(await res.json());
      } catch {}
    };
    checkInitial();
  }, []);

  const handleRunPipeline = async () => {
    const targets = parseTargets(targetInput);
    if (targets.length === 0) {
      sileo.error({ title: 'Please enter at least one target' });
      return;
    }

    setIsRunning(true);
    setHasResults(false);
    setCurrentPhase(0);
    setRunKey(k => k + 1);
    setBatchInfo(null);

    sileo.promise(
      apiFetch(`${API_URL}/run-pipeline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targets,
          clean_db: cleanDb,
          extensions: null,
          mode: deepSearch ? 'deep_full' : 'full',
          detection_method: detectionMethod,
          variations_count: variationsCount,
          org_context: (orgContext.org_name.trim() || orgContext.org_type || orgContext.known_domains.length > 0 || orgContext.scope_notes.trim())
            ? {
                org_name: orgContext.org_name.trim() || undefined,
                org_type: orgContext.org_type || undefined,
                known_domains: orgContext.known_domains.length > 0 ? orgContext.known_domains : undefined,
                scope_notes: orgContext.scope_notes.trim() || undefined,
              }
            : null,
        }),
      }).then(async res => {
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.detail || 'Failed to start pipeline');
        }
        return res;
      }),
      {
        loading: { title: `Initializing pipeline for ${targets.length} target(s)...`, description: 'This may take a moment.' },
        success: { title: 'Pipeline started successfully' },
        error: (err) => {
          setIsRunning(false);
          return {
            title: 'Failed to start pipeline',
            description: err instanceof Error ? err.message : String(err),
          };
        },
      }
    );
  };

  // Ctrl+Enter / Cmd+Enter to run pipeline from anywhere on the page
  const handleRunPipelineRef = useRef<() => void>(() => {});
  useEffect(() => { handleRunPipelineRef.current = handleRunPipeline; });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRunPipelineRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleCancelPipeline = async () => {
    try {
      const res = await apiFetch(`${API_URL}/cancel-pipeline`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json();
        sileo.error({ title: 'Could not cancel', description: data.detail });
      } else {
        sileo.info({ title: 'Cancellation requested', description: 'Pipeline will stop after the current target completes.' });
      }
    } catch {
      sileo.error({ title: 'Could not cancel pipeline' });
    }
  };

  const handleClearDatabase = async () => {
    // Confirmation already happened in SettingsModal's inline Danger Zone panel
    // before this handler is invoked — no second dialog here.
    sileo.promise(
      apiFetch(`${API_URL}/clear-db`, { method: 'POST' }).then(res => {
        if (!res.ok) throw new Error('Failed to clear database');
        return res;
      }),
      {
        loading: { title: 'Clearing database...' },
        success: { title: 'Database cleared successfully' },
        error: (err) => ({
          title: 'Failed to clear database',
          description: err instanceof Error ? err.message : String(err),
        }),
      }
    );
  };

  return (
    <div className="w-80 h-full bg-spear-bg-card border-r border-spear-border flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-spear-border flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 flex items-center justify-center shrink-0 group">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
              <polygon points="14,2 26,24 2,24" fill="none" stroke="#ff4444" strokeWidth="2" className="group-hover:drop-shadow-[0_0_8px_rgba(255,68,68,0.8)] transition-all duration-300" />
              <polygon points="14,8 21,22 7,22" fill="#ff4444" opacity="0.6" />
            </svg>
          </div>
          <div>
            <h1 className="text-lg font-bold text-spear-text dark:text-glow-red">SPEARHEAD</h1>
            <p className="text-[10px] text-spear-text-muted">Offensive Security Dashboard</p>
          </div>
        </div>
        <div className="shrink-0 ml-2">
          <ThemeToggle />
        </div>
      </div>

      {/* Search Section */}
      <div className="p-4 border-b border-spear-border">
        <label className="text-[10px] text-spear-text-muted uppercase tracking-widest mb-2 pl-2 border-l border-spear-border block">
          Search Graph
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSearch(searchQuery)}
            placeholder="Search nodes..."
            className="input-spear flex-1 text-sm"
          />
          <button
            onClick={() => onSearch(searchQuery)}
            className="p-2 bg-spear-bg-elevated border border-spear-border rounded-lg hover:border-cyan-400 transition-colors"
          >
            <Search size={18} className="text-cyan-400" />
          </button>
        </div>
      </div>

      {/* Node Inspector — fixed (outside scroll), appears right below search */}
      {selectedNode && (
        <NodeInspector
          node={selectedNode}
          onClose={() => onNodeSelect?.(null)}
        />
      )}

      {/* Scrollable middle — all content between fixed header and fixed footer */}
      <div className="flex-1 overflow-y-auto min-h-0 custom-scrollbar">
        <TargetInput
          targetInput={targetInput}
          onTargetChange={setTargetInput}
          cleanDb={cleanDb}
          onCleanDbChange={setCleanDb}
          detectionMethod={detectionMethod}
          onDetectionMethodChange={setDetectionMethod}
          deepSearch={deepSearch}
          onDeepSearchChange={setDeepSearch}
          variationsCount={variationsCount}
          onVariationsCountChange={setVariationsCount}
          isRunning={isRunning}
          hasResults={hasResults}
          onRun={handleRunPipeline}
          onCancel={handleCancelPipeline}
          onViewResults={onViewResults}
          batchInfo={batchInfo}
        />

        <EngagementContextPanel
          value={orgContext}
          onChange={setOrgContext}
          disabled={isRunning}
        />

        <PhaseTimeline
          isRunning={isRunning}
          currentPhase={currentPhase}
          runKey={runKey}
        />
      </div>

      {/* Database Stats & Settings button — fixed at bottom */}
      <div className="p-4 border-t border-spear-border shrink-0">
        {dbStats ? (
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Database size={14} className="text-spear-text-muted" />
              <span className="text-spear-text-muted">
                {dbStats.total_nodes} nodes / {dbStats.total_relationships} edges
              </span>
            </div>
            <button
              onClick={() => setShowSettings(true)}
              className="p-1.5 hover:bg-spear-bg-elevated rounded transition-colors text-spear-text-muted hover:text-red-500"
              title="Settings"
            >
              <Settings size={16} />
            </button>
          </div>
        ) : (
          <div className="flex justify-end">
            <button
              onClick={() => setShowSettings(true)}
              className="p-1.5 hover:bg-spear-bg-elevated rounded transition-colors text-spear-text-muted hover:text-spear-neon-cyan"
              title="Settings"
            >
              <Settings size={16} />
            </button>
          </div>
        )}
      </div>

      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        onClearDatabase={handleClearDatabase}
      />

    </div>
  );
}
