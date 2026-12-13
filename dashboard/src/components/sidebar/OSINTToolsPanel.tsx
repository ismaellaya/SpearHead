'use client';

import { useState } from 'react';
import { CheckCircle, ChevronDown, ChevronUp, Key, Save, FlaskConical, Loader2 } from 'lucide-react';
import { sileo } from 'sileo';
import { API_URL, apiFetch } from '../../lib/config';

export interface ToolsStatus {
  github: boolean;
  hunter: boolean;
  apify: boolean;
  apify_enabled: boolean;
  hibp: boolean;
  decodo: boolean;
  decodo_enabled: boolean;
}

export type ToggleableToolId = 'apify' | 'decodo';

interface ToggleableTool {
  id: ToggleableToolId;
  label: string;
  hint: string;
  configured: boolean;
  enabled: boolean;
  value: string;
  onChange: (value: string) => void;
  testable: boolean;
}

interface OSINTToolsPanelProps {
  toolsStatus: ToolsStatus;
  githubToken: string;
  onGithubTokenChange: (value: string) => void;
  hunterKey: string;
  onHunterKeyChange: (value: string) => void;
  apifyToken: string;
  onApifyTokenChange: (value: string) => void;
  hibpKey: string;
  onHibpKeyChange: (value: string) => void;
  decodoKey: string;
  onDecodoKeyChange: (value: string) => void;
  expandedTool: string | null;
  onExpandedToolChange: (id: string | null) => void;
  onSave: () => void;
  onToolToggle: (id: ToggleableToolId, enabled: boolean) => void;
}

const ALWAYS_ACTIVE_TOOLS = [
  { label: 'WHOIS Lookup', hint: 'Domain registration info' },
  { label: 'DNS Enumeration', hint: 'MX, SPF, DMARC records' },
  { label: 'Cert Transparency', hint: 'Subdomain discovery via crt.sh' },
  { label: 'HIBP Domain Check', hint: 'Free domain-level breach search (haveibeenpwned.com)' },
];

export function OSINTToolsPanel({
  toolsStatus,
  githubToken,
  onGithubTokenChange,
  hunterKey,
  onHunterKeyChange,
  apifyToken,
  onApifyTokenChange,
  hibpKey,
  onHibpKeyChange,
  decodoKey,
  onDecodoKeyChange,
  expandedTool,
  onExpandedToolChange,
  onSave,
  onToolToggle,
}: OSINTToolsPanelProps) {
  const genericTools = [
    {
      id: 'github',
      label: 'GitHub API Token',
      hint: '5000 req/h (vs 60 anon)',
      configured: toolsStatus.github,
      value: githubToken,
      onChange: onGithubTokenChange,
    },
    {
      id: 'hunter',
      label: 'Hunter.io API Key',
      hint: '25 email searches/month',
      configured: toolsStatus.hunter,
      value: hunterKey,
      onChange: onHunterKeyChange,
    },
    {
      id: 'hibp',
      label: 'HIBP API Key',
      hint: 'Individual email breach + paste lookup (haveibeenpwned.com)',
      configured: toolsStatus.hibp,
      value: hibpKey,
      onChange: onHibpKeyChange,
    },
  ];

  const toggleableTools: ToggleableTool[] = [
    {
      id: 'decodo',
      label: 'Decodo API Key',
      hint: 'Real Google SERP + full-page extracts of top results (Web Data API, $5 free credit)',
      configured: toolsStatus.decodo,
      enabled: toolsStatus.decodo_enabled,
      value: decodoKey,
      onChange: onDecodoKeyChange,
      testable: true,
    },
    {
      id: 'apify',
      label: 'Apify API Token',
      hint: 'Instagram & TikTok profile scraping (~$5/mo free tier)',
      configured: toolsStatus.apify,
      enabled: toolsStatus.apify_enabled,
      value: apifyToken,
      onChange: onApifyTokenChange,
      testable: false,
    },
  ];

  const [testingTool, setTestingTool] = useState<string | null>(null);

  const handleTestKey = async (toolId: string, apiKey: string) => {
    if (!apiKey) return;
    setTestingTool(toolId);
    try {
      const res = await apiFetch(`${API_URL}/config/tools/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool: toolId, api_key: apiKey }),
      });
      const data = await res.json();
      if (data.valid) {
        sileo.success({ title: '✓ Key valid', description: data.message });
      } else {
        sileo.error({ title: '✗ Key invalid', description: data.message });
      }
    } catch {
      sileo.error({ title: 'Test failed', description: 'Could not reach backend' });
    } finally {
      setTestingTool(null);
    }
  };

  return (
    <div className="pt-4 border-t border-spear-border">
      <label className="text-xs text-spear-text-muted uppercase font-bold block mb-3">OSINT Tools</label>
      <div className="space-y-2">
        {genericTools.map(tool => (
          <div key={tool.id} className="rounded-lg border border-spear-border overflow-hidden">
            <button
              className="w-full flex items-center justify-between px-3 py-2 hover:bg-spear-bg-elevated transition-colors"
              onClick={() => onExpandedToolChange(expandedTool === tool.id ? null : tool.id)}
            >
              <div className="flex items-center gap-2">
                <Key size={13} className="text-spear-text-muted" />
                <span className="text-xs text-spear-text">{tool.label}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                  tool.configured ? 'bg-green-500/15 text-green-400' : 'bg-spear-bg-elevated text-spear-text-muted'
                }`}>
                  {tool.configured ? 'Configured' : 'Not set'}
                </span>
                {expandedTool === tool.id
                  ? <ChevronUp size={12} className="text-spear-text-muted" />
                  : <ChevronDown size={12} className="text-spear-text-muted" />}
              </div>
            </button>
            {expandedTool === tool.id && (
              <div className="px-3 pb-3 pt-1 bg-spear-bg-dark border-t border-spear-border animate-in fade-in slide-in-from-top-1">
                <p className="text-[10px] text-spear-text-muted mb-2">{tool.hint}</p>
                <input
                  type="password"
                  value={tool.value}
                  onChange={e => tool.onChange(e.target.value)}
                  placeholder={tool.configured ? '••••••••' : 'Paste API key...'}
                  className="w-full bg-spear-bg-card border border-spear-border rounded p-2 text-xs text-spear-text outline-none focus:border-spear-neon-cyan mb-2"
                  autoComplete="off"
                />
                <div className="flex gap-1.5">
                  <button
                    onClick={() => handleTestKey(tool.id, tool.value)}
                    disabled={!tool.value || testingTool === tool.id}
                    className="flex-1 py-1.5 bg-spear-bg-card border border-spear-border text-spear-text-muted text-xs rounded hover:bg-spear-bg-elevated hover:text-spear-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                  >
                    {testingTool === tool.id
                      ? <Loader2 size={12} className="animate-spin" />
                      : <FlaskConical size={12} />}
                    Test
                  </button>
                  <button
                    onClick={onSave}
                    disabled={!tool.value}
                    className="flex-1 py-1.5 bg-spear-neon-cyan/10 border border-spear-neon-cyan/40 text-spear-neon-cyan text-xs rounded hover:bg-spear-neon-cyan/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                  >
                    <Save size={12} />
                    Save
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}

        {toggleableTools.map(tool => (
          <ToggleableToolCard
            key={tool.id}
            tool={tool}
            expanded={expandedTool === tool.id}
            onExpandedChange={open => onExpandedToolChange(open ? tool.id : null)}
            onToggle={enabled => onToolToggle(tool.id, enabled)}
            onSave={onSave}
            onTest={tool.testable ? () => handleTestKey(tool.id, tool.value) : undefined}
            isTesting={testingTool === tool.id}
          />
        ))}

        {ALWAYS_ACTIVE_TOOLS.map(tool => (
          <div key={tool.label} className="rounded-lg border border-spear-border px-3 py-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle size={13} className="text-spear-neon-cyan" />
              <div>
                <span className="text-xs text-spear-text">{tool.label}</span>
                <p className="text-[10px] text-spear-text-muted">{tool.hint}</p>
              </div>
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-spear-neon-cyan/10 text-spear-neon-cyan">
              Always active
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface ToggleableToolCardProps {
  tool: ToggleableTool;
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
  onToggle: (enabled: boolean) => void;
  onSave: () => void;
  /** Omitted for tools without a key-test endpoint. */
  onTest?: () => void;
  isTesting: boolean;
}

/** Key card with an enable/disable switch, shown once the key is configured. */
function ToggleableToolCard({ tool, expanded, onExpandedChange, onToggle, onSave, onTest, isTesting }: ToggleableToolCardProps) {
  const toggle = () => onToggle(!tool.enabled);
  return (
    <div className="rounded-lg border border-spear-border overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-3 py-2 hover:bg-spear-bg-elevated transition-colors"
        onClick={() => onExpandedChange(!expanded)}
      >
        <div className="flex items-center gap-2">
          <Key size={13} className="text-spear-text-muted" />
          <span className="text-xs text-spear-text">{tool.label}</span>
        </div>
        <div className="flex items-center gap-2">
          {tool.configured && (
            <div
              role="switch"
              aria-checked={tool.enabled}
              aria-label={`Enable ${tool.label}`}
              tabIndex={0}
              onClick={e => { e.stopPropagation(); toggle(); }}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggle(); } }}
              title={tool.enabled ? 'Enabled — click to disable' : 'Disabled — click to enable'}
              className={`relative inline-flex h-[18px] w-8 flex-shrink-0 cursor-pointer items-center rounded-full border transition-all duration-200 ${
                tool.enabled
                  ? 'border-cyan-400/60 bg-cyan-400/15'
                  : 'border-spear-border bg-spear-bg-dark'
              }`}
            >
              <span className={`inline-block h-3 w-3 transform rounded-full shadow transition-all duration-200 ${
                tool.enabled
                  ? 'translate-x-[17px] bg-cyan-400'
                  : 'translate-x-[2px] bg-spear-text-muted/50'
              }`} />
            </div>
          )}
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
            tool.configured ? 'bg-green-500/15 text-green-400' : 'bg-spear-bg-elevated text-spear-text-muted'
          }`}>
            {tool.configured ? 'Configured' : 'Not set'}
          </span>
          {expanded
            ? <ChevronUp size={12} className="text-spear-text-muted" />
            : <ChevronDown size={12} className="text-spear-text-muted" />}
        </div>
      </button>
      {expanded && (
        <div className="px-3 pb-3 pt-1 bg-spear-bg-dark border-t border-spear-border animate-in fade-in slide-in-from-top-1">
          <p className="text-[10px] text-spear-text-muted mb-2">{tool.hint}</p>
          <input
            type="password"
            value={tool.value}
            onChange={e => tool.onChange(e.target.value)}
            placeholder={tool.configured ? '••••••••' : 'Paste API key...'}
            className="w-full bg-spear-bg-card border border-spear-border rounded p-2 text-xs text-spear-text outline-none focus:border-spear-neon-cyan mb-2"
            autoComplete="off"
          />
          <div className="flex gap-1.5">
            {onTest && (
              <button
                onClick={onTest}
                disabled={!tool.value || isTesting}
                className="flex-1 py-1.5 bg-spear-bg-card border border-spear-border text-spear-text-muted text-xs rounded hover:bg-spear-bg-elevated hover:text-spear-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
              >
                {isTesting ? <Loader2 size={12} className="animate-spin" /> : <FlaskConical size={12} />}
                Test
              </button>
            )}
            <button
              onClick={onSave}
              disabled={!tool.value}
              className="flex-1 py-1.5 bg-spear-neon-cyan/10 border border-spear-neon-cyan/40 text-spear-neon-cyan text-xs rounded hover:bg-spear-neon-cyan/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
            >
              <Save size={12} />
              Save Key
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
