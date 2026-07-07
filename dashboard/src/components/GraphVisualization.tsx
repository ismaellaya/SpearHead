'use client';

import { useEffect, useRef, useState, useCallback, useMemo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { sileo } from "sileo";
import { ZoomIn, ZoomOut, Maximize2, RefreshCw, Database, ChevronDown, ChevronUp, X, Link as LinkIcon, Download, BarChart2, Map as MapIcon, FileDown, Table2, Share2, Tag, Expand, Shrink, Group, MousePointer2, Trash2 } from 'lucide-react';
import { useTheme } from 'next-themes';
import { DotWave } from './ui/dot-wave';
import { GraphNode, GraphData, NODE_COLORS, ANNOTATION_COLORS, AnnotationStatus } from './graph/types';
import { API_URL, apiFetch } from '../lib/config';
import { useWSMessage } from '@/lib/WebSocketProvider';
import ContextMenu from './graph/ContextMenu';
import GenerateEmailModal from './graph/GenerateEmailModal';
import RelationshipModal from './graph/RelationshipModal';
import NodeEditModal from './graph/NodeEditModal';
import AnnotationModal from './graph/AnnotationModal';
import AddNodeMenu from './graph/AddNodeMenu';
import AddNodeModal from './graph/AddNodeModal';
import QueryPanel from './graph/QueryPanel';
import GraphAnalyticsPanel from './graph/GraphAnalyticsPanel';
import ConfirmModal from './ui/ConfirmModal';
import { usePersistentState } from '../lib/usePersistentState';

// Dynamically import ForceGraph2D to avoid SSR issues
const ForceGraph2D = dynamic(() => import('react-force-graph-2d'), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-full">
      <div className="text-spear-text-muted">Loading graph engine...</div>
    </div>
  ),
});

function ToolbarButton({ onClick, title, active = false, hoverColor = 'red', children }: {
  onClick: () => void;
  title: string;
  active?: boolean;
  hoverColor?: 'red' | 'cyan' | 'green';
  children: ReactNode;
}) {
  const hoverClass =
    hoverColor === 'cyan' ? 'hover:border-spear-neon-cyan' :
    hoverColor === 'green' ? 'hover:border-spear-neon-green' :
    'hover:border-spear-red';
  return (
    <button
      onClick={onClick}
      title={title}
      className={`p-2 bg-spear-bg-card border ${active ? 'border-spear-red text-spear-red' : 'border-spear-border text-spear-text'} rounded-lg ${hoverClass} transition-colors`}
    >
      {children}
    </button>
  );
}

interface GraphVisualizationProps {
  onNodeSelect?: (node: GraphNode | null) => void;
  searchQuery?: string;
  onQueryStart?: () => void;
}

export default function GraphVisualization({ onNodeSelect, searchQuery, onQueryStart }: GraphVisualizationProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<any>(null);
  const [graphData, setGraphData] = useState<GraphData>({ nodes: [], links: [] });
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
  const [loading, setLoading] = useState(true);
  const [highlightedNodes, setHighlightedNodes] = useState<Set<string>>(new Set());
  const highlightedNodesRef = useRef<Set<string>>(new Set());
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const selectedNodeRef = useRef<GraphNode | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; node: GraphNode } | null>(null);
  const [showLegend, setShowLegend] = useState(true);
  const [connectingNode, setConnectingNode] = useState<GraphNode | null>(null);

  // Relationship Modal State
  const [isRelModalOpen, setIsRelModalOpen] = useState(false);
  const [targetNode, setTargetNode] = useState<GraphNode | null>(null);
  const [relationshipType, setRelationshipType] = useState("RELATED_TO");

  // Edit Node Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<GraphNode | null>(null);

  // Annotation Modal State
  const [isAnnotationModalOpen, setIsAnnotationModalOpen] = useState(false);
  const [annotatingNode, setAnnotatingNode] = useState<GraphNode | null>(null);

  // Add Node State
  const [canvasMenu, setCanvasMenu] = useState<{ x: number; y: number } | null>(null);
  const [addNodeLabel, setAddNodeLabel] = useState<string | null>(null);

  // Generate Email Modal State
  const [emailModal, setEmailModal] = useState<{
    nodeId: string;
    target: string;
    variation: number;
    result: { target: string; original_content: string; review: Record<string, unknown> } | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  // Minimap State
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const [showMinimap, setShowMinimap] = usePersistentState('graph_showMinimap', false);
  const [simulationTick, setSimulationTick] = useState(0);

  // Query Panel State
  const [showQueryPanel, setShowQueryPanel] = useState(false);
  const [customQuery, setCustomQuery] = useState("");

  // Analytics Panel State
  const [showAnalyticsPanel, setShowAnalyticsPanel] = useState(false);
  const [centralityMode, setCentralityMode] = useState(false);
  const [centralityMap, setCentralityMap] = useState<Map<string, number>>(new Map());
  const [isRunningQuery, setIsRunningQuery] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  // Export menu state
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const exportButtonRef = useRef<HTMLDivElement>(null);
  const [exportMenuAnchor, setExportMenuAnchor] = useState<{ top: number; right: number } | null>(null);

  // Label toggle + fullscreen state — showLabels and hiddenLabels persist across reloads
  const [showLabels, setShowLabels] = usePersistentState('graph_showLabels', true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Node type filter state
  const [_hiddenLabelsArr, _setHiddenLabelsArr] = usePersistentState<string[]>('graph_hiddenLabels', []);
  const [hiddenLabels, setHiddenLabels] = useState<Set<string>>(() => new Set(_hiddenLabelsArr));
  // 0 = show all, 1 = Medium+, 2 = High only
  const [minConfidence, setMinConfidence] = usePersistentState<0 | 1 | 2>('graph_minConfidence', 0);
  // Annotation filter: null = show all, otherwise show only nodes with that status
  const [annotationFilter, setAnnotationFilter] = useState<string | null>(null);

  // Confirm Modal state
  const [confirmModal, setConfirmModal] = useState<{
    message: string;
    detail?: string;
    confirmLabel?: string;
    destructive?: boolean;
    onConfirm: () => void;
  } | null>(null);

  // Multi-select state
  const [selectMode, setSelectMode] = useState(false);
  const [multiSelected, setMultiSelected] = useState<Set<string>>(new Set());
  const multiSelectedRef = useRef<Set<string>>(new Set());
  const newNodesRef = useRef<Map<string, number>>(new Map());
  const prevNodesRef = useRef<Set<string>>(new Set());
  const [selectionRect, setSelectionRect] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [isDeletingSelection, setIsDeletingSelection] = useState(false);

  const toggleLabelFilter = useCallback((label: string) => {
    setHiddenLabels(prev => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      // Persist the updated set as an array
      _setHiddenLabelsArr(Array.from(next));
      return next;
    });
  }, [_setHiddenLabelsArr]);

  // Filtered graph data (respects hidden label toggles + confidence threshold)
  const filteredGraphData = useMemo(() => {
    const CONF_SCORE: Record<string, number> = { High: 2, Medium: 1, Low: 0 };
    const nodeConfidence = (n: GraphNode): number => {
      const raw = n.properties?.confidence as string | undefined;
      if (!raw) return 2;
      try {
        const parsed = JSON.parse(raw) as Record<string, string>;
        return Math.max(...Object.values(parsed).map(v => CONF_SCORE[v] ?? 2));
      } catch {
        return CONF_SCORE[raw] ?? 2;
      }
    };
    const nodes = graphData.nodes.filter(n => {
      if (hiddenLabels.has(n.label)) return false;
      const annotationStatus = n.properties?.annotation_status as string | undefined;
      // Person nodes with no annotation are main targets — always visible
      if (n.label === 'Person' && !annotationStatus) return true;
      if (nodeConfidence(n) < minConfidence) return false;
      if (annotationFilter) return annotationStatus === annotationFilter;
      return true;
    });
    const visibleIds = new Set(nodes.map(n => n.id));
    return {
      nodes,
      links: graphData.links.filter(l => {
        const srcId = typeof l.source === 'object' ? (l.source as any).id : l.source;
        const tgtId = typeof l.target === 'object' ? (l.target as any).id : l.target;
        return visibleIds.has(srcId) && visibleIds.has(tgtId);
      }),
    };
  }, [graphData, hiddenLabels, minConfidence, annotationFilter]);
  const { theme, resolvedTheme } = useTheme();
  // Store graph-space coords so the wave center follows pan/zoom
  const [isSearchingNode, setIsSearchingNode] = useState<{ id: string, gx: number, gy: number } | null>(null);
  const isSearchingNodeRef = useRef<{ id: string, gx: number, gy: number } | null>(null);
  // Track if pipeline has actually started (is_running seen as true) to avoid
  // clearing the wave before the backend picks up the request.
  const pipelineStartedRef = useRef(false);

  // ── Data Fetching ──

  const fetchGraphData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiFetch(`${API_URL}/graph-data`);
      if (!response.ok) throw new Error('Failed to fetch graph data');
      const data = await response.json();
      
      // Detect newly added nodes (not from initial load)
      const currentNodes = new Set<string>(data.nodes.map((n: any) => String(n.id)));
      if (prevNodesRef.current.size > 0) {
        let hasNewNodes = false;
        
        // Find which new nodes were added
        const newIds = new Set<string>();
        currentNodes.forEach((id: string) => {
          if (!prevNodesRef.current.has(id)) {
            newNodesRef.current.set(id, Date.now());
            setTimeout(() => newNodesRef.current.delete(id), 6100);
            hasNewNodes = true;
            newIds.add(id);
          }
        });
        
        // If there are new nodes, try to spawn them near a connected node that already existed
        if (hasNewNodes) {
          // Create a lookup for fast access to existing node positions
          const oldPositions = new Map<string, {x: number, y: number}>();
          graphData.nodes.forEach(n => {
            if (n.x !== undefined && n.y !== undefined) {
              oldPositions.set(String(n.id), { x: n.x, y: n.y });
            }
          });
          
          // For each new node in the newly fetched data, check if it's connected to an existing node
          data.nodes.forEach((node: any) => {
            const strId = String(node.id);
            if (newIds.has(strId)) {
              // Find a link connecting this new node to an old one
              const link = data.links.find((l: any) => {
                const sourceId = String(typeof l.source === 'object' ? l.source.id : l.source);
                const targetId = String(typeof l.target === 'object' ? l.target.id : l.target);
                return (sourceId === strId && oldPositions.has(targetId)) ||
                       (targetId === strId && oldPositions.has(sourceId));
              });
              
              if (link) {
                // Get the connected old node's ID
                const sourceId = String(typeof link.source === 'object' ? link.source.id : link.source);
                const targetId = String(typeof link.target === 'object' ? link.target.id : link.target);
                const connectedOldId = sourceId === strId ? targetId : sourceId;
                
                // Get its position
                const oldPos = oldPositions.get(connectedOldId);
                if (oldPos) {
                  // Spawn slightly offset from the parent so they don't exactly overlap
                  const offset = (Math.random() - 0.5) * 20;
                  node.x = oldPos.x + offset;
                  node.y = oldPos.y + offset;
                }
              }
            } else {
              // For existing nodes, preserve their current physical simulation coordinates
              // otherwise react-force-graph will reset them to 0,0 and they will jump around
              const oldPos = oldPositions.get(strId);
              if (oldPos) {
                node.x = oldPos.x;
                node.y = oldPos.y;
              }
            }
          });
        }
        
        // Update prevNodesRef immediately before checking hasNewNodes
        prevNodesRef.current = currentNodes;
        
        if (hasNewNodes) {
          // Force a re-render to catch the animation immediately
          setGraphData({ ...data });
          return;
        }
      } else {
        prevNodesRef.current = currentNodes;
      }
      
      setGraphData(data);
      // Zoom to fit once the simulation settles
      setTimeout(() => {
        if (graphRef.current && data.nodes.length > 0) graphRef.current.zoomToFit(400, 50);
      }, 600);
    } catch (err) {
      sileo.error({ title: "Failed to load graph", description: String(err) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchGraphData();
  }, [fetchGraphData]);

  // Cluster layout state
  const [clusterMode, setClusterMode] = useState(false);

  // ── Force Graph Physics (adaptive to node count + optional clustering) ──

  // Sector angles for each node type (Person stays at center)
  const LABEL_SECTORS: Record<string, number> = useMemo(() => ({
    Website:   0,
    Email:     Math.PI * 0.35,
    Company:   Math.PI * 0.7,
    Education: Math.PI * 1.0,
    Location:  Math.PI * 1.3,
    Topic:     Math.PI * 1.55,
    Username:  Math.PI * 1.8,
    Unknown:   Math.PI * 0.17,
  }), []);

  useEffect(() => {
    if (!graphRef.current) return;
    const n = filteredGraphData.nodes.length;

    // Adaptive physics: scale repulsion with node count
    const chargeStrength = n > 120 ? -600 : n > 60 ? -450 : -350;
    const linkDist = n > 120 ? 100 : n > 60 ? 80 : 70;
    const distMax = n > 120 ? 800 : 600;

    graphRef.current.d3Force('charge').strength(chargeStrength).distanceMax(distMax);
    graphRef.current.d3Force('link').distance(linkDist);

    // Collision force to prevent overlap (d3-force-3d ships with react-force-graph)
    const { forceCollide } = require('d3-force-3d');
    graphRef.current.d3Force('collision', forceCollide()
      .radius((node: any) => node.label === 'Person' ? 20 : 12)
      .strength(0.7)
    );

    // Cluster force: push each type into its own sector around the center
    if (clusterMode && n > 0) {
      const sectorRadius = n > 120 ? 350 : n > 60 ? 250 : 180;
      const clusterForce = (alpha: number) => {
        const str = 0.35 * alpha;
        for (const node of filteredGraphData.nodes as any[]) {
          if (node.x == null || node.y == null) continue;
          const lbl = node.label || 'Unknown';
          // Person nodes get pulled to center
          if (lbl === 'Person') {
            node.vx += (0 - node.x) * str * 0.15;
            node.vy += (0 - node.y) * str * 0.15;
            continue;
          }
          const angle = LABEL_SECTORS[lbl] ?? 0;
          const tx = Math.cos(angle) * sectorRadius;
          const ty = Math.sin(angle) * sectorRadius;
          node.vx += (tx - node.x) * str;
          node.vy += (ty - node.y) * str;
        }
      };
      graphRef.current.d3Force('cluster', clusterForce);
    } else {
      graphRef.current.d3Force('cluster', null);
    }

    graphRef.current.d3ReheatSimulation();
  }, [filteredGraphData, clusterMode, LABEL_SECTORS]);


  // ── Container Resize ──

  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        setDimensions({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    };

    updateDimensions();
    const resizeObserver = new ResizeObserver(() => updateDimensions());
    if (containerRef.current) resizeObserver.observe(containerRef.current);
    window.addEventListener('resize', updateDimensions);

    return () => {
      window.removeEventListener('resize', updateDimensions);
      resizeObserver.disconnect();
    };
  }, []);

  // ── Search Highlighting ──

  useEffect(() => {
    if (!searchQuery) {
      setHighlightedNodes(new Set());
      return;
    }

    const query = searchQuery.toLowerCase();
    const matching = new Set<string>();
    graphData.nodes.forEach(node => {
      if (node.name.toLowerCase().includes(query) || node.label.toLowerCase().includes(query)) {
        matching.add(node.id);
      }
    });
    setHighlightedNodes(matching);
    highlightedNodesRef.current = matching;

    if (matching.size > 0 && graphRef.current) {
      const firstMatch = graphData.nodes.find(n => matching.has(n.id));
      if (firstMatch && firstMatch.x !== undefined && firstMatch.y !== undefined) {
        graphRef.current.centerAt(firstMatch.x, firstMatch.y, 500);
        graphRef.current.zoom(2, 500);
      }
    }
  }, [searchQuery, graphData.nodes]);

  // ── Minimap ──

  const MINIMAP_W = 160;
  const MINIMAP_H = 100;
  const MINIMAP_PAD = 10;

  const handleZoom = useCallback(() => {
    // Defer to avoid setState-during-render warning (ForceGraph2D calls onZoom mid-render)
    setTimeout(() => setSimulationTick(t => t + 1), 0);
  }, []);

  useEffect(() => {
    if (!minimapRef.current || !showMinimap) return;
    const canvas = minimapRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = MINIMAP_W * dpr;
    canvas.height = MINIMAP_H * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, MINIMAP_W, MINIMAP_H);

    const nodes = filteredGraphData.nodes.filter((n: any) => n.x !== undefined && n.y !== undefined);
    if (nodes.length === 0) return;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    nodes.forEach((n: any) => {
      minX = Math.min(minX, n.x!);
      maxX = Math.max(maxX, n.x!);
      minY = Math.min(minY, n.y!);
      maxY = Math.max(maxY, n.y!);
    });

    // Expand bounds slightly so edge nodes aren't clipped
    const margin = Math.max((maxX - minX) * 0.12, 30);
    minX -= margin; maxX += margin;
    minY -= margin; maxY += margin;

    const graphW = maxX - minX;
    const graphH = maxY - minY;
    const scaleX = (MINIMAP_W - MINIMAP_PAD * 2) / graphW;
    const scaleY = (MINIMAP_H - MINIMAP_PAD * 2) / graphH;
    const mapScale = Math.min(scaleX, scaleY);

    const offX = MINIMAP_PAD + (MINIMAP_W - MINIMAP_PAD * 2 - graphW * mapScale) / 2 - minX * mapScale;
    const offY = MINIMAP_PAD + (MINIMAP_H - MINIMAP_PAD * 2 - graphH * mapScale) / 2 - minY * mapScale;

    const toMM = (gx: number, gy: number) => ({
      x: gx * mapScale + offX,
      y: gy * mapScale + offY,
    });

    // Draw links
    filteredGraphData.links.forEach((link: any) => {
      const src = link.source;
      const tgt = link.target;
      if (!src || !tgt || src.x === undefined || tgt.x === undefined) return;
      const s = toMM(src.x, src.y);
      const t = toMM(tgt.x, tgt.y);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(t.x, t.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.13)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    });

    // Draw nodes
    nodes.forEach((node: any) => {
      const p = toMM(node.x!, node.y!);
      const isSelected = selectedNode?.id === node.id;
      const r = isSelected ? 3.5 : 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = node.color || '#aaaaaa';
      ctx.fill();
      if (isSelected) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
    });

    // Draw viewport rectangle using ForceGraph's own coordinate conversion
    if (graphRef.current) {
      const mainW = dimensions.width - (showQueryPanel || showAnalyticsPanel ? 300 : 0);
      const mainH = dimensions.height;
      try {
        const tl = graphRef.current.screen2GraphCoords(0, 0);
        const br = graphRef.current.screen2GraphCoords(mainW, mainH);
        const vpTL = toMM(tl.x, tl.y);
        const vpBR = toMM(br.x, br.y);
        const vw = vpBR.x - vpTL.x;
        const vh = vpBR.y - vpTL.y;
        ctx.fillStyle = 'rgba(255, 68, 68, 0.07)';
        ctx.fillRect(vpTL.x, vpTL.y, vw, vh);
        ctx.strokeStyle = 'rgba(255, 68, 68, 0.75)';
        ctx.lineWidth = 1;
        ctx.strokeRect(vpTL.x, vpTL.y, vw, vh);
      } catch (_) { /* graphRef not ready */ }
    }
  }, [filteredGraphData, dimensions, showMinimap, showQueryPanel, showAnalyticsPanel, selectedNode, simulationTick]);

  const handleMinimapClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!minimapRef.current || !graphRef.current) return;
    const canvas = minimapRef.current;
    const rect = canvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (MINIMAP_W / rect.width);
    const my = (e.clientY - rect.top) * (MINIMAP_H / rect.height);

    const nodes = filteredGraphData.nodes.filter((n: any) => n.x !== undefined && n.y !== undefined);
    if (nodes.length === 0) return;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    nodes.forEach((n: any) => {
      minX = Math.min(minX, n.x!); maxX = Math.max(maxX, n.x!);
      minY = Math.min(minY, n.y!); maxY = Math.max(maxY, n.y!);
    });
    const margin = Math.max((maxX - minX) * 0.12, 30);
    minX -= margin; maxX += margin; minY -= margin; maxY += margin;

    const graphW = maxX - minX;
    const graphH = maxY - minY;
    const scaleX = (MINIMAP_W - MINIMAP_PAD * 2) / graphW;
    const scaleY = (MINIMAP_H - MINIMAP_PAD * 2) / graphH;
    const mapScale = Math.min(scaleX, scaleY);
    const offX = MINIMAP_PAD + (MINIMAP_W - MINIMAP_PAD * 2 - graphW * mapScale) / 2 - minX * mapScale;
    const offY = MINIMAP_PAD + (MINIMAP_H - MINIMAP_PAD * 2 - graphH * mapScale) / 2 - minY * mapScale;

    const graphX = (mx - offX) / mapScale;
    const graphY = (my - offY) / mapScale;
    graphRef.current.centerAt(graphX, graphY, 300);
  }, [filteredGraphData]);

  // ── Node Interaction Handlers ──

  const handleNodeClick = useCallback((node: any, event?: MouseEvent) => {
    // Shift+click: toggle node in multi-selection without entering select mode
    if (event?.shiftKey) {
      setMultiSelected(prev => {
        const next = new Set(prev);
        if (next.has(node.id)) {
          next.delete(node.id);
        } else {
          next.add(node.id);
        }
        multiSelectedRef.current = next;
        return next;
      });
      return;
    }

    if (connectingNode) {
      if (connectingNode.id === node.id) {
        setConnectingNode(null);
        return;
      }
      setTargetNode(node);
      setRelationshipType("RELATED_TO");
      setIsRelModalOpen(true);
      return;
    }

    setSelectedNode(node);
    selectedNodeRef.current = node;
    onNodeSelect?.(node);
    setContextMenu(null);

    if (graphRef.current && node.x !== undefined && node.y !== undefined) {
      graphRef.current.centerAt(node.x, node.y, 500);
      graphRef.current.zoom(2.5, 500);
    }
  }, [onNodeSelect, connectingNode, fetchGraphData]);

  const handleNodeRightClick = useCallback((node: any, event: MouseEvent) => {
    setCanvasMenu(null);
    setContextMenu({ x: event.clientX, y: event.clientY, node });
  }, []);

  const handleBackgroundRightClick = useCallback((event: MouseEvent) => {
    setContextMenu(null);
    setCanvasMenu({ x: event.clientX, y: event.clientY });
  }, []);

  const handleCreateNode = useCallback(async (label: string, name: string) => {
    setAddNodeLabel(null);
    try {
      const res = await apiFetch(`${API_URL}/nodes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label, name }),
      });
      if (!res.ok) throw new Error();
      const created = await res.json();
      // Animation will trigger automatically via fetchGraphData
      await fetchGraphData();
      sileo.success({ title: `Node "${name}" created` });
    } catch {
      sileo.error({ title: 'Failed to create node' });
    }
  }, [fetchGraphData]);

  // ── Helper: get screen position for a node ──


  // ── Pipeline / Search Actions (from context menu) ──

  const runPipelineAction = (mode: string, confirmMsg: string, successMsg: string) => {
    if (!contextMenu?.node) return;
    const target = contextMenu.node.name;
    const node = contextMenu.node;

    setContextMenu(null);
    setConfirmModal({
      message: confirmMsg,
      confirmLabel: 'Run',
      onConfirm: () => {
        setConfirmModal(null);
        const graphCoords = { id: node.id, gx: node.x ?? 0, gy: node.y ?? 0 };
        setIsSearchingNode(graphCoords);
        isSearchingNodeRef.current = graphCoords;
        pipelineStartedRef.current = false;

        sileo.promise(
          apiFetch(`${API_URL}/run-pipeline`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targets: [target], clean_db: false, mode }),
          }).then(res => {
            if (!res.ok) throw new Error(`Failed to start ${mode}`);
            return res;
          }),
          {
            loading: { title: `Starting ${mode}...` },
            success: () => ({ title: successMsg }),
            error: () => {
              setIsSearchingNode(null);
              isSearchingNodeRef.current = null;
              return { title: `Failed to start ${mode}` };
            },
          }
        );
      },
    });
  };

  // Stop the wave when pipeline finishes Profiler (phase 2) or stops running.
  // pipelineStartedRef prevents clearing the wave before the backend has even
  // picked up the request (WebSocket broadcasts is_running=false until then).
  const handlePipelineStatus = useCallback((data: { current_phase: number; is_running: boolean }) => {
    if (!isSearchingNodeRef.current) return;
    if (data.is_running) pipelineStartedRef.current = true;
    if (!pipelineStartedRef.current) return;
    // Phase 3+ means Profiler is done; !is_running means pipeline ended
    if (data.current_phase > 2 || !data.is_running) {
      setIsSearchingNode(null);
      isSearchingNodeRef.current = null;
      pipelineStartedRef.current = false;
    }
  }, []);
  useWSMessage('status', handlePipelineStatus);

  const handleRunCompletePipeline = () =>
    runPipelineAction('full', `Run COMPLETE pipeline on "${contextMenu?.node?.name}"?`, "Pipeline started");

  const handleRunSearch = () =>
    runPipelineAction('search', `Run SEARCH (Scout + Profiler) on "${contextMenu?.node?.name}"?`, "Search started");

  const handleRunDeepSearch = () =>
    runPipelineAction('deep_search', `Run DEEP SEARCH on "${contextMenu?.node?.name}"? This will fetch more results and may take longer.`, "Deep search started");

  // ── CRUD Handlers ──

  const handleDeleteNode = () => {
    if (!contextMenu?.node) return;
    const nodeId = contextMenu.node.id;
    const nodeName = contextMenu.node.name;
    setContextMenu(null);
    setConfirmModal({
      message: `Delete node "${nodeName}"?`,
      detail: 'All relationships attached to this node will also be removed.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => {
        setConfirmModal(null);
        sileo.promise(
          apiFetch(`${API_URL}/nodes/${nodeId}`, { method: 'DELETE' }).then(res => {
            if (!res.ok) throw new Error('Failed to delete node');
            return res;
          }),
          {
            loading: { title: 'Deleting node...' },
            success: () => {
              fetchGraphData();
              setSelectedNode(null);
              selectedNodeRef.current = null;
              onNodeSelect?.(null);
              return { title: 'Node deleted' };
            },
            error: { title: 'Failed to delete node' },
          }
        );
      },
    });
  };

  // ── Multi-select: drag rectangle on canvas ──

  const handleSelectionMouseDown = useCallback((e: React.MouseEvent) => {
    if (!selectMode) return;
    // Only start selection on left click directly on the overlay
    if (e.button !== 0) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    dragStartRef.current = { x, y };
    setSelectionRect({ x1: x, y1: y, x2: x, y2: y });
  }, [selectMode]);

  const handleSelectionMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragStartRef.current) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setSelectionRect(prev => prev ? { ...prev, x2: x, y2: y } : null);
  }, []);

  const handleSelectionMouseUp = useCallback(() => {
    if (!dragStartRef.current || !selectionRect || !graphRef.current) {
      dragStartRef.current = null;
      setSelectionRect(null);
      return;
    }

    // Convert screen rect to graph coords
    const container = containerRef.current;
    if (!container) { dragStartRef.current = null; setSelectionRect(null); return; }

    const r = selectionRect;
    const left = Math.min(r.x1, r.x2);
    const right = Math.max(r.x1, r.x2);
    const top = Math.min(r.y1, r.y2);
    const bottom = Math.max(r.y1, r.y2);

    // Minimum drag distance to count as selection (not a click)
    if (right - left < 5 && bottom - top < 5) {
      // Click — clear selection
      setMultiSelected(new Set());
      multiSelectedRef.current = new Set();
      dragStartRef.current = null;
      setSelectionRect(null);
      return;
    }

    const tl = graphRef.current.screen2GraphCoords(left, top);
    const br = graphRef.current.screen2GraphCoords(right, bottom);
    const gLeft = Math.min(tl.x, br.x);
    const gRight = Math.max(tl.x, br.x);
    const gTop = Math.min(tl.y, br.y);
    const gBottom = Math.max(tl.y, br.y);

    const selected = new Set<string>();
    for (const node of filteredGraphData.nodes as any[]) {
      if (node.x == null || node.y == null) continue;
      if (node.x >= gLeft && node.x <= gRight && node.y >= gTop && node.y <= gBottom) {
        selected.add(node.id);
      }
    }

    setMultiSelected(selected);
    multiSelectedRef.current = selected;
    dragStartRef.current = null;
    setSelectionRect(null);
  }, [selectionRect, filteredGraphData]);

  const handleDeleteSelected = useCallback(() => {
    if (multiSelected.size === 0) return;
    const count = multiSelected.size;
    setConfirmModal({
      message: `Delete ${count} selected node${count > 1 ? 's' : ''}?`,
      detail: 'This cannot be undone.',
      confirmLabel: `Delete ${count}`,
      destructive: true,
      onConfirm: async () => {
        setConfirmModal(null);
        setIsDeletingSelection(true);
        const ids = Array.from(multiSelected);
        let deleted = 0;
        let failed = 0;

        for (const id of ids) {
          try {
            const res = await apiFetch(`${API_URL}/nodes/${id}`, { method: 'DELETE' });
            if (res.ok) deleted++;
            else failed++;
          } catch {
            failed++;
          }
        }

        setIsDeletingSelection(false);
        setMultiSelected(new Set());
        multiSelectedRef.current = new Set();
        fetchGraphData();

        if (failed > 0) {
          sileo.warning({ title: `Deleted ${deleted}, failed ${failed}` });
        } else {
          sileo.success({ title: `${deleted} node(s) deleted` });
        }
      },
    });
  }, [multiSelected, fetchGraphData, setConfirmModal]);

  const [bulkAnnotateStatus, setBulkAnnotateStatus] = useState<AnnotationStatus | null>(null);

  const handleAnnotateSelected = useCallback(async (status: 'confirmed' | 'needs_review' | 'false_positive') => {
    if (multiSelected.size === 0) return;
    const ids = Array.from(multiSelected);
    setBulkAnnotateStatus(null);
    let done = 0;
    await Promise.all(ids.map(async id => {
      try {
        await apiFetch(`${API_URL}/nodes/${id}/annotate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ annotation_status: status, annotation_notes: '', annotation_tags: [] }),
        });
        done++;
      } catch {
        // ignore per-node failure
      }
    }));
    sileo.success({ title: `Annotated ${done} node(s) as "${status}"` });
    fetchGraphData();
  }, [multiSelected, fetchGraphData]);

  const handleExportSubgraph = useCallback(() => {
    if (multiSelected.size === 0) return;
    const selectedNodes = filteredGraphData.nodes.filter((n: GraphNode) => multiSelected.has(n.id));
    const selectedIds = new Set(selectedNodes.map((n: GraphNode) => n.id));
    const selectedEdges = filteredGraphData.links.filter(
      (l: any) => selectedIds.has(typeof l.source === 'object' ? l.source.id : l.source) &&
                  selectedIds.has(typeof l.target === 'object' ? l.target.id : l.target)
    );

    const nodesCsv = [
      'id,label,name',
      ...selectedNodes.map((n: GraphNode) => `"${n.id}","${n.label ?? ''}","${(n.name ?? '').replace(/"/g, '""')}"`)
    ].join('\n');

    const edgesCsv = [
      'source,target,type',
      ...selectedEdges.map((l: any) => {
        const src = typeof l.source === 'object' ? l.source.id : l.source;
        const tgt = typeof l.target === 'object' ? l.target.id : l.target;
        return `"${src}","${tgt}","${l.type ?? ''}"`;
      })
    ].join('\n');

    const zip = `NODES\n${nodesCsv}\n\nEDGES\n${edgesCsv}`;
    const blob = new Blob([zip], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `subgraph-${selectedNodes.length}nodes-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 100);
    sileo.success({ title: `Exported ${selectedNodes.length} nodes, ${selectedEdges.length} edges` });
  }, [multiSelected, filteredGraphData]);

  // Exit select mode on Escape
  useEffect(() => {
    if (!selectMode) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectMode(false);
        setMultiSelected(new Set());
        multiSelectedRef.current = new Set();
        setSelectionRect(null);
        dragStartRef.current = null;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectMode]);

  // Clear selection when exiting select mode
  useEffect(() => {
    if (!selectMode) {
      setMultiSelected(new Set());
      multiSelectedRef.current = new Set();
    }
  }, [selectMode]);

  const handleGenerateEmail = async (variation: number = 0) => {
    // variation === 0: open picker — requires contextMenu node
    if (variation === 0) {
      if (!contextMenu?.node) return;
      const node = contextMenu.node;
      setContextMenu(null);
      setEmailModal({ nodeId: node.id, target: node.name, variation: 0, result: null, loading: false, error: null });
      return;
    }

    // variation > 0: user picked an angle — nodeId stored in modal state
    const nodeId = emailModal?.nodeId;
    if (!nodeId) return;
    setEmailModal(prev => prev ? { ...prev, variation, loading: true, error: null } : null);

    try {
      const res = await apiFetch(`${API_URL}/generate-email/${encodeURIComponent(nodeId)}?variation=${variation}`, {
        method: 'POST',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: 'Unknown error' }));
        setEmailModal(prev => prev ? { ...prev, loading: false, error: err.detail || 'Generation failed' } : null);
        return;
      }
      const data = await res.json();
      setEmailModal(prev => prev ? { ...prev, loading: false, result: data } : null);
    } catch (e) {
      setEmailModal(prev => prev ? { ...prev, loading: false, error: 'Network error' } : null);
    }
  };

  const handleConfirmEdit = async (name: string, properties: Record<string, string>) => {
    if (!editingNode || !name.trim()) return;

    sileo.promise(
      apiFetch(`${API_URL}/nodes/${editingNode.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, properties }),
      }).then(res => {
        if (!res.ok) throw new Error('Failed to update node');
        return res;
      }),
      {
        loading: { title: "Updating node..." },
        success: () => {
          fetchGraphData();
          setIsEditModalOpen(false);
          setEditingNode(null);
          return { title: "Node updated successfully" };
        },
        error: { title: "Failed to update node" },
      }
    );
  };

  const handleConfirmAnnotation = (data: { status: AnnotationStatus; notes: string; tags: string }) => {
    if (!annotatingNode) return;

    sileo.promise(
      apiFetch(`${API_URL}/nodes/${annotatingNode.id}/annotate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: data.status,
          notes: data.notes,
          tags: data.tags,
        }),
      }).then(res => {
        if (!res.ok) throw new Error('Failed to annotate node');
        return res;
      }),
      {
        loading: { title: "Saving annotation..." },
        success: () => {
          fetchGraphData();
          setIsAnnotationModalOpen(false);
          setAnnotatingNode(null);
          return { title: "Annotation saved" };
        },
        error: { title: "Failed to save annotation" },
      }
    );
  };

  const handleConfirmConnection = async () => {
    if (!connectingNode || !targetNode || !relationshipType) return;

    sileo.promise(
      apiFetch(`${API_URL}/relationships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: connectingNode.id,
          target: targetNode.id,
          type: relationshipType.toUpperCase().replace(/\s+/g, '_'),
        }),
      }).then(res => {
        if (!res.ok) throw new Error('Failed to create relationship');
        return res;
      }),
      {
        loading: { title: "Creating relationship..." },
        success: () => {
          fetchGraphData();
          setIsRelModalOpen(false);
          setConnectingNode(null);
          setTargetNode(null);
          return { title: "Relationship created" };
        },
        error: { title: "Failed to create connection" },
      }
    );
  };

  // ── Query Execution ──

  const handleRunQuery = async (query: string) => {
    onQueryStart?.();
    setIsRunningQuery(true);
    setQueryError(null);

    sileo.promise(
      apiFetch(`${API_URL}/run-query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      }).then(async res => {
        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.detail || 'Query failed');
        }
        const data = await res.json();
        if (data.nodes.length === 0) throw new Error('No results found for query');
        return data;
      }),
      {
        loading: { title: "Running query..." },
        success: (data) => {
          setGraphData(data);
          setTimeout(() => {
            if (graphRef.current) graphRef.current.zoomToFit(400, 50);
          }, 100);
          setIsRunningQuery(false);
          return { title: `Found ${data.nodes.length} nodes` };
        },
        error: (err) => {
          setIsRunningQuery(false);
          const msg = String(err).replace('Error: ', '');
          setQueryError(msg);
          return { title: "Query failed", description: msg };
        },
      }
    );
  };

  // ── Zoom Controls & Export ──

  const handleZoomIn = () => graphRef.current?.zoom(graphRef.current.zoom() * 1.5, 300);
  const handleZoomOut = () => graphRef.current?.zoom(graphRef.current.zoom() / 1.5, 300);
  const handleFitView = () => graphRef.current?.zoomToFit(400, 50);

  const handleExportPNG = () => {
    if (!graphRef.current) return;
    
    // Attempt to extract the canvas element from the force graph container
    const canvas = containerRef.current?.querySelector('canvas');
    if (!canvas) {
      sileo.error({ title: "Export Failed", description: "Canvas element not found" });
      return;
    }

    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `spear-graph-${new Date().toISOString().split('T')[0]}.png`;
      link.href = dataUrl;
      link.click();
      sileo.success({ title: "Export Successful", description: "Graph exported as PNG" });
    } catch (err) {
      sileo.error({ title: "Export Failed", description: String(err) });
    }
  };

  // Fullscreen toggle
  const handleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  }, []);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Close export menu on outside click (check both the dropdown portal and the button)
  useEffect(() => {
    if (!showExportMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        !exportMenuRef.current?.contains(e.target as Node) &&
        !exportButtonRef.current?.contains(e.target as Node)
      ) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, { capture: true });
    return () => document.removeEventListener('pointerdown', onPointerDown, { capture: true });
  }, [showExportMenu]);

  const handleExportData = async (fmt: 'csv' | 'gexf') => {
    setShowExportMenu(false);
    const ext = fmt === 'csv' ? 'zip' : 'gexf';
    const filename = `spear-graph-${new Date().toISOString().split('T')[0]}.${ext}`;
    sileo.promise(
      apiFetch(`${API_URL}/export-graph?format=${fmt}`)
        .then(res => {
          if (!res.ok) throw new Error('Export failed');
          return res.blob();
        })
        .then(blob => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }),
      {
        loading: { title: `Exporting as ${fmt.toUpperCase()}…` },
        success: { title: 'Export ready', description: filename },
        error: (err) => ({ title: 'Export failed', description: String(err) }),
      }
    );
  };

  const handleAnalyticsNodeHighlight = useCallback((nodeId: string) => {
    const node = graphData.nodes.find(n => n.id === nodeId);
    if (!node) return;
    setSelectedNode(node);
    selectedNodeRef.current = node;
    onNodeSelect?.(node);
    if (graphRef.current && node.x !== undefined && node.y !== undefined) {
      graphRef.current.centerAt(node.x, node.y, 500);
      graphRef.current.zoom(2.5, 500);
    }
  }, [graphData.nodes, onNodeSelect]);

  // ── Canvas Renderers ──

  const nodeCanvasObject = useCallback((node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
    const label = node.name || node.label;
    const fontSize = 12 / globalScale;
    let nodeSize: number;
    if (centralityMode) {
      const centrality = centralityMap.get(node.id) ?? 0;
      nodeSize = 4 + centrality * 20;
      if (highlightedNodes.has(node.id) || selectedNode?.id === node.id) nodeSize += 4;
    } else {
      nodeSize = highlightedNodes.has(node.id) ? 10 : 6;
    }
    const isSelected = selectedNode?.id === node.id;
    const isHighlighted = highlightedNodes.has(node.id);
    const isMultiSelected = multiSelectedRef.current.has(node.id);

    if (isMultiSelected) {
      // Pulsing red ring for multi-selected nodes
      ctx.beginPath();
      ctx.arc(node.x!, node.y!, nodeSize + 5, 0, 2 * Math.PI);
      ctx.strokeStyle = '#ff4444';
      ctx.lineWidth = 2.5 / globalScale;
      ctx.setLineDash([4 / globalScale, 3 / globalScale]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(node.x!, node.y!, nodeSize + 4, 0, 2 * Math.PI);
      ctx.fillStyle = 'rgba(255, 68, 68, 0.15)';
      ctx.fill();
    }

    // New node spawn animation (6 second expanding glow)
    const newNodeTimestamp = newNodesRef.current.get(String(node.id));
    if (newNodeTimestamp) {
      const elapsed = Date.now() - newNodeTimestamp;
      if (elapsed < 6000) {
        const progress = elapsed / 6000; // 0 -> 1
        const eased = 1 - Math.pow(progress, 2); // ease-out quad

        // Outer expanding ring 1
        const ring1Radius = nodeSize + 4 + progress * 16;
        ctx.beginPath();
        ctx.arc(node.x!, node.y!, ring1Radius, 0, 2 * Math.PI);
        ctx.strokeStyle = node.color;
        ctx.globalAlpha = eased * 0.6;
        ctx.lineWidth = 2 / globalScale;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Outer expanding ring 2 (slightly faster)
        const ring2Radius = nodeSize + 4 + progress * 26;
        ctx.beginPath();
        ctx.arc(node.x!, node.y!, ring2Radius, 0, 2 * Math.PI);
        ctx.strokeStyle = node.color;
        ctx.globalAlpha = eased * 0.3;
        ctx.lineWidth = 1.5 / globalScale;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Inner glow fill
        ctx.beginPath();
        ctx.arc(node.x!, node.y!, nodeSize + 2, 0, 2 * Math.PI);
        ctx.fillStyle = node.color;
        ctx.globalAlpha = eased * 0.25;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    if (isHighlighted || isSelected) {
      ctx.beginPath();
      ctx.arc(node.x!, node.y!, nodeSize + 4, 0, 2 * Math.PI);
      ctx.fillStyle = `${node.color}40`;
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(node.x!, node.y!, nodeSize, 0, 2 * Math.PI);
    ctx.fillStyle = node.color;
    ctx.fill();

    // Annotation badge — iOS-style dot at top-right corner of the node
    const annotationStatus = node.properties?.annotation_status as string | undefined;
    if (annotationStatus && ANNOTATION_COLORS[annotationStatus]) {
      const aColor = ANNOTATION_COLORS[annotationStatus];
      const isLight = resolvedTheme === 'light' || theme === 'light';

      // Badge position: 45° top-right, sitting on the node edge
      const badgeR = Math.max(2.8, Math.min(4.5, nodeSize * 0.52));
      const dist = nodeSize + badgeR * 0.55;
      const bx = node.x! + dist * Math.cos(-Math.PI / 4);
      const by = node.y! + dist * Math.sin(-Math.PI / 4);

      // Dark separator ring — creates crisp gap between badge and node (Apple gap)
      ctx.beginPath();
      ctx.arc(bx, by, badgeR + 1.2 / globalScale, 0, 2 * Math.PI);
      ctx.fillStyle = isLight ? '#e8e8ed' : '#0a0a0a';
      ctx.fill();

      // Filled badge
      ctx.beginPath();
      ctx.arc(bx, by, badgeR, 0, 2 * Math.PI);
      ctx.fillStyle = aColor;
      ctx.fill();

      // needs_review: hollow center → ring badge (conveys "pending" vs "resolved")
      if (annotationStatus === 'needs_review') {
        ctx.beginPath();
        ctx.arc(bx, by, badgeR * 0.45, 0, 2 * Math.PI);
        ctx.fillStyle = isLight ? '#e8e8ed' : '#0a0a0a';
        ctx.fill();
      }
    }

    if (isSelected) {
      ctx.strokeStyle = resolvedTheme === 'light' || theme === 'light' ? '#000000' : '#ffffff';
      ctx.lineWidth = 2 / globalScale;
      ctx.stroke();
    }

    if (showLabels) {
      // Smart label LOD: when many nodes, only show labels for important/nearby nodes at low zoom
      const nodeCount = filteredGraphData.nodes.length;
      const showThisLabel = (() => {
        if (globalScale > 1.2) return true; // zoomed in enough — show all
        if (isSelected || isHighlighted) return true; // always show selected/searched
        if (node.label === 'Person') return globalScale > 0.3; // Person always visible unless very far
        if (nodeCount > 100 && globalScale < 0.7) return false; // too many + zoomed out
        if (nodeCount > 60 && globalScale < 0.5) return false;
        return globalScale > 0.5;
      })();

      if (showThisLabel) {
        ctx.font = `${fontSize}px JetBrains Mono, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const isLight = resolvedTheme === 'light' || theme === 'light';
        ctx.fillStyle = isHighlighted
          ? (isLight ? '#000000' : '#ffffff')
          : (isLight ? '#333333' : '#cccccc');
        ctx.fillText(label, node.x!, node.y! + nodeSize + 2);
      }
    }
  }, [highlightedNodes, selectedNode, theme, resolvedTheme, centralityMode, centralityMap, graphData, showLabels, filteredGraphData, multiSelected]);

  const linkCanvasObject = useCallback((link: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
    const start = link.source;
    const end = link.target;
    const isLight = resolvedTheme === 'light' || theme === 'light';
    const linkColor = isLight ? '#c0c0c8' : '#3a3a4a';
    const labelColor = isLight ? '#5a5a65' : '#86868b';

    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.strokeStyle = linkColor;
    ctx.lineWidth = 1 / globalScale;
    ctx.stroke();

    const arrowLength = 8 / globalScale;
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const endX = end.x - 10 * Math.cos(angle);
    const endY = end.y - 10 * Math.sin(angle);

    ctx.beginPath();
    ctx.moveTo(endX, endY);
    ctx.lineTo(endX - arrowLength * Math.cos(angle - Math.PI / 6), endY - arrowLength * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(endX - arrowLength * Math.cos(angle + Math.PI / 6), endY - arrowLength * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fillStyle = linkColor;
    ctx.fill();

    if (globalScale > 1) {
      const midX = (start.x + end.x) / 2;
      const midY = (start.y + end.y) / 2;
      ctx.font = `${8 / globalScale}px JetBrains Mono, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = labelColor;
      ctx.fillText(link.type, midX, midY);
    }
  }, [theme, resolvedTheme]);

  // ── Render ──

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-spear-bg-dark rounded-lg overflow-hidden flex"
    >
      {/* Main Graph Area */}
      <div className="flex-1 relative h-full">
        {/* Graph Controls */}
        <div
          className={`absolute right-4 z-10 flex flex-col gap-2 transition-all duration-300 ${showQueryPanel || showAnalyticsPanel ? 'top-24' : 'top-4'}`}
          style={{ maxHeight: 'calc(100% - 2rem)', overflowY: 'auto', scrollbarWidth: 'none' }}
        >
          <ToolbarButton
            onClick={() => {
              const newState = !showQueryPanel;
              setShowQueryPanel(newState);
              if (newState) { setShowAnalyticsPanel(false); onQueryStart?.(); }
            }}
            title="Toggle Query Panel"
            active={showQueryPanel}
          >
            <Database size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => {
              const newState = !showAnalyticsPanel;
              setShowAnalyticsPanel(newState);
              if (newState) setShowQueryPanel(false);
            }}
            title="Toggle Analytics Panel"
            active={showAnalyticsPanel}
          >
            <BarChart2 size={18} />
          </ToolbarButton>
          <ToolbarButton onClick={() => setShowMinimap(v => !v)} title="Toggle Minimap" active={showMinimap}>
            <MapIcon size={18} />
          </ToolbarButton>
          <div className="h-2" />
          <ToolbarButton onClick={handleZoomIn} title="Zoom In">
            <ZoomIn size={18} />
          </ToolbarButton>
          <ToolbarButton onClick={handleZoomOut} title="Zoom Out">
            <ZoomOut size={18} />
          </ToolbarButton>
          <ToolbarButton onClick={handleFitView} title="Fit View">
            <Maximize2 size={18} />
          </ToolbarButton>
          <ToolbarButton onClick={handleExportPNG} title="Export as PNG" hoverColor="cyan">
            <Download size={18} />
          </ToolbarButton>
          {/* Export Data dropdown (CSV / GEXF) — dropdown renders via portal to escape overflow-y */}
          <div ref={exportButtonRef}>
            <ToolbarButton
              onClick={() => {
                if (!showExportMenu && exportButtonRef.current) {
                  const rect = exportButtonRef.current.getBoundingClientRect();
                  setExportMenuAnchor({ top: rect.top, right: window.innerWidth - rect.left + 8 });
                }
                setShowExportMenu(v => !v);
              }}
              title="Export Graph Data"
              active={showExportMenu}
              hoverColor="cyan"
            >
              <FileDown size={18} />
            </ToolbarButton>
          </div>
          <ToolbarButton onClick={fetchGraphData} title="Refresh Graph" hoverColor="green">
            <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => setShowLabels(v => !v)}
            title={showLabels ? 'Hide node labels' : 'Show node labels'}
            active={!showLabels}
            hoverColor="cyan"
          >
            <Tag size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={handleFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            hoverColor="cyan"
          >
            {isFullscreen ? <Shrink size={18} /> : <Expand size={18} />}
          </ToolbarButton>
          <div className="h-2" />
          <ToolbarButton
            onClick={() => setClusterMode(v => !v)}
            title={clusterMode ? 'Disable clustering' : 'Cluster by type'}
            active={clusterMode}
            hoverColor="cyan"
          >
            <Group size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => setSelectMode(v => !v)}
            title={selectMode ? 'Exit select mode (Esc)' : 'Drag to select nodes · Shift+click for individual selection'}
            active={selectMode}
          >
            <MousePointer2 size={18} />
          </ToolbarButton>
        </div>

        {/* Bottom-left stack: minimap + legend */}
        <div className="absolute bottom-4 left-4 z-10 flex flex-col justify-end gap-3 items-start pointer-events-none" style={{ maxWidth: '220px', maxHeight: 'calc(100% - 2rem)', overflowY: 'auto', scrollbarWidth: 'none' }}>

        {/* Minimap */}
        {showMinimap && graphData.nodes.length > 0 && (
          <div className="bg-spear-bg-card/95 backdrop-blur-md border border-spear-border rounded-xl overflow-hidden shadow-2xl w-[180px] pointer-events-auto shrink-0 mt-auto">
            <div className="flex items-center justify-between px-3 py-2 border-b border-spear-border">
              <span className="text-[10px] text-spear-text-muted font-bold tracking-[0.05em] uppercase">Overview</span>
              <button
                onClick={() => setShowMinimap(false)}
                className="text-spear-text-muted/40 hover:text-spear-red transition-colors"
              >
                <X size={12} />
              </button>
            </div>
            <div className="p-1">
              <canvas
                ref={minimapRef}
                style={{ width: '100%', height: MINIMAP_H, display: 'block', borderRadius: '4px' }}
                className="cursor-crosshair opacity-80"
                onClick={handleMinimapClick}
                title="Click to navigate"
              />
            </div>
          </div>
        )}

        {/* Legend / Node type filters */}
        <div className="bg-spear-bg-card/95 backdrop-blur-md border border-spear-border rounded-xl overflow-hidden w-[180px] shadow-2xl pointer-events-auto shrink-0">
          <button
            className="flex items-center justify-between w-full px-3 py-1.5"
            onClick={() => setShowLegend(!showLegend)}
          >
            <span className="text-[10px] text-spear-text-muted font-bold tracking-[0.05em] uppercase">Node Types</span>
            <div className="flex items-center gap-1.5">
              {(hiddenLabels.size > 0 || minConfidence > 0 || annotationFilter) && (
                <div className="w-1 h-1 rounded-full bg-spear-red animate-pulse" />
              )}
              {showLegend ? <ChevronDown size={12} className="text-spear-text-muted/40" /> : <ChevronUp size={12} className="text-spear-text-muted/40" />}
            </div>
          </button>

          {showLegend && (
            <div className="animate-in fade-in duration-200">
              {/* Node types grid */}
              <div className="px-3 pb-2">
                <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                  {Object.entries(NODE_COLORS).slice(0, -1).map(([label, color]) => {
                    const hidden = hiddenLabels.has(label);
                    return (
                      <button key={label} onClick={() => toggleLabelFilter(label)}
                        className="flex items-center gap-1.5 text-left transition-all duration-200 group overflow-hidden"
                        style={{ opacity: hidden ? 0.3 : 1 }}>
                        <div
                          className="w-1.5 h-1.5 rounded-full shrink-0 group-hover:scale-110 transition-transform"
                          style={{ backgroundColor: color }}
                        />
                        <span className={`text-[10px] text-spear-text font-medium leading-none truncate ${hidden ? 'line-through text-spear-text-muted' : ''}`}>
                          {label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="h-[1px] bg-spear-border mx-3" />

              {/* Confidence section */}
              <div className="px-3 py-2">
                <span className="text-[9px] text-spear-text-muted font-bold tracking-[0.05em] uppercase block mb-1.5">Confidence</span>
                <div className="flex gap-1">
                  {([
                    { level: 0 as const, label: 'ALL' },
                    { level: 1 as const, label: 'MED+' },
                    { level: 2 as const, label: 'HIGH' },
                  ]).map(({ level, label }) => {
                    const active = minConfidence === level;
                    return (
                      <button
                        key={level}
                        onClick={() => setMinConfidence(level)}
                        className={`flex-1 py-1 text-[9px] font-bold rounded border transition-all duration-200 flex items-center justify-center gap-1
                          ${active
                            ? 'bg-spear-bg-dark border-spear-red/50 text-spear-text shadow-sm shadow-spear-red/20'
                            : 'bg-transparent border-spear-border text-spear-text-muted hover:text-spear-text hover:border-spear-red/30'}`}
                      >
                        <div className={`w-1 h-1 rounded-full ${active ? 'bg-spear-red shadow-[0_0_5px_rgba(255,68,68,0.8)]' : 'bg-spear-text-muted/30'}`} />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Annotation filter section */}
              <div className="h-[1px] bg-spear-border mx-3" />
              <div className="px-3 py-2">
                <span className="text-[9px] text-spear-text-muted font-bold tracking-[0.05em] uppercase block mb-1.5">Annotations</span>
                <div className="grid grid-cols-2 gap-1">
                  {([
                    { value: null,              label: 'ALL',       dotColor: null,      activeColor: 'text-spear-text',  activeBorder: 'border-spear-red/50',   activeBg: 'bg-spear-bg-dark', activeDot: 'bg-spear-red shadow-[0_0_5px_rgba(255,68,68,0.8)]' },
                    { value: 'confirmed',       label: 'Confirmed', dotColor: '#00ff88', activeColor: 'text-[#00ff88]',   activeBorder: 'border-[#00ff88]/50',   activeBg: 'bg-[#00ff88]/5',   activeDot: null },
                    { value: 'needs_review',    label: 'Review',    dotColor: '#ffaa00', activeColor: 'text-[#ffaa00]',   activeBorder: 'border-[#ffaa00]/50',   activeBg: 'bg-[#ffaa00]/5',   activeDot: null },
                    { value: 'false_positive',  label: 'False +',   dotColor: '#ff4444', activeColor: 'text-spear-red',   activeBorder: 'border-spear-red/50',   activeBg: 'bg-spear-red/5',   activeDot: null },
                  ] as const).map(({ value, label, dotColor, activeColor, activeBorder, activeBg, activeDot }) => {
                    const active = annotationFilter === value;
                    return (
                      <button
                        key={String(value)}
                        onClick={() => setAnnotationFilter(value)}
                        className={`py-1 text-[9px] font-bold rounded border transition-all duration-200 flex items-center justify-center gap-1
                          ${active
                            ? `${activeBg} ${activeBorder} ${activeColor} shadow-sm`
                            : 'bg-transparent border-spear-border text-spear-text-muted hover:text-spear-text hover:border-spear-red/30'}`}
                      >
                        <div
                          className={`w-1 h-1 rounded-full shrink-0 ${active && activeDot ? activeDot : ''}`}
                          style={dotColor ? { backgroundColor: active ? dotColor : undefined, boxShadow: active ? `0 0 5px ${dotColor}99` : undefined, border: !active ? `1px solid ${dotColor}60` : 'none' } : {}}
                        />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        </div>{/* end bottom-right stack */}

        {/* Stats */}
        <div className="absolute top-4 right-20 z-10 bg-spear-bg-card/90 backdrop-blur border border-spear-border rounded-lg px-3 py-2 pointer-events-auto">
          <div className="flex gap-4 text-xs">
            <div>
              <span className="text-spear-text-muted">Nodes </span>
              <span className={`font-semibold tabular-nums ${graphData.nodes.length > 0 ? 'text-spear-neon-green' : 'text-spear-text-muted/50'}`}>
                {graphData.nodes.length}
              </span>
            </div>
            <div>
              <span className="text-spear-text-muted">Edges </span>
              <span className={`font-semibold tabular-nums ${graphData.links.length > 0 ? 'text-spear-neon-cyan' : 'text-spear-text-muted/50'}`}>
                {graphData.links.length}
              </span>
            </div>
          </div>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-spear-bg-dark/80 z-20">
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-2 border-spear-red border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-spear-text-muted tracking-wide">Loading graph data...</p>
            </div>
          </div>
        )}

        {/* Connecting Mode Indicator */}
        {connectingNode && !isRelModalOpen && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 bg-spear-bg-card/90 backdrop-blur border border-spear-neon-green rounded-full px-4 py-2 flex items-center gap-2 animate-pulse">
            <LinkIcon size={14} className="text-spear-neon-green" />
            <span className="text-xs text-spear-text">Select another node to connect with <strong>{connectingNode.name}</strong></span>
            <button onClick={() => setConnectingNode(null)} className="ml-2 hover:text-spear-red">
              <X size={14} />
            </button>
          </div>
        )}

        {/* Generate Email Modal */}
        {emailModal && (
          <GenerateEmailModal
            target={emailModal.target}
            variation={emailModal.variation}
            result={emailModal.result}
            loading={emailModal.loading}
            error={emailModal.error}
            onClose={() => setEmailModal(null)}
            onGenerate={(v) => handleGenerateEmail(v)}
          />
        )}

        {/* Modals */}
        {isRelModalOpen && connectingNode && targetNode && (
          <RelationshipModal
            sourceNode={connectingNode}
            targetNode={targetNode}
            relationshipType={relationshipType}
            onRelationshipTypeChange={setRelationshipType}
            onConfirm={handleConfirmConnection}
            onCancel={() => {
              setIsRelModalOpen(false);
              setConnectingNode(null);
              setTargetNode(null);
            }}
          />
        )}

        {isEditModalOpen && editingNode && (
          <NodeEditModal
            node={editingNode}
            onConfirm={(name, properties) => handleConfirmEdit(name, properties)}
            onCancel={() => {
              setIsEditModalOpen(false);
              setEditingNode(null);
            }}
          />
        )}

        {isAnnotationModalOpen && annotatingNode && (
          <AnnotationModal
            node={annotatingNode}
            onSave={handleConfirmAnnotation}
            onCancel={() => {
              setIsAnnotationModalOpen(false);
              setAnnotatingNode(null);
            }}
          />
        )}

        {/* Confirm Modal */}
        {confirmModal && (
          <ConfirmModal
            message={confirmModal.message}
            detail={confirmModal.detail}
            confirmLabel={confirmModal.confirmLabel}
            destructive={confirmModal.destructive}
            onConfirm={confirmModal.onConfirm}
            onCancel={() => setConfirmModal(null)}
          />
        )}

        {/* Canvas right-click: Add Node menu */}
        {canvasMenu && (
          <AddNodeMenu
            x={canvasMenu.x}
            y={canvasMenu.y}
            onSelectType={(label) => {
              setAddNodeLabel(label);
              setCanvasMenu(null);
            }}
            onClose={() => setCanvasMenu(null)}
          />
        )}

        {/* Add Node modal */}
        {addNodeLabel && (
          <AddNodeModal
            label={addNodeLabel}
            onConfirm={(name) => handleCreateNode(addNodeLabel, name)}
            onCancel={() => setAddNodeLabel(null)}
          />
        )}

        {/* Context Menu */}
        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            node={contextMenu.node}
            onRunCompletePipeline={handleRunCompletePipeline}
            onRunSearch={handleRunSearch}
            onRunDeepSearch={handleRunDeepSearch}
            onGenerateEmail={(v) => handleGenerateEmail(v)}
            onEditNode={() => {
              setEditingNode(contextMenu.node);
              setIsEditModalOpen(true);
              setContextMenu(null);
            }}
            onAnnotateNode={() => {
              setAnnotatingNode(contextMenu.node);
              setIsAnnotationModalOpen(true);
              setContextMenu(null);
            }}
            onStartConnection={() => {
              setConnectingNode(contextMenu.node);
              setContextMenu(null);
            }}
            onDeleteNode={handleDeleteNode}
          />
        )}

        {/* Graph Canvas */}
        <div className="absolute inset-0">
          {/* Empty state */}
          {!loading && graphData.nodes.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center z-[5] pointer-events-none select-none">
              <div className="relative flex items-center justify-center">
                {/* Concentric pulsing rings */}
                {[80, 140, 200].map((size, i) => (
                  <div
                    key={i}
                    className="absolute rounded-full border border-spear-text-muted/[0.07] animate-pulse"
                    style={{ width: size, height: size, animationDelay: `${i * 0.7}s`, animationDuration: '3s' }}
                  />
                ))}
                {/* Crosshair lines */}
                <div className="absolute w-px h-28 bg-gradient-to-b from-transparent via-spear-text-muted/[0.07] to-transparent" />
                <div className="absolute h-px w-28 bg-gradient-to-r from-transparent via-spear-text-muted/[0.07] to-transparent" />
                {/* Center node */}
                <div className="relative z-10 w-14 h-14 flex items-center justify-center">
                  <div className="w-9 h-9 rounded-full border border-spear-text-muted/20 bg-spear-bg-card/50 backdrop-blur-sm flex items-center justify-center">
                    <Database size={16} className="text-spear-text-muted/30" />
                  </div>
                </div>
              </div>
              <div className="text-center mt-10 space-y-1.5">
                <p className="text-sm font-medium text-spear-text-muted/40 tracking-wide">
                  Knowledge graph is empty
                </p>
                <p className="text-xs text-spear-text-muted/25 leading-relaxed">
                  Run the pipeline from the sidebar to begin mapping
                </p>
              </div>
            </div>
          )}

          {typeof window !== 'undefined' && (
            <ForceGraph2D
              ref={graphRef}
              graphData={filteredGraphData}
              width={dimensions.width - (showQueryPanel ? 300 : showAnalyticsPanel ? 300 : 0)}
              height={dimensions.height}
              backgroundColor={resolvedTheme === 'light' || theme === 'light' ? '#e8e8ed' : '#0a0a0f'}
              nodeCanvasObject={nodeCanvasObject}
              linkCanvasObject={linkCanvasObject}
              onNodeClick={handleNodeClick}
              onNodeRightClick={handleNodeRightClick}
              onBackgroundRightClick={handleBackgroundRightClick}
              onBackgroundClick={() => {
                setSelectedNode(null);
                selectedNodeRef.current = null;
                onNodeSelect?.(null);
                setContextMenu(null);
                setCanvasMenu(null);
              }}
              cooldownTicks={100}
              d3AlphaDecay={0.02}
              d3VelocityDecay={0.3}
              linkDirectionalArrowLength={6}
              linkDirectionalArrowRelPos={1}
              enableNodeDrag={!selectMode}
              enableZoomInteraction={true}
              enablePanInteraction={!selectMode}
              onZoom={handleZoom}
              onEngineStop={() => setSimulationTick(t => t + 1)}
              onNodeDragEnd={() => setSimulationTick(t => t + 1)}
            />
          )}
          {isSearchingNode && (
            <div className="absolute inset-0 z-10 pointer-events-none">
              <DotWave
                className="w-full h-full"
                expansionSpeed={150}
                dotGap={14}
                sphereRadius={120}
                dotRadiusMax={3.5}
                lightIntensity={1}
                fadeIntensity={0.85}
                centerFn={() => {
                  const ref = isSearchingNodeRef.current;
                  if (!ref || !graphRef.current) return null;
                  try {
                    return graphRef.current.graph2ScreenCoords(ref.gx, ref.gy);
                  } catch {
                    return null;
                  }
                }}
              />
            </div>
          )}

          {/* Select mode: transparent overlay to capture mouse drag */}
          {selectMode && (
            <div
              className="absolute inset-0 z-[6]"
              style={{ cursor: 'crosshair' }}
              onMouseDown={handleSelectionMouseDown}
              onMouseMove={handleSelectionMouseMove}
              onMouseUp={handleSelectionMouseUp}
              onMouseLeave={() => {
                if (dragStartRef.current) {
                  handleSelectionMouseUp();
                }
              }}
            >
              {/* Selection rectangle */}
              {selectionRect && (
                <div
                  className="absolute border-2 border-spear-red/70 pointer-events-none"
                  style={{
                    left: Math.min(selectionRect.x1, selectionRect.x2),
                    top: Math.min(selectionRect.y1, selectionRect.y2),
                    width: Math.abs(selectionRect.x2 - selectionRect.x1),
                    height: Math.abs(selectionRect.y2 - selectionRect.y1),
                    background: 'rgba(255, 68, 68, 0.08)',
                    borderStyle: 'dashed',
                  }}
                />
              )}
            </div>
          )}

          {/* Select mode banner */}
          {selectMode && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-spear-bg-card/95 backdrop-blur border border-spear-red/30 shadow-lg">
              <MousePointer2 size={14} className="text-spear-red" />
              <span className="text-xs text-spear-text-muted">
                Drag to select · <kbd className="font-mono">Shift</kbd>+click for individual
              </span>
              <span className="text-[10px] text-spear-text-muted/50 border border-spear-border rounded px-1">ESC</span>
            </div>
          )}

          {/* Floating action bar for multi-selected nodes */}
          {multiSelected.size > 0 && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-spear-bg-card/95 backdrop-blur border border-spear-red/30 shadow-2xl">
              <span className="text-sm font-semibold text-spear-text mr-1">
                <span className="text-spear-red">{multiSelected.size}</span> node{multiSelected.size > 1 ? 's' : ''} selected
              </span>

              {/* Annotate all — inline status picker */}
              {bulkAnnotateStatus === null ? (
                <button
                  onClick={() => setBulkAnnotateStatus('confirmed' as AnnotationStatus)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-spear-neon-cyan/10 text-spear-neon-cyan border border-spear-neon-cyan/20 hover:bg-spear-neon-cyan/20 transition-colors"
                  title="Annotate all selected nodes"
                >
                  <Tag size={13} />
                  Annotate
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <span className="text-[10px] text-spear-text-muted mr-1 uppercase tracking-wider">Mark as:</span>
                  {(['confirmed', 'needs_review', 'false_positive'] as const).map(s => (
                    <button
                      key={s}
                      onClick={() => handleAnnotateSelected(s)}
                      style={{ borderColor: ANNOTATION_COLORS[s] + '50', color: ANNOTATION_COLORS[s] }}
                      className="px-2 py-1 rounded text-[10px] font-semibold border hover:opacity-80 transition-opacity"
                    >
                      {s === 'confirmed' ? '✓' : s === 'needs_review' ? '?' : '✗'}
                    </button>
                  ))}
                  <button
                    onClick={() => setBulkAnnotateStatus(null)}
                    className="ml-1 text-[10px] text-spear-text-muted/60 hover:text-spear-text transition-colors"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Export subgraph */}
              <button
                onClick={handleExportSubgraph}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-500/10 text-green-400 border border-green-500/20 hover:bg-green-500/20 transition-colors"
                title="Export selected nodes as CSV"
              >
                <Share2 size={13} />
                Export
              </button>

              <button
                onClick={handleDeleteSelected}
                disabled={isDeletingSelection}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-500/15 text-red-400 border border-red-500/25 hover:bg-red-500/25 transition-colors disabled:opacity-50"
              >
                <Trash2 size={13} />
                {isDeletingSelection ? 'Deleting...' : 'Delete'}
              </button>

              <button
                onClick={() => { setMultiSelected(new Set()); multiSelectedRef.current = new Set(); setBulkAnnotateStatus(null); }}
                className="text-xs text-spear-text-muted/60 hover:text-spear-text transition-colors"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Query Panel */}
      {showQueryPanel && (
        <div className="absolute top-0 bottom-0 -right-px z-20 w-[350px] border-l border-spear-border bg-spear-bg-card shadow-2xl flex flex-col rounded-r-lg overflow-hidden">
          <QueryPanel
            customQuery={customQuery}
            onCustomQueryChange={(q) => { setCustomQuery(q); setQueryError(null); }}
            isRunningQuery={isRunningQuery}
            onRunQuery={handleRunQuery}
            onClose={() => setShowQueryPanel(false)}
            queryError={queryError}
          />
        </div>
      )}

      {/* Analytics Panel */}
      {showAnalyticsPanel && (
        <div className="absolute top-0 bottom-0 -right-px z-20 w-[350px] border-l border-spear-border bg-spear-bg-card shadow-2xl flex flex-col min-h-0 overflow-y-auto no-scrollbar rounded-r-lg">
          <GraphAnalyticsPanel
            onClose={() => setShowAnalyticsPanel(false)}
            onNodeHighlight={handleAnalyticsNodeHighlight}
            centralityMode={centralityMode}
            onCentralityModeChange={setCentralityMode}
            onDataLoaded={setCentralityMap}
          />
        </div>
      )}

      {/* Export dropdown portal — renders into document.body to escape overflow-y on toolbar */}
      {typeof window !== 'undefined' && showExportMenu && exportMenuAnchor && createPortal(
        <div
          ref={exportMenuRef}
          style={{
            position: 'fixed',
            top: exportMenuAnchor.top,
            right: exportMenuAnchor.right,
            zIndex: 9999,
            width: 168,
            borderRadius: 12,
            overflow: 'hidden',
            background: '#1c1c1e',
            border: '1px solid rgba(255,255,255,0.08)',
            boxShadow: '0 20px 48px rgba(0,0,0,0.65)',
          }}
        >
          <div className="px-3 pt-2.5 pb-1.5">
            <span className="text-[10px] font-semibold text-white/25 uppercase tracking-[0.12em]">Export As</span>
          </div>
          <div className="h-px bg-white/[0.06] mx-1 mb-1" />
          <button
            onClick={() => handleExportData('csv')}
            className="w-full text-left px-3 py-2 text-[13px] text-white/70 hover:bg-white/[0.06] transition-colors flex items-center gap-2.5"
          >
            <Table2 size={13} className="text-cyan-400 shrink-0" />
            CSV (nodes + edges)
          </button>
          <button
            onClick={() => handleExportData('gexf')}
            className="w-full text-left px-3 py-2 mb-1 text-[13px] text-white/70 hover:bg-white/[0.06] transition-colors flex items-center gap-2.5"
          >
            <Share2 size={13} className="text-purple-400 shrink-0" />
            GEXF (Gephi)
          </button>
        </div>,
        document.body
      )}
    </div>
  );
}
