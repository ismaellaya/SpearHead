'use client';

import { useState, useRef, useEffect } from 'react';
import { useTheme } from 'next-themes';
import { Plus, X } from 'lucide-react';
import { NODE_COLORS } from './types';

interface AddNodeModalProps {
  label: string;
  onConfirm: (name: string) => void;
  onCancel: () => void;
}

export default function AddNodeModal({ label, onConfirm, onCancel }: AddNodeModalProps) {
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { resolvedTheme } = useTheme();
  const L = resolvedTheme === 'light';
  const color = NODE_COLORS[label] ?? '#aaaaaa';

  useEffect(() => { inputRef.current?.focus(); }, []);

  const handleSubmit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onConfirm(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSubmit();
    if (e.key === 'Escape') onCancel();
  };

  const divider = L ? 'border-black/[0.06]' : 'border-white/[0.06]';
  const closeBtnCls = `w-6 h-6 flex items-center justify-center rounded-lg transition-all
    ${L ? 'bg-black/[0.04] hover:bg-black/[0.08] text-black/30 hover:text-black/60' : 'bg-white/[0.04] hover:bg-white/[0.08] text-white/30 hover:text-white/60'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md">
      <div
        className="rounded-2xl w-[400px] max-w-[95vw] flex flex-col animate-in fade-in zoom-in-95 duration-200"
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
            <div
              className="w-5 h-5 rounded-md flex items-center justify-center"
              style={{ backgroundColor: `${color}18`, border: `1px solid ${color}40` }}
            >
              <Plus size={11} style={{ color }} />
            </div>
            <span className={`text-sm font-semibold ${L ? 'text-black/90' : 'text-white/90'}`}>New Node</span>
            <span
              className="text-[10px] font-mono px-1.5 py-0.5 rounded-md"
              style={{ backgroundColor: `${color}14`, color, border: `1px solid ${color}30` }}
            >
              {label}
            </span>
          </div>
          <button onClick={onCancel} className={closeBtnCls}><X size={12} /></button>
        </div>

        {/* Body */}
        <div className="p-5">
          <label className={`text-[10px] uppercase tracking-[0.1em] mb-2 block ${L ? 'text-black/35' : 'text-white/25'}`}>
            Name <span className="text-[#ff5555] normal-case tracking-normal">*</span>
          </label>
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Enter ${label.toLowerCase()} name…`}
            className={`w-full rounded-xl px-3 py-2.5 text-sm outline-none transition-colors
              ${L
                ? 'bg-black/[0.04] border border-black/[0.08] text-black/80 placeholder:text-black/25 focus:border-black/20'
                : 'bg-white/[0.03] border border-white/[0.07] text-white/80 placeholder:text-white/20 focus:border-white/20'}`}
          />
          <p className={`text-[11px] mt-2 leading-relaxed ${L ? 'text-black/30' : 'text-white/20'}`}>
            If a {label.toLowerCase()} with this name already exists, it will be updated instead of duplicated.
          </p>
        </div>

        {/* Footer */}
        <div className={`flex justify-end gap-2 px-5 py-4 border-t ${divider}`}>
          <button
            onClick={onCancel}
            className={`px-4 py-2 text-xs font-medium transition-colors ${L ? 'text-black/40 hover:text-black/70' : 'text-white/40 hover:text-white/70'}`}
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={!name.trim()}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-1.5"
            style={{ background: color }}
          >
            <Plus size={12} />
            Create Node
          </button>
        </div>
      </div>
    </div>
  );
}
