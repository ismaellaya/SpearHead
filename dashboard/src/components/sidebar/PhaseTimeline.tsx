'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Target,
  CheckCircle,
  Crosshair,
  FileSearch,
  ShieldAlert,
  CheckCheck,
} from 'lucide-react';

interface PipelinePhase {
  id: number;
  name: string;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
  description: string;
}

const PHASES: PipelinePhase[] = [
  { id: 1, name: 'Reconnaissance', Icon: FileSearch, description: 'OSINT via Scout Agent' },
  { id: 2, name: 'Profiling', Icon: Target, description: 'Entity extraction via Profiler' },
  { id: 3, name: 'Attack Gen', Icon: Crosshair, description: 'Email synthesis via Attacker' },
  { id: 4, name: 'Validation', Icon: CheckCheck, description: 'Quality scoring via Reviewer' },
  { id: 5, name: 'Defense Test', Icon: ShieldAlert, description: 'Detection via SpearDetector' },
];

interface PhaseTimelineProps {
  isRunning: boolean;
  currentPhase: number;
  /** Increment to reset timing when a new run starts */
  runKey: number;
}

export function PhaseTimeline({ isRunning, currentPhase, runKey }: PhaseTimelineProps) {
  const [phaseStartTimes, setPhaseStartTimes] = useState<Record<number, number>>({});
  const [phaseEndTimes, setPhaseEndTimes] = useState<Record<number, number>>({});
  const [currentTime, setCurrentTime] = useState(Date.now());
  const prevPhaseRef = useRef(0);

  // Reset timing when a new run starts
  useEffect(() => {
    setPhaseStartTimes({});
    setPhaseEndTimes({});
    setCurrentTime(Date.now());
    prevPhaseRef.current = 0;
  }, [runKey]);

  // Track phase start/end times — handle jumps (e.g. phase 2 -> 6 in search mode)
  useEffect(() => {
    if (currentPhase <= 0) return;
    const now = Date.now();
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = currentPhase;

    // Record start time for the new phase (if within the 1-5 range)
    if (currentPhase <= PHASES.length) {
      setPhaseStartTimes(p => p[currentPhase] ? p : { ...p, [currentPhase]: now });
    }

    // Close ALL phases between prev+1 and currentPhase-1 (handles jumps)
    if (prev > 0) {
      setPhaseEndTimes(p => {
        const next = { ...p };
        const closeUpTo = Math.min(currentPhase - 1, PHASES.length);
        for (let i = prev; i <= closeUpTo; i++) {
          if (!next[i]) next[i] = now;
        }
        return next;
      });
    }
  }, [currentPhase]);

  // When pipeline stops, close ALL phases that have a start but no end
  useEffect(() => {
    if (!isRunning && currentPhase > 0) {
      const now = Date.now();
      setPhaseEndTimes(prev => {
        const next = { ...prev };
        for (let i = 1; i <= PHASES.length; i++) {
          if (phaseStartTimes[i] && !next[i]) next[i] = now;
        }
        return next;
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning]);

  // Live second-ticker for the active phase
  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [isRunning]);

  const formatTime = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className="p-4 border-b border-spear-border flex-1 overflow-auto">
      <div className="flex items-center justify-between mb-4">
        <label className="text-[10px] text-spear-text-muted uppercase tracking-widest pl-2 border-l border-spear-border">
          Pipeline
        </label>
        {isRunning && (
          <span className="flex items-center gap-1.5">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-spear-red opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-spear-red" />
            </span>
            <span className="text-[10px] text-spear-red uppercase tracking-wider">Executing</span>
          </span>
        )}
        {!isRunning && currentPhase > 0 && (
          <span className="text-[10px] text-green-400 uppercase tracking-wider">Complete</span>
        )}
      </div>

      <div className="relative">
        {PHASES.map((phase, idx) => {
          const isActive = isRunning && currentPhase === phase.id;
          const isCompleted = currentPhase > phase.id || (!isRunning && currentPhase >= phase.id && currentPhase > 0);

          const startTime = phaseStartTimes[phase.id];
          const endTime = phaseEndTimes[phase.id];
          const elapsedSeconds = (() => {
            if (isActive && startTime) return Math.floor((currentTime - startTime) / 1000);
            if (isCompleted && startTime && endTime) return Math.floor((endTime - startTime) / 1000);
            return null;
          })();

          return (
            <div key={phase.id} className="flex gap-3">
              {/* Left column: circle + connector */}
              <div className="flex flex-col items-center">
                <div
                  className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center border-2 transition-all duration-700 flex-shrink-0 ${
                    isActive
                      ? 'border-spear-red bg-spear-red/20'
                      : isCompleted
                      ? 'border-green-500/60 bg-green-500/10'
                      : 'border-spear-border/40 bg-spear-bg-card'
                  }`}
                  style={isActive ? { boxShadow: '0 0 14px rgba(220,38,38,0.5), 0 0 28px rgba(220,38,38,0.15)' } : {}}
                >
                  {isActive && <div className="absolute inset-0 rounded-full animate-ping bg-spear-red/20" />}
                  {isCompleted ? (
                    <CheckCircle size={15} className="text-green-400" />
                  ) : isActive ? (
                    <phase.Icon size={14} className="text-spear-red relative z-10" />
                  ) : (
                    <span className="text-[11px] text-spear-text-muted/40">{phase.id}</span>
                  )}
                </div>
                {idx < PHASES.length - 1 && (
                  <div className={`w-px flex-1 min-h-[1.75rem] my-0.5 transition-colors duration-700 ${
                    isCompleted ? 'bg-green-500/35' : isActive ? 'bg-spear-red/25' : 'bg-spear-border/25'
                  }`} />
                )}
              </div>

              {/* Right column: phase content */}
              <div className={`flex-1 min-w-0 ${idx < PHASES.length - 1 ? 'pb-3' : 'pb-0'}`}>
                <div className={`rounded-lg px-2.5 py-2 transition-all duration-500 ${
                  isActive ? 'bg-spear-red/5 border border-spear-red/20' : ''
                }`}>
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-xs font-semibold tracking-wide truncate transition-colors duration-500 ${
                      isActive ? 'text-spear-red' : isCompleted ? 'text-green-400' : 'text-spear-text-muted/35'
                    }`}>
                      {phase.name}
                    </span>
                    {elapsedSeconds !== null && (
                      <span className={`text-[10px] flex-shrink-0 tabular-nums ${
                        isActive ? 'text-spear-red/70' : 'text-green-400/60'
                      }`}>
                        {formatTime(elapsedSeconds)}
                      </span>
                    )}
                  </div>
                  <p className={`text-[10px] mt-0.5 transition-colors duration-500 leading-tight ${
                    isActive ? 'text-spear-text-muted/65' : isCompleted ? 'text-spear-text-muted/40' : 'text-spear-text-muted/25'
                  }`}>
                    {phase.description}
                  </p>
                  {isActive && (
                    <div className="mt-2 flex items-center gap-0.5">
                      {[...Array(7)].map((_, i) => (
                        <div
                          key={i}
                          className="h-0.5 flex-1 rounded-full bg-spear-red animate-pulse"
                          style={{ animationDelay: `${i * 0.12}s`, opacity: 0.35 + (i % 4) * 0.15 }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
