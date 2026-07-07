'use client';

import { useState } from 'react';
import { sileo } from "sileo";
import { X, Shield, AlertTriangle, CheckCircle, Search, FileText, Info, Sparkles, Zap } from 'lucide-react';
import { API_URL, apiFetch } from '@/lib/config';

interface EmailAnalyzerProps {
  isOpen: boolean;
  onClose: () => void;
}

interface AnalysisResult {
  is_suspicious: boolean;
  threat_score: number;
  reasons: string[];
  metadata: {
    word_count: number;
    entropy: number;
  };
}

export default function EmailAnalyzer({ isOpen, onClose }: EmailAnalyzerProps) {
  const [emailContent, setEmailContent] = useState('');
  const [useAI, setUseAI] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAnalyze = async () => {
    if (!emailContent.trim()) return;

    setLoading(true);
    setError(null);
    setResult(null);

    sileo.promise(
      apiFetch(`${API_URL}/analyze-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: emailContent, use_ai: useAI }),
      }).then(async (res) => {
        if (!res.ok) throw new Error('Analysis failed');
        const data = await res.json();
        setResult(data);
        return data;
      }),
      {
        loading: { title: "Analyzing email..." },
        success: { title: "Analysis complete" },
        error: (err) => {
          setError('Failed to analyze email. Please try again.');
          return { title: "Analysis failed", description: String(err) };
        }
      }
    ).finally(() => {
      setLoading(false);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-spear-bg-card border border-spear-border rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col animate-in fade-in zoom-in duration-200">
        
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-spear-border bg-spear-bg-dark rounded-t-xl">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-spear-neon-cyan/20 flex items-center justify-center">
              <Shield size={18} className="text-spear-neon-cyan" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-spear-text">Email Analyzer</h2>
              <p className="text-xs text-spear-text-muted">Detect spear phishing indicators</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 hover:bg-spear-bg-elevated rounded-lg transition-colors"
          >
            <X size={20} className="text-spear-text-muted hover:text-spear-text" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-6 flex gap-6">
          
          {/* Input Section */}
          <div className="flex-1 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex justify-between items-center">
                <label className="text-sm font-medium text-spear-text-muted flex items-center gap-2">
                  <FileText size={14} />
                  Email Content
                </label>

                {/* Mode Toggle */}
                <button
                  onClick={() => setUseAI(!useAI)}
                  className={`flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium transition-all border ${
                    useAI 
                      ? 'bg-purple-500/20 border-purple-500 text-purple-400 shadow-[0_0_10px_rgba(189,147,249,0.3)]' 
                      : 'bg-spear-bg-dark border-spear-border text-spear-text-muted hover:border-spear-text-muted'
                  }`}
                >
                  {useAI ? <Sparkles size={12} /> : <Zap size={12} />}
                  {useAI ? 'AI Enhanced Mode' : 'Heuristic Mode'}
                </button>
              </div>

              <textarea
                value={emailContent}
                onChange={(e) => setEmailContent(e.target.value)}
                placeholder="Paste the email content here..."
                className="flex-1 min-h-[300px] bg-spear-bg-dark border border-spear-border rounded-lg p-4 text-sm text-spear-text focus:outline-none focus:border-cyan-400 resize-none custom-scrollbar"
              />
            </div>
            
            <button
              onClick={handleAnalyze}
              disabled={loading || !emailContent.trim()}
              className="bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500 text-cyan-400 py-2 rounded-lg font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  Analyzing...
                </>
              ) : (
                <>
                  <Search size={16} />
                  Analyze Email
                </>
              )}
            </button>
            
            {error && (
              <div className="p-3 bg-red-500/10 border border-red-500 rounded-lg text-sm text-red-500 flex items-center gap-2">
                <AlertTriangle size={16} />
                {error}
              </div>
            )}
          </div>

          {/* Results Section */}
          <div className="w-80 border-l border-spear-border pl-6 flex flex-col gap-6">
            <div className="flex items-center gap-2 text-sm font-medium text-spear-text-muted">
              <Info size={14} />
              Analysis Results
            </div>

            {!result && !loading && (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-spear-text-muted">
                <Shield size={48} className="opacity-20 mb-4" />
                <p className="text-sm">Enter email content and click analyze to see results.</p>
              </div>
            )}

            {result && (
              <div className="space-y-6 animate-in slide-in-from-right duration-300">
                {/* Verdict Badge */}
                <div className={`p-4 rounded-lg border ${
                  result.is_suspicious 
                    ? 'bg-red-500/10 border-red-500 text-red-500' 
                    : 'bg-green-500/10 border-green-500 text-green-400'
                }`}>
                  <div className="flex items-center gap-3 mb-1">
                    {result.is_suspicious ? <AlertTriangle size={24} /> : <CheckCircle size={24} />}
                    <h3 className="text-lg font-bold">
                      {result.is_suspicious ? 'SUSPICIOUS' : 'SAFE'}
                    </h3>
                  </div>
                  <p className="text-xs opacity-80">
                    {result.is_suspicious 
                      ? 'High probability of phishing attempt.' 
                      : 'No significant threats detected.'}
                  </p>
                </div>

                {/* Score */}
                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <span className="text-spear-text-muted">Threat Score</span>
                    <span className={`font-semibold ${
                      result.threat_score > 0.65 ? 'text-red-400' : result.threat_score > 0.35 ? 'text-yellow-400' : 'text-green-400'
                    }`}>{Math.round(result.threat_score * 100)}/100</span>
                  </div>
                  <div className="h-2 bg-spear-bg-dark rounded-full overflow-hidden">
                    <div
                      className="h-full transition-all duration-700 rounded-full"
                      style={{
                        width: `${result.threat_score * 100}%`,
                        backgroundColor: result.threat_score > 0.65 ? '#ef4444' : result.threat_score > 0.35 ? '#eab308' : '#22c55e',
                      }}
                    />
                  </div>
                </div>

                {/* Reasons */}
                {result.reasons.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold text-spear-text-muted uppercase mb-3">Detections</h4>
                    <div className="space-y-2 max-h-[300px] overflow-auto custom-scrollbar pr-2">
                      {result.reasons.map((reason, i) => (
                        <div key={i} className="text-xs p-2 bg-spear-bg-dark rounded border border-spear-border text-spear-text-muted">
                          {reason}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Metadata */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-spear-bg-dark p-2 rounded border border-spear-border">
                    <div className="text-[10px] text-spear-text-muted uppercase tracking-wider">Words</div>
                    <div className="text-lg font-semibold text-spear-text">{result.metadata.word_count}</div>
                  </div>
                  <div className="bg-spear-bg-dark p-2 rounded border border-spear-border">
                    <div className="text-[10px] text-spear-text-muted uppercase tracking-wider">Entropy</div>
                    <div className="text-lg font-semibold text-spear-text">{result.metadata.entropy}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
