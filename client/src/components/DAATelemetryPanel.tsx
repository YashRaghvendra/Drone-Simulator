import React from 'react';
import { DAAExecutionMetrics } from '../types';
import { Activity, Cpu, Grid, ShieldAlert, Zap } from 'lucide-react';

interface DAATelemetryPanelProps {
  metrics: DAAExecutionMetrics;
  showQuadtree: boolean;
  setShowQuadtree: (show: boolean) => void;
  onClearNoFlyZones: () => void;
}

export default function DAATelemetryPanel({
  metrics,
  showQuadtree,
  setShowQuadtree,
  onClearNoFlyZones,
}: DAATelemetryPanelProps) {
  return (
    <aside className="absolute top-20 right-4 z-30 w-80 bg-slate-900/90 border border-cyan-500/40 rounded-xl p-5 backdrop-blur-md shadow-2xl shadow-cyan-950/60 text-slate-200 flex flex-col gap-5">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-700/60 pb-3">
        <div className="flex items-center gap-2 text-cyan-400 font-bold tracking-wide">
          <Activity className="w-5 h-5 animate-pulse" />
          <span>DAA TELEMETRY</span>
        </div>
        <span className="text-xs px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 font-mono">
          LIVE 60 FPS
        </span>
      </div>

      {/* Metrics List */}
      <div className="flex flex-col gap-3 font-mono text-xs">
        {/* Quadtree */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 flex flex-col gap-1">
          <div className="flex items-center justify-between text-cyan-300 font-semibold">
            <span className="flex items-center gap-1.5">
              <Grid className="w-4 h-4 text-cyan-400" /> Quadtree (D&C)
            </span>
            <span className="text-emerald-400">{metrics.quadtreeMs} ms</span>
          </div>
          <div className="text-slate-400 flex justify-between">
            <span>Indexed Nodes:</span>
            <span className="text-slate-200">{metrics.quadtreeCount} targets</span>
          </div>
        </div>

        {/* Greedy Allocator */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 flex flex-col gap-1">
          <div className="flex items-center justify-between text-cyan-300 font-semibold">
            <span className="flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-amber-400" /> Greedy Allocator
            </span>
            <span className="text-emerald-400">{metrics.greedyMs} ms</span>
          </div>
          <div className="text-slate-400 flex justify-between">
            <span>Beam Allocations:</span>
            <span className="text-slate-200">{metrics.greedyAllocations} active</span>
          </div>
        </div>

        {/* DP Pathfinder */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 flex flex-col gap-1">
          <div className="flex items-center justify-between text-cyan-300 font-semibold">
            <span className="flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-indigo-400" /> DP Pathfinder
            </span>
            <span className="text-emerald-400">{metrics.dpPathfinderMs} ms</span>
          </div>
          <div className="text-slate-400 flex justify-between">
            <span>Grid Evaluated:</span>
            <span className="text-slate-200">{metrics.dpNodesEvaluated} nodes</span>
          </div>
        </div>

        {/* Backtracking Solver */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 flex flex-col gap-1">
          <div className="flex items-center justify-between text-cyan-300 font-semibold">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-rose-400" /> Backtracking
            </span>
            <span className="text-emerald-400">{metrics.backtrackingMs} ms</span>
          </div>
          <div className="text-slate-400 flex justify-between">
            <span>Solutions / Corridors:</span>
            <span className="text-slate-200">{metrics.backtrackingSolutionsFound} paths</span>
          </div>
        </div>
      </div>

      {/* Toggles & Actions */}
      <div className="flex flex-col gap-3 pt-2 border-t border-slate-700/60">
        <label className="flex items-center justify-between cursor-pointer text-sm font-medium text-slate-300 hover:text-cyan-300 transition-colors">
          <span>Show Quadtree Grid</span>
          <input
            type="checkbox"
            checked={showQuadtree}
            onChange={(e) => setShowQuadtree(e.target.checked)}
            className="w-4 h-4 accent-cyan-500 rounded cursor-pointer"
          />
        </label>

        <button
          onClick={onClearNoFlyZones}
          className="w-full py-2 px-4 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 rounded-lg font-semibold text-xs tracking-wider uppercase transition-all shadow-lg shadow-rose-950/40 flex items-center justify-center gap-2"
        >
          <ShieldAlert className="w-4 h-4" /> Clear No-Fly Traps
        </button>
      </div>
    </aside>
  );
}
