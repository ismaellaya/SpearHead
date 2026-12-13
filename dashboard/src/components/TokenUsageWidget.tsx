'use client';

/* ═══════════════════════════════════════════════════════════════════════════
 * TokenUsageWidget — Clean token usage display for the Agent Console
 * ═══════════════════════════════════════════════════════════════════════════ */

interface PhaseTokens {
  agent: string;
  prompt: number;
  completion: number;
  total: number;
  /** USD; null when the model's price is unknown. Older runs omit it. */
  cost_usd?: number | null;
}

/** Mirrors api.py `_empty_token_usage()`; cost is priced by the backend. */
export interface TokenUsage {
  phases: Record<string, PhaseTokens>;
  total: { prompt: number; completion: number; total: number; cost_usd?: number };
  /** False once any phase used a model with no known price. */
  cost_known?: boolean;
  provider: string;
}

interface TokenUsageWidgetProps {
  tokenUsage: TokenUsage | null;
}

const PHASE_COLORS: Record<string, string> = {
  Scout:    '#33ffff',
  Profiler: '#aa66ff',
  Attack:   '#ff5555',
  Reviewer: '#ffe033',
};

/* ── Formatters ── */
function fmtCost(usd: number): string {
  return `~$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)}`;
}

function fmt(n: number): string {
  if (n === 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

/* ═══════════════════════════════════════════════════════════════════════════ */

export default function TokenUsageWidget({ tokenUsage }: TokenUsageWidgetProps) {
  if (!tokenUsage || tokenUsage.total.total === 0) return null;

  const { phases, total, provider } = tokenUsage;
  const isLocal = provider === 'ollama' || provider === 'local';
  // Unknown when the backend could not price some phase (or an older run sent no cost).
  const cost = tokenUsage.cost_known === false ? null : total.cost_usd ?? null;
  const maxPhase = Math.max(...Object.values(phases).map((p) => p.total), 1);

  const entries = Object.entries(phases);

  return (
    <div className="border-t border-spear-border/40 bg-spear-bg-dark/90 backdrop-blur-sm">

      {/* ── Summary row ── */}
      <div className="flex items-center justify-between px-4 pt-2.5 pb-1.5">
        {/* Total */}
        <div className="flex items-baseline gap-1.5">
          <span className="text-[15px] font-semibold font-mono tabular-nums tracking-tight text-spear-text leading-none">
            {fmt(total.total)}
          </span>
          <span className="text-[8px] uppercase tracking-[0.14em] text-spear-text-muted/35 font-semibold select-none">
            tokens
          </span>
        </div>

        {/* Cost + provider */}
        <div className="flex items-center gap-2.5">
          <span
            className={`text-sm font-mono font-semibold tabular-nums leading-none ${
              isLocal ? 'text-spear-neon-green' : 'text-spear-neon-orange'
            }`}
            title={!isLocal && cost === null ? 'Price unknown for this model' : undefined}
          >
            {isLocal ? 'Free' : cost === null ? '$ —' : fmtCost(cost)}
          </span>
          <span className="text-[7px] px-1.5 py-[2px] rounded-full bg-white/[0.04] text-spear-text-muted/40 uppercase tracking-[0.15em] font-semibold select-none border border-white/[0.04]">
            {provider}
          </span>
        </div>
      </div>

      {/* ── In / Out split bar ── */}
      <div className="mx-4 mb-1.5">
        <div className="h-[3px] flex rounded-full overflow-hidden bg-white/[0.025]">
          <div
            className="h-full rounded-l-full bg-[#33ffff]"
            style={{
              width: `${total.total > 0 ? (total.prompt / total.total) * 100 : 50}%`,
              opacity: 0.7,
              transition: 'width 0.7s cubic-bezier(.4,0,.2,1)',
            }}
          />
          <div
            className="h-full rounded-r-full bg-[#aa66ff]"
            style={{
              width: `${total.total > 0 ? (total.completion / total.total) * 100 : 50}%`,
              opacity: 0.55,
              transition: 'width 0.7s cubic-bezier(.4,0,.2,1)',
            }}
          />
        </div>
        <div className="flex items-center justify-between mt-1">
          <span className="inline-flex items-center gap-1">
            <span className="w-[4px] h-[4px] rounded-full bg-[#33ffff] shadow-[0_0_3px_rgba(51,255,255,0.4)]" />
            <span className="text-[9px] font-mono tabular-nums text-spear-text-muted/45">
              In {fmt(total.prompt)}
            </span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="text-[9px] font-mono tabular-nums text-spear-text-muted/45">
              Out {fmt(total.completion)}
            </span>
            <span className="w-[4px] h-[4px] rounded-full bg-[#aa66ff] shadow-[0_0_3px_rgba(170,102,255,0.4)]" />
          </span>
        </div>
      </div>

      {/* ── Phase breakdown ── */}
      <div className="px-4 pb-2.5 pt-0.5 space-y-[5px]">
        {entries.map(([id, phase]) => {
          const barPct = Math.max((phase.total / maxPhase) * 100, 2);
          const pct = Math.round((phase.total / total.total) * 100);
          const color = PHASE_COLORS[phase.agent] ?? '#888';
          return (
            <div key={id} className="flex items-center gap-2 group">
              {/* Agent label */}
              <span className="flex items-center gap-1.5 w-[58px] shrink-0">
                <span
                  className="w-[4px] h-[4px] rounded-full shrink-0 transition-shadow duration-300 group-hover:shadow-[0_0_4px_var(--c)]"
                  style={{ backgroundColor: color, '--c': color } as React.CSSProperties}
                />
                <span className="text-[10px] font-medium text-spear-text-muted/50 truncate leading-none group-hover:text-spear-text-muted/80 transition-colors duration-200">
                  {phase.agent}
                </span>
              </span>

              {/* Bar */}
              <div className="flex-1 h-[2px] bg-white/[0.03] rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${barPct}%`,
                    backgroundColor: color,
                    opacity: 0.5,
                    transition: 'width 0.7s cubic-bezier(.4,0,.2,1)',
                  }}
                />
              </div>

              {/* Value */}
              <span className="text-[10px] font-mono tabular-nums text-spear-text-muted/45 w-[34px] text-right shrink-0 leading-none">
                {fmt(phase.total)}
              </span>

              {/* Percentage */}
              <span className="text-[9px] font-mono tabular-nums text-spear-text-muted/25 w-[22px] text-right shrink-0 leading-none">
                {pct}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
