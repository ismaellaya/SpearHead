'use client';

import { useState } from 'react';
import { X, Copy, Check, Mail, AlertTriangle, ChevronRight } from 'lucide-react';

interface EmailReview {
  score?: number;
  critique?: string;
  improved_subject?: string;
  improved_body?: string;
}

interface GenerateEmailResult {
  target: string;
  original_content: string;
  review: EmailReview;
}

const VARIATIONS = [
  { v: 1, label: 'Authority', desc: 'Internal authority persona — IT ops, HR, senior leadership. Urgency and time pressure.' },
  { v: 2, label: 'Rapport',   desc: 'Shared interest or mutual contact. Builds trust through common ground.' },
  { v: 3, label: 'Opportunity', desc: 'Exclusive access, limited-time offer, or professional gain.' },
];

interface GenerateEmailModalProps {
  target: string;
  variation: number;
  result: GenerateEmailResult | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onGenerate: (variation: number) => void;
}

function ScoreBadge({ score }: { score: number }) {
  const color =
    score >= 7 ? 'bg-red-500/20 border-red-500/50 text-red-400' :
    score >= 4 ? 'bg-amber-500/20 border-amber-500/50 text-amber-400' :
                 'bg-green-500/20 border-green-500/50 text-green-400';
  const label = score >= 7 ? 'High Risk' : score >= 4 ? 'Medium Risk' : 'Low Risk';
  return (
    <span className={`text-xs font-bold px-2 py-0.5 rounded border ${color}`}>
      {score}/10 — {label}
    </span>
  );
}

type Tab = 'improved' | 'draft';

export default function GenerateEmailModal({
  target,
  variation,
  result,
  loading,
  error,
  onClose,
  onGenerate,
}: GenerateEmailModalProps) {
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<Tab>('draft');

  const review = result?.review ?? {};
  const subject = review.improved_subject || '';
  const improvedBody = review.improved_body || result?.original_content || '';
  const originalContent = result?.original_content || '';
  const score = typeof review.score === 'number' ? review.score : null;
  const critique = review.critique || '';

  const copyText = tab === 'improved'
    ? (subject ? `Subject: ${subject}\n\n${improvedBody}` : improvedBody)
    : originalContent;

  const handleCopy = () => {
    navigator.clipboard.writeText(copyText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md">
      <div
        className="bg-[#16161d] border border-white/[0.07] rounded-2xl w-[680px] max-w-[95vw] max-h-[88vh] flex flex-col"
        style={{ boxShadow: '0 40px 80px rgba(0,0,0,0.75), 0 0 0 0.5px rgba(255,255,255,0.04)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06] shrink-0">
          <div className="flex items-center gap-3">
            <Mail size={16} className="text-spear-red" />
            <div>
              <h2 className="text-sm font-bold text-spear-text">Generate Email</h2>
              <p className="text-[10px] text-spear-text-muted">
                {target}{variation > 0 && <> · <span className="text-[#ff8888]">V{variation} · {VARIATIONS[variation - 1]?.label}</span></>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {score !== null && !loading && <ScoreBadge score={score} />}
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-spear-bg-dark rounded transition-colors text-spear-text-muted hover:text-spear-text"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Tabs — only shown when result is loaded */}
        {result && !loading && (
          <div className="flex items-center gap-1 px-5 pt-3 pb-0 shrink-0">
            <button
              onClick={() => setTab('improved')}
              className={`px-3 py-1.5 text-xs rounded-md font-medium transition-colors ${
                tab === 'improved'
                  ? 'bg-spear-neon-cyan/10 border border-spear-neon-cyan/30 text-spear-neon-cyan'
                  : 'text-spear-text-muted hover:text-spear-text'
              }`}
            >
              Improved
            </button>
            <ChevronRight size={12} className="text-spear-text-muted/30 shrink-0" />
            <button
              onClick={() => setTab('draft')}
              className={`px-3 py-1.5 text-xs rounded-md font-medium transition-colors ${
                tab === 'draft'
                  ? 'bg-amber-500/10 border border-amber-500/30 text-amber-400'
                  : 'text-spear-text-muted hover:text-spear-text'
              }`}
            >
              Original Draft
            </button>
            {tab === 'draft' && critique && (
              <span className="ml-2 text-[9px] uppercase tracking-widest text-amber-400/50 font-medium">
                critique below
              </span>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-4 min-h-0">
          {/* ── Variation picker (initial state) ── */}
          {variation === 0 && !loading && !result && (
            <div className="py-4 space-y-3">
              <p className="text-xs text-spear-text-muted mb-4">Select a persuasion angle for the simulation:</p>
              {VARIATIONS.map(({ v, label, desc }) => (
                <button
                  key={v}
                  onClick={() => onGenerate(v)}
                  className="w-full text-left p-4 rounded-xl border border-spear-border bg-spear-bg-dark hover:border-[#ff5555]/40 hover:bg-[#ff5555]/5 transition-all group"
                >
                  <div className="flex items-center gap-3 mb-1">
                    <span className="text-[10px] font-mono text-[#ff8888] bg-[#ff5555]/10 px-2 py-0.5 rounded">V{v}</span>
                    <span className="text-sm font-semibold text-spear-text group-hover:text-white transition-colors">{label}</span>
                  </div>
                  <p className="text-xs text-spear-text-muted leading-relaxed pl-9">{desc}</p>
                </button>
              ))}
            </div>
          )}

          {loading && (
            <div className="flex flex-col items-center justify-center py-16 gap-4">
              <div className="w-8 h-8 border-2 border-spear-red/30 border-t-spear-red rounded-full animate-spin" />
              <p className="text-sm text-spear-text-muted">Generating email with AttackAgent…</p>
              <p className="text-xs text-spear-text-muted/60">This may take 15–30 seconds</p>
            </div>
          )}

          {error && !loading && (
            <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 rounded-lg p-4">
              <AlertTriangle size={16} className="text-red-400 mt-0.5 shrink-0" />
              <p className="text-sm text-red-400">{error}</p>
            </div>
          )}

          {result && !loading && (
            <>
              {/* ── Improved tab ── */}
              {tab === 'improved' && (
                <>
                  {subject && (
                    <div>
                      <label className="text-[10px] text-spear-text-muted uppercase tracking-widest mb-1 block">
                        Subject
                      </label>
                      <div className="bg-spear-bg-dark border border-spear-border rounded px-3 py-2 text-sm text-spear-text font-medium">
                        {subject}
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="text-[10px] text-spear-neon-cyan/70 uppercase tracking-widest mb-1 block">
                      Email Body — Improved
                    </label>
                    <pre className="bg-spear-bg-dark border border-spear-neon-cyan/15 rounded px-3 py-3 text-xs text-spear-text whitespace-pre-wrap font-mono leading-relaxed max-h-72 overflow-y-auto custom-scrollbar">
                      {improvedBody}
                    </pre>
                  </div>
                </>
              )}

              {/* ── Original Draft tab ── */}
              {tab === 'draft' && (
                <>
                  <div>
                    <label className="text-[10px] text-amber-400/70 uppercase tracking-widest mb-1 block">
                      Original Draft
                    </label>
                    <pre className="bg-spear-bg-dark border border-amber-500/15 rounded px-3 py-3 text-xs text-spear-text whitespace-pre-wrap font-mono leading-relaxed max-h-64 overflow-y-auto custom-scrollbar">
                      {originalContent}
                    </pre>
                  </div>

                  {critique && (
                    <div>
                      <label className="text-[10px] text-spear-text-muted uppercase tracking-widest mb-1 block">
                        Reviewer Critique
                      </label>
                      <p className="text-xs text-spear-text-muted bg-spear-bg-dark border border-spear-border rounded px-3 py-2 leading-relaxed">
                        {critique}
                      </p>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {result && !loading && (
          <div className="px-5 py-3 border-t border-spear-border flex justify-end shrink-0">
            <button
              onClick={handleCopy}
              className="flex items-center gap-2 px-4 py-2 bg-spear-neon-cyan/10 border border-spear-neon-cyan/40 text-spear-neon-cyan text-xs rounded-lg hover:bg-spear-neon-cyan/20 transition-colors"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied!' : tab === 'improved' ? 'Copy Improved' : 'Copy Draft'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
