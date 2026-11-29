import { Drone, Target, Beam } from '../types';

export function executeGreedyAllocator(
  drones: Drone[],
  targets: Target[],
  maxRange: number = 350
): { beams: Beam[]; metrics: { greedyMs: number; greedyAllocations: number } } {
  const t0 = performance.now();

  const assignedTargetIds = new Set<string>();
  const allBeams: Beam[] = [];
  let allocationsCount = 0;

  // Filter out destroyed targets
  const activeTargets = targets.filter((t) => !t.destroyed);

  for (const drone of drones) {
    // Score each available target: Score = Value / (Distance * Risk)
    // Higher score means higher priority
    const scoredTargets: { target: Target; score: number; dist: number }[] = [];

    for (const target of activeTargets) {
      if (assignedTargetIds.has(target.id)) continue;

      const dx = target.position.x - drone.position.x;
      const dy = target.position.y - drone.position.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist <= maxRange) {
        const riskFactor = Math.max(0.1, target.risk);
        const score = target.value / (dist * riskFactor);
        scoredTargets.push({ target, score, dist });
      }
    }

    // Sort descending by score
    scoredTargets.sort((a, b) => b.score - a.score);

    // Give each drone one target per pass so allocations are shared across the swarm.
    const droneBeamLimit = 1;
    let allocatedForThisDrone = 0;

    for (const item of scoredTargets) {
      if (allocatedForThisDrone >= droneBeamLimit) break;

      assignedTargetIds.add(item.target.id);
      allBeams.push({
        id: `beam-${drone.id}-${item.target.id}`,
        droneId: drone.id,
        targetId: item.target.id,
        start: { x: drone.position.x, y: drone.position.y },
        end: { x: item.target.position.x, y: item.target.position.y },
        intensity: Math.min(100, Math.max(30, Math.round(item.score * 10))),
      });

      allocationsCount++;
      allocatedForThisDrone++;
    }
  }

  const t1 = performance.now();

  return {
    beams: allBeams,
    metrics: {
      greedyMs: Number((t1 - t0).toFixed(2)),
      greedyAllocations: allocationsCount,
    },
  };
}
