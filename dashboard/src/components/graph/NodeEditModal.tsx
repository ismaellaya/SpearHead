'use client';

import { useState, useEffect } from 'react';
import { useTheme } from 'next-themes';
import { Edit2, X, Plus, Trash2 } from 'lucide-react';
import { GraphNode } from './types';

const SKIP_PROPS = new Set([
  'annotation_status', 'annotation_notes', 'annotation_tags', 'annotation_updated_at',
  'confidence', 'sources', 'date', 'inferred_pattern',
]);

const MULTILINE_PROPS = new Set([
  'psychological_profile', 'source_context', 'notes', 'vulnerabilities',
]);

function humanLabel(key: string) {
  return key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

interface NodeEditModalProps {
  node: GraphNode;
  onConfirm: (name: string, properties: Record<string, string>) => void;
  onCancel: () => void;
}

export default function NodeEditModal({ node, onConfirm, onCancel }: NodeEditModalProps) {
  const [name, setName] = useState(node.name);
  const [props, setProps] = useState<Record<string, string>>({});
  const [newKey, setNewKey] = useState('');
  const { resolvedTheme } = useTheme();
  const L = resolvedTheme === 'light';

  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const [k, v] of Object.entries(node.properties ?? {})) {
      if (SKIP_PROPS.has(k) || k === 'name') continue;
      initial[k] = Array.isArray(v) ? JSON.stringify(v, null, 2) : String(v ?? '');
    }
    setProps(initial);
  }, [node]);

  const setProp = (key: string, value: string) =>
    setProps(prev => ({ ...prev, [key]: value }));

  const removeProp = (key: string) =>
    setProps(prev => { const n = { ...prev }; delete n[key]; return n; });

  const addCustomProp = () => {
    const k = newKey.trim().toLowerCase().replace(/\s+/g, '_');
    if (!k || k in props) return;
    setProps(prev => ({ ...prev, [k]: '' }));
    setNewKey('');
  };

  const inputCls = `w-full rounded-xl px-3 py-2.5 text-sm outline-none transition-colors
    ${L
      ? 'bg-black/[0.04] border border-black/[0.08] text-black/80 placeholder:text-black/25 focus:border-black/20'
      : 'bg-white/[0.03] border border-white/[0.07] text-white/80 placeholder:text-white/20 focus:border-white/20'}`;
  const labelCls = `text-[10px] uppercase tracking-[0.1em] mb-2 block ${L ? 'text-black/35' : 'text-white/25'}`;
  const divider = L ? 'border-black/[0.06]' : 'border-white/[0.06]';
  const closeBtnCls = `w-6 h-6 flex items-center justify-center rounded-lg transition-all
    ${L ? 'bg-black/[0.04] hover:bg-black/[0.08] text-black/30 hover:text-black/60' : 'bg-white/[0.04] hover:bg-white/[0.08] text-white/30 hover:text-white/60'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md">
      <div
        className="rounded-2xl w-[520px] max-w-[95vw] max-h-[85vh] flex flex-col animate-in fade-in zoom-in-95 duration-200"
        style={{
          background: L ? '#ffffff' : '#16161d',
          border: L ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgba(255,255,255,0.07)',
          boxShadow: L
            ? '0 20px 48px rgba(0,0,0,0.1), 0 0 0 0.5px rgba(0,0,0,0.06)'
            : '0 40px 80px rgba(0,0,0,0.75), 0 0 0 0.5px rgba(255,255,255,0.04)',
        }}
      >
        {/* Header */}
        <div className={`flex items-center justify-between px-5 py-4 border-b shrink-0 ${divider}`}>
          <div className="flex items-center gap-2.5">
            <Edit2 size={14} className={L ? 'text-black/40' : 'text-white/40'} />
            <span className={`text-sm font-semibold ${L ? 'text-black/90' : 'text-white/90'}`}>Edit Node</span>
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: node.color }} />
              <span className={`text-[11px] font-mono ${L ? 'text-black/30' : 'text-white/30'}`}>{node.label}</span>
              <span className={`text-[11px] max-w-[140px] truncate ${L ? 'text-black/50' : 'text-white/50'}`}>{node.name}</span>
            </div>
          </div>
          <button onClick={onCancel} className={closeBtnCls}><X size={12} /></button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-4">
          <div>
            <label className={labelCls}>
              Name <span className="text-[#ff5555] normal-case tracking-normal">*</span>
            </label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} autoFocus className={inputCls} />
          </div>

          {Object.entries(props).map(([key, value]) => (
            <div key={key}>
              <div className="flex items-center justify-between mb-2">
                <label className={`text-[10px] uppercase tracking-[0.1em] ${L ? 'text-black/35' : 'text-white/25'}`}>
                  {humanLabel(key)}
                </label>
                <button
                  onClick={() => removeProp(key)}
                  className={`transition-colors hover:text-[#ff5555] ${L ? 'text-black/20' : 'text-white/20'}`}
                  title="Remove property"
                >
                  <Trash2 size={11} />
                </button>
              </div>
              {MULTILINE_PROPS.has(key) ? (
                <textarea
                  value={value}
                  onChange={e => setProp(key, e.target.value)}
                  rows={key === 'psychological_profile' ? 4 : 3}
                  className={`w-full rounded-xl px-3 py-2.5 text-xs outline-none transition-colors resize-none leading-relaxed custom-scrollbar
                    ${L
                      ? 'bg-black/[0.04] border border-black/[0.08] text-black/70 focus:border-black/20'
                      : 'bg-white/[0.03] border border-white/[0.07] text-white/70 focus:border-white/20'}`}
                />
              ) : (
                <input type="text" value={value} onChange={e => setProp(key, e.target.value)} className={inputCls} />
              )}
            </div>
          ))}

          <div className={`pt-1 border-t ${divider}`}>
            <label className={labelCls}>Add Property</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newKey}
                onChange={e => setNewKey(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addCustomProp()}
                placeholder="property_name"
                className={`flex-1 rounded-xl px-3 py-2 text-xs outline-none transition-colors font-mono
                  ${L
                    ? 'bg-black/[0.04] border border-black/[0.08] text-black/70 placeholder:text-black/25 focus:border-black/20'
                    : 'bg-white/[0.03] border border-white/[0.07] text-white/70 placeholder:text-white/20 focus:border-white/20'}`}
              />
              <button
                onClick={addCustomProp}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs rounded-xl transition-all
                  ${L
                    ? 'bg-black/[0.04] border border-black/[0.08] hover:bg-black/[0.07] text-black/50 hover:text-black/80'
                    : 'bg-white/[0.04] border border-white/[0.07] hover:bg-white/[0.07] text-white/50 hover:text-white/80'}`}
              >
                <Plus size={12} /> Add
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className={`flex justify-between items-center px-5 py-4 border-t shrink-0 ${divider}`}>
          <button
            onClick={onCancel}
            className={`text-xs transition-colors ${L ? 'text-black/30 hover:text-black/55' : 'text-white/25 hover:text-white/50'}`}
          >
            Discard changes
          </button>
          <div className="flex gap-2">
            <button
              onClick={onCancel}
              className={`px-4 py-2 text-xs font-medium transition-colors ${L ? 'text-black/40 hover:text-black/70' : 'text-white/40 hover:text-white/70'}`}
            >
              Cancel
            </button>
            <button
              onClick={() => onConfirm(name.trim(), props)}
              disabled={!name.trim()}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed"
              style={{ background: '#ff4444' }}
            >
              Save Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
