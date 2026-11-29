import { Vector2D, NoFlyZone } from '../types';

export function executeBacktrackingSolver(
  droneId: string,
  currentPosition: Vector2D,
  noFlyZones: NoFlyZone[]
): {
  channelAssignments: { [droneId: string]: number };
  escapeVector: Vector2D;
  metrics: { backtrackingMs: number; backtrackingSolutionsFound: number };
} {
  const t0 = performance.now();

  // (a) Graph Coloring Radio Frequency Channel Assignment for the two leaders
  // Available channels: 1, 2, 3, 4
  const availableChannels = [1, 2, 3, 4];
  const channelAssignments: { [droneId: string]: number } = {
    'alpha-1': 1,
    'bravo-2': 2,
  };

  // Simple backtracking graph coloring verification
  function isValidColor(drone: string, channel: number, currentAssignments: { [k: string]: number }): boolean {
    for (const [otherDrone, assignedCh] of Object.entries(currentAssignments)) {
      if (otherDrone !== drone && assignedCh === channel) {
        // If drones are close together, they cannot share a channel
        return false;
      }
    }
    return true;
  }

  const dronesList = ['alpha-1', 'bravo-2'];
  let solutionsFound = 0;

  function colorGraph(index: number): boolean {
    if (index === dronesList.length) {
      solutionsFound++;
      return true;
    }

    const currentDrone = dronesList[index];
    for (const channel of availableChannels) {
      if (isValidColor(currentDrone, channel, channelAssignments)) {
        channelAssignments[currentDrone] = channel;
        if (colorGraph(index + 1)) {
          return true;
        }
      }
    }
    return false;
  }

  colorGraph(0);

  // (b) Angle-step Escape-Corridor Backtracking for No-Fly Zone trap
  let escapeVector: Vector2D = { x: currentPosition.x, y: currentPosition.y };
  let trapped = false;

  for (const nfz of noFlyZones) {
    if (!nfz.active) continue;
    const dx = currentPosition.x - nfz.center.x;
    const dy = currentPosition.y - nfz.center.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < nfz.radius + 30) {
      trapped = true;
      break;
    }
  }

  if (trapped) {
    // Search angles from 0 to 360 degrees in steps of 15 degrees for an open escape path
    const step = 15;
    const escapeDist = 80;

    for (let angle = 0; angle < 360; angle += step) {
      const rad = (angle * Math.PI) / 180;
      const candidateX = currentPosition.x + Math.cos(rad) * escapeDist;
      const candidateY = currentPosition.y + Math.sin(rad) * escapeDist;

      let safe = true;
      for (const nfz of noFlyZones) {
        if (!nfz.active) continue;
        const ndx = candidateX - nfz.center.x;
        const ndy = candidateY - nfz.center.y;
        const ndist = Math.sqrt(ndx * ndx + ndy * ndy);
        if (ndist <= nfz.radius + 15) {
          safe = false;
          break;
        }
      }

      if (safe) {
        escapeVector = { x: Math.cos(rad) * 4.0, y: Math.sin(rad) * 4.0 };
        solutionsFound++;
        break;
      }
    }
  } else {
    escapeVector = { x: 0, y: 0 };
  }

  const t1 = performance.now();

  return {
    channelAssignments,
    escapeVector,
    metrics: {
      backtrackingMs: Number((t1 - t0).toFixed(2)),
      backtrackingSolutionsFound: Math.max(1, solutionsFound),
    },
  };
}
