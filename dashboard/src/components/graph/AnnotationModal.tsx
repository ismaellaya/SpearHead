'use client';

import { useState } from 'react';
import { useTheme } from 'next-themes';
import { Tag, CheckCircle2, XCircle, AlertCircle, X } from 'lucide-react';
import { GraphNode, AnnotationStatus, ANNOTATION_COLORS } from './types';

interface AnnotationModalProps {
  node: GraphNode;
  onSave: (data: { status: AnnotationStatus; notes: string; tags: string }) => void;
  onCancel: () => void;
}

const STATUS_OPTIONS: { value: AnnotationStatus; label: string; icon: React.ReactNode }[] = [
  { value: null,             label: 'None',           icon: <X size={12} /> },
  { value: 'confirmed',      label: 'Confirmed',      icon: <CheckCircle2 size={12} /> },
  { value: 'false_positive', label: 'False Positive', icon: <XCircle size={12} /> },
  { value: 'needs_review',   label: 'Needs Review',   icon: <AlertCircle size={12} /> },
];

export default function AnnotationModal({ node, onSave, onCancel }: AnnotationModalProps) {
  const [status, setStatus] = useState<AnnotationStatus>(
    (node.properties?.annotation_status as AnnotationStatus) ?? null
  );
  const [notes, setNotes] = useState((node.properties?.annotation_notes as string) ?? '');
  const [tags, setTags] = useState((node.properties?.annotation_tags as string) ?? '');
  const [tagInput, setTagInput] = useState('');
  const { resolvedTheme } = useTheme();
  const L = resolvedTheme === 'light';

  const tagList = tags ? tags.split(',').map(t => t.trim()).filter(Boolean) : [];

  const commitTag = () => {
    const t = tagInput.trim().toLowerCase().replace(/\s+/g, '-');
    if (!t || tagList.includes(t)) { setTagInput(''); return; }
    setTags([...tagList, t].join(','));
    setTagInput('');
  };

  const removeTag = (tag: string) =>
    setTags(tagList.filter(t => t !== tag).join(','));

  const handleTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commitTag(); }
    if (e.key === 'Backspace' && !tagInput && tagList.length > 0)
      setTags(tagList.slice(0, -1).join(','));
  };

  const activeColor = status ? ANNOTATION_COLORS[status] : null;
  const saveColor = activeColor ?? '#ff4444';
  const divider = L ? 'border-black/[0.06]' : 'border-white/[0.06]';
  const closeBtnCls = `w-6 h-6 flex items-center justify-center rounded-lg transition-all
    ${L ? 'bg-black/[0.04] hover:bg-black/[0.08] text-black/30 hover:text-black/60' : 'bg-white/[0.04] hover:bg-white/[0.08] text-white/30 hover:text-white/60'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md">
      <div
        className="rounded-2xl w-[460px] max-w-[95vw] flex flex-col animate-in fade-in zoom-in-95 duration-200"
        style={{
          background: L ? '#ffffff' : '#16161d',
          border: L ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgba(255,255,255,0.07)',
          boxShadow: L
            ? '0 20px 48px rgba(0,0,0,0.1), 0 0 0 0.5px rgba(0,0,0,0.06)'
            : '0 40px 80px rgba(0,0,0,0.75), 0 0 0 0.5px rgba(255,255,255,0.04)',
        }}
      >
        {/* Header */}
        <div className={`flex items-center justify-between px-5 py-4 border-b ${divider}`}>
          <div className="flex items-center gap-2.5">
            <Tag size={14} className={L ? 'text-black/40' : 'text-white/40'} />
            <span className={`text-sm font-semibold ${L ? 'text-black/90' : 'text-white/90'}`}>Annotate Node</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: node.color }} />
              <span className={`text-[11px] font-mono ${L ? 'text-black/30' : 'text-white/30'}`}>{node.label}</span>
              <span className={`text-[11px] max-w-[120px] truncate ${L ? 'text-black/50' : 'text-white/50'}`}>{node.name}</span>
            </div>
            <button onClick={onCancel} className={closeBtnCls}><X size={12} /></button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Status */}
          <div>
            <label className={`text-[10px] uppercase tracking-[0.1em] mb-2.5 block ${L ? 'text-black/35' : 'text-white/25'}`}>
              Finding Status
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {STATUS_OPTIONS.map(opt => {
                const isActive = status === opt.value;
                const color = opt.value ? ANNOTATION_COLORS[opt.value] : (L ? '#888' : '#555');
                return (
                  <button
                    key={String(opt.value)}
                    onClick={() => setStatus(opt.value)}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium transition-all outline-none"
                    style={isActive
                      ? { background: `${color}14`, border: `1px solid ${color}50`, color }
                      : {
                          background: L ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.02)',
                          border: L ? '1px solid rgba(0,0,0,0.07)' : '1px solid rgba(255,255,255,0.06)',
                          color: L ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.3)',
                        }
                    }
                  >
                    <span style={{ color: isActive ? color : (L ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.2)') }}>{opt.icon}</span>
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className={`text-[10px] uppercase tracking-[0.1em] mb-2 block ${L ? 'text-black/35' : 'text-white/25'}`}>
              Notes
            </label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Add investigation notes…"
              rows={3}
              maxLength={2000}
              className={`w-full rounded-xl px-3 py-2.5 text-sm outline-none resize-none transition-colors leading-relaxed
                ${L
                  ? 'bg-black/[0.04] border border-black/[0.08] text-black/80 placeholder:text-black/25 focus:border-black/20'
                  : 'bg-white/[0.03] border border-white/[0.07] text-white/80 placeholder:text-white/20 focus:border-white/20'}`}
            />
            <div className={`text-right text-[10px] mt-1 ${L ? 'text-black/25' : 'text-white/20'}`}>{notes.length}/2000</div>
          </div>

          {/* Tags */}
          <div>
            <label className={`text-[10px] uppercase tracking-[0.1em] mb-2 block ${L ? 'text-black/35' : 'text-white/25'}`}>Tags</label>
            <div
              className={`flex flex-wrap gap-1.5 min-h-[38px] rounded-xl px-2.5 py-2 transition-colors cursor-text
                ${L
                  ? 'bg-black/[0.04] border border-black/[0.08] focus-within:border-black/20'
                  : 'bg-white/[0.03] border border-white/[0.07] focus-within:border-white/20'}`}
              onClick={() => document.getElementById('annotation-tag-input')?.focus()}
            >
              {tagList.map(tag => (
                <span
                  key={tag}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px]
                    ${L
                      ? 'bg-black/[0.06] border border-black/[0.08] text-black/60'
                      : 'bg-white/[0.06] border border-white/[0.08] text-white/60'}`}
                >
                  {tag}
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); removeTag(tag); }}
                    className={`ml-0.5 transition-colors ${L ? 'text-black/30 hover:text-black/70' : 'text-white/30 hover:text-white/70'}`}
                  >
                    <X size={9} />
                  </button>
                </span>
              ))}
              <input
                id="annotation-tag-input"
                type="text"
                value={tagInput}
                onChange={e => setTagInput(e.target.value)}
                onKeyDown={handleTagKeyDown}
                onBlur={commitTag}
                placeholder={tagList.length === 0 ? 'Add tags…' : ''}
                className={`flex-1 min-w-[80px] bg-transparent text-sm outline-none
                  ${L ? 'text-black/70 placeholder:text-black/25' : 'text-white/70 placeholder:text-white/20'}`}
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className={`flex justify-between items-center px-5 py-4 border-t ${divider}`}>
          <button
            onClick={() => { setStatus(null); setNotes(''); setTags(''); }}
            className={`text-xs transition-colors ${L ? 'text-black/30 hover:text-black/55' : 'text-white/25 hover:text-white/50'}`}
          >
            Clear annotation
          </button>
          <div className="flex gap-2">
            <button
              onClick={onCancel}
              className={`px-4 py-2 text-xs font-medium transition-colors ${L ? 'text-black/40 hover:text-black/70' : 'text-white/40 hover:text-white/70'}`}
            >
              Cancel
            </button>
            <button
              onClick={() => onSave({ status, notes, tags })}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all"
              style={{ background: saveColor }}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
