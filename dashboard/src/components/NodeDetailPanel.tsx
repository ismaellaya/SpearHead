'use client';

import { useTheme } from 'next-themes';
import { API_URL } from '../lib/config';
import { X, ExternalLink } from 'lucide-react';

const DEDICATED = new Set([
  'name', 'profile_pic_url', 'psychological_profile', 'vulnerabilities',
  'sources', 'confidence',
  'annotation_status', 'annotation_notes', 'annotation_tags', 'annotation_updated_at',
]);

function parseJson(val: unknown): Record<string, string> | null {
  if (!val) return null;
  if (typeof val === 'object' && !Array.isArray(val)) return val as Record<string, string>;
  try { return JSON.parse(String(val)); } catch { return null; }
}

interface Props {
  node: any;
  onClose: () => void;
}

export default function NodeDetailPanel({ node, onClose }: Props) {
  const { resolvedTheme } = useTheme();
  const L = resolvedTheme === 'light';

  const color: string = node.color ?? '#888';
  const p = node.properties ?? {};

  const picUrl: string | undefined = p.profile_pic_url;
  const psychProfile: string | undefined = p.psychological_profile;

  let vulns: string[] = [];
  if (Array.isArray(p.vulnerabilities)) {
    vulns = p.vulnerabilities;
  } else if (typeof p.vulnerabilities === 'string' && p.vulnerabilities) {
    try { vulns = JSON.parse(p.vulnerabilities); } catch { vulns = []; }
  }

  const sources    = parseJson(p.sources);
  const confidence = parseJson(p.confidence);
  const mainConf   = confidence ? (Object.values(confidence)[0] as string) : '';
  const confColor  =
    mainConf === 'High'   ? '#34c759' :
    mainConf === 'Medium' ? '#ff9f0a' :
    mainConf === 'Low'    ? '#ff453a' : '';

  const genericProps = Object.entries(p).filter(
    ([k, v]) => !DEDICATED.has(k) && v !== null && v !== undefined && String(v).trim() !== '',
  );

  // Theme tokens
  const t = {
    text:        L ? 'rgba(0,0,0,0.85)'  : 'rgba(255,255,255,0.88)',
    textMid:     L ? 'rgba(0,0,0,0.70)'  : 'rgba(255,255,255,0.75)',
    textSub:     L ? 'rgba(0,0,0,0.55)'  : 'rgba(255,255,255,0.58)',
    textMuted:   L ? 'rgba(0,0,0,0.40)'  : 'rgba(255,255,255,0.35)',
    textFaint:   L ? 'rgba(0,0,0,0.35)'  : 'rgba(255,255,255,0.25)',
    divider:     L ? 'rgba(0,0,0,0.06)'  : 'rgba(255,255,255,0.04)',
    border:      L ? 'rgba(0,0,0,0.08)'  : 'rgba(255,255,255,0.07)',
    borderSub:   L ? 'rgba(0,0,0,0.06)'  : 'rgba(255,255,255,0.06)',
    closeBg:     L ? 'rgba(0,0,0,0.05)'  : 'rgba(255,255,255,0.07)',
    closeColor:  L ? 'rgba(0,0,0,0.35)'  : 'rgba(255,255,255,0.40)',
    closeHoverBg:    L ? 'rgba(0,0,0,0.09)'  : 'rgba(255,255,255,0.12)',
    closeHoverColor: L ? 'rgba(0,0,0,0.65)'  : 'rgba(255,255,255,0.70)',
    avatarBorder:L ? 'rgba(0,0,0,0.12)'  : 'rgba(255,255,255,0.12)',
    link:        '#0a84ff',
  };

  return (
    <div
      className="absolute top-0 right-0 bottom-0 w-[320px] z-20 flex flex-col animate-in slide-in-from-right-2 fade-in duration-250 overflow-hidden"
      style={{
        background: L ? 'rgba(255,255,255,0.96)' : 'rgba(22,22,29,0.94)',
        backdropFilter: 'blur(40px) saturate(180%)',
        WebkitBackdropFilter: 'blur(40px) saturate(180%)',
        borderLeft: `1px solid ${t.border}`,
        boxShadow: L ? '-8px 0 32px rgba(0,0,0,0.08)' : '-20px 0 60px rgba(0,0,0,0.35)',
      }}
    >
      {/* ── Identity header ── */}
      <div className="px-5 pt-5 pb-4 shrink-0" style={{ borderBottom: `1px solid ${t.borderSub}` }}>
        <div className="flex items-start gap-3.5">

          {/* Avatar */}
          {picUrl ? (
            <img
              src={`${API_URL}/proxy-image?url=${encodeURIComponent(String(picUrl))}`}
              alt=""
              onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
              className="w-12 h-12 rounded-full object-cover shrink-0"
              style={{ border: `1.5px solid ${t.avatarBorder}`, boxShadow: '0 2px 12px rgba(0,0,0,0.15)' }}
            />
          ) : (
            <div
              className="w-12 h-12 rounded-full shrink-0 flex items-center justify-center text-sm font-semibold"
              style={{ background: `${color}18`, border: `1.5px solid ${color}28`, color: `${color}cc`, letterSpacing: '-0.02em' }}
            >
              {node.name?.slice(0, 2).toUpperCase()}
            </div>
          )}

          <div className="flex-1 min-w-0 pt-0.5">
            <div className="flex items-center gap-1.5 mb-1">
              <span
                className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-full uppercase tracking-wide"
                style={{ color, background: `${color}18`, letterSpacing: '0.06em' }}
              >
                {node.label}
              </span>
              {mainConf && (
                <span className="text-[10px] font-medium" style={{ color: confColor }}>
                  {mainConf}
                </span>
              )}
            </div>
            <h2
              className="text-[15px] font-semibold leading-snug break-words"
              style={{ color: t.text, letterSpacing: '-0.02em', lineHeight: '1.3' }}
            >
              {node.name}
            </h2>
          </div>

          {/* Close */}
          <button
            onClick={onClose}
            className="w-6 h-6 flex items-center justify-center rounded-full transition-colors shrink-0 mt-0.5"
            style={{ background: t.closeBg, color: t.closeColor }}
            onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = t.closeHoverBg; (e.currentTarget as HTMLElement).style.color = t.closeHoverColor; }}
            onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = t.closeBg;      (e.currentTarget as HTMLElement).style.color = t.closeColor; }}
          >
            <X size={12} strokeWidth={2.5} />
          </button>
        </div>
      </div>

      {/* ── Scrollable body ── */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5" style={{ scrollbarWidth: 'none' }}>

        {psychProfile && (
          <Section label="Profile" faint={t.textFaint}>
            <p className="text-[13px] leading-relaxed" style={{ color: t.textSub, letterSpacing: '-0.01em' }}>
              {psychProfile}
            </p>
          </Section>
        )}

        {vulns.length > 0 && (
          <Section label="Observable Patterns" faint={t.textFaint}>
            <div className="space-y-2">
              {vulns.map((v: string, i: number) => (
                <div key={i} className="flex items-start gap-2.5">
                  <span className="mt-[5px] w-1.5 h-1.5 rounded-full shrink-0" style={{ background: '#ff9f0a' }} />
                  <span className="text-[13px] leading-relaxed" style={{ color: t.textSub }}>{v}</span>
                </div>
              ))}
            </div>
          </Section>
        )}

        {genericProps.length > 0 && (
          <Section label="Properties" faint={t.textFaint}>
            <div className="space-y-1">
              {genericProps.map(([key, value]) => {
                const str = String(value);
                const isUrl = str.startsWith('http');
                const label = key.replace(/_/g, ' ');
                return (
                  <div key={key} className="flex items-baseline gap-3 py-[5px]" style={{ borderBottom: `1px solid ${t.divider}` }}>
                    <span className="text-[12px] shrink-0 w-[88px] truncate" style={{ color: t.textMuted, textTransform: 'capitalize' }} title={label}>
                      {label}
                    </span>
                    {isUrl ? (
                      <a href={str} target="_blank" rel="noopener noreferrer"
                        className="text-[12px] flex items-center gap-1 truncate hover:opacity-80 transition-opacity"
                        style={{ color: t.link }}
                      >
                        <span className="truncate">{str.replace(/^https?:\/\/(www\.)?/, '')}</span>
                        <ExternalLink size={9} className="shrink-0" />
                      </a>
                    ) : (
                      <span className="text-[12px] break-words flex-1" style={{ color: t.textMid }}>{str}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {confidence && Object.keys(confidence).length > 0 && (
          <Section label="Confidence" faint={t.textFaint}>
            <div className="space-y-1">
              {Object.entries(confidence).map(([from, level]) => {
                const lc =
                  level === 'High'   ? '#34c759' :
                  level === 'Medium' ? '#ff9f0a' :
                  level === 'Low'    ? '#ff453a' : '#888';
                return (
                  <div key={from} className="flex items-center justify-between py-[5px]" style={{ borderBottom: `1px solid ${t.divider}` }}>
                    <span className="text-[12px]" style={{ color: t.textMuted }}>{from}</span>
                    <span className="text-[12px] font-medium" style={{ color: lc }}>{level as string}</span>
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {sources && Object.keys(sources).length > 0 && (
          <Section label="Evidence" faint={t.textFaint}>
            <div className="space-y-3.5">
              {Object.entries(sources).map(([from, ctx]) => {
                const text = String(ctx);
                const urlMatch = text.match(/https?:\/\/[^\s|]+/);
                const cleanText = text.replace(/https?:\/\/[^\s|]+/g, '').trim().replace(/\s*\|\s*$/, '').trim();
                return (
                  <div key={from}>
                    <p className="text-[10px] font-semibold uppercase mb-1.5" style={{ color: t.textFaint, letterSpacing: '0.07em' }}>
                      {from}
                    </p>
                    {cleanText && (
                      <p className="text-[12px] leading-relaxed" style={{ color: t.textSub }}>{cleanText}</p>
                    )}
                    {urlMatch && (
                      <a href={urlMatch[0]} target="_blank" rel="noopener noreferrer"
                        className="mt-1.5 text-[11px] flex items-center gap-1 hover:opacity-80 transition-opacity"
                        style={{ color: t.link }}
                      >
                        <ExternalLink size={9} className="shrink-0" />
                        <span className="truncate">{urlMatch[0].replace(/^https?:\/\/(www\.)?/, '')}</span>
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        <div className="h-4" />
      </div>
    </div>
  );
}

function Section({ label, children, faint }: { label: string; children: React.ReactNode; faint: string }) {
  return (
    <section>
      <p className="text-[11px] font-semibold uppercase mb-2.5" style={{ color: faint, letterSpacing: '0.09em' }}>
        {label}
      </p>
      {children}
    </section>
  );
}
