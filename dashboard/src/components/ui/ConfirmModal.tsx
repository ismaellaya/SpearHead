'use client';

import { useEffect, useRef } from 'react';
import { useTheme } from 'next-themes';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  message: string;
  /** Short description shown below the message, e.g. "This cannot be undone." */
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** When true the confirm button is styled in red (destructive action). */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  message,
  detail,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const { resolvedTheme } = useTheme();
  const L = resolvedTheme === 'light';
  const cancelRef = useRef<HTMLButtonElement>(null);

  // Auto-focus cancel button so Enter doesn't accidentally confirm
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onCancel]);

  const confirmColor = destructive ? '#ff4444' : '#00ffcc';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-md"
      onClick={e => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div
        className="rounded-2xl w-[420px] max-w-[92vw] flex flex-col animate-in fade-in zoom-in-95 duration-200"
        style={{
          background: L ? '#ffffff' : '#16161d',
          border: L ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgba(255,255,255,0.07)',
          boxShadow: L
            ? '0 20px 48px rgba(0,0,0,0.1)'
            : '0 40px 80px rgba(0,0,0,0.75), 0 0 0 0.5px rgba(255,255,255,0.04)',
        }}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${L ? 'border-black/[0.06]' : 'border-white/[0.06]'}`}
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle
              size={14}
              style={{ color: destructive ? '#ff4444' : '#ffaa00' }}
            />
            <span className={`text-sm font-semibold ${L ? 'text-black/90' : 'text-white/90'}`}>
              Confirm Action
            </span>
          </div>
          <button
            onClick={onCancel}
            className={`w-6 h-6 flex items-center justify-center rounded-lg transition-all
              ${L
                ? 'bg-black/[0.04] hover:bg-black/[0.08] text-black/30 hover:text-black/60'
                : 'bg-white/[0.04] hover:bg-white/[0.08] text-white/30 hover:text-white/60'}`}
          >
            <X size={12} />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5 space-y-2">
          <p className={`text-sm leading-relaxed ${L ? 'text-black/80' : 'text-white/80'}`}>
            {message}
          </p>
          {detail && (
            <p className={`text-xs ${L ? 'text-black/40' : 'text-white/35'}`}>{detail}</p>
          )}
        </div>

        {/* Footer */}
        <div
          className={`flex justify-end gap-2 px-5 py-4 border-t ${L ? 'border-black/[0.06]' : 'border-white/[0.06]'}`}
        >
          <button
            ref={cancelRef}
            onClick={onCancel}
            className={`px-4 py-2 text-xs font-medium rounded-xl transition-colors
              ${L
                ? 'text-black/50 hover:text-black/80 bg-black/[0.04] hover:bg-black/[0.08]'
                : 'text-white/40 hover:text-white/70 bg-white/[0.04] hover:bg-white/[0.07]'}`}
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            className="px-4 py-2 text-xs font-semibold rounded-xl text-white transition-all hover:opacity-90"
            style={{ background: confirmColor }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
