'use client';

import { useState, useEffect } from 'react';
import { BarChart2, X, RefreshCw } from 'lucide-react';
import { API_URL, apiFetch } from '../../lib/config';

interface NodeMetrics {
  id: string;
  name: string;
  label: string;
  color: string;
  degree_centrality: number;
  betweenness_centrality: number;
  raw_degree: number;
}

interface AnalyticsData {
  nodes: NodeMetrics[];
  total_nodes: number;
  total_edges: number;
  components: number;
  density: number;
  most_influential_id: string;
  most_influential_name: string;
  most_influential_label: string;
  most_influential_betweenness: number;
}

interface GraphAnalyticsPanelProps {
  onClose: () => void;
  onNodeHighlight: (nodeId: string) => void;
  centralityMode: boolean;
  onCentralityModeChange: (enabled: boolean) => void;
  onDataLoaded: (map: Map<string, number>) => void;
}

export default function GraphAnalyticsPanel({
  onClose,
  onNodeHighlight,
  centralityMode,
  onCentralityModeChange,
  onDataLoaded,
}: GraphAnalyticsPanelProps) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<'raw_degree' | 'betweenness_centrality'>('raw_degree');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    setLoading(true);
    setError(null);
    apiFetch(`${API_URL}/analytics`)
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((result: AnalyticsData) => {
        setData(result);
        const m = new Map<string, number>();
        result.nodes.forEach(n => m.set(n.id, n.degree_centrality));
        onDataLoaded(m);
      })
      .catch(e => setError(String(e)))
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sortedNodes = data
    ? [...data.nodes].sort((a, b) => {
        const diff = a[sortKey] - b[sortKey];
        return sortDir === 'desc' ? -diff : diff;
      })
    : [];

  const toggleSort = (key: 'raw_degree' | 'betweenness_centrality') => {
    if (sortKey === key) {
      setSortDir(d => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const mostInfluentialColor = data
    ? data.nodes.find(n => n.id === data.most_influential_id)?.color ?? '#aaaaaa'
    : '#aaaaaa';

  return (
    <div className="w-full border-l border-spear-border bg-spear-bg-card flex flex-col z-20 shadow-2xl">
      {/* Header — same h-12 as page header so they align visually */}
      <div className="h-12 flex-shrink-0 flex items-center justify-between px-4 border-b border-spear-border">
        <h3 className="text-spear-text font-semibold text-sm flex items-center gap-2">
          <BarChart2 size={15} className="text-spear-red" />
          Graph Analytics
        </h3>
        <button onClick={onClose} className="text-spear-text-muted hover:text-spear-text transition-colors">
          <X size={15} />
        </button>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 flex flex-col p-4 gap-4 overflow-y-auto">

      {/* Loading */}
      {loading && (
        <div className="flex items-center justify-center py-8 gap-2">
          <RefreshCw size={16} className="animate-spin text-spear-red" />
          <span className="text-xs text-spear-text-muted">Computing analytics...</span>
        </div>
      )}

      {/* Error */}
      {error && !loading && (
        <div className="p-3 rounded border border-spear-red/30 bg-spear-red/10 text-xs text-spear-red">
          {error}
        </div>
      )}

      {data && !loading && (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: 'Nodes',      value: data.total_nodes,          color: 'text-spear-neon-green'  },
              { label: 'Edges',      value: data.total_edges,          color: 'text-spear-neon-cyan'   },
              { label: 'Components', value: data.components,           color: 'text-spear-neon-purple' },
              { label: 'Density',    value: data.density.toFixed(3),   color: 'text-yellow-400'        },
            ].map(({ label, value, color }) => (
              <div key={label} className="bg-spear-bg-dark border border-spear-border rounded p-2">
                <div className="text-[10px] text-spear-text-muted uppercase tracking-wider">{label}</div>
                <div className={`text-lg font-bold tabular-nums ${color}`}>{value}</div>
              </div>
            ))}
          </div>

          {/* Most Influential Node */}
          {data.most_influential_id && (
            <div
              className="bg-spear-bg-dark border border-spear-red/30 rounded p-3 cursor-pointer hover:border-spear-red/60 transition-colors"
              onClick={() => onNodeHighlight(data.most_influential_id)}
              title="Click to focus node on graph"
            >
              <div className="text-[10px] text-spear-text-muted uppercase tracking-wider mb-1.5">
                Most Influential
              </div>
              <div className="flex items-center gap-2">
                <div
                  className="w-3 h-3 rounded-full flex-shrink-0"
                  style={{ backgroundColor: mostInfluentialColor }}
                />
                <span className="text-sm font-semibold text-spear-text truncate">
                  {data.most_influential_name}
                </span>
                <span className="text-[10px] text-spear-text-muted ml-auto shrink-0">
                  {data.most_influential_label}
                </span>
              </div>
              <div className="mt-1.5 text-xs text-spear-text-muted">
                Betweenness:{' '}
                <span className="text-spear-red font-mono">
                  {(data.most_influential_betweenness * 100).toFixed(1)}%
                </span>
              </div>
            </div>
          )}

          {/* Centrality Toggle */}
          <div className="flex items-center gap-2 py-2 border-t border-spear-border">
            <input
              type="checkbox"
              id="centrality-toggle"
              checked={centralityMode}
              onChange={e => onCentralityModeChange(e.target.checked)}
              className="accent-[#ff4444] w-4 h-4 cursor-pointer"
            />
            <label
              htmlFor="centrality-toggle"
              className="text-xs text-spear-text cursor-pointer select-none"
            >
              Scale nodes by centrality
            </label>
          </div>

          {/* Node Metrics Table */}
          <div className="flex flex-col gap-2 border-t border-spear-border pt-2">
            <div className="text-[10px] text-spear-text-muted uppercase font-bold tracking-wider">
              Node Metrics
            </div>
            {data.nodes.length > 50 && (
              <p className="text-[10px] text-spear-text-muted/60 italic">
                Note: betweenness centrality may be slow on large graphs.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-spear-text-muted border-b border-spear-border">
                    <th className="text-left py-1 pr-2 font-semibold">Name</th>
                    <th className="text-left py-1 pr-1 font-semibold">Type</th>
                    <th
                      className={`text-right py-1 pr-1 cursor-pointer select-none font-semibold hover:text-spear-text transition-colors ${sortKey === 'raw_degree' ? 'text-spear-text' : ''}`}
                      onClick={() => toggleSort('raw_degree')}
                    >
                      Deg{sortKey === 'raw_degree' ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}
                    </th>
                    <th
                      className={`text-right py-1 cursor-pointer select-none font-semibold hover:text-spear-text transition-colors ${sortKey === 'betweenness_centrality' ? 'text-spear-text' : ''}`}
                      onClick={() => toggleSort('betweenness_centrality')}
                    >
                      Btw{sortKey === 'betweenness_centrality' ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedNodes.map(node => (
                    <tr
                      key={node.id}
                      onClick={() => onNodeHighlight(node.id)}
                      className="border-b border-spear-border/30 hover:bg-spear-bg-dark cursor-pointer transition-colors"
                    >
                      <td className="py-1 pr-2 max-w-[80px]">
                        <div className="flex items-center gap-1">
                          <div
                            className="w-2 h-2 rounded-full flex-shrink-0"
                            style={{ backgroundColor: node.color }}
                          />
                          <span className="truncate text-spear-text font-mono" title={node.name}>
                            {node.name}
                          </span>
                        </div>
                      </td>
                      <td className="py-1 pr-1 text-spear-text-muted truncate max-w-[55px]">{node.label}</td>
                      <td className="py-1 pr-1 text-right tabular-nums text-spear-neon-green">{node.raw_degree}</td>
                      <td className="py-1 text-right tabular-nums text-spear-neon-cyan">
                        {(node.betweenness_centrality * 100).toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      </div>
    </div>
  );
}
