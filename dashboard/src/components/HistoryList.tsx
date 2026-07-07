'use client';

import { useState, useEffect, useMemo } from 'react';
import { sileo } from "sileo";
import { X, FileText, ChevronRight, Clock, Trash2, History, Download, ExternalLink, Search, Lock, RotateCcw, AlertTriangle } from 'lucide-react';
import { API_URL, apiFetch } from '../lib/config';
import ConfirmModal from './ui/ConfirmModal';

interface HistoryItem {
  filename: string;
  target: string;
  date: string;
  size: number;
}

interface CheckpointItem {
  run_id: string;
  targets: string[];
  completed_phases: number[];
  mode: string;
  timestamp: string;
}

interface HistoryListProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectResult: (results: any) => void;
  reportsEnabled?: boolean;
  onResume?: () => void;
}

const PHASE_NAMES: Record<number, string> = { 1: 'Scout', 2: 'Profiler', 3: 'Attack', 4: 'Reviewer' };

export default function HistoryList({ isOpen, onClose, onSelectResult, reportsEnabled = false, onResume }: HistoryListProps) {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [resumingId, setResumingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const filteredHistory = useMemo(() => {
    if (!searchQuery.trim()) return history;
    const q = searchQuery.toLowerCase();
    return history.filter(h => h.target.toLowerCase().includes(q) || h.filename.toLowerCase().includes(q));
  }, [history, searchQuery]);

  useEffect(() => {
    if (isOpen) {
      fetchHistory();
      fetchCheckpoints();
    }
  }, [isOpen]);

  const fetchHistory = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch(`${API_URL}/history`);
      if (response.ok) {
        const data = await response.json();
        setHistory(data.history);
      } else {
        sileo.error({ title: 'Failed to load history' });
        setError('Failed to load history');
      }
    } catch (err) {
      sileo.error({ title: 'Network error', description: 'Could not connect to API' });
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  const fetchCheckpoints = async () => {
    try {
      const response = await apiFetch(`${API_URL}/checkpoints`);
      if (response.ok) {
        const data = await response.json();
        setCheckpoints(data.checkpoints ?? []);
      }
    } catch {
      // fail silently — checkpoints are optional
    }
  };

  const handleResume = async (run_id: string) => {
    setResumingId(run_id);
    try {
      const response = await apiFetch(`${API_URL}/resume-pipeline/${run_id}`, {
        method: 'POST',
      });
      if (response.ok) {
        sileo.success({ title: 'Pipeline resumed', description: 'Continuing from last checkpoint…' });
        setCheckpoints(prev => prev.filter(c => c.run_id !== run_id));
        onResume?.();
        onClose();
      } else {
        const err = await response.json().catch(() => ({}));
        sileo.error({ title: 'Failed to resume', description: err.detail ?? 'Unknown error' });
      }
    } catch {
      sileo.error({ title: 'Network error', description: 'Could not connect to API' });
    } finally {
      setResumingId(null);
    }
  };

  const handleDelete = (filename: string) => {
    setDeleteTarget(filename);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const filename = deleteTarget;
    setDeleteTarget(null);
    sileo.promise(
      apiFetch(`${API_URL}/history/${filename}`, { method: 'DELETE' }).then(res => {
        if (!res.ok) throw new Error('Failed to delete');
        return res;
      }),
      {
        loading: { title: 'Deleting...' },
        success: () => {
          setHistory(prev => prev.filter(h => h.filename !== filename));
          return { title: 'Deleted successfully' };
        },
        error: { title: 'Failed to delete result' },
      }
    );
  };

  const handleSelect = async (filename: string) => {
    setLoading(true);
    try {
      const response = await apiFetch(`${API_URL}/history/${filename}`);
      if (response.ok) {
        const data = await response.json();
        onSelectResult(data.results);
        onClose();
      } else {
        sileo.error({ title: 'Failed to load result file' });
        setError('Failed to load result file');
      }
    } catch (err) {
      sileo.error({ title: 'Network error', description: 'Could not fetch result details' });
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-spear-bg-card border border-spear-border rounded-xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col animate-in fade-in zoom-in duration-200">
        
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-spear-border bg-spear-bg-dark rounded-t-xl">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-spear-neon-purple/20 flex items-center justify-center">
              <History size={18} className="text-spear-neon-purple" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-spear-text">Execution History</h2>
              <p className="text-xs text-spear-text-muted">Previous pipeline runs</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 hover:bg-spear-bg-elevated rounded-lg transition-colors"
          >
            <X size={20} className="text-spear-text-muted hover:text-spear-text" />
          </button>
        </div>

        {/* Search */}
        {history.length > 0 && (
          <div className="px-4 py-2 border-b border-spear-border bg-spear-bg-dark">
            <div className="flex items-center gap-2 bg-spear-bg-card border border-spear-border rounded-lg px-3 py-1.5 focus-within:border-spear-neon-purple/60 transition-colors">
              <Search size={13} className="text-spear-text-muted shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search by target or date..."
                className="flex-1 bg-transparent text-xs text-spear-text outline-none placeholder-spear-text-muted"
              />
              {searchQuery && (
                <span className="text-[10px] text-spear-text-muted shrink-0">{filteredHistory.length}/{history.length}</span>
              )}
            </div>
          </div>
        )}

        {/* Interrupted Runs */}
        {checkpoints.length > 0 && (
          <div className="px-4 py-3 border-b border-spear-border bg-spear-bg-dark">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle size={12} className="text-amber-400" />
              <span className="text-[10px] font-semibold uppercase tracking-widest text-amber-400">Interrupted Runs</span>
            </div>
            <div className="space-y-1">
              {checkpoints.map((ckpt) => (
                <div key={ckpt.run_id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-amber-500/5 border border-amber-500/20">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-spear-text truncate">
                      {ckpt.targets.join(', ') || 'Unknown target'}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] text-spear-text-muted">
                        Phases done: {ckpt.completed_phases.length === 0
                          ? 'none'
                          : ckpt.completed_phases.map(p => PHASE_NAMES[p] ?? p).join(' · ')}
                      </span>
                      <span className="text-[10px] text-spear-text-muted opacity-50">·</span>
                      <span className="text-[10px] text-spear-text-muted font-mono">{ckpt.run_id}</span>
                    </div>
                  </div>
                  <button
                    disabled={resumingId === ckpt.run_id}
                    onClick={() => handleResume(ckpt.run_id)}
                    className="ml-3 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500/60 text-amber-400 text-[11px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                    title="Resume pipeline from checkpoint"
                  >
                    <RotateCcw size={12} className={resumingId === ckpt.run_id ? 'animate-spin' : ''} />
                    {resumingId === ckpt.run_id ? 'Resuming…' : 'Resume'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-auto p-2 custom-scrollbar">
          {loading && history.length === 0 ? (
            <div className="space-y-1 p-2">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="flex items-center gap-3 p-3 rounded-lg border border-spear-border/20 animate-pulse">
                  <div className="w-8 h-8 rounded-full bg-spear-bg-elevated flex-shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 bg-spear-bg-elevated rounded w-3/5" />
                    <div className="h-2 bg-spear-bg-elevated/50 rounded w-2/5" />
                  </div>
                  <div className="w-12 h-2.5 bg-spear-bg-elevated rounded" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center h-48 text-center text-spear-red">
                <p>{error}</p>
                <button onClick={fetchHistory} className="text-xs underline mt-2">Retry</button>
            </div>
          ) : history.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-center text-spear-text-muted gap-3">
              <History size={40} className="opacity-20" />
              <div>
                <p className="text-sm font-medium">No history yet</p>
                <p className="text-xs mt-1 opacity-70">Run a pipeline to see results here</p>
              </div>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-center text-spear-text-muted gap-2">
              <Search size={32} className="opacity-20" />
              <p className="text-sm">No runs match &quot;{searchQuery}&quot;</p>
            </div>
          ) : (
            <div className="space-y-1">
              {filteredHistory.map((item) => (
                <div
                  key={item.filename}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelect(item.filename)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSelect(item.filename)}
                  className="w-full flex items-center justify-between p-3 rounded-lg hover:bg-spear-bg-elevated border border-transparent hover:border-spear-border transition-all group text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                     <div className="w-8 h-8 rounded-full bg-spear-bg-dark flex items-center justify-center border border-spear-border group-hover:border-spear-neon-purple/50 transition-colors">
                        <FileText size={14} className="text-spear-text-muted group-hover:text-spear-neon-purple" />
                     </div>
                     <div>
                        <h4 className="text-sm font-medium text-spear-text group-hover:text-spear-neon-purple transition-colors">
                            {item.target}
                        </h4>
                        <div className="flex items-center gap-2 text-xs text-spear-text-muted">
                            <Clock size={10} />
                            <span>{item.date}</span>
                            <span className="opacity-50">·</span>
                            <span>{(item.size / 1024).toFixed(1)} KB</span>
                        </div>
                     </div>
                  </div>
                  <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-all">
                    {reportsEnabled ? (
                      <>
                        <a
                          href={`${API_URL}/report/${item.filename.replace('result_', 'report_').replace('.json', '.html')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="p-1.5 rounded bg-spear-bg-dark border border-spear-border hover:border-spear-text-muted/50 text-spear-text-muted hover:text-spear-text"
                          title="View HTML Report"
                        >
                          <ExternalLink size={14} />
                        </a>
                        <a
                          href={`${API_URL}/export-pdf/${item.filename.replace('result_', 'report_').replace('.json', '.html')}`}
                          download
                          onClick={(e) => e.stopPropagation()}
                          className="p-1.5 rounded bg-spear-red/10 border border-spear-red/20 hover:border-spear-red/50 text-spear-red"
                          title="Download PDF"
                        >
                          <Download size={14} />
                        </a>
                      </>
                    ) : (
                      <span
                        className="p-1.5 rounded bg-spear-bg-dark border border-spear-border text-spear-text-muted opacity-50 cursor-default"
                        title="Pro feature — install spearhead-pro"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Lock size={14} />
                      </span>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(item.filename); }}
                      className="p-1.5 rounded bg-spear-bg-dark border border-spear-border hover:border-spear-red/50 text-spear-text-muted hover:text-spear-red transition-colors"
                      title="Delete"
                    >
                      <Trash2 size={14} />
                    </button>
                    <ChevronRight size={16} className="text-spear-text-muted group-hover:text-spear-text ml-2" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {deleteTarget && (
        <ConfirmModal
          message={`Delete "${deleteTarget}"?`}
          detail="This cannot be undone."
          confirmLabel="Delete"
          destructive
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
