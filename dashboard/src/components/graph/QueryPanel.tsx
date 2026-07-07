import { Database, X, RefreshCw, Play, AlertCircle } from 'lucide-react';
import { ShinyButton } from '../ui/shiny-button';
import { PREDEFINED_QUERIES } from './types';

interface QueryPanelProps {
  customQuery: string;
  onCustomQueryChange: (query: string) => void;
  isRunningQuery: boolean;
  onRunQuery: (query: string) => void;
  onClose: () => void;
  queryError?: string | null;
}

export default function QueryPanel({
  customQuery,
  onCustomQueryChange,
  isRunningQuery,
  onRunQuery,
  onClose,
  queryError,
}: QueryPanelProps) {
  return (
    <div className="w-full border-l border-spear-border bg-spear-bg-card flex flex-col p-4 gap-4 overflow-y-auto z-20 shadow-2xl">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-spear-text font-semibold flex items-center gap-2">
          <Database size={16} className="text-spear-red" />
          Graph Queries
        </h3>
        <button onClick={onClose}>
          <X size={16} className="text-spear-text-muted hover:text-spear-text" />
        </button>
      </div>

      <div className="space-y-4">
        {/* Predefined Queries */}
        <div className="space-y-2">
          <div className="text-xs text-spear-text-muted uppercase font-bold tracking-wider">
            Quick Analysis
          </div>
          {PREDEFINED_QUERIES.map((q, idx) => (
            <button
              key={idx}
              onClick={() => {
                onCustomQueryChange(q.query);
                onRunQuery(q.query);
              }}
              disabled={isRunningQuery}
              className="w-full text-left p-2 rounded bg-spear-bg-dark border border-spear-border hover:border-spear-red hover:bg-spear-bg-dark/80 transition-all group"
            >
              <div className="text-xs font-semibold text-spear-text group-hover:text-spear-red">
                {q.name}
              </div>
              <div className="text-[10px] text-spear-text-muted">{q.description}</div>
            </button>
          ))}
        </div>

        {/* Custom Query */}
        <div className="space-y-2 pt-2 border-t border-spear-border">
          <div className="text-xs text-spear-text-muted uppercase font-bold tracking-wider">
            Custom Cypher
          </div>
          <textarea
            value={customQuery}
            onChange={(e) => onCustomQueryChange(e.target.value)}
            placeholder="MATCH (n) RETURN n LIMIT 25"
            className={`w-full h-32 bg-black/50 border rounded p-2 text-xs font-mono text-spear-text focus:border-spear-red outline-none resize-none transition-colors ${
              queryError ? 'border-red-500/60' : 'border-spear-border'
            }`}
          />
          {queryError && (
            <div className="flex items-start gap-1.5 px-2 py-1.5 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-400">
              <AlertCircle size={12} className="shrink-0 mt-0.5" />
              <span className="leading-relaxed">{queryError}</span>
            </div>
          )}
          <ShinyButton
            onClick={() => onRunQuery(customQuery)}
            disabled={isRunningQuery || !customQuery.trim()}
            className="w-full py-2"
          >
            {isRunningQuery ? (
              <><RefreshCw size={14} className="animate-spin" />Running...</>
            ) : (
              <><Play size={14} />Execute Query</>
            )}
          </ShinyButton>
        </div>
      </div>
    </div>
  );
}
