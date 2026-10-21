'use client';

import { useTheme } from 'next-themes';
import { Link as LinkIcon, X } from 'lucide-react';
import { GraphNode } from './types';

const RELATIONSHIP_TYPES = [
  "RELATED_TO", "WORKS_AT", "HAS_USERNAME", "LIVES_IN", "EDUCATED_AT",
  "INTERESTED_IN", "REGISTERED_ON", "ON_PLATFORM", "HOSTED_BY", "REGISTERED_BY", "USES_SERVICE", "ISSUED_BY",
];

interface RelationshipModalProps {
  sourceNode: GraphNode;
  targetNode: GraphNode;
  relationshipType: string;
  onRelationshipTypeChange: (type: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function RelationshipModal({
  sourceNode, targetNode, relationshipType, onRelationshipTypeChange, onConfirm, onCancel,
}: RelationshipModalProps) {
  const { resolvedTheme } = useTheme();
  const L = resolvedTheme === 'light';
  const divider = L ? 'border-black/[0.06]' : 'border-white/[0.06]';
  const closeBtnCls = `w-6 h-6 flex items-center justify-center rounded-lg transition-all
    ${L ? 'bg-black/[0.04] hover:bg-black/[0.08] text-black/30 hover:text-black/60' : 'bg-white/[0.04] hover:bg-white/[0.08] text-white/30 hover:text-white/60'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md">
      <div
        className="rounded-2xl w-[420px] max-w-[95vw] flex flex-col animate-in fade-in zoom-in-95 duration-200"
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
            <LinkIcon size={14} className={L ? 'text-black/40' : 'text-white/40'} />
            <span className={`text-sm font-semibold ${L ? 'text-black/90' : 'text-white/90'}`}>Connect Nodes</span>
          </div>
          <button onClick={onCancel} className={closeBtnCls}><X size={12} /></button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Node connection preview */}
          <div
            className="flex items-center gap-2 rounded-xl px-4 py-3"
            style={{
              background: L ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.03)',
              border: L ? '1px solid rgba(0,0,0,0.07)' : '1px solid rgba(255,255,255,0.07)',
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: sourceNode.color }} />
              <span className={`text-xs truncate font-medium ${L ? 'text-black/70' : 'text-white/70'}`}>{sourceNode.name}</span>
            </div>
            <span className={`text-xs shrink-0 mx-1 ${L ? 'text-black/20' : 'text-white/20'}`}>⟶</span>
            <div className="flex items-center gap-1.5 min-w-0 justify-end flex-1">
              <span className={`text-xs truncate font-medium text-right ${L ? 'text-black/70' : 'text-white/70'}`}>{targetNode.name}</span>
              <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: targetNode.color }} />
            </div>
          </div>

          {/* Relationship type input */}
          <div>
            <label className={`text-[10px] uppercase tracking-[0.1em] mb-2 block ${L ? 'text-black/35' : 'text-white/25'}`}>
              Relationship Type
            </label>
            <input
              type="text"
              value={relationshipType}
              onChange={(e) => onRelationshipTypeChange(e.target.value.toUpperCase().replace(/\s+/g, '_'))}
              placeholder="e.g. WORKS_AT"
              autoFocus
              className={`w-full rounded-xl px-3 py-2.5 text-sm outline-none transition-colors font-mono
                ${L
                  ? 'bg-black/[0.04] border border-black/[0.08] text-black/80 placeholder:text-black/25 focus:border-black/20'
                  : 'bg-white/[0.03] border border-white/[0.07] text-white/80 placeholder:text-white/20 focus:border-white/20'}`}
            />
          </div>

          {/* Quick-select chips */}
          <div>
            <label className={`text-[10px] uppercase tracking-[0.1em] mb-2 block ${L ? 'text-black/35' : 'text-white/25'}`}>
              Quick Select
            </label>
            <div className="flex flex-wrap gap-1.5">
              {RELATIONSHIP_TYPES.map((type) => {
                const isActive = relationshipType === type;
                return (
                  <button
                    key={type}
                    onClick={() => onRelationshipTypeChange(type)}
                    className="text-[10px] font-mono px-2.5 py-1 rounded-lg border transition-all"
                    style={isActive
                      ? { background: 'rgba(255,68,68,0.12)', border: '1px solid rgba(255,68,68,0.35)', color: '#ff5555' }
                      : {
                          background: L ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.02)',
                          border: L ? '1px solid rgba(0,0,0,0.07)' : '1px solid rgba(255,255,255,0.06)',
                          color: L ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.35)',
                        }
                    }
                  >
                    {type}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className={`flex justify-end items-center gap-2 px-5 py-4 border-t ${divider}`}>
          <button
            onClick={onCancel}
            className={`px-4 py-2 text-xs font-medium transition-colors ${L ? 'text-black/40 hover:text-black/70' : 'text-white/40 hover:text-white/70'}`}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={!relationshipType.trim()}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed"
            style={{ background: '#ff4444' }}
          >
            Connect Nodes
          </button>
        </div>
      </div>
    </div>
  );
}
