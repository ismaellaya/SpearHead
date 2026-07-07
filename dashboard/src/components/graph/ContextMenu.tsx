import { useEffect, useRef } from 'react';
import { useTheme } from 'next-themes';
import { Search, Play, Database, Edit2, Link as LinkIcon, Tag, Mail } from 'lucide-react';
import { GraphNode, ANNOTATION_COLORS } from './types';

interface ContextMenuProps {
  x: number;
  y: number;
  node: GraphNode;
  onRunCompletePipeline: () => void;
  onRunSearch: () => void;
  onRunDeepSearch: () => void;
  onGenerateEmail: (variation: number) => void;
  onEditNode: () => void;
  onAnnotateNode: () => void;
  onStartConnection: () => void;
  onDeleteNode: () => void;
}

export default function ContextMenu({
  x,
  y,
  node,
  onRunCompletePipeline,
  onRunSearch,
  onRunDeepSearch,
  onGenerateEmail,
  onEditNode,
  onAnnotateNode,
  onStartConnection,
  onDeleteNode,
}: ContextMenuProps) {
  const annotationStatus = node.properties?.annotation_status as string | undefined;
  const menuRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';

  // Focus first item on mount and support arrow key navigation
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const buttons = Array.from(menu.querySelectorAll('button')) as HTMLButtonElement[];
    buttons[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      const focused = document.activeElement as HTMLButtonElement;
      const idx = buttons.indexOf(focused);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        buttons[(idx + 1) % buttons.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        buttons[(idx - 1 + buttons.length) % buttons.length]?.focus();
      }
    };

    menu.addEventListener('keydown', onKeyDown);
    return () => menu.removeEventListener('keydown', onKeyDown);
  }, []);

  const itemCls = `w-full text-left px-3 py-1.5 text-[13px] rounded-lg flex items-center gap-2.5 transition-colors outline-none
    ${isLight
      ? 'text-black/70 hover:bg-black/[0.05] focus:bg-black/[0.05]'
      : 'text-white/75 hover:bg-white/[0.06] focus:bg-white/[0.06]'}`;
  const dividerCls = `h-px my-1 mx-1 ${isLight ? 'bg-black/[0.07]' : 'bg-white/[0.06]'}`;

  return (
    <div
      ref={menuRef}
      role="menu"
      className="fixed z-50 rounded-xl p-1 min-w-[192px] focus:outline-none"
      style={{
        top: y,
        left: x,
        background: isLight ? '#ffffff' : '#1c1c26',
        border: isLight ? '1px solid rgba(0,0,0,0.1)' : '1px solid rgba(255,255,255,0.08)',
        boxShadow: isLight
          ? '0 8px 32px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.06)'
          : '0 20px 48px rgba(0,0,0,0.65), 0 0 0 0.5px rgba(255,255,255,0.05)',
      }}
    >
      <button role="menuitem" onClick={onRunCompletePipeline} className={itemCls}>
        <Play size={13} className="text-[#00c854] shrink-0" /> Run Complete Pipeline
      </button>
      <button role="menuitem" onClick={onRunSearch} className={itemCls}>
        <Search size={13} className="text-[#33ffff] shrink-0" /> Run Search
      </button>
      <button role="menuitem" onClick={onRunDeepSearch} className={itemCls}>
        <Database size={13} className="text-amber-400 shrink-0" /> Deep Search
      </button>
      <button role="menuitem" onClick={() => onGenerateEmail(0)} className={itemCls}>
        <Mail size={13} className="text-[#ff5555] shrink-0" /> Generate Email
      </button>

      <div className={dividerCls} />

      <button role="menuitem" onClick={onEditNode} className={itemCls}>
        <Edit2 size={13} className="text-yellow-400 shrink-0" /> Edit Node
      </button>
      <button role="menuitem" onClick={onAnnotateNode} className={itemCls}>
        <Tag
          size={13}
          className="shrink-0"
          style={{ color: annotationStatus ? ANNOTATION_COLORS[annotationStatus] : '#ffaa00' }}
        />
        {annotationStatus ? 'Edit Annotation' : 'Annotate Node'}
      </button>
      <button role="menuitem" onClick={onStartConnection} className={itemCls}>
        <LinkIcon size={13} className="text-[#aa66ff] shrink-0" /> Connect to Node…
      </button>

      <div className={dividerCls} />

      <button
        role="menuitem"
        onClick={onDeleteNode}
        className="w-full text-left px-3 py-1.5 text-[13px] text-[#ff5555]/80 hover:bg-[#ff5555]/10 focus:bg-[#ff5555]/10 rounded-lg flex items-center gap-2.5 outline-none transition-colors"
      >
        <span className="text-sm font-bold leading-none">×</span> Delete Node
      </button>
    </div>
  );
}
