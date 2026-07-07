'use client';

import { useEffect, useRef } from 'react';
import { useTheme } from 'next-themes';
import { Plus } from 'lucide-react';
import { NODE_COLORS } from './types';

// Only expose the node types that make sense to create manually
const NODE_TYPES = [
  'Person',
  'Company',
  'Email',
  'Website',
  'Location',
  'Topic',
  'Username',
  'Education',
] as const;

interface AddNodeMenuProps {
  x: number;
  y: number;
  onSelectType: (label: string) => void;
  onClose: () => void;
}

export default function AddNodeMenu({ x, y, onSelectType, onClose }: AddNodeMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';

  // Keyboard navigation + outside-click dismiss
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const buttons = Array.from(menu.querySelectorAll('button[role="menuitem"]')) as HTMLButtonElement[];
    buttons[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      const focused = document.activeElement as HTMLButtonElement;
      const idx = buttons.indexOf(focused);
      if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(idx + 1) % buttons.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(idx - 1 + buttons.length) % buttons.length]?.focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!menu.contains(e.target as Node)) onClose();
    };

    menu.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, { capture: true });
    return () => {
      menu.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, { capture: true });
    };
  }, [onClose]);

  // Flip the menu if it would overflow the viewport
  const style: React.CSSProperties = {
    position: 'fixed',
    top: y,
    left: x,
    background: isLight ? '#ffffff' : '#1c1c26',
    border: isLight ? '1px solid rgba(0,0,0,0.1)' : '1px solid rgba(255,255,255,0.08)',
    boxShadow: isLight
      ? '0 8px 32px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.06)'
      : '0 20px 48px rgba(0,0,0,0.65), 0 0 0 0.5px rgba(255,255,255,0.05)',
  };
  if (typeof window !== 'undefined') {
    if (x + 200 > window.innerWidth) style.left = x - 200;
    if (y + 340 > window.innerHeight) style.top = y - 340;
  }

  return (
    <div
      ref={menuRef}
      role="menu"
      className="z-50 rounded-xl p-1 w-[196px] focus:outline-none"
      style={style}
    >
      {/* Header label */}
      <div className="flex items-center gap-2 px-3 pt-2 pb-1.5">
        <div className={`w-4 h-4 rounded-md flex items-center justify-center
          ${isLight ? 'bg-black/[0.05] border border-black/[0.08]' : 'bg-white/[0.06] border border-white/[0.08]'}`}>
          <Plus size={10} className={isLight ? 'text-black/40' : 'text-white/40'} />
        </div>
        <span className={`text-[10px] font-semibold uppercase tracking-[0.12em] ${isLight ? 'text-black/30' : 'text-white/25'}`}>Add Node</span>
      </div>

      <div className={`h-px mx-1 mb-1 ${isLight ? 'bg-black/[0.07]' : 'bg-white/[0.06]'}`} />

      {/* Node type list */}
      {NODE_TYPES.map((label) => {
        const color = NODE_COLORS[label] ?? '#aaaaaa';
        return (
          <button
            key={label}
            role="menuitem"
            onClick={() => onSelectType(label)}
            className={`w-full text-left px-3 py-1.5 text-[13px] rounded-lg flex items-center gap-2.5 transition-colors outline-none group
              ${isLight
                ? 'text-black/70 hover:bg-black/[0.05] focus:bg-black/[0.05]'
                : 'text-white/75 hover:bg-white/[0.06] focus:bg-white/[0.06]'}`}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0 ring-1 ring-inset ring-black/20"
              style={{ backgroundColor: color }}
            />
            {label}
            <span className={`ml-auto transition-colors text-xs ${isLight ? 'text-black/15 group-hover:text-black/30' : 'text-white/15 group-hover:text-white/30'}`}>›</span>
          </button>
        );
      })}
    </div>
  );
}
