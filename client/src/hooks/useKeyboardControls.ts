import { useEffect, useCallback, useRef } from 'react';
import { DroneId, LeaderDroneId, SimulationState, Target } from '../types';

interface KeyboardControlsProps {
  activeDroneId: DroneId;
  state: SimulationState;
  setState: React.Dispatch<React.SetStateAction<SimulationState>>;
  setActiveDroneId: (id: DroneId) => void;
}

export function useKeyboardControls({
  activeDroneId,
  state,
  setState,
  setActiveDroneId,
}: KeyboardControlsProps) {
  const keysRef = useRef<{ [key: string]: boolean }>({});
  const stateRef = useRef(state);
  stateRef.current = state;

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        target.isContentEditable
      )) return;
      const key = e.key.toUpperCase();
      keysRef.current[key] = true;

      if (key === 'B') {
        setState((prevState) => {
          if (!prevState.missionStarted || prevState.missionStatus !== 'ACTIVE') return prevState;
          return {
            ...prevState,
            rtbActive: true,
            drones: prevState.drones.map((drone) => !drone.isDestroyed
              ? {
                  ...drone,
                  rtbActive: true,
                  targetId: null,
                  targetLockId: null,
                  activeBeams: [],
                }
              : drone),
          };
        });
        return;
      }

      if (key === '1' || key === '2') {
        const preferredId: LeaderDroneId = key === '1' ? 'alpha-1' : 'bravo-2';
        const squadPrefix = key === '1' ? 'alpha-' : 'bravo-';
        const survivingDrones = stateRef.current.drones.filter((drone) => !drone.isDestroyed);
        const selectedDrone = survivingDrones.find((drone) => drone.id === preferredId) ??
          survivingDrones.find((drone) =>
            drone.id.startsWith(squadPrefix) && drone.role === 'LEADER'
          ) ??
          survivingDrones.find((drone) => drone.id.startsWith(squadPrefix));
        if (selectedDrone) setActiveDroneId(selectedDrone.id);
        return;
      }

      // Handle instant toggles ('M', 'R', 'F')
      setState((prevState) => {
        const drones = [...prevState.drones];
        const droneIndex = drones.findIndex((d) => d.id === activeDroneId);
        if (droneIndex === -1 || drones[droneIndex].isDestroyed) return prevState;

        const drone = { ...drones[droneIndex] };
        if (drone.role !== 'LEADER') return prevState;

        // Toggle Manual Override on 'M'
        if (key === 'M') {
          drone.flightMode = drone.flightMode === 'AUTOPILOT' ? 'MANUAL_OVERRIDE' : 'AUTOPILOT';
          if (drone.flightMode === 'MANUAL_OVERRIDE') {
            drone.targetId = null;
          }
          drones[droneIndex] = drone;
          return { ...prevState, drones };
        }

        // Resume Autopilot on 'R'
        if (key === 'R') {
          drone.flightMode = 'AUTOPILOT';
          drones[droneIndex] = drone;
          return { ...prevState, drones };
        }

        // Fire Matrix Beam on 'F'
        if (key === 'F') {
          let closestTarget: Target | null = null;
          let minDist = 400;

          for (const t of prevState.targets) {
            if (t.destroyed) continue;
            const dx = t.position.x - drone.position.x;
            const dy = t.position.y - drone.position.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < minDist) {
              minDist = dist;
              closestTarget = t;
            }
          }

          if (closestTarget) {
            drone.targetId = closestTarget.id;
            const beamId = `beam-${drone.id}-${closestTarget.id}`;
            if (!drone.activeBeams.some((b) => b.id === beamId)) {
              drone.activeBeams.push({
                id: beamId,
                droneId: drone.id,
                targetId: closestTarget.id,
                start: { x: drone.position.x, y: drone.position.y },
                end: { x: closestTarget.position.x, y: closestTarget.position.y },
                intensity: 95,
              });
            }
          }
        }

        drones[droneIndex] = drone;
        return { ...prevState, drones };
      });
    },
    [activeDroneId, setState, setActiveDroneId]
  );

  const handleKeyUp = useCallback((e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
      target.isContentEditable
    )) return;
    const key = e.key.toUpperCase();
    keysRef.current[key] = false;
  }, []);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [handleKeyDown, handleKeyUp]);

  return keysRef;
}

