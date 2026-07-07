'use client';

import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { sileo } from "sileo";
import { API_URL, COLORS, apiFetch } from '../lib/config';
import {
  X,
  Shield,
  FileText,
  CheckCircle,
  AlertTriangle,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  User,
  ExternalLink,
  Download,
  Mail,
  Columns2,
  Lock,
} from 'lucide-react';

interface PipelineResult {
  target: string;
  original_content: string;
  variation?: number;
  review: {
    score: number;
    critique: string;
    improved_subject: string;
    improved_body: string;
  };
  defense_report: {
    is_suspicious: boolean;
    threat_score: number;
    reasons: string[];
    evidence?: Array<{ text: string; category: string; explanation: string }>;
    metadata: any;
  };
}

interface GroupedTarget {
  target: string;
  variations: PipelineResult[];
}

const ANGLE_LABELS: Record<number, string> = {
  1: 'Authority',
  2: 'Rapport',
  3: 'Opportunity',
};

interface PipelineResultsProps {
  isOpen: boolean;
  onClose: () => void;
  initialData?: PipelineResult[] | null;
  reportsEnabled?: boolean;
}

function ScoreBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = Math.min((value / max) * 100, 100);
  return (
    <div className="w-full h-1.5 bg-spear-bg-elevated rounded-full overflow-hidden">
      <div
        className="h-full rounded-full transition-all duration-700"
        style={{ width: `${pct}%`, backgroundColor: color }}
      />
    </div>
  );
}

function ThreatBadge({ isSuspicious, score }: { isSuspicious: boolean; score: number }) {
  const pct = Math.round(score * 100);
  const color = isSuspicious
    ? pct >= 80 ? COLORS.threat.high : COLORS.threat.medium
    : COLORS.threat.low;
  const label = isSuspicious ? (pct >= 80 ? 'HIGH RISK' : 'SUSPICIOUS') : 'CLEAR';
  return (
    <div className="flex items-center gap-2">
      <div
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold tracking-wide"
        style={{ borderColor: `${color}40`, backgroundColor: `${color}15`, color }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{ backgroundColor: color }}
        />
        {label}
      </div>
      <span className="text-sm font-bold tabular-nums" style={{ color }}>
        {pct}%
      </span>
    </div>
  );
}

export default function PipelineResults({ isOpen, onClose, initialData, reportsEnabled = false }: PipelineResultsProps) {
  const [results, setResults] = useState<PipelineResult[] | null>(null);
  const [reportFilename, setReportFilename] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<number>(0);
  const [activeVariation, setActiveVariation] = useState<number>(0);
  const [compareMode, setCompareMode] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<string | null>(null);
  const [expandedReviews, setExpandedReviews] = useState<Record<string, boolean>>({});
  const [showEducationalMode, setShowEducationalMode] = useState<Record<string, boolean>>({});

  // Group flat results list by target name
  const grouped = useMemo<GroupedTarget[]>(() => {
    if (!results) return [];
    return results.reduce((acc, r) => {
      const existing = acc.find(g => g.target === r.target);
      if (existing) {
        existing.variations.push(r);
      } else {
        acc.push({ target: r.target, variations: [r] });
      }
      return acc;
    }, [] as GroupedTarget[]);
  }, [results]);

  const toggleEducationalMode = (key: string) => {
    setShowEducationalMode(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const HighlightedText = ({ text, evidence }: { text: string, evidence: Array<{ text: string; category: string; explanation: string }> }) => {
    const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null);

    if (!evidence || evidence.length === 0) return <>{text}</>;

    const sortedEvidence = [...evidence].sort((a, b) => b.text.length - a.text.length);
    let parts = [{ text, type: 'normal', explanation: '' }];

    sortedEvidence.forEach(item => {
      const newParts: any[] = [];
      parts.forEach(part => {
        if (part.type !== 'normal') { newParts.push(part); return; }
        const regex = new RegExp(`(${item.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
        const split = part.text.split(regex);
        split.forEach(s => {
          if (s.toLowerCase() === item.text.toLowerCase()) {
            newParts.push({ text: s, type: 'highlight', explanation: item.explanation });
          } else if (s) {
            newParts.push({ text: s, type: 'normal', explanation: '' });
          }
        });
      });
      parts = newParts;
    });

    return (
      <>
        <div className="whitespace-pre-wrap font-mono text-sm">
          {parts.map((part, i) => (
            part.type === 'highlight' ? (
              <span
                key={i}
                className="bg-red-500/20 border-b-2 border-red-500 cursor-help inline"
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setTooltip({ text: part.explanation, x: rect.left + rect.width / 2, y: rect.top });
                }}
                onMouseLeave={() => setTooltip(null)}
              >
                {part.text}
              </span>
            ) : (
              <span key={i}>{part.text}</span>
            )
          ))}
        </div>
        {tooltip && typeof window !== 'undefined' && createPortal(
          <div
            className="fixed z-[9999] w-64 p-3 bg-spear-bg-elevated border border-spear-border shadow-xl rounded text-xs text-spear-text pointer-events-none"
            style={{ left: tooltip.x, top: tooltip.y - 8, transform: 'translate(-50%, -100%)' }}
          >
            {tooltip.text}
            <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-4 border-transparent border-t-spear-bg-elevated" />
          </div>,
          document.body
        )}
      </>
    );
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab(0);
      setActiveVariation(0);
      setCompareMode(false);
      setExpandedReviews({});
      setShowEducationalMode({});
      if (initialData) {
        setResults(initialData);
        setLoading(false);
      } else {
        fetchResults();
      }
    }
  }, [isOpen, initialData]);

  const fetchResults = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch(`${API_URL}/pipeline-results`);
      if (response.ok) {
        const data = await response.json();
        if (data.status === 'completed' && data.results) {
          setResults(data.results);
          setReportFilename(data.report_filename ?? null);
        } else if (data.status === 'error') {
          setError(data.error || 'Pipeline execution failed');
        } else if (data.status === 'running') {
          setError('Pipeline is still running...');
        } else {
          setError('No results available. Run the pipeline first.');
        }
      } else {
        setError('Failed to fetch results');
      }
    } catch (err) {
      setError('Network error: Could not connect to API');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(key);
    sileo.success({ title: "Content copied to clipboard" });
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  if (!isOpen) return null;

  const currentGroup = grouped[activeTab];
  const currentResult = currentGroup?.variations[activeVariation];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-spear-bg-card border border-spear-border rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col animate-in fade-in zoom-in duration-200">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-spear-border bg-spear-bg-dark rounded-t-xl">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-md bg-spear-red/20 flex items-center justify-center">
              <FileText size={15} className="text-spear-red" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-spear-text tracking-wide">Pipeline Results</h2>
              <p className="text-[10px] text-spear-text-muted uppercase tracking-widest">Generated content & analysis</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-spear-bg-elevated rounded-lg transition-colors">
            <X size={18} className="text-spear-text-muted hover:text-spear-text" />
          </button>
        </div>

        {/* Target tabs — shown when multiple targets */}
        {grouped.length > 1 && (
          <div className="flex gap-1 px-5 pt-3 pb-0 border-b border-spear-border bg-spear-bg-dark overflow-x-auto">
            {grouped.map((g, i) => (
              <button
                key={i}
                onClick={() => { setActiveTab(i); setActiveVariation(0); }}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs rounded-t-lg border-t border-x transition-colors whitespace-nowrap ${
                  activeTab === i
                    ? 'bg-spear-bg-card border-spear-border text-spear-text font-medium'
                    : 'bg-transparent border-transparent text-spear-text-muted hover:text-spear-text'
                }`}
              >
                <User size={11} />
                {g.target}
              </button>
            ))}
          </div>
        )}

        {/* Variation sub-tabs — shown when a target has multiple variations */}
        {currentGroup && currentGroup.variations.length > 1 && (
          <div className="flex items-center justify-between gap-1 px-5 pt-2 pb-0 bg-spear-bg-dark border-b border-spear-border/50">
            <div className="flex gap-1">
              {!compareMode && currentGroup.variations.map((v, i) => {
                const varNum = v.variation ?? i + 1;
                const angle = ANGLE_LABELS[varNum] ?? `V${varNum}`;
                return (
                  <button
                    key={i}
                    onClick={() => setActiveVariation(i)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] rounded-t border-t border-x transition-colors whitespace-nowrap ${
                      activeVariation === i
                        ? 'bg-spear-bg-card border-spear-border text-spear-red font-medium'
                        : 'bg-transparent border-transparent text-spear-text-muted hover:text-spear-text'
                    }`}
                  >
                    <Mail size={10} />
                    V{varNum} — {angle}
                  </button>
                );
              })}
              {compareMode && (
                <span className="py-1.5 text-[11px] text-spear-text-muted">Comparing all variations</span>
              )}
            </div>
            <button
              onClick={() => setCompareMode(v => !v)}
              className={`mb-0.5 flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] border transition-colors ${
                compareMode
                  ? 'bg-spear-red/15 border-spear-red/40 text-spear-red'
                  : 'border-spear-border text-spear-text-muted hover:text-spear-text hover:border-spear-border/80'
              }`}
            >
              <Columns2 size={11} />
              {compareMode ? 'Exit Compare' : 'Compare'}
            </button>
          </div>
        )}

        {/* Content */}
        <div key={`${activeTab}-${activeVariation}-${compareMode}`} className="flex-1 overflow-auto p-5 custom-scrollbar space-y-4">
          {/* Compare mode: side-by-side all variations */}
          {compareMode && currentGroup && currentGroup.variations.length > 1 ? (
            <div className={`grid gap-4 ${currentGroup.variations.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {currentGroup.variations.map((v, i) => {
                const varNum = v.variation ?? i + 1;
                const angle = ANGLE_LABELS[varNum] ?? `V${varNum}`;
                const scoreColor = v.review.score >= 7 ? '#22c55e' : v.review.score >= 5 ? '#f97316' : '#ef4444';
                return (
                  <div key={i} className="rounded-xl border border-spear-border overflow-hidden flex flex-col">
                    {/* Column header */}
                    <div className="flex items-center justify-between px-3 py-2 bg-spear-bg-elevated border-b border-spear-border">
                      <div className="flex items-center gap-1.5">
                        <Mail size={11} className="text-spear-red" />
                        <span className="text-[11px] font-semibold text-spear-red">V{varNum} — {angle}</span>
                      </div>
                      <span className="text-xs font-bold tabular-nums" style={{ color: scoreColor }}>
                        {v.review.score}<span className="text-spear-text-muted text-[10px] font-normal">/10</span>
                      </span>
                    </div>
                    {/* Subject */}
                    <div className="px-3 py-2 border-b border-spear-border/50 bg-spear-bg-dark">
                      <span className="text-[10px] text-spear-text-muted uppercase tracking-widest block mb-0.5">Subject</span>
                      <p className="text-xs font-mono text-spear-neon-cyan truncate">{v.review.improved_subject}</p>
                    </div>
                    {/* Score bar */}
                    <div className="px-3 pt-2 pb-1">
                      <div className="w-full h-1 bg-spear-bg-elevated rounded-full overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${v.review.score * 10}%`, backgroundColor: scoreColor }} />
                      </div>
                    </div>
                    {/* Critique */}
                    <div className="px-3 pb-2">
                      <p className="text-[11px] text-spear-text-muted leading-relaxed line-clamp-3">{v.review.critique}</p>
                    </div>
                    {/* Email body */}
                    <div className="flex-1 px-3 pb-3 overflow-hidden">
                      <span className="text-[10px] text-spear-text-muted uppercase tracking-widest block mb-1">Email</span>
                      <div className="bg-spear-bg-dark rounded border border-spear-border/50 p-2 overflow-auto max-h-60">
                        <pre className="text-[11px] font-mono text-spear-text whitespace-pre-wrap leading-relaxed">{v.original_content}</pre>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : loading ? (
            <div className="flex flex-col items-center justify-center h-64">
              <div className="w-12 h-12 border-4 border-spear-red border-t-transparent rounded-full animate-spin mb-4" />
              <p className="text-spear-text-muted text-sm">Loading results...</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center h-64 text-center">
              <div className="w-12 h-12 rounded-full bg-spear-red/10 flex items-center justify-center mb-4">
                <AlertTriangle size={24} className="text-spear-red" />
              </div>
              <p className="text-spear-red font-medium mb-2">{error}</p>
              <button onClick={fetchResults} className="btn-spear text-sm px-4 py-2 mt-2">Retry</button>
            </div>
          ) : currentResult ? (
            <>
              {/* Target badge + copy */}
              {(() => {
                const copyKey = `${activeTab}-${activeVariation}`;
                return (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs text-spear-text-muted">
                      <User size={13} className="text-spear-neon-purple" />
                      <span className="text-spear-neon-purple font-medium">{currentResult.target}</span>
                      {currentResult.variation && currentGroup.variations.length > 1 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-spear-red/15 border border-spear-red/30 text-spear-red font-medium">
                          V{currentResult.variation} — {ANGLE_LABELS[currentResult.variation] ?? ''}
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => copyToClipboard(currentResult.original_content, copyKey)}
                      className="flex items-center gap-1.5 text-xs text-spear-text-muted hover:text-spear-text px-2.5 py-1.5 rounded-lg border border-spear-border hover:border-spear-text-muted/50 bg-spear-bg-elevated transition-colors"
                    >
                      {copiedIndex === copyKey ? (
                        <><Check size={13} className="text-spear-neon-green" /><span className="text-spear-neon-green">Copied</span></>
                      ) : (
                        <><Copy size={13} /><span>Copy email</span></>
                      )}
                    </button>
                  </div>
                );
              })()}

              {/* Generated email */}
              <div className="rounded-xl border border-spear-border overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-2.5 bg-spear-bg-elevated border-b border-spear-border">
                  <FileText size={13} className="text-spear-neon-cyan" />
                  <span className="text-xs font-medium text-spear-text-muted uppercase tracking-widest">Generated Phishing Email</span>
                </div>
                <div className="p-4 bg-spear-bg-dark font-mono text-sm text-spear-text whitespace-pre-wrap leading-relaxed">
                  {currentResult.original_content}
                </div>
              </div>

              {/* Review + Defense side by side */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                {/* Reviewer */}
                <div className="rounded-xl border border-spear-border overflow-hidden">
                  <div className="flex items-center gap-2 px-4 py-2.5 bg-spear-bg-elevated border-b border-spear-border">
                    <CheckCircle size={13} className="text-spear-neon-green" />
                    <span className="text-xs font-medium text-spear-text-muted uppercase tracking-widest">Reviewer Analysis</span>
                  </div>
                  <div className="p-4 space-y-3 bg-spear-bg-dark">
                    {/* Score gauge */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs text-spear-text-muted">Quality Score</span>
                        <span className={`text-sm font-bold tabular-nums ${currentResult.review.score >= 7 ? 'text-spear-neon-green' : 'text-spear-neon-orange'}`}>
                          {currentResult.review.score}<span className="text-spear-text-muted text-xs font-normal">/10</span>
                        </span>
                      </div>
                      <ScoreBar
                        value={currentResult.review.score}
                        max={10}
                        color={currentResult.review.score >= 7 ? COLORS.threat.low : COLORS.threat.medium}
                      />
                    </div>

                    <p className="text-xs text-spear-text-muted leading-relaxed">{currentResult.review.critique}</p>

                    <div className="pt-2 border-t border-spear-border/50">
                      <span className="text-[10px] text-spear-text-muted uppercase tracking-widest block mb-1">Improved subject</span>
                      <p className="text-xs font-mono text-spear-text bg-spear-bg-card/60 px-2 py-1.5 rounded border border-spear-border/50">
                        {currentResult.review.improved_subject}
                      </p>
                    </div>

                    <button
                      onClick={() => { const k = `${activeTab}-${activeVariation}`; setExpandedReviews(prev => ({ ...prev, [k]: !prev[k] })); }}
                      className="w-full py-1.5 px-3 bg-spear-bg-elevated hover:bg-purple-500/10 border border-spear-border hover:border-purple-500/40 rounded-lg text-xs text-spear-text flex items-center justify-center gap-1.5 transition-all"
                    >
                      {expandedReviews[`${activeTab}-${activeVariation}`] ? <ChevronUp size={13}/> : <ChevronDown size={13}/>}
                      {expandedReviews[`${activeTab}-${activeVariation}`] ? 'Hide improved email' : 'View improved email'}
                    </button>

                    {expandedReviews[`${activeTab}-${activeVariation}`] && (
                      <div className="p-3 bg-spear-bg-card rounded-lg border border-spear-border/50 animate-in fade-in slide-in-from-top-2">
                        <div className="text-xs font-mono text-spear-text whitespace-pre-wrap leading-relaxed">
                          {currentResult.review.improved_body}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Defense */}
                <div className="rounded-xl border border-spear-border overflow-hidden">
                  <div className="flex items-center gap-2 px-4 py-2.5 bg-spear-bg-elevated border-b border-spear-border">
                    <Shield size={13} className="text-spear-neon-orange" />
                    <span className="text-xs font-medium text-spear-text-muted uppercase tracking-widest">Defense Report</span>
                  </div>
                  <div className="p-4 space-y-3 bg-spear-bg-dark">
                    {/* Threat badge + bar */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs text-spear-text-muted">Threat Score</span>
                        <ThreatBadge
                          isSuspicious={currentResult.defense_report.is_suspicious}
                          score={currentResult.defense_report.threat_score}
                        />
                      </div>
                      <ScoreBar
                        value={currentResult.defense_report.threat_score * 100}
                        max={100}
                        color={currentResult.defense_report.is_suspicious
                          ? currentResult.defense_report.threat_score >= 0.8 ? COLORS.threat.high : COLORS.threat.medium
                          : COLORS.threat.low
                        }
                      />
                    </div>

                    {currentResult.defense_report.reasons.length > 0 && (
                      <div>
                        <span className="text-[10px] text-spear-text-muted uppercase tracking-widest block mb-1.5">Detection Reasons</span>
                        <ul className="space-y-1">
                          {currentResult.defense_report.reasons.map((reason, i) => (
                            <li key={i} className="flex items-start gap-1.5 text-xs text-spear-red/80">
                              <span className="mt-0.5 w-1 h-1 rounded-full bg-spear-red/60 shrink-0" />
                              {reason}
                            </li>
                          ))}
                        </ul>

                        <button
                          onClick={() => toggleEducationalMode(`${activeTab}-${activeVariation}`)}
                          className="w-full mt-3 py-1.5 px-3 bg-red-500/8 hover:bg-red-500/15 border border-red-500/40 rounded-lg text-xs text-red-400 flex items-center justify-center gap-1.5 transition-all"
                        >
                          {showEducationalMode[`${activeTab}-${activeVariation}`] ? <ChevronUp size={13}/> : <Shield size={13}/>}
                          {showEducationalMode[`${activeTab}-${activeVariation}`] ? 'Hide educational analysis' : 'Show educational analysis'}
                        </button>

                        {showEducationalMode[`${activeTab}-${activeVariation}`] && currentResult.defense_report.evidence && (
                          <div className="mt-3 p-3 bg-spear-bg-card rounded-lg border border-spear-border/50 animate-in fade-in slide-in-from-top-2">
                            <p className="text-[10px] text-spear-text-muted mb-2 italic">
                              Hover highlighted text to see why it triggers detection.
                            </p>
                            <HighlightedText
                              text={currentResult.original_content}
                              evidence={currentResult.defense_report.evidence}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : grouped.length > 0 ? (
            <div className="text-center py-12 text-spear-text-muted text-sm">Select a target tab above.</div>
          ) : (
            <div className="text-center py-12 text-spear-text-muted text-sm">No results found.</div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-spear-border bg-spear-bg-elevated rounded-b-xl flex items-center justify-between gap-3">
          {/* Report actions */}
          <div className="flex items-center gap-2">
            {reportFilename && reportsEnabled ? (
              <>
                <a
                  href={`${API_URL}/report/${reportFilename}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-spear-border bg-spear-bg-card hover:bg-spear-bg-elevated text-spear-text-muted hover:text-spear-text transition-colors"
                >
                  <ExternalLink size={12} />
                  View Report
                </a>
                <a
                  href={`${API_URL}/export-pdf/${reportFilename}`}
                  download
                  className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-spear-red/40 bg-spear-red/10 hover:bg-spear-red/20 text-spear-red transition-colors"
                >
                  <Download size={12} />
                  Download PDF
                </a>
              </>
            ) : reportFilename ? (
              <span className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-spear-border bg-spear-bg-card text-spear-text-muted cursor-default opacity-60" title="Pro feature — install spearhead-pro to unlock HTML reports and PDF export">
                <Lock size={12} />
                Reports (Pro)
              </span>
            ) : null}
          </div>

          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-spear-bg-card border border-spear-border hover:bg-spear-bg-elevated text-spear-text text-sm rounded-lg transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
