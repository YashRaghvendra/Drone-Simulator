import React, { useEffect, useState } from 'react';
import { useGameLoop } from './hooks/useGameLoop';
import CanvasSimulation from './components/CanvasSimulation';
import CockpitHUD from './components/CockpitHUD';
import { Shield, Play, Pause, RotateCcw, Crosshair } from 'lucide-react';
import { Camera, HOME_BASE } from './types';

export default function App() {
  const [isPlaying, setIsPlaying] = useState(true);
  const assignmentMode = 'GREEDY' as const;
  const [camera, setCamera] = useState<Camera>({
    x: HOME_BASE.x,
    y: HOME_BASE.y,
    zoom: 1.15,
  });

  const {
    state,
    setState,
    resetSimulation,
    activeDroneId,
    setActiveDroneId,
    role,
    playerCount,
    remoteIsRunning,
  } = useGameLoop(isPlaying, assignmentMode);

  const activeDrone = state.drones.find((d) => d.id === activeDroneId && !d.isDestroyed);
  const cockpitDrone = activeDrone ?? (role === 'CLIENT'
    ? state.drones.find((drone) => drone.id === 'bravo-2')
    : undefined) ?? state.drones.find((drone) =>
    drone.role === 'LEADER' && !drone.isDestroyed
  ) ?? state.drones.find((drone) => !drone.isDestroyed);

  useEffect(() => {
    if (role === 'CLIENT') {
      if (activeDroneId !== 'bravo-2') setActiveDroneId('bravo-2');
      return;
    }
    if (state.drones.some((drone) =>
      drone.id === activeDroneId && !drone.isDestroyed
    )) return;
    const replacement = state.drones.find((drone) =>
      drone.role === 'LEADER' && !drone.isDestroyed
    ) ?? state.drones.find((drone) => !drone.isDestroyed);
    if (replacement) setActiveDroneId(replacement.id);
  }, [state.drones, activeDroneId, setActiveDroneId, role]);

  const simulationIsPlaying = role === 'CLIENT' ? remoteIsRunning : isPlaying;

  useEffect(() => {
    if (state.missionStatus && state.missionStatus !== 'ACTIVE') setIsPlaying(false);
  }, [state.missionStatus]);

  const handleCanvasClick = (pos: { x: number; y: number }) => {
    if (role === 'CLIENT') return;
    // Add No-Fly Zone / trap or set waypoint on click
    setState((prevState) => {
      const newNoFlyZones = [
        ...prevState.noFlyZones,
        {
          id: `nfz-${Date.now()}`,
          center: pos,
          radius: 70,
          active: true,
        },
      ];
      return { ...prevState, noFlyZones: newNoFlyZones };
    });
  };

  const startMission = () => {
    setState((previous) => ({
      ...previous,
      missionStarted: true,
      drones: previous.drones.map((drone) => !drone.isDestroyed
        ? { ...drone, isLanded: false, rtbActive: false }
        : drone),
    }));
    setIsPlaying(true);
  };

  const restartSimulation = () => {
    resetSimulation();
    setCamera({ x: HOME_BASE.x, y: HOME_BASE.y, zoom: 1.15 });
    setIsPlaying(true);
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 flex flex-col font-sans select-none">
      {/* Top Navigation & Tactical Command Bar */}
      <header className="absolute top-0 left-0 right-0 z-30 h-16 bg-slate-900/90 border-b border-cyan-500/40 px-6 backdrop-blur-md shadow-xl flex items-center justify-between text-slate-200">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-cyan-500/20 border border-cyan-500/40 text-cyan-400 shadow-lg shadow-cyan-950">
            <Shield className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-widest text-cyan-400">AEGIS ENGINE</h1>
            <p className="text-xs text-slate-400 font-mono">DAA Tactical Autonomous Drone Interceptor</p>
          </div>
          <div className="ml-3 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 font-mono">
            <span className="text-[10px] font-bold tracking-wider text-rose-300">NEUTRALIZED:</span>
            <span className="text-sm font-bold tabular-nums text-rose-100">{state.neutralizedCount}</span>
          </div>
          {role && (
            <div className="ml-1 rounded-md border border-cyan-500/25 bg-cyan-500/5 px-2.5 py-1 font-mono text-[10px] tracking-wide text-cyan-200/80">
              {role === 'HOST'
                ? playerCount > 1 ? 'HOST: ALPHA [1P] | 2-LAPTOP LINKED' : 'HOST: ALPHA [1P]'
                : 'CLIENT: BRAVO [2P]'}
            </div>
          )}
        </div>

        {/* Active Drone Selector */}
        <div className="flex items-center gap-2 bg-slate-950/80 border border-slate-800 p-1.5 rounded-xl">
          <span className="text-xs text-slate-400 font-semibold px-2 uppercase tracking-wider flex items-center gap-1">
            <Crosshair className="w-3.5 h-3.5 text-cyan-400" /> Active Drone:
          </span>
          {state.drones.filter((drone) =>
            drone.role === 'LEADER' &&
            !drone.isDestroyed &&
            (role !== 'CLIENT' || drone.id === 'bravo-2')
          ).map((leader) => {
            const isAlpha = leader.id.startsWith('alpha-');
            const label = leader.id.replace('alpha-', 'Alpha-').replace('bravo-', 'Bravo-');
            return (
              <button
                key={leader.id}
                onClick={() => setActiveDroneId(leader.id)}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  activeDroneId === leader.id
                    ? isAlpha
                      ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/30'
                      : 'bg-amber-400 text-slate-950 shadow-md shadow-amber-400/30'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Simulation Controls */}
        <div className="flex items-center gap-3">
          {role !== 'CLIENT' && !state.missionStarted && (
            <button
              type="button"
              onClick={startMission}
              className="px-5 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 border border-emerald-300/60 bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-950/40 transition-all hover:bg-emerald-300"
            >
              <Play className="w-4 h-4" /> Start Mission
            </button>
          )}
          <button
            disabled={role === 'CLIENT' || state.missionStatus !== 'ACTIVE'}
            onClick={() => setIsPlaying(!isPlaying)}
            className={`px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-2 border transition-all ${
              simulationIsPlaying
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30'
                : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30'
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {simulationIsPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {simulationIsPlaying ? 'Pause Sim' : 'Resume Sim'}
          </button>
          <button
            disabled={role === 'CLIENT'}
            onClick={restartSimulation}
            className="px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-2 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 transition-all shadow-lg shadow-rose-950/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="w-4 h-4" /> Reset Simulation
          </button>
        </div>
      </header>

      {/* Main Canvas Simulation Viewport */}
      <main className="relative flex-1 w-full h-full pt-16">
        <CanvasSimulation
          state={state}
          camera={camera}
          setCamera={setCamera}
          onCanvasClick={handleCanvasClick}
        />

        {/* HUD & Telemetry Overlays */}
        {cockpitDrone && <CockpitHUD drone={cockpitDrone} />}
      </main>

      {state.missionStatus !== 'ACTIVE' && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-slate-950/75 px-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="mission-complete-title"
            className={`w-full max-w-lg rounded-2xl border bg-slate-900/95 p-8 text-center shadow-2xl ${
              state.missionStatus === 'FAILED'
                ? 'border-rose-400/50 shadow-rose-950/70'
                : 'border-cyan-400/40 shadow-cyan-950/70'
            }`}
          >
            <div className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border text-2xl ${
              state.missionStatus === 'FAILED'
                ? 'border-rose-400/50 bg-rose-400/10 text-rose-300'
                : 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300'
            }`}>
              {state.missionStatus === 'FAILED' ? '×' : '✓'}
            </div>
            <p className={`mb-2 font-mono text-xs font-bold tracking-[0.3em] ${
              state.missionStatus === 'FAILED' ? 'text-rose-300' : 'text-cyan-300'
            }`}>
              {state.missionStatus === 'FAILED' ? 'MISSION FAILED' : 'MISSION COMPLETE'}
            </p>
            <h2 id="mission-complete-title" className="text-xl font-black tracking-wide text-slate-100 sm:text-2xl">
              {state.missionStatus === 'FAILED'
                ? 'ALL DRONES SHOT DOWN BY S-400'
                : 'MISSION COMPLETE — ALL DRONES RETURNED TO BASE'}
            </h2>
            <div className="my-7 grid grid-cols-2 gap-3 text-left">
              <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Targets Neutralized</p>
                <p className="mt-1 font-mono text-2xl font-bold text-rose-300">{state.neutralizedCount}</p>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Completion Time</p>
                <p className="mt-1 font-mono text-2xl font-bold text-cyan-300">
                  {state.missionElapsedSec.toFixed(1)}s
                </p>
              </div>
              <div className="col-span-2 rounded-xl border border-slate-700 bg-slate-950/70 p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Allocation Mode</p>
                <p className="mt-1 font-mono text-sm font-bold text-amber-300">
                  {assignmentMode === 'GREEDY' ? 'Greedy' : 'Hungarian'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={restartSimulation}
              className="w-full rounded-xl border border-cyan-300/60 bg-cyan-400 px-5 py-3 text-sm font-black tracking-widest text-slate-950 shadow-lg shadow-cyan-950/50 transition-colors hover:bg-cyan-300"
            >
              RESTART SIMULATION
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

