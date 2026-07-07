'use client';

import { useState, useEffect } from 'react';
import { API_URL, apiFetch } from '@/lib/config';
import { Shield, FlaskConical, GraduationCap, Eye, BookOpen, ChevronRight, Check } from 'lucide-react';
import { sileo } from 'sileo';

interface UseCaseOption {
  key: string;
  name: string;
  description: string;
}

interface SetupScreenProps {
  onSetupComplete: () => void;
}

const USE_CASE_ICONS: Record<string, React.ReactNode> = {
  academic: <GraduationCap size={28} />,
  red_team: <Shield size={28} />,
  blue_team: <FlaskConical size={28} />,
  awareness: <Eye size={28} />,
  threat_intel: <BookOpen size={28} />,
};

const USE_CASE_COLORS: Record<string, string> = {
  academic: '#aa66ff',
  red_team: '#ff4444',
  blue_team: '#00ffcc',
  awareness: '#ffaa00',
  threat_intel: '#00ff88',
};

export default function SetupScreen({ onSetupComplete }: SetupScreenProps) {
  const [useCases, setUseCases] = useState<UseCaseOption[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch(`${API_URL}/setup-status`)
      .then(res => res.json())
      .then(data => {
        setUseCases(data.available_use_cases || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const handleSubmit = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      const res = await apiFetch(`${API_URL}/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ use_case: selected }),
      });
      if (res.ok) {
        const data = await res.json();
        sileo.success({
          title: 'Setup complete',
          description: `Use case: ${data.name}`,
        });
        onSetupComplete();
      } else {
        sileo.error({ title: 'Setup failed', description: 'Could not save use case' });
      }
    } catch {
      sileo.error({ title: 'Connection error', description: 'Backend unreachable' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--bg-dark)]">
        <div className="w-12 h-12 border-4 border-[#ff4444] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-[var(--bg-dark)] overflow-auto py-8 px-4">
      <div className="w-full max-w-2xl my-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#ff4444]/30 bg-[#ff4444]/10 text-[#ff4444] text-xs font-medium mb-6">
            <Shield size={12} />
            First-time Setup
          </div>
          <h1 className="text-3xl font-bold text-white mb-3 tracking-tight">
            Welcome to SpearHead
          </h1>
          <p className="text-[#86868b] text-sm max-w-md mx-auto leading-relaxed">
            Select your use case to configure the system. This determines the authorization
            context used in all AI-generated content.
          </p>
        </div>

        {/* Use case cards */}
        <div className="space-y-2.5 mb-6">
          {useCases.map((uc) => {
            const isSelected = selected === uc.key;
            const color = USE_CASE_COLORS[uc.key] || '#86868b';
            return (
              <button
                key={uc.key}
                onClick={() => setSelected(uc.key)}
                className="w-full text-left rounded-xl border transition-all duration-200 p-4 flex items-center gap-4 group"
                style={{
                  borderColor: isSelected ? color : 'rgba(255,255,255,0.08)',
                  backgroundColor: isSelected ? `${color}10` : 'var(--bg-card)',
                  boxShadow: isSelected ? `0 0 20px ${color}15` : 'none',
                }}
              >
                <div
                  className="w-12 h-12 rounded-lg flex items-center justify-center shrink-0 transition-colors"
                  style={{
                    backgroundColor: isSelected ? `${color}20` : 'rgba(255,255,255,0.05)',
                    color: isSelected ? color : '#86868b',
                  }}
                >
                  {USE_CASE_ICONS[uc.key] || <Shield size={28} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-white mb-0.5">{uc.name}</div>
                  <div className="text-xs text-[#86868b] leading-relaxed">{uc.description}</div>
                </div>
                <div className="shrink-0">
                  {isSelected ? (
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center"
                      style={{ backgroundColor: color }}
                    >
                      <Check size={14} className="text-black" />
                    </div>
                  ) : (
                    <div className="w-6 h-6 rounded-full border border-[#333] group-hover:border-[#555] transition-colors" />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Submit */}
        <div className="flex justify-center">
          <button
            onClick={handleSubmit}
            disabled={!selected || submitting}
            className="flex items-center gap-2 px-8 py-3 rounded-xl text-sm font-semibold transition-all duration-200 disabled:opacity-30 disabled:cursor-not-allowed"
            style={{
              backgroundColor: selected ? USE_CASE_COLORS[selected] || '#ff4444' : '#333',
              color: selected ? '#000' : '#666',
              boxShadow: selected ? `0 0 30px ${USE_CASE_COLORS[selected] || '#ff4444'}30` : 'none',
            }}
          >
            {submitting ? (
              <>
                <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                Saving...
              </>
            ) : (
              <>
                Continue
                <ChevronRight size={16} />
              </>
            )}
          </button>
        </div>

        {/* Footer note */}
        <p className="text-center text-[11px] text-[#555] mt-6">
          You can change this later in Settings. This setting is stored locally in your .env file.
        </p>
      </div>
    </div>
  );
}
