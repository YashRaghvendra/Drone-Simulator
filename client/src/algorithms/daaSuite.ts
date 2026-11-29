import {
  City,
  Drone,
  HighwayRoute,
  NoFlyZone,
  RadarDome,
  Target,
  Vector2D,
} from '../types';

function polylineLength(points: Vector2D[]): number {
  let length = 0;
  for (let index = 1; index < points.length; index++) {
    length += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y
    );
  }
  return length;
}

class DisjointSet {
  private readonly parent: number[];
  private readonly rank: number[];
  components: number;

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index);
    this.rank = Array(size).fill(0);
    this.components = size;
  }

  find(value: number): number {
    if (this.parent[value] !== value) {
      this.parent[value] = this.find(this.parent[value]);
    }
    return this.parent[value];
  }

  union(left: number, right: number): boolean {
    let leftRoot = this.find(left);
    let rightRoot = this.find(right);
    if (leftRoot === rightRoot) return false;

    if (this.rank[leftRoot] < this.rank[rightRoot]) {
      [leftRoot, rightRoot] = [rightRoot, leftRoot];
    }
    this.parent[rightRoot] = leftRoot;
    if (this.rank[leftRoot] === this.rank[rightRoot]) this.rank[leftRoot]++;
    this.components--;
    return true;
  }
}

export interface CityMSTResult {
  edges: HighwayRoute[];
  componentCount: number;
}

/** Builds a minimum spanning forest from the available city-to-city highways. */
export function computeCityMST(cities: City[], highways: HighwayRoute[]): CityMSTResult {
  const cityIndex = new Map(cities.map((city, index) => [city.id, index]));
  const candidates = highways
    .filter((route) => cityIndex.has(route.cityIds[0]) && cityIndex.has(route.cityIds[1]))
    .map((route) => ({
      route,
      weight: polylineLength(route.highwayPoints ?? route.points),
    }))
    .sort((left, right) => left.weight - right.weight);
  const sets = new DisjointSet(cities.length);
  const edges: HighwayRoute[] = [];

  for (const candidate of candidates) {
    const from = cityIndex.get(candidate.route.cityIds[0]);
    const to = cityIndex.get(candidate.route.cityIds[1]);
    if (from !== undefined && to !== undefined && sets.union(from, to)) {
      edges.push(candidate.route);
    }
  }

  return { edges, componentCount: sets.components };
}

interface RoadEdge {
  to: number;
  cost: number;
  points: Vector2D[];
}

interface HeapEntry {
  node: number;
  priority: number;
}

/** A binary min-heap used by Dijkstra's algorithm. */
class MinHeap {
  private readonly entries: HeapEntry[] = [];

  get size(): number {
    return this.entries.length;
  }

  push(entry: HeapEntry): void {
    this.entries.push(entry);
    let index = this.entries.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.entries[parent].priority <= entry.priority) break;
      this.entries[index] = this.entries[parent];
      index = parent;
    }
    this.entries[index] = entry;
  }

  pop(): HeapEntry | undefined {
    if (this.entries.length === 0) return undefined;
    const minimum = this.entries[0];
    const last = this.entries.pop()!;
    if (this.entries.length > 0) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= this.entries.length) break;
        const child = right < this.entries.length &&
          this.entries[right].priority < this.entries[left].priority
          ? right
          : left;
        if (this.entries[child].priority >= last.priority) break;
        this.entries[index] = this.entries[child];
        index = child;
      }
      this.entries[index] = last;
    }
    return minimum;
  }
}

function segmentDistance(start: Vector2D, end: Vector2D, point: Vector2D): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const projection = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, (
        (point.x - start.x) * dx + (point.y - start.y) * dy
      ) / lengthSquared));
  return Math.hypot(
    point.x - (start.x + projection * dx),
    point.y - (start.y + projection * dy)
  );
}

function roadHazardPenalty(
  points: Vector2D[],
  noFlyZones: NoFlyZone[],
  radarDomes: RadarDome[]
): number {
  let penalty = 0;
  for (let index = 1; index < points.length; index++) {
    for (const zone of noFlyZones) {
      if (zone.active && segmentDistance(points[index - 1], points[index], zone.center) < zone.radius + 100) {
        penalty += 250000;
      }
    }
    for (const dome of radarDomes) {
      if (dome.active && segmentDistance(points[index - 1], points[index], dome.position) < dome.scanRadius + 100) {
        penalty += 180000;
      }
    }
  }
  return penalty;
}

function appendPath(target: Vector2D[], next: Vector2D[]): void {
  const first = target.length > 0 && next.length > 0 &&
    Math.hypot(target[target.length - 1].x - next[0].x, target[target.length - 1].y - next[0].y) < 0.001
    ? 1
    : 0;
  target.push(...next.slice(first));
}

export interface RoadPathResult {
  waypoints: Vector2D[];
  cost: number;
}

/**
 * Routes between arbitrary positions over city centers and the highway network.
 * The short city access legs follow the rendered orthogonal street-grid pattern.
 */
export function dijkstraRoadPath(
  cities: City[],
  highways: HighwayRoute[],
  start: Vector2D,
  goal: Vector2D,
  noFlyZones: NoFlyZone[] = [],
  radarDomes: RadarDome[] = []
): RoadPathResult {
  if (cities.length === 0) return { waypoints: [start, goal], cost: Math.hypot(goal.x - start.x, goal.y - start.y) };

  const cityIndex = new Map(cities.map((city, index) => [city.id, index]));
  const adjacency: RoadEdge[][] = Array.from({ length: cities.length + 2 }, () => []);
  const startNode = cities.length;
  const goalNode = cities.length + 1;
  const addEdge = (from: number, to: number, cost: number, points: Vector2D[]) => {
    adjacency[from].push({ to, cost, points });
    adjacency[to].push({ to: from, cost, points: [...points].reverse() });
  };

  for (const route of highways) {
    const from = cityIndex.get(route.cityIds[0]);
    const to = cityIndex.get(route.cityIds[1]);
    if (from === undefined || to === undefined) continue;
    const points = route.points;
    const length = polylineLength(points);
    addEdge(from, to, length + roadHazardPenalty(points, noFlyZones, radarDomes), points);
  }

  const nearestCity = (position: Vector2D): number => {
    let nearest = 0;
    let nearestDistance = Infinity;
    for (let index = 0; index < cities.length; index++) {
      const distance = Math.hypot(
        position.x - cities[index].center.x,
        position.y - cities[index].center.y
      );
      if (distance < nearestDistance) {
        nearest = index;
        nearestDistance = distance;
      }
    }
    return nearest;
  };
  const streetConnector = (position: Vector2D, city: City): Vector2D[] => [
    position,
    { x: city.center.x, y: position.y },
    city.center,
  ];
  const startCity = nearestCity(start);
  const goalCity = nearestCity(goal);
  const startLeg = streetConnector(start, cities[startCity]);
  const goalLeg = streetConnector(goal, cities[goalCity]).reverse();
  addEdge(
    startNode,
    startCity,
    polylineLength(startLeg) + roadHazardPenalty(startLeg, noFlyZones, radarDomes),
    startLeg
  );
  addEdge(
    goalCity,
    goalNode,
    polylineLength(goalLeg) + roadHazardPenalty(goalLeg, noFlyZones, radarDomes),
    goalLeg
  );

  const distances = Array(adjacency.length).fill(Infinity) as number[];
  const previous = Array(adjacency.length).fill(-1) as number[];
  const previousEdge: Array<RoadEdge | undefined> = Array(adjacency.length).fill(undefined);
  const heap = new MinHeap();
  distances[startNode] = 0;
  heap.push({ node: startNode, priority: 0 });

  while (heap.size > 0) {
    const current = heap.pop()!;
    if (current.priority !== distances[current.node]) continue;
    if (current.node === goalNode) break;
    for (const edge of adjacency[current.node]) {
      const candidate = current.priority + edge.cost;
      if (candidate >= distances[edge.to]) continue;
      distances[edge.to] = candidate;
      previous[edge.to] = current.node;
      previousEdge[edge.to] = edge;
      heap.push({ node: edge.to, priority: candidate });
    }
  }

  if (!Number.isFinite(distances[goalNode])) {
    return { waypoints: [start, goal], cost: Math.hypot(goal.x - start.x, goal.y - start.y) };
  }
  const edges: RoadEdge[] = [];
  for (let node = goalNode; node !== startNode; node = previous[node]) {
    const edge = previousEdge[node];
    if (!edge || previous[node] < 0) break;
    edges.unshift(edge);
  }
  const waypoints = [start];
  for (const edge of edges) appendPath(waypoints, edge.points);
  appendPath(waypoints, [goal]);
  return { waypoints, cost: distances[goalNode] };
}

export interface KnapsackCandidate {
  id: string;
  priorityValue: number;
  energyCost: number;
}

export interface KnapsackResult {
  selected: KnapsackCandidate[];
  totalPriority: number;
  totalEnergy: number;
}

/** Finds the maximum-value target subset within an integer energy budget. */
export function solveTargetKnapsack(
  candidates: KnapsackCandidate[],
  capacity = 100
): KnapsackResult {
  const budget = Math.max(0, Math.floor(capacity));
  const valid = candidates.filter((item) =>
    Number.isFinite(item.priorityValue) && item.priorityValue >= 0 &&
    Number.isFinite(item.energyCost) && item.energyCost >= 0 &&
    Math.floor(item.energyCost) <= budget
  );
  const dp = Array.from({ length: valid.length + 1 }, () => Array(budget + 1).fill(0) as number[]);

  for (let itemIndex = 1; itemIndex <= valid.length; itemIndex++) {
    const item = valid[itemIndex - 1];
    const weight = Math.floor(item.energyCost);
    for (let remaining = 0; remaining <= budget; remaining++) {
      dp[itemIndex][remaining] = dp[itemIndex - 1][remaining];
      if (weight <= remaining) {
        dp[itemIndex][remaining] = Math.max(
          dp[itemIndex][remaining],
          dp[itemIndex - 1][remaining - weight] + item.priorityValue
        );
      }
    }
  }

  const selected: KnapsackCandidate[] = [];
  let remaining = budget;
  for (let itemIndex = valid.length; itemIndex > 0; itemIndex--) {
    if (dp[itemIndex][remaining] === dp[itemIndex - 1][remaining]) continue;
    const item = valid[itemIndex - 1];
    selected.push(item);
    remaining -= Math.floor(item.energyCost);
  }
  selected.reverse();
  return {
    selected,
    totalPriority: selected.reduce((total, item) => total + item.priorityValue, 0),
    totalEnergy: selected.reduce((total, item) => total + Math.floor(item.energyCost), 0),
  };
}

/** Returns the counter-clockwise Graham-scan hull, omitting interior collinear points. */
export function computeConvexHull(points: Vector2D[]): Vector2D[] {
  const sorted = points
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    .map((point) => ({ ...point }))
    .sort((left, right) => left.x - right.x || left.y - right.y)
    .filter((point, index, all) =>
      index === 0 || point.x !== all[index - 1].x || point.y !== all[index - 1].y
    );
  if (sorted.length <= 2) return sorted;

  const cross = (origin: Vector2D, a: Vector2D, b: Vector2D) =>
    (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
  const lower: Vector2D[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }
  const upper: Vector2D[] = [];
  for (let index = sorted.length - 1; index >= 0; index--) {
    const point = sorted[index];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export interface TargetAssignment {
  drone: Drone;
  target: Target;
  distance: number;
}

export interface AssignmentResult {
  assignments: TargetAssignment[];
  totalDistance: number;
}

/** Finds a minimum-distance one-to-one assignment using the O(n^3) Hungarian method. */
export function solveOptimalAssignment(drones: Drone[], targets: Target[]): AssignmentResult {
  const size = Math.max(drones.length, targets.length);
  if (size === 0) return { assignments: [], totalDistance: 0 };

  let maximumDistance = 0;
  for (const drone of drones) {
    for (const target of targets) {
      maximumDistance = Math.max(maximumDistance, Math.hypot(
        drone.position.x - target.position.x,
        drone.position.y - target.position.y
      ));
    }
  }
  const dummyCost = (maximumDistance + 1) * (size + 1);
  const costs = Array.from({ length: size + 1 }, (_, row) =>
    Array.from({ length: size + 1 }, (_, column) =>
      row === 0 || column === 0
        ? 0
        : row <= drones.length && column <= targets.length
          ? Math.hypot(
              drones[row - 1].position.x - targets[column - 1].position.x,
              drones[row - 1].position.y - targets[column - 1].position.y
            )
          : dummyCost
    )
  );
  const rowPotential = Array(size + 1).fill(0) as number[];
  const columnPotential = Array(size + 1).fill(0) as number[];
  const matchedRow = Array(size + 1).fill(0) as number[];
  const predecessorColumn = Array(size + 1).fill(0) as number[];

  for (let row = 1; row <= size; row++) {
    matchedRow[0] = row;
    let currentColumn = 0;
    const minimum = Array(size + 1).fill(Infinity) as number[];
    const used = Array(size + 1).fill(false) as boolean[];
    do {
      used[currentColumn] = true;
      const currentRow = matchedRow[currentColumn];
      let delta = Infinity;
      let nextColumn = 0;
      for (let column = 1; column <= size; column++) {
        if (used[column]) continue;
        const reducedCost = costs[currentRow][column] -
          rowPotential[currentRow] - columnPotential[column];
        if (reducedCost < minimum[column]) {
          minimum[column] = reducedCost;
          predecessorColumn[column] = currentColumn;
        }
        if (minimum[column] < delta) {
          delta = minimum[column];
          nextColumn = column;
        }
      }
      for (let column = 0; column <= size; column++) {
        if (used[column]) {
          rowPotential[matchedRow[column]] += delta;
          columnPotential[column] -= delta;
        } else {
          minimum[column] -= delta;
        }
      }
      currentColumn = nextColumn;
    } while (matchedRow[currentColumn] !== 0);

    do {
      const previousColumn = predecessorColumn[currentColumn];
      matchedRow[currentColumn] = matchedRow[previousColumn];
      currentColumn = previousColumn;
    } while (currentColumn !== 0);
  }

  const assignments: TargetAssignment[] = [];
  for (let column = 1; column <= size; column++) {
    const row = matchedRow[column];
    if (row === 0 || row > drones.length || column > targets.length) continue;
    const drone = drones[row - 1];
    const target = targets[column - 1];
    assignments.push({
      drone,
      target,
      distance: Math.hypot(
        drone.position.x - target.position.x,
        drone.position.y - target.position.y
      ),
    });
  }
  return {
    assignments,
    totalDistance: assignments.reduce((total, assignment) => total + assignment.distance, 0),
  };
}
