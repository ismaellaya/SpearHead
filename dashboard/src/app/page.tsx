'use client';

import { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { sileo } from "sileo";
import Sidebar from '@/components/Sidebar';
import AgentConsole from '@/components/AgentConsole';
import PipelineResults from '@/components/PipelineResults';
import HistoryList from '@/components/HistoryList';
import EmailAnalyzer from '@/components/EmailAnalyzer';
import NodeDetailPanel from '@/components/NodeDetailPanel';
import SetupScreen from '@/components/SetupScreen';
import LoadingScreen from './loading';
import { History, Shield } from 'lucide-react';
import { ErrorBoundary } from '@/components/ErrorBoundary';

import { API_URL, apiFetch } from '@/lib/config';

interface ServiceHealth {
  status: string;
  url?: string;
  models?: string[];
  has_key?: boolean;
  error?: string;
}

interface HealthData {
  status: string;
  services: {
    neo4j: ServiceHealth;
    ollama: ServiceHealth;
    gemini: ServiceHealth;
  };
  llm_provider: string;
  reports_enabled?: boolean;
  setup_complete?: boolean;
}

// Dynamically import GraphVisualization to avoid SSR issues with react-force-graph
const GraphVisualization = dynamic(() => import('@/components/GraphVisualization'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center bg-spear-bg-dark">
      <div className="text-center">
        <div className="w-16 h-16 border-4 border-spear-red border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-spear-text-muted">Loading graph visualization...</p>
      </div>
    </div>
  ),
});

interface GraphNode {
  id: string;
  label: string;
  name: string;
  color: string;
  properties: Record<string, unknown>;
}

export default function Dashboard() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [showResults, setShowResults] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showEmailAnalyzer, setShowEmailAnalyzer] = useState(false);
  const [resultData, setResultData] = useState<any>(null);
  const [isConsoleMinimized, setIsConsoleMinimized] = useState(false);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);

  // Show a clear toast when any request returns 401 (wrong/missing API key).
  useEffect(() => {
    const handler = () => {
      sileo.error({
        title: 'Invalid or missing API key',
        description: 'Check that NEXT_PUBLIC_API_KEY on the frontend matches DASHBOARD_API_KEY on the server.',
      });
    };
    window.addEventListener('spear:unauthorized', handler);
    return () => window.removeEventListener('spear:unauthorized', handler);
  }, []);

  // Escape closes any open modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowResults(false);
        setShowHistory(false);
        setShowEmailAnalyzer(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const fetchHealth = useCallback(async () => {
    try {
      const res = await apiFetch(`${API_URL}/health`);
      if (res.ok) {
        const data = await res.json();
        setHealth(data);
        if (needsSetup === null) {
          setNeedsSetup(data.setup_complete === false);
        }
      } else {
        setHealth(null);
      }
    } catch {
      setHealth(null);
    }
  }, [needsSetup]);

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 10000);
    return () => clearInterval(interval);
  }, [fetchHealth]);

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    if (query) {
      sileo.info({ title: "Searching graph", description: query });
    }
  };

  const handleNodeSelect = (node: GraphNode | null) => {
    setSelectedNode(node);
  };

  const handleViewCurrentResults = () => {
    setResultData(null);
    setShowResults(true);
  };

  const handleHistorySelect = (data: any) => {
    setResultData(data);
    setShowResults(true);
  };

  // Wait for the first health check before rendering anything.
  // Prevents GraphVisualization from mounting (and firing error toasts)
  // while we don't yet know whether setup is needed.
  if (needsSetup === null) {
    return <LoadingScreen />;
  }

  if (needsSetup) {
    return <SetupScreen onSetupComplete={() => setNeedsSetup(false)} />;
  }

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-spear-bg-dark">
      {/* Modals */}
      <ErrorBoundary fallbackTitle="Results panel encountered an error">
        <PipelineResults
          isOpen={showResults}
          onClose={() => setShowResults(false)}
          initialData={resultData}
          reportsEnabled={health?.reports_enabled ?? false}
        />
      </ErrorBoundary>

      <ErrorBoundary fallbackTitle="History panel encountered an error">
        <HistoryList
          isOpen={showHistory}
          onClose={() => setShowHistory(false)}
          onSelectResult={handleHistorySelect}
          reportsEnabled={health?.reports_enabled ?? false}
        />
      </ErrorBoundary>

      <ErrorBoundary fallbackTitle="Email analyzer encountered an error">
        <EmailAnalyzer
          isOpen={showEmailAnalyzer}
          onClose={() => setShowEmailAnalyzer(false)}
        />
      </ErrorBoundary>

      {/* Sidebar */}
      <ErrorBoundary fallbackTitle="Sidebar encountered an error">
        <Sidebar
          onSearch={handleSearch}
          onViewResults={handleViewCurrentResults}
          onNodeSelect={handleNodeSelect}
          selectedNode={selectedNode}
        />
      </ErrorBoundary>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header Bar */}
        <header className="h-12 bg-spear-bg-card border-b border-spear-border flex items-center justify-between px-4">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-medium text-spear-text tracking-wide">Attack Surface Map</h2>
            <div className="h-4 w-px bg-spear-border" />
            <span className="text-xs text-spear-text-muted hidden md:block">
              Threat intelligence graph
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
               onClick={() => setShowHistory(true)}
               className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-spear-bg-elevated border border-spear-border text-xs text-spear-text hover:text-spear-neon-purple hover:border-spear-neon-purple transition-colors"
               title="View Execution History"
            >
               <History size={14} />
               <span className="hidden sm:inline">History</span>
            </button>
            <div className="w-px h-4 bg-spear-border" />
            <button
               onClick={() => setShowEmailAnalyzer(true)}
               className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-spear-bg-elevated border border-spear-border text-xs text-spear-text hover:text-spear-neon-cyan hover:border-spear-neon-cyan transition-colors"
               title="Analyze Suspicious Email"
            >
               <Shield size={14} />
               <span className="hidden sm:inline">Analyze Email</span>
            </button>
          </div>

          {/* Service status pills */}
          <div className="flex items-center gap-1.5">
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
              health
                ? 'border-green-500/25 bg-green-500/10 text-green-400'
                : 'border-red-500/25 bg-red-500/10 text-red-400'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${health ? 'bg-green-400 animate-pulse' : 'bg-red-400'}`} />
              API
            </div>

            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
              health?.services.neo4j.status === 'online'
                ? 'border-cyan-500/25 bg-cyan-500/10 text-cyan-400'
                : 'border-red-500/25 bg-red-500/10 text-red-400'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                health?.services.neo4j.status === 'online' ? 'bg-cyan-400 animate-pulse' : 'bg-red-400'
              }`} />
              Neo4j
            </div>

            {(() => {
              const provider = health?.llm_provider;
              const svc = provider === 'gemini' ? health?.services.gemini : health?.services.ollama;
              const isOk = svc?.status === 'online' || svc?.status === 'configured';
              return (
                <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] capitalize transition-colors ${
                  isOk
                    ? 'border-purple-500/25 bg-purple-500/10 text-purple-400'
                    : 'border-red-500/25 bg-red-500/10 text-red-400'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isOk ? 'bg-purple-400 animate-pulse' : 'bg-red-400'}`} />
                  {provider ?? 'LLM'}
                </div>
              );
            })()}
          </div>
        </header>

        {/* Graph Visualization */}
        <ErrorBoundary fallbackTitle="Graph visualization failed to load">
          <div className="flex-1 min-h-0 relative grid-bg">
            <GraphVisualization
              searchQuery={searchQuery}
              onNodeSelect={handleNodeSelect}
              onQueryStart={() => setIsConsoleMinimized(true)}
            />
            {selectedNode && (
              <NodeDetailPanel
                node={selectedNode}
                onClose={() => handleNodeSelect(null)}
              />
            )}
          </div>
        </ErrorBoundary>

        {/* Agent Console */}
        <ErrorBoundary fallbackTitle="Agent console encountered an error">
          <AgentConsole
            isMinimized={isConsoleMinimized}
            onToggle={() => setIsConsoleMinimized(!isConsoleMinimized)}
          />
        </ErrorBoundary>
      </div>
    </div>
  );
}
