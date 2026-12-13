'use client';

import { useState, useEffect } from 'react';
import { Settings, X, Save, Trash2 } from 'lucide-react';
import { sileo } from 'sileo';
import { API_URL, apiFetch } from '../../lib/config';
import { LLMConfigPanel, LLMConfig, DEFAULT_LLM_CONFIG } from './LLMConfigPanel';
import { OSINTToolsPanel, ToolsStatus, ToggleableToolId } from './OSINTToolsPanel';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onClearDatabase: () => void;
}

export function SettingsModal({ open, onClose, onClearDatabase }: SettingsModalProps) {
  const [config, setConfig] = useState<LLMConfig>(DEFAULT_LLM_CONFIG);
  const [toolsStatus, setToolsStatus] = useState<ToolsStatus>({
    github: false, hunter: false, apify: false, apify_enabled: true, hibp: false, decodo: false, decodo_enabled: true,
  });
  const [githubToken, setGithubToken] = useState('');
  const [hunterKey, setHunterKey] = useState('');
  const [apifyToken, setApifyToken] = useState('');
  const [hibpKey, setHibpKey] = useState('');
  const [decodoKey, setDecodoKey] = useState('');
  const [expandedTool, setExpandedTool] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!open) return;
    apiFetch(`${API_URL}/config`)
      .then(res => res.json())
      .then(data => setConfig(prev => ({ ...prev, ...data })))
      .catch(err => sileo.error({ title: 'Failed to load config', description: String(err) }));
    apiFetch(`${API_URL}/config/tools`)
      .then(res => res.json())
      .then(data => setToolsStatus(data))
      .catch(() => {});
  }, [open]);

  const handleSaveConfig = () => {
    sileo.promise(
      apiFetch(`${API_URL}/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      }).then(res => {
        if (!res.ok) throw new Error('Failed to save');
        return res;
      }),
      {
        loading: { title: 'Saving configuration...' },
        success: () => {
          onClose();
          return { title: 'Configuration saved!' };
        },
        error: { title: 'Failed to save configuration' },
      }
    );
  };

  const handleSaveTools = () => {
    const body: Record<string, string> = {};
    if (githubToken) body.github_token = githubToken;
    if (hunterKey) body.hunter_api_key = hunterKey;
    if (apifyToken) body.apify_api_token = apifyToken;
    if (hibpKey) body.hibp_api_key = hibpKey;
    if (decodoKey) body.decodo_api_key = decodoKey;
    if (Object.keys(body).length === 0) return;

    sileo.promise(
      apiFetch(`${API_URL}/config/tools`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then(res => {
        if (!res.ok) throw new Error('Failed to save');
        return res.json();
      }),
      {
        loading: { title: 'Saving tool keys...' },
        success: () => {
          const updated = { ...toolsStatus };
          if (body.github_token) { updated.github = true; setGithubToken(''); }
          if (body.hunter_api_key) { updated.hunter = true; setHunterKey(''); }
          if (body.apify_api_token) { updated.apify = true; setApifyToken(''); }
          if (body.hibp_api_key) { updated.hibp = true; setHibpKey(''); }
          if (body.decodo_api_key) { updated.decodo = true; setDecodoKey(''); }
          setToolsStatus(updated);
          setExpandedTool(null);
          return { title: 'API keys saved' };
        },
        error: { title: 'Failed to save tool keys' },
      }
    );
  };

  const handleToolToggle = (id: ToggleableToolId, enabled: boolean) => {
    const field = `${id}_enabled` as const;
    const previous = toolsStatus[field];
    setToolsStatus(prev => ({ ...prev, [field]: enabled }));
    apiFetch(`${API_URL}/config/tools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: enabled }),
    })
      .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); })
      .catch(() => {
        // Roll back the optimistic switch so the UI matches the backend.
        setToolsStatus(prev => ({ ...prev, [field]: previous }));
        sileo.error({ title: 'Failed to update tool', description: `Could not ${enabled ? 'enable' : 'disable'} ${id}` });
      });
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-spear-bg-card border border-spear-border rounded-xl shadow-2xl w-full max-w-md flex flex-col max-h-[90vh] animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between p-4 border-b border-spear-border bg-spear-bg-dark rounded-t-xl">
          <h3 className="font-bold text-spear-text flex items-center gap-2">
            <Settings size={18} /> Configuration
          </h3>
          <button onClick={onClose}>
            <X size={18} className="text-spear-text-muted hover:text-spear-text" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto flex-1 min-h-0">
          <LLMConfigPanel config={config} onChange={setConfig} />

          <OSINTToolsPanel
            toolsStatus={toolsStatus}
            githubToken={githubToken}
            onGithubTokenChange={setGithubToken}
            hunterKey={hunterKey}
            onHunterKeyChange={setHunterKey}
            apifyToken={apifyToken}
            onApifyTokenChange={setApifyToken}
            hibpKey={hibpKey}
            onHibpKeyChange={setHibpKey}
            decodoKey={decodoKey}
            onDecodoKeyChange={setDecodoKey}
            expandedTool={expandedTool}
            onExpandedToolChange={setExpandedTool}
            onSave={handleSaveTools}
            onToolToggle={handleToolToggle}
          />

          <div className="pt-4 border-t border-spear-border">
            <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2 text-red-500">
              Danger Zone
            </label>
            {!confirmClear ? (
              <button
                onClick={() => setConfirmClear(true)}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-red-500/50 text-red-500 hover:bg-red-500/10 transition-all text-sm"
              >
                <Trash2 size={16} />
                Clear Database
              </button>
            ) : (
              <div className="rounded-lg border border-red-500/70 bg-red-500/10 p-3 space-y-2">
                <p className="text-xs text-red-400 font-medium">This will permanently delete all graph data. This action cannot be undone.</p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setConfirmClear(false)}
                    className="flex-1 py-1.5 text-xs text-spear-text-muted border border-spear-border rounded hover:bg-spear-bg-elevated transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => { onClearDatabase(); onClose(); }}
                    className="flex-1 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded transition-colors flex items-center justify-center gap-1.5"
                  >
                    <Trash2 size={12} />
                    Confirm Delete
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-spear-border bg-spear-bg-elevated rounded-b-xl flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-spear-text-muted hover:text-spear-text"
          >
            Cancel
          </button>
          <button
            onClick={handleSaveConfig}
            className="px-3 py-1.5 bg-red-500/20 text-red-500 border border-red-500/50 rounded hover:bg-red-500/30 text-xs font-bold flex items-center gap-2"
          >
            <Save size={14} />
            Save Changes
          </button>
        </div>
      </div>
    </div>
  );
}
