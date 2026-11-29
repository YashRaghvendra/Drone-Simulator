import React from 'react';
import { Drone } from '../types';
import { Battery, Compass, Gauge, Radio, ShieldAlert, ShieldCheck } from 'lucide-react';

interface CockpitHUDProps {
  drone: Drone;
}

export default function CockpitHUD({ drone }: CockpitHUDProps) {
  // Convert heading in radians to degrees (0 - 360)
  let headingDeg = Math.round((drone.heading * 180) / Math.PI);
  if (headingDeg < 0) headingDeg += 360;

  const batteryColor =
    drone.battery > 50 ? 'text-emerald-400' : drone.battery > 20 ? 'text-amber-400' : 'text-rose-500 animate-pulse';

  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 w-[90%] max-w-5xl bg-slate-900/90 border border-cyan-500/40 rounded-xl px-6 py-3 backdrop-blur-md shadow-2xl shadow-cyan-950/50 flex flex-wrap items-center justify-between gap-6 text-slate-200">
      {/* Active Drone & Mode */}
      <div className="flex items-center gap-3 border-r border-slate-700/60 pr-6">
        <div className="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
          {drone.flightMode === 'AUTOPILOT' ? <ShieldCheck className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5 text-amber-400" />}
        </div>
        <div>
          <div className="text-xs uppercase tracking-wider text-cyan-500 font-semibold">Active Cockpit</div>
          <div className="text-base font-bold tracking-wide flex items-center gap-2">
            {drone.id.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('-')}
            <span
              className={`text-xs px-2 py-0.5 rounded border font-mono ${
                drone.flightMode === 'AUTOPILOT'
                  ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                  : 'bg-amber-500/20 border-amber-500/40 text-amber-300'
              }`}
            >
              {drone.flightMode}
            </span>
          </div>
        </div>
      </div>

      {/* Speedometer (KTS) */}
      <div className="flex items-center gap-3 border-r border-slate-700/60 pr-6">
        <Gauge className="w-6 h-6 text-cyan-400" />
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-400">Speedometer</div>
          <div className="text-lg font-mono font-bold text-cyan-300">
            {Math.round(drone.speedKts)} <span className="text-xs text-cyan-500">KTS</span>
          </div>
        </div>
      </div>

      {/* Heading Compass */}
      <div className="flex items-center gap-3 border-r border-slate-700/60 pr-6">
        <Compass className="w-6 h-6 text-cyan-400" />
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-400">Heading</div>
          <div className="text-lg font-mono font-bold text-cyan-300">
            {headingDeg}° <span className="text-xs text-slate-500">HDG</span>
          </div>
        </div>
      </div>

      {/* Battery Gauge */}
      <div className="flex items-center gap-3 border-r border-slate-700/60 pr-6">
        <Battery className={`w-6 h-6 ${batteryColor}`} />
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-400">Power Cell</div>
          <div className={`text-lg font-mono font-bold ${batteryColor}`}>
            {Math.round(drone.battery)}%
          </div>
        </div>
      </div>

      {/* Radio Channel */}
      <div className="flex items-center gap-3">
        <Radio className="w-6 h-6 text-cyan-400 animate-pulse" />
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-400">Radio Frequency</div>
          <div className="text-lg font-mono font-bold text-cyan-300">
            CH {drone.radioChannel} <span className="text-xs text-emerald-400">SECURE</span>
          </div>
        </div>
      </div>
    </div>
  );
}
