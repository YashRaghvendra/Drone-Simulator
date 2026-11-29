import { Vector2D, RadarDome, NoFlyZone } from '../types';

interface GridNode {
  x: number;
  y: number;
  gCost: number;
  hCost: number;
  fCost: number;
  parent: GridNode | null;
  walkable: boolean;
}

export function executeDPPathfinder(
  start: Vector2D,
  goal: Vector2D,
  radarDomes: RadarDome[],
  noFlyZones: NoFlyZone[],
  mapWidth: number,
  mapHeight: number,
  gridSize: number = 40
): { waypoints: Vector2D[]; metrics: { dpPathfinderMs: number; dpNodesEvaluated: number } } {
  const t0 = performance.now();

  const cols = Math.floor(mapWidth / gridSize);
  const rows = Math.floor(mapHeight / gridSize);

  const startCol = Math.min(cols - 1, Math.max(0, Math.floor(start.x / gridSize)));
  const startRow = Math.min(rows - 1, Math.max(0, Math.floor(start.y / gridSize)));
  const goalCol = Math.min(cols - 1, Math.max(0, Math.floor(goal.x / gridSize)));
  const goalRow = Math.min(rows - 1, Math.max(0, Math.floor(goal.y / gridSize)));

  const nodes: GridNode[][] = [];
  let nodesEvaluated = 0;

  for (let r = 0; r < rows; r++) {
    nodes[r] = [];
    for (let c = 0; c < cols; c++) {
      const worldX = c * gridSize + gridSize / 2;
      const worldY = r * gridSize + gridSize / 2;

      let walkable = true;
      let penalty = 1.0;

      // Check Radar Domes (heavy penalty inside scan radius)
      for (const dome of radarDomes) {
        if (!dome.active) continue;
        const dx = worldX - dome.position.x;
        const dy = worldY - dome.position.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= dome.scanRadius) {
          penalty += Math.pow((dome.scanRadius - dist) / 10, 2) * 5.0;
        }
      }

      // Check No-Fly Zones (impassable or extremely high cost)
      for (const nfz of noFlyZones) {
        if (!nfz.active) continue;
        const dx = worldX - nfz.center.x;
        const dy = worldY - nfz.center.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= nfz.radius) {
          penalty += 50.0;
        }
      }

      nodes[r][c] = {
        x: c,
        y: r,
        gCost: Infinity,
        hCost: 0,
        fCost: Infinity,
        parent: null,
        walkable,
      };
      nodesEvaluated++;
    }
  }

  const startNode = nodes[startRow][startCol];
  const goalNode = nodes[goalRow][goalCol];

  startNode.gCost = 0;
  startNode.hCost = Math.hypot(goalCol - startCol, goalRow - startRow);
  startNode.fCost = startNode.hCost;

  const openSet: GridNode[] = [startNode];
  const closedSet = new Set<string>();

  let finalGoalNode: GridNode = startNode;
  let found = false;

  while (openSet.length > 0) {
    // Find node with lowest fCost
    let lowestIndex = 0;
    for (let i = 1; i < openSet.length; i++) {
      if (openSet[i].fCost < openSet[lowestIndex].fCost) {
        lowestIndex = i;
      }
    }

    const current = openSet.splice(lowestIndex, 1)[0];
    const key = `${current.x},${current.y}`;

    if (current.x === goalNode.x && current.y === goalNode.y) {
      finalGoalNode = current;
      found = true;
      break;
    }

    closedSet.add(key);

    const neighbors = [
      { r: current.y - 1, c: current.x, cost: 1 },
      { r: current.y + 1, c: current.x, cost: 1 },
      { r: current.y, c: current.x - 1, cost: 1 },
      { r: current.y, c: current.x + 1, cost: 1 },
      { r: current.y - 1, c: current.x - 1, cost: 1.414 },
      { r: current.y - 1, c: current.x + 1, cost: 1.414 },
      { r: current.y + 1, c: current.x - 1, cost: 1.414 },
      { r: current.y + 1, c: current.x + 1, cost: 1.414 },
    ];

    for (const n of neighbors) {
      if (n.r < 0 || n.r >= rows || n.c < 0 || n.c >= cols) continue;
      const neighbor = nodes[n.r][n.c];
      const neighborKey = `${neighbor.x},${neighbor.y}`;

      if (closedSet.has(neighborKey)) continue;

      const tentativeGCost = current.gCost + n.cost;

      let inOpen = openSet.includes(neighbor);
      if (!inOpen || tentativeGCost < neighbor.gCost) {
        neighbor.parent = current;
        neighbor.gCost = tentativeGCost;
        neighbor.hCost = Math.hypot(goalCol - neighbor.x, goalRow - neighbor.y);
        neighbor.fCost = neighbor.gCost + neighbor.hCost;

        if (!inOpen) {
          openSet.push(neighbor);
        }
      }
    }
  }

  // Backtrack waypoints
  const waypoints: Vector2D[] = [];
  let curr: GridNode | null = found ? finalGoalNode : startNode;

  while (curr !== null) {
    waypoints.unshift({
      x: curr.x * gridSize + gridSize / 2,
      y: curr.y * gridSize + gridSize / 2,
    });
    curr = curr.parent;
  }

  const t1 = performance.now();

  return {
    waypoints: waypoints.length > 0 ? waypoints : [start, goal],
    metrics: {
      dpPathfinderMs: Number((t1 - t0).toFixed(2)),
      dpNodesEvaluated: nodesEvaluated,
    },
  };

}
