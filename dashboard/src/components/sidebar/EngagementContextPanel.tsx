'use client';

import { useState, useRef, KeyboardEvent } from 'react';
import { Building2, ChevronDown, X, Globe, AtSign } from 'lucide-react';

export interface OrgContext {
  org_name: string;
  org_type: string;
  known_domains: string[];
  scope_notes: string;
}

export const DEFAULT_ORG_CONTEXT: OrgContext = {
  org_name: '',
  org_type: '',
  known_domains: [],
  scope_notes: '',
};

const ORG_TYPES = [
  { value: '', label: 'Select type...' },
  { value: 'university', label: 'University / Academia' },
  { value: 'company', label: 'Company' },
  { value: 'government', label: 'Government' },
  { value: 'ngo', label: 'NGO / Non-profit' },
  { value: 'other', label: 'Other' },
];

interface EngagementContextPanelProps {
  value: OrgContext;
  onChange: (ctx: OrgContext) => void;
  disabled?: boolean;
}

export function EngagementContextPanel({ value, onChange, disabled }: EngagementContextPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const domainInputRef = useRef<HTMLInputElement>(null);

  const hasContext = !!(
    value.org_name.trim() ||
    value.org_type ||
    value.known_domains.length > 0 ||
    value.scope_notes.trim()
  );

  const addDomain = (raw: string) => {
    const parts = raw
      .split(/[\s,]+/)
      .map(d =>
        d.trim().toLowerCase()
          .replace(/^https?:\/\/(www\.)?/, '')
          .split('/')[0]
      );
    const valid = parts.filter(d => d && d.includes('.'));
    if (!valid.length) return;
    const next = [...new Set([...value.known_domains, ...valid])];
    onChange({ ...value, known_domains: next });
    setDomainInput('');
  };

  const removeDomain = (domain: string) => {
    onChange({ ...value, known_domains: value.known_domains.filter(d => d !== domain) });
  };

  const handleDomainKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addDomain(domainInput);
    } else if (e.key === 'Backspace' && !domainInput && value.known_domains.length > 0) {
      removeDomain(value.known_domains[value.known_domains.length - 1]);
    }
  };

  return (
    <div
      className="border-b border-spear-border transition-colors duration-200"
      style={hasContext && expanded ? { borderLeftWidth: '2px', borderLeftColor: 'var(--neon-cyan)' } : undefined}
    >
      {/* ── Accordion header ── */}
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        disabled={disabled}
        className={`
          w-full px-4 py-3 flex items-center justify-between gap-2
          transition-colors duration-150
          ${disabled ? 'opacity-50 cursor-not-allowed' : 'hover:bg-spear-bg-elevated cursor-pointer'}
        `}
      >
        <div className="flex items-center gap-2 min-w-0">
          {/* Icon — glows cyan when active */}
          <Building2
            size={13}
            className={`shrink-0 transition-colors duration-200 ${hasContext ? 'text-spear-neon-cyan' : 'text-spear-text-muted'}`}
            style={hasContext ? { filter: 'drop-shadow(0 0 4px var(--neon-cyan))' } : undefined}
          />

          <span className="text-[10px] text-spear-text-muted uppercase tracking-widest pl-2 border-l border-spear-border whitespace-nowrap">
            Engagement Context
          </span>

          {/* Collapsed summary — shown when has data and is closed */}
          {hasContext && !expanded && (
            <span className="text-[10px] text-spear-neon-cyan font-mono truncate ml-1 opacity-70">
              {value.org_name.trim()
                ? value.org_name.trim().slice(0, 18) + (value.org_name.trim().length > 18 ? '…' : '')
                : value.known_domains.length > 0
                  ? value.known_domains[0]
                  : 'active'}
            </span>
          )}

          {hasContext && (
            <span
              className="shrink-0 text-[9px] font-mono uppercase tracking-widest px-1.5 py-0.5 rounded-sm border"
              style={{
                color: 'var(--neon-cyan)',
                borderColor: 'rgba(0,255,204,0.35)',
                background: 'rgba(0,255,204,0.08)',
              }}
            >
              SET
            </span>
          )}
        </div>

        {/* Chevron */}
        <ChevronDown
          size={13}
          className={`shrink-0 text-spear-text-muted transition-transform duration-300 ${expanded ? 'rotate-180' : ''}`}
        />
      </button>

      {/* ── Accordion body with CSS grid animation ── */}
      <div
        className="grid transition-[grid-template-rows] duration-300 ease-in-out"
        style={{ gridTemplateRows: expanded ? '1fr' : '0fr' }}
      >
        <div className="overflow-hidden">
          <div className="px-4 pb-4 pt-1 space-y-3">

            {/* Org Name */}
            <div>
              <FieldLabel>Organization name</FieldLabel>
              <input
                type="text"
                value={value.org_name}
                onChange={e => onChange({ ...value, org_name: e.target.value })}
                placeholder="Organization name"
                className="input-spear text-xs w-full focus:border-cyan-500/60 transition-colors"
                style={{ outline: 'none' }}
                maxLength={200}
                disabled={disabled}
              />
            </div>

            {/* Org Type */}
            <div>
              <FieldLabel>Organization type</FieldLabel>
              <select
                value={value.org_type}
                onChange={e => onChange({ ...value, org_type: e.target.value })}
                className="input-spear text-xs w-full bg-spear-bg-elevated focus:border-cyan-500/60 transition-colors"
                style={{ outline: 'none' }}
                disabled={disabled}
              >
                {ORG_TYPES.map(t => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>

            {/* Known Domains */}
            <div>
              <FieldLabel>
                <Globe size={10} className="inline mr-1 opacity-60" />
                Known domains
                <span className="ml-1 normal-case opacity-50 font-normal">— email patterns inferred</span>
              </FieldLabel>

              <div
                className={`
                  input-spear flex flex-wrap gap-1.5 min-h-[36px] cursor-text p-2
                  ${!disabled ? 'focus-within:border-cyan-500/60' : ''}
                  transition-colors
                `}
                onClick={() => !disabled && domainInputRef.current?.focus()}
              >
                {value.known_domains.map(d => (
                  <DomainTag
                    key={d}
                    domain={d}
                    onRemove={disabled ? undefined : () => removeDomain(d)}
                  />
                ))}
                <input
                  ref={domainInputRef}
                  type="text"
                  value={domainInput}
                  onChange={e => setDomainInput(e.target.value)}
                  onKeyDown={handleDomainKey}
                  onBlur={() => domainInput && addDomain(domainInput)}
                  placeholder={value.known_domains.length === 0 ? 'domain.tld — Enter to add' : ''}
                  className="flex-1 min-w-[100px] bg-transparent outline-none text-xs text-spear-text placeholder:text-spear-text-muted/40 font-mono"
                  disabled={disabled}
                />
              </div>

              {/* Email inference preview */}
              {value.known_domains.length > 0 && (
                <div className="mt-1.5 flex items-center gap-1.5 opacity-60">
                  <AtSign size={9} className="text-spear-neon-cyan shrink-0" />
                  <span className="text-[9px] font-mono text-spear-text-muted">
                    will infer: first.last@{value.known_domains[0]}
                    {value.known_domains.length > 1 && ` +${value.known_domains.length - 1} more`}
                  </span>
                </div>
              )}
            </div>

            {/* Scope Notes */}
            <div>
              <FieldLabel>Scope / additional context</FieldLabel>
              <textarea
                value={value.scope_notes}
                onChange={e => onChange({ ...value, scope_notes: e.target.value })}
                placeholder="Authorized scope, notes, or disambiguation hints..."
                rows={2}
                className={`
                  input-spear text-xs w-full resize-none leading-relaxed
                  ${!disabled ? 'focus:border-cyan-500/60' : ''}
                  transition-colors
                `}
                style={{ outline: 'none' }}
                maxLength={1000}
                disabled={disabled}
              />
              {value.scope_notes.length > 800 && (
                <p className="text-[9px] text-right mt-0.5" style={{ color: value.scope_notes.length > 950 ? '#ff4444' : 'var(--text-muted)' }}>
                  {value.scope_notes.length}/1000
                </p>
              )}
            </div>

            {/* Clear button */}
            {hasContext && !disabled && (
              <button
                type="button"
                onClick={() => onChange(DEFAULT_ORG_CONTEXT)}
                className="text-[10px] text-spear-text-muted hover:text-red-400 transition-colors flex items-center gap-1 ml-auto"
              >
                <X size={10} />
                Clear context
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Sub-components ── */

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="text-[10px] text-spear-text-muted uppercase tracking-wider mb-1 block leading-none">
      {children}
    </label>
  );
}

function DomainTag({ domain, onRemove }: { domain: string; onRemove?: () => void }) {
  const [at, tld] = (() => {
    const parts = domain.split('.');
    if (parts.length < 2) return [domain, ''];
    const ext = parts.slice(-2).join('.');
    const name = parts.slice(0, -2).join('.');
    return [name || parts[0], ext || parts.slice(1).join('.')];
  })();

  return (
    <span
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono shrink-0"
      style={{
        background: 'rgba(0,255,204,0.07)',
        border: '1px solid rgba(0,255,204,0.25)',
        color: 'var(--neon-cyan)',
      }}
    >
      <span className="opacity-40">@</span>
      <span>{at}</span>
      {tld && <span className="opacity-60">.{tld}</span>}
      {onRemove && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onRemove(); }}
          className="ml-0.5 opacity-50 hover:opacity-100 transition-opacity"
          aria-label={`Remove ${domain}`}
        >
          <X size={9} />
        </button>
      )}
    </span>
  );
}
