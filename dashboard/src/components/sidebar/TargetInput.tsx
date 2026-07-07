'use client';

import { Play, Clock, FileSearch, Zap, Sparkles, ScanSearch, Mail, Check, AlertCircle, Loader2, Circle, Square } from 'lucide-react';
import { ShinyButton } from '../ui/shiny-button';

export interface BatchInfo {
  total: number;
  current_index: number;
  current_target: string;
  completed: string[];
  failed: string[];
}

interface TargetInputProps {
  targetInput: string;
  onTargetChange: (value: string) => void;
  cleanDb: boolean;
  onCleanDbChange: (value: boolean) => void;
  detectionMethod: string;
  onDetectionMethodChange: (value: string) => void;
  deepSearch: boolean;
  onDeepSearchChange: (value: boolean) => void;
  variationsCount: 1 | 2 | 3;
  onVariationsCountChange: (n: 1 | 2 | 3) => void;
  isRunning: boolean;
  hasResults: boolean;
  onRun: () => void;
  onCancel: () => void;
  onViewResults: () => void;
  batchInfo?: BatchInfo | null;
}

function parseTargetList(raw: string): string[] {
  return [...new Set(raw.split(/[\n,]+/).map(t => t.trim()).filter(Boolean))];
}

function parseTargetCount(raw: string): number {
  return parseTargetList(raw).length;
}

const ANGLE_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Authority',
  2: 'Rapport',
  3: 'Opportunity',
};

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + '…' : s;
}

type TargetStatus = 'pending' | 'running' | 'completed' | 'failed';

function getTargetStatus(target: string, batchInfo: BatchInfo | null | undefined): TargetStatus {
  if (!batchInfo) return 'pending';
  if (batchInfo.failed?.includes(target)) return 'failed';
  if (batchInfo.completed?.includes(target)) return 'completed';
  if (batchInfo.current_target === target) return 'running';
  return 'pending';
}

// ── Pre-run queue ──────────────────────────────────────────────────────────────

function TargetQueue({ targets }: { targets: string[] }) {
  return (
    <div className="mb-3 rounded-lg border border-spear-border/70 overflow-hidden">
      <div className="px-3 py-1.5 flex items-center justify-between bg-spear-bg-elevated border-b border-spear-border/50">
        <span className="text-[9px] uppercase tracking-[0.18em] font-bold text-spear-text-muted">
          Queue
        </span>
        <span className="text-[9px] font-mono font-bold text-spear-red">
          {targets.length}
        </span>
      </div>
      <div className="max-h-[6.5rem] overflow-y-auto custom-scrollbar">
        {targets.map((target, i) => (
          <div
            key={i}
            className="flex items-center gap-2.5 px-3 py-[5px] border-b border-spear-border/25 last:border-0 hover:bg-spear-bg-elevated/40 transition-colors"
          >
            <span className="text-[9px] font-mono text-spear-red/40 shrink-0 w-[18px] text-right select-none tabular-nums">
              {String(i + 1).padStart(2, '0')}
            </span>
            <span
              className="text-[11px] font-mono text-spear-text-muted truncate leading-tight"
              title={target}
            >
              {truncate(target, 30)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Runtime batch progress ─────────────────────────────────────────────────────

function BatchProgress({ targets, batchInfo }: { targets: string[]; batchInfo: BatchInfo | null | undefined }) {
  const done = batchInfo ? (batchInfo.completed?.length ?? 0) + (batchInfo.failed?.length ?? 0) : 0;
  const total = batchInfo ? batchInfo.total : targets.length;
  const pct = total > 0 ? (done / total) * 100 : 0;

  return (
    <div className="mb-3 rounded-lg border border-spear-border/70 overflow-hidden">
      {/* Header */}
      <div className="px-3 py-1.5 flex items-center justify-between bg-spear-bg-elevated border-b border-spear-border/50">
        <span className="text-[9px] uppercase tracking-[0.18em] font-bold text-spear-text-muted">
          Batch
        </span>
        <span className="text-[9px] font-mono text-spear-text-muted tabular-nums">
          <span className="text-spear-red font-bold">{done}</span>
          <span className="opacity-40"> / </span>
          <span>{total}</span>
        </span>
      </div>

      {/* Progress bar */}
      <div className="h-[2px] bg-spear-bg-dark overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-spear-red via-spear-red/80 to-spear-red/50 transition-all duration-700 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Per-target status rows */}
      <div className="max-h-[6.5rem] overflow-y-auto custom-scrollbar">
        {targets.map((target, i) => {
          const status = getTargetStatus(target, batchInfo);
          return (
            <div
              key={i}
              className="flex items-center gap-2.5 px-3 py-[5px] border-b border-spear-border/25 last:border-0"
            >
              {/* Icon */}
              <span className="shrink-0 w-[14px] flex items-center justify-center">
                {status === 'completed' && <Check size={11} className="text-emerald-400" />}
                {status === 'failed'    && <AlertCircle size={11} className="text-spear-red" />}
                {status === 'running'   && <Loader2 size={11} className="text-spear-red animate-spin" />}
                {status === 'pending'   && <Circle size={9} className="text-spear-text-muted/25" />}
              </span>

              {/* Label */}
              <span
                className={`text-[11px] font-mono truncate leading-tight flex-1 ${
                  status === 'completed' ? 'text-emerald-400/60' :
                  status === 'failed'    ? 'text-spear-red/70' :
                  status === 'running'   ? 'text-spear-text' :
                                           'text-spear-text-muted/35'
                }`}
                title={target}
              >
                {truncate(target, 28)}
              </span>

              {/* "active" tag for running target */}
              {status === 'running' && (
                <span className="ml-auto shrink-0 text-[8px] font-mono uppercase tracking-[0.2em] text-spear-red/70 animate-pulse">
                  active
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

export function TargetInput({
  targetInput,
  onTargetChange,
  cleanDb,
  onCleanDbChange,
  detectionMethod,
  onDetectionMethodChange,
  deepSearch,
  onDeepSearchChange,
  variationsCount,
  onVariationsCountChange,
  isRunning,
  hasResults,
  onRun,
  onCancel,
  onViewResults,
  batchInfo,
}: TargetInputProps) {
  const targetList = parseTargetList(targetInput);
  const targetCount = targetList.length;

  const showQueue    = !isRunning && targetCount > 1;
  const showBatch    = isRunning  && targetCount > 1;

  return (
    <div className="p-4 border-b border-spear-border">
      {/* Header row */}
      <div className="flex items-center justify-between mb-2">
        <label className="text-[10px] text-spear-text-muted uppercase tracking-widest pl-2 border-l border-spear-border">
          Target Input
          <span className="normal-case tracking-normal font-mono ml-2 opacity-40">
            Name <span className="text-spear-neon-cyan">(context)</span>
          </span>
        </label>
        <button
          onClick={() => onDeepSearchChange(!deepSearch)}
          disabled={isRunning}
          title={deepSearch ? 'Deep Search enabled — click to disable' : 'Enable Deep Search (more results, slower)'}
          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
            deepSearch
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-400'
              : 'bg-spear-bg-elevated border-spear-border text-spear-text-muted hover:border-amber-500/40 hover:text-amber-400/70'
          }`}
        >
          <ScanSearch size={11} />
          Deep
        </button>
      </div>

      <textarea
        value={targetInput}
        onChange={(e) => onTargetChange(e.target.value)}
        placeholder="Target or description"
        rows={2}
        className="input-spear mb-2 text-sm w-full resize-none leading-normal"
        disabled={isRunning}
      />

      {/* Multi-target queue (pre-run) */}
      {showQueue && <TargetQueue targets={targetList} />}

      {/* Batch progress tracker (during run) */}
      {showBatch && <BatchProgress targets={targetList} batchInfo={batchInfo} />}

      <div className="flex items-center gap-2 mb-3">
        <input
          type="checkbox"
          id="cleanDb"
          checked={cleanDb}
          onChange={(e) => onCleanDbChange(e.target.checked)}
          className="w-4 h-4 accent-spear-red"
          disabled={isRunning}
        />
        <label htmlFor="cleanDb" className="text-xs text-spear-text-muted">
          Clean database before run
        </label>
      </div>

      <div className="mb-3">
        <label className="text-xs text-spear-text-muted tracking-wider mb-2 block">
          Detection analysis
        </label>
        <div className="flex gap-2">
          <button
            onClick={() => onDetectionMethodChange('entropy')}
            className={`flex-1 py-1.5 px-2 text-xs rounded-lg border transition-colors flex items-center justify-center gap-2 ${
              detectionMethod === 'entropy'
                ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-400'
                : 'bg-spear-bg-elevated border-spear-border text-spear-text-muted hover:border-spear-text-muted'
            }`}
            disabled={isRunning}
          >
            <Zap size={14} />
            Heuristic
          </button>
          <button
            onClick={() => onDetectionMethodChange('ai')}
            className={`flex-1 py-1.5 px-2 text-xs rounded-lg border transition-colors flex items-center justify-center gap-2 ${
              detectionMethod === 'ai'
                ? 'bg-purple-500/20 border-purple-500/50 text-purple-400'
                : 'bg-spear-bg-elevated border-spear-border text-spear-text-muted hover:border-spear-text-muted'
            }`}
            disabled={isRunning}
          >
            <Sparkles size={14} />
            AI Analysis
          </button>
        </div>
      </div>

      {/* Email variations selector */}
      <div className="mb-3">
        <label className="text-xs text-spear-text-muted tracking-wider mb-2 flex items-center gap-1.5">
          <Mail size={11} className="text-spear-text-muted" />
          Email Variations
        </label>
        <div className="flex gap-2">
          {([1, 2, 3] as const).map(n => (
            <button
              key={n}
              onClick={() => onVariationsCountChange(n)}
              disabled={isRunning}
              title={`Generate ${n} variant${n > 1 ? 's' : ''} — ${[...Array(n)].map((_, i) => ANGLE_LABELS[(i + 1) as 1 | 2 | 3]).join(', ')}`}
              className={`flex-1 py-1.5 text-xs rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                variationsCount === n
                  ? 'bg-spear-red/20 border-spear-red/50 text-spear-red font-semibold'
                  : 'bg-spear-bg-elevated border-spear-border text-spear-text-muted hover:border-spear-red/40 hover:text-spear-red/70'
              }`}
            >
              {n}×
            </button>
          ))}
        </div>
        {variationsCount > 1 && (
          <p className="text-[10px] text-spear-text-muted mt-1 leading-relaxed">
            {[...Array(variationsCount)].map((_, i) => `V${i + 1}: ${ANGLE_LABELS[(i + 1) as 1 | 2 | 3]}`).join(' · ')}
          </p>
        )}
      </div>

      <ShinyButton onClick={onRun} disabled={isRunning} className="w-full py-3">
        {isRunning ? (
          <>
            <Clock size={18} className="animate-spin" />
            Running Pipeline...
          </>
        ) : (
          <>
            <Play size={18} />
            Run Pipeline
          </>
        )}
      </ShinyButton>

      {isRunning && (
        <button
          onClick={onCancel}
          className="cancel-pipeline-btn w-full mt-2"
        >
          <Square size={11} className="fill-current cancel-pipeline-btn__icon" />
          <span className="cancel-pipeline-btn__label">Stop Pipeline</span>
          <span className="cancel-pipeline-btn__sub">finishes current target</span>
        </button>
      )}

      {hasResults && !isRunning && (
        <button
          onClick={onViewResults}
          className="w-full flex items-center justify-center gap-2 py-3 mt-3 rounded-lg font-semibold bg-green-500/10 text-green-400 border border-green-500/50 hover:bg-green-500/20 transition-all animate-in fade-in slide-in-from-top-2"
        >
          <FileSearch size={18} />
          View Generated Results
        </button>
      )}
    </div>
  );
}
