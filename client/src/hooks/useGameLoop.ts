import { useState, useEffect, useRef, useCallback } from 'react';
import { SimulationState, Drone, DroneId, LeaderDroneId, Target, RadarDome, NoFlyZone, BlastParticle, DAAExecutionMetrics, Vector2D, City, HighwayRoute, WORLD_WIDTH, WORLD_HEIGHT, getBaseHelipad, ActiveBomb, ExplosionBlast, SamMissile } from '../types';
import { executeQuadtree } from '../algorithms/Quadtree';
import { executeGreedyAllocator } from '../algorithms/GreedyAllocator';
import { executeDPPathfinder } from '../algorithms/DPPathfinder';
import { executeBacktrackingSolver } from '../algorithms/BacktrackingSolver';
import {
  computeCityMST,
  computeConvexHull,
  dijkstraRoadPath,
  solveOptimalAssignment,
  solveTargetKnapsack,
} from '../algorithms/daaSuite';

const MAP_WIDTH = WORLD_WIDTH;
const MAP_HEIGHT = WORLD_HEIGHT;
const ARRIVAL_RADIUS = 18;
const ENGAGEMENT_RANGE = 350;
const CITY_ENGAGEMENT_RADIUS = 580;
const DP_GRID_CELL_SIZE = 240;
const INITIAL_HEADING = -Math.PI / 2;
const INITIAL_CONVOY_COUNT = 32;
const AUTOPILOT_CRUISE_SPEEDS: Record<DroneId, number> = {
  'alpha-1': 180 * 0.75,
  'bravo-2': 180 * 0.75,
  'alpha-2': 180 * 0.75,
  'alpha-3': 180 * 0.75,
  'alpha-4': 180 * 0.75,
  'bravo-3': 180 * 0.75,
  'bravo-4': 180 * 0.75,
  'bravo-5': 180 * 0.75,
};
const FORMATION_SLOT_INDEX: Record<DroneId, 0 | 1 | 2 | null> = {
  'alpha-1': null,
  'bravo-2': null,
  'alpha-2': 0,
  'bravo-3': 0,
  'alpha-3': 1,
  'bravo-4': 1,
  'alpha-4': 2,
  'bravo-5': 2,
};
const FORMATION_SWAY_PHASES: Record<DroneId, number> = {
  'alpha-1': 0,
  'bravo-2': 0,
  'alpha-2': 0.35,
  'bravo-3': 1.1,
  'alpha-3': 2.2,
  'bravo-4': 3.4,
  'alpha-4': 4.6,
  'bravo-5': 5.3,
};
const CITY_LAYOUT = [
  { id: 'apex-metro', name: 'APEX METRO' },
  { id: 'port-vega', name: 'PORT VEGA' },
  { id: 'ironridge', name: 'IRONRIDGE' },
  { id: 'keswick', name: 'KESWICK' },
  { id: 'kestrel-base', name: 'KESTREL BASE' },
  { id: 'solis-hub', name: 'SOLIS HUB' },
  { id: 'fort-meridian', name: 'FORT MERIDIAN' },
  { id: 'cinder-bay', name: 'CINDER BAY' },
  { id: 'northwatch', name: 'NORTHWATCH' },
  { id: 'glasshaven', name: 'GLASSHAVEN' },
  { id: 'redstone', name: 'REDSTONE' },
  { id: 'windward', name: 'WINDWARD' },
  { id: 'dawnport', name: 'DAWNPORT' },
  { id: 'highcrest', name: 'HIGHCREST' },
  { id: 'ember-falls', name: 'EMBER FALLS' },
  { id: 'starfall', name: 'STARFALL' },
];
const CITY_MIN_SEPARATION = 2300;
const CITY_RADIUS_MIN = 680;
const CITY_RADIUS_RANGE = 141;
const CITY_RING_INSET = 80;

function createOrganicCities(): City[] {
  let seed = 0x5EED1234;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const centers: Vector2D[] = [];
  let attempts = 0;

  while (centers.length < CITY_LAYOUT.length && attempts < 100000) {
    attempts++;
    const candidate = {
      x: 1600 + random() * (20000 - 1600),
      y: 2200 + random() * (15600 - 2200),
    };
    if (centers.every((center) =>
      Math.hypot(candidate.x - center.x, candidate.y - center.y) >= CITY_MIN_SEPARATION
    )) {
      centers.push(candidate);
    }
  }

  if (centers.length !== CITY_LAYOUT.length) {
    throw new Error(`Could not place all ${CITY_LAYOUT.length} cities with the required spacing`);
  }

  return CITY_LAYOUT.map((city, index) => ({
    ...city,
    center: centers[index],
    radius: CITY_RADIUS_MIN + ((index * 37) % CITY_RADIUS_RANGE),
  }));
}

function sampleCubicBezier(
  start: Vector2D,
  control1: Vector2D,
  control2: Vector2D,
  end: Vector2D,
  steps: number,
  includeStart: boolean
): Vector2D[] {
  const samples: Vector2D[] = [];
  const firstStep = includeStart ? 0 : 1;
  for (let step = firstStep; step <= steps; step++) {
    const t = step / steps;
    const inverse = 1 - t;
    samples.push({
      x: inverse ** 3 * start.x +
        3 * inverse ** 2 * t * control1.x +
        3 * inverse * t ** 2 * control2.x +
        t ** 3 * end.x,
      y: inverse ** 3 * start.y +
        3 * inverse ** 2 * t * control1.y +
        3 * inverse * t ** 2 * control2.y +
        t ** 3 * end.y,
    });
  }
  return samples;
}

function sampleHighwayCurve(
  start: Vector2D,
  end: Vector2D,
  edgeIndex: number,
  startDirection: Vector2D,
  endDirection: Vector2D
): Vector2D[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const normal = { x: -dy / distance, y: dx / distance };
  const side = edgeIndex % 2 === 0 ? 1 : -1;
  const bendScale = 0.12 + (edgeIndex % 4) * 0.025;
  const midpoint = {
    x: (start.x + end.x) / 2 + normal.x * distance * bendScale * side,
    y: (start.y + end.y) / 2 + normal.y * distance * bendScale * side,
  };
  const chordDirection = { x: dx / distance, y: dy / distance };
  const handle = Math.min(distance * 0.24, 1200);
  const midpointHandle = handle * 0.45;
  const firstControl1 = {
    x: start.x + startDirection.x * handle,
    y: start.y + startDirection.y * handle,
  };
  const firstControl2 = {
    x: midpoint.x - chordDirection.x * midpointHandle,
    y: midpoint.y - chordDirection.y * midpointHandle,
  };
  const secondControl1 = {
    x: midpoint.x + chordDirection.x * midpointHandle,
    y: midpoint.y + chordDirection.y * midpointHandle,
  };
  const secondControl2 = {
    x: end.x + endDirection.x * handle,
    y: end.y + endDirection.y * handle,
  };
  return [
    ...sampleCubicBezier(start, firstControl1, firstControl2, midpoint, 24, true),
    ...sampleCubicBezier(midpoint, secondControl1, secondControl2, end, 24, false),
  ].map((point) => ({
    x: Math.max(0, Math.min(21350, point.x)),
    y: Math.max(0, Math.min(MAP_HEIGHT, point.y)),
  }));
}

function getCityGate(city: City, destination: Vector2D): { point: Vector2D; direction: Vector2D } {
  const dx = destination.x - city.center.x;
  const dy = destination.y - city.center.y;
  const direction = Math.abs(dx) >= Math.abs(dy)
    ? { x: Math.sign(dx) || 1, y: 0 }
    : { x: 0, y: Math.sign(dy) || 1 };
  const distance = city.radius - CITY_RING_INSET;
  return {
    point: {
      x: city.center.x + direction.x * distance,
      y: city.center.y + direction.y * distance,
    },
    direction,
  };
}

function createHighwayNetwork(cities: City[]): HighwayRoute[] {
  const edges: Array<[number, number]> = [];
  const connected = new Set<number>([0]);

  while (connected.size < cities.length) {
    let bestEdge: [number, number] | null = null;
    let bestDistance = Infinity;
    for (const from of connected) {
      for (let to = 0; to < cities.length; to++) {
        if (connected.has(to)) continue;
        const distance = Math.hypot(
          cities[from].center.x - cities[to].center.x,
          cities[from].center.y - cities[to].center.y
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          bestEdge = [from, to];
        }
      }
    }
    if (!bestEdge) throw new Error('Could not connect all cities in the highway network');
    edges.push(bestEdge);
    connected.add(bestEdge[1]);
  }

  const edgeKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
  const includedEdges = new Set(edges.map(([a, b]) => edgeKey(a, b)));
  const nearbyPairs: Array<{ a: number; b: number; distance: number }> = [];
  for (let a = 0; a < cities.length; a++) {
    for (let b = a + 1; b < cities.length; b++) {
      if (includedEdges.has(edgeKey(a, b))) continue;
      nearbyPairs.push({
        a,
        b,
        distance: Math.hypot(
          cities[a].center.x - cities[b].center.x,
          cities[a].center.y - cities[b].center.y
        ),
      });
    }
  }
  nearbyPairs.sort((left, right) => left.distance - right.distance);
  for (const pair of nearbyPairs.slice(0, 6)) edges.push([pair.a, pair.b]);

  return edges.map(([startIndex, endIndex], edgeIndex) => {
    const start = cities[startIndex];
    const end = cities[endIndex];
    const startGate = getCityGate(start, end.center);
    const endGate = getCityGate(end, start.center);
    const highwayPoints = sampleHighwayCurve(
      startGate.point,
      endGate.point,
      edgeIndex,
      startGate.direction,
      endGate.direction
    );
    const startIntersection = {
      x: start.center.x + startGate.direction.x * (start.radius - CITY_RING_INSET) * 0.55,
      y: start.center.y + startGate.direction.y * (start.radius - CITY_RING_INSET) * 0.55,
    };
    const endIntersection = {
      x: end.center.x + endGate.direction.x * (end.radius - CITY_RING_INSET) * 0.55,
      y: end.center.y + endGate.direction.y * (end.radius - CITY_RING_INSET) * 0.55,
    };
    return {
      id: `hwy-${start.id}-${end.id}`,
      cityIds: [start.id, end.id],
      points: [
        start.center,
        startIntersection,
        ...highwayPoints,
        endIntersection,
        end.center,
      ],
      highwayPoints,
    };
  });
}

const CITIES = createOrganicCities();
const HIGHWAY_ROUTES = createHighwayNetwork(CITIES);

function getPolylineLength(points: Vector2D[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(
      points[i].x - points[i - 1].x,
      points[i].y - points[i - 1].y
    );
  }
  return length;
}

function getRouteLength(route: HighwayRoute): number {
  return getPolylineLength(route.points);
}

function getPolylinePoint(points: Vector2D[], distance: number): { position: Vector2D; direction: Vector2D } {
  let remaining = distance;
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1];
    const end = points[i];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const segmentLength = Math.hypot(dx, dy);
    if (remaining <= segmentLength || i === points.length - 1) {
      const progress = segmentLength > 0 ? Math.min(1, remaining / segmentLength) : 0;
      return {
        position: { x: start.x + dx * progress, y: start.y + dy * progress },
        direction: segmentLength > 0 ? { x: dx / segmentLength, y: dy / segmentLength } : { x: 1, y: 0 },
      };
    }
    remaining -= segmentLength;
  }
  return { position: points[points.length - 1], direction: { x: 1, y: 0 } };
}

function getRoutePoint(route: HighwayRoute, distance: number): { position: Vector2D; direction: Vector2D } {
  return getPolylinePoint(route.points, distance);
}

const RADAR_SITE_LAYOUT = [
  { routeIndex: 0, progress: 0.42, offset: 360, scanRadius: 380 },
  { routeIndex: 1, progress: 0.58, offset: 420, scanRadius: 420 },
  { routeIndex: 2, progress: 0.36, offset: 340, scanRadius: 390 },
  { routeIndex: 3, progress: 0.64, offset: 390, scanRadius: 410 },
  { routeIndex: 4, progress: 0.48, offset: 330, scanRadius: 360 },
  { routeIndex: 5, progress: 0.55, offset: 410, scanRadius: 400 },
  { routeIndex: 6, progress: 0.44, offset: 370, scanRadius: 390 },
  { routeIndex: 7, progress: 0.61, offset: 350, scanRadius: 380 },
  { routeIndex: 8, progress: 0.39, offset: 430, scanRadius: 430 },
  { routeIndex: 9, progress: 0.52, offset: 320, scanRadius: 400 },
  { routeIndex: 10, progress: 0.46, offset: 400, scanRadius: 390 },
  { routeIndex: 11, progress: 0.57, offset: 360, scanRadius: 420 },
  { routeIndex: 12, progress: 0.41, offset: 380, scanRadius: 370 },
  { routeIndex: 13, progress: 0.63, offset: 340, scanRadius: 410 },
];
const RADAR_SITES = RADAR_SITE_LAYOUT.map((site, index) => {
  const route = HIGHWAY_ROUTES[site.routeIndex];
  const routePoint = getRoutePoint(route, getRouteLength(route) * site.progress);
  const side = index % 2 === 0 ? 1 : -1;
  const rawX = routePoint.position.x - routePoint.direction.y * site.offset * side;
  const y = routePoint.position.y + routePoint.direction.x * site.offset * side;
  const radarX = y - site.scanRadius <= 6800 && rawX + site.scanRadius >= 21500
    ? 21500 - site.scanRadius - 150
    : Math.min(21499, rawX);
  return {
    id: `radar-${index + 1}`,
    position: {
      x: Math.max(100, radarX),
      y: Math.max(100, Math.min(MAP_HEIGHT - 100, y)),
    },
    scanRadius: site.scanRadius,
    sweepAngle: index * Math.PI / 7,
  };
});

function createConvoys(): Target[] {
  const alphaCity = CITIES[0];
  const bravoCity = CITIES.reduce((farthest, city) =>
    Math.hypot(city.center.x - alphaCity.center.x, city.center.y - alphaCity.center.y) >
      Math.hypot(farthest.center.x - alphaCity.center.x, farthest.center.y - alphaCity.center.y)
      ? city
      : farthest
  );
  const placements: Array<{
    route: HighwayRoute;
    routeProgress: number;
    routeDirection: 1 | -1;
  }> = [];

  for (const city of [alphaCity, bravoCity]) {
    const incidentRoutes = HIGHWAY_ROUTES.filter((route) => route.cityIds.includes(city.id)).slice(0, 2);
    for (const route of incidentRoutes) {
      const isStartCity = route.cityIds[0] === city.id;
      const cityLegLength = city.radius - CITY_RING_INSET;
      for (const [slot, fraction] of [0.18, 0.55].entries()) {
        placements.push({
          route,
          routeProgress: isStartCity
            ? cityLegLength * fraction
            : getRouteLength(route) - cityLegLength * fraction,
          routeDirection: (slot === 0) === isStartCity ? 1 : -1,
        });
      }
    }
  }

  const remainingCount = INITIAL_CONVOY_COUNT - placements.length;
  const slotsPerRoute = Math.ceil(remainingCount / HIGHWAY_ROUTES.length);
  for (let index = 0; index < remainingCount; index++) {
    const route = HIGHWAY_ROUTES[index % HIGHWAY_ROUTES.length];
    const slot = Math.floor(index / HIGHWAY_ROUTES.length);
    placements.push({
      route,
      routeProgress: getRouteLength(route) * (slot + 1) / (slotsPerRoute + 1),
      routeDirection: index % 2 === 0 ? 1 : -1,
    });
  }

  return placements.map(({ route, routeProgress, routeDirection }, index) => {
    const routeSpeed = 42 + (index % 4) * 5;
    const routePoint = getRoutePoint(route, routeProgress);
    return {
      id: `convoy-${String(index + 1).padStart(2, '0')}`,
      type: 'CONVOY',
      position: routePoint.position,
      velocity: {
        x: routePoint.direction.x * routeSpeed * routeDirection,
        y: routePoint.direction.y * routeSpeed * routeDirection,
      },
      radius: 18,
      value: 65 + (index % 5) * 7,
      risk: 0.25 + (index % 4) * 0.15,
      health: 100,
      destroyed: false,
      routeId: route.id,
      waypoints: route.points,
      routeProgress,
      routeDirection,
      routeSpeed,
    };
  });
}

function getWingmanFormationSlot(
  leader: Drone,
  wingmanId: DroneId,
  elapsed: number,
  activeRadarDomes: RadarDome[]
): Vector2D {
  const index = FORMATION_SLOT_INDEX[wingmanId];
  if (index === null) throw new Error(`Drone "${wingmanId}" has no wingman formation slot`);
  const speed = Math.hypot(leader.velocity.x, leader.velocity.y);
  const fx = speed > 0.01 ? leader.velocity.x / speed : Math.cos(leader.heading);
  const fy = speed > 0.01 ? leader.velocity.y / speed : Math.sin(leader.heading);
  const rx = -fy;
  const ry = fx;
  const leaderIsSkirtingRadar = activeRadarDomes.some((radar) =>
    Math.hypot(
      leader.position.x - radar.position.x,
      leader.position.y - radar.position.y
    ) <= radar.scanRadius + 75
  );
  if (leaderIsSkirtingRadar) {
    let slot = {
      x: leader.position.x - fx * 65 * (index + 1),
      y: leader.position.y - fy * 65 * (index + 1),
    };
    for (let pass = 0; pass < activeRadarDomes.length * 2; pass++) {
      for (const radar of activeRadarDomes) {
        const dx = slot.x - radar.position.x;
        const dy = slot.y - radar.position.y;
        const distance = Math.hypot(dx, dy);
        const safeRadius = radar.scanRadius + 18;
        if (distance >= safeRadius) continue;
        const outwardX = distance > 0.001 ? dx / distance : fx;
        const outwardY = distance > 0.001 ? dy / distance : fy;
        slot = {
          x: radar.position.x + outwardX * safeRadius,
          y: radar.position.y + outwardY * safeRadius,
        };
      }
    }
    return slot;
  }
  const forwardOffset = index === 2 ? 145 : 75;
  const lateralOffset = index === 0 ? -70 : index === 1 ? 70 : -135;
  const phase = FORMATION_SWAY_PHASES[wingmanId];
  const longitudinalSway = 4 * Math.sin(elapsed * 0.75 + phase);
  const lateralSway = 4 * Math.sin(elapsed * 0.55 + phase * 1.3);

  return {
    x: leader.position.x - fx * forwardOffset + rx * lateralOffset +
      fx * longitudinalSway + rx * lateralSway,
    y: leader.position.y - fy * forwardOffset + ry * lateralOffset +
      fy * longitudinalSway + ry * lateralSway,
  };
}

function projectWaypointOutsideNoFlyZones(
  waypoint: Vector2D,
  currentPosition: Vector2D,
  heading: number,
  zones: NoFlyZone[],
  fallbackSide: number
): Vector2D {
  let projected = { ...waypoint };
  const activeZones = zones.filter((zone) => zone.active);

  for (let pass = 0; pass < activeZones.length; pass++) {
    for (const zone of activeZones) {
      const dx = projected.x - zone.center.x;
      const dy = projected.y - zone.center.y;
      const dist = Math.hypot(dx, dy);
      const safeRadius = zone.radius + 25;
      if (dist >= safeRadius) continue;

      const radial = dist > 0.001
        ? { x: dx / dist, y: dy / dist }
        : {
            x: Math.cos(heading),
            y: Math.sin(heading),
          };
      const currentX = currentPosition.x - zone.center.x;
      const currentY = currentPosition.y - zone.center.y;
      const sideCross = currentX * radial.y - currentY * radial.x;
      const side = Math.abs(sideCross) > 0.001 ? Math.sign(sideCross) : fallbackSide;
      const tangentDistance = Math.sqrt(Math.max(0, safeRadius * safeRadius - Math.min(dist, safeRadius) ** 2));
      const tangent = { x: -radial.y * side, y: radial.x * side };

      projected = {
        x: zone.center.x + radial.x * dist + tangent.x * tangentDistance,
        y: zone.center.y + radial.y * dist + tangent.y * tangentDistance,
      };
    }
  }

  return projected;
}

interface AvoidanceObstacle {
  center: Vector2D;
  safeRadius: number;
}

function lineIntersectsCircle(start: Vector2D, end: Vector2D, center: Vector2D, radius: number): boolean {
  const segmentX = end.x - start.x;
  const segmentY = end.y - start.y;
  const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;
  if (segmentLengthSquared === 0) return false;

  const projection = Math.max(0, Math.min(1, (
    (center.x - start.x) * segmentX + (center.y - start.y) * segmentY
  ) / segmentLengthSquared));
  const closestX = start.x + projection * segmentX;
  const closestY = start.y + projection * segmentY;
  return Math.hypot(center.x - closestX, center.y - closestY) < radius;
}

function roadPathIntersectsHazard(
  points: Vector2D[],
  noFlyZones: NoFlyZone[],
  radarDomes: RadarDome[]
): boolean {
  for (let index = 1; index < points.length; index++) {
    if (noFlyZones.some((zone) =>
      zone.active && lineIntersectsCircle(points[index - 1], points[index], zone.center, zone.radius + 100)
    )) return true;
    if (radarDomes.some((dome) =>
      dome.active && lineIntersectsCircle(points[index - 1], points[index], dome.position, dome.scanRadius + 100)
    )) return true;
  }
  return false;
}

function createInitialMetrics(): DAAExecutionMetrics {
  return {
    quadtreeMs: 0,
    quadtreeCount: 0,
    greedyMs: 0,
    greedyAllocations: 0,
    dpPathfinderMs: 0,
    dpNodesEvaluated: 0,
    backtrackingMs: 0,
    backtrackingSolutionsFound: 0,
    mstMs: 0,
    mstComponents: 0,
    dijkstraMs: 0,
    knapsackMs: 0,
    knapsackPriority: 0,
    knapsackTargets: 0,
    convexHullMs: 0,
    hungarianMs: 0,
    greedyDistance: 0,
    hungarianDistance: 0,
  };
}

function getTangentialAvoidanceVelocity(
  position: Vector2D,
  goal: Vector2D,
  heading: number,
  currentVelocity: Vector2D,
  droneId: DroneId,
  obstacles: AvoidanceObstacle[],
  baseSpeed: number
): Vector2D | null {
  const goalX = goal.x - position.x;
  const goalY = goal.y - position.y;
  const goalDistance = Math.hypot(goalX, goalY);
  const desiredDirection = goalDistance > 0.001
    ? { x: goalX / goalDistance, y: goalY / goalDistance }
    : { x: Math.cos(heading), y: Math.sin(heading) };
  const velocityMagnitude = Math.hypot(currentVelocity.x, currentVelocity.y);
  const currentDirection = velocityMagnitude > 0.001
    ? { x: currentVelocity.x / velocityMagnitude, y: currentVelocity.y / velocityMagnitude }
    : desiredDirection;

  let closestObstacle: AvoidanceObstacle | null = null;
  let closestDistance = Infinity;
  for (const obstacle of obstacles) {
    const dist = Math.hypot(position.x - obstacle.center.x, position.y - obstacle.center.y);
    if (dist >= obstacle.safeRadius + 45 &&
        !lineIntersectsCircle(position, goal, obstacle.center, obstacle.safeRadius)) {
      continue;
    }
    if (dist < closestDistance) {
      closestDistance = dist;
      closestObstacle = obstacle;
    }
  }

  if (!closestObstacle) return null;

  const toCenterX = closestObstacle.center.x - position.x;
  const toCenterY = closestObstacle.center.y - position.y;
  const distance = Math.hypot(toCenterX, toCenterY);
  const toCenter = distance > 0.001
    ? { x: toCenterX / distance, y: toCenterY / distance }
    : { x: -currentDirection.x, y: -currentDirection.y };
  const tangent1 = { x: -toCenter.y, y: toCenter.x };
  const tangent2 = { x: toCenter.y, y: -toCenter.x };
  const tangent1Dot = tangent1.x * currentDirection.x + tangent1.y * currentDirection.y;
  const tangent2Dot = tangent2.x * currentDirection.x + tangent2.y * currentDirection.y;
  const tangent = tangent1Dot > tangent2Dot
    ? tangent1
    : tangent2Dot > tangent1Dot
      ? tangent2
      : droneId.startsWith('alpha') ? tangent1 : tangent2;
  const obstacleRadius = closestObstacle.safeRadius - 26;
  const weight = Math.max(0, Math.min(1, (obstacleRadius + 60 - distance) / 60));
  const blendedX = desiredDirection.x * (1 - weight) + tangent.x * weight;
  const blendedY = desiredDirection.y * (1 - weight) + tangent.y * weight;
  const blendedMagnitude = Math.hypot(blendedX, blendedY);

  return blendedMagnitude > 0.001
    ? { x: (blendedX / blendedMagnitude) * baseSpeed, y: (blendedY / blendedMagnitude) * baseSpeed }
    : { x: desiredDirection.x * baseSpeed, y: desiredDirection.y * baseSpeed };
}

function enforceNoFlyBoundary(
  position: Vector2D,
  velocity: Vector2D,
  heading: number,
  zones: NoFlyZone[]
): { position: Vector2D; velocity: Vector2D } {
  const activeZones = zones.filter((zone) => zone.active);
  let safePosition = { ...position };
  let safeVelocity = { ...velocity };

  for (let pass = 0; pass < activeZones.length * 2; pass++) {
    let adjusted = false;
    for (const zone of activeZones) {
      const dx = safePosition.x - zone.center.x;
      const dy = safePosition.y - zone.center.y;
      const dist = Math.hypot(dx, dy);
      const safeRadius = zone.radius + 14;
      if (dist >= safeRadius) continue;

      const normal = dist > 0.001
        ? { x: dx / dist, y: dy / dist }
        : { x: Math.cos(heading), y: Math.sin(heading) };
      safePosition = {
        x: zone.center.x + normal.x * safeRadius,
        y: zone.center.y + normal.y * safeRadius,
      };

      const tangent = { x: -normal.y, y: normal.x };
      const tangentVelocity = safeVelocity.x * tangent.x + safeVelocity.y * tangent.y;
      safeVelocity = {
        x: tangent.x * tangentVelocity,
        y: tangent.y * tangentVelocity,
      };
      adjusted = true;
    }
    if (!adjusted) break;
  }

  return { position: safePosition, velocity: safeVelocity };
}

type LeaderDrone = Drone & { id: LeaderDroneId; role: 'LEADER' };

function createLeader(id: LeaderDroneId, battery: number, radioChannel: number): LeaderDrone {
  const homePad = getBaseHelipad(id);
  return {
    id,
    role: 'LEADER',
    homePad,
    position: { x: homePad.x, y: homePad.y },
    velocity: { x: 0, y: 0 },
    acceleration: { x: 0, y: 0 },
    heading: INITIAL_HEADING,
    headingDeg: 270,
    speedKts: 0,
    battery,
    bombCooldown: 0,
    flightMode: 'AUTOPILOT',
    targetId: null,
    targetLockId: null,
    activeBeams: [],
    radioChannel,
    isLanded: true,
    rtbActive: false,
  };
}

function createWingman(id: Exclude<DroneId, LeaderDroneId>, leader: LeaderDrone, radioChannel: number): Drone {
  const homePad = getBaseHelipad(id);
  return {
    id,
    role: 'WINGMAN',
    squadLeaderId: leader.id,
    homePad,
    position: { x: homePad.x, y: homePad.y },
    velocity: { x: 0, y: 0 },
    acceleration: { x: 0, y: 0 },
    heading: leader.heading,
    headingDeg: leader.headingDeg,
    speedKts: 0,
    battery: 90,
    bombCooldown: 0,
    flightMode: 'AUTOPILOT',
    targetId: null,
    targetLockId: null,
    activeBeams: [],
    radioChannel,
    isLanded: true,
    rtbActive: false,
  };
}

function createInitialDrones(): Drone[] {
  const alphaLeader = createLeader('alpha-1', 95, 1);
  const bravoLeader = createLeader('bravo-2', 95, 2);

  return [
    alphaLeader,
    bravoLeader,
    createWingman('alpha-2', alphaLeader, 3),
    createWingman('bravo-3', bravoLeader, 4),
    createWingman('alpha-3', alphaLeader, 1),
    createWingman('bravo-4', bravoLeader, 2),
    createWingman('alpha-4', alphaLeader, 3),
    createWingman('bravo-5', bravoLeader, 4),
  ];
}

function promoteOrphanedSquadLeaders(drones: Drone[]): Drone[] {
  let promotedDrones = drones;
  const squads: { leaderId: LeaderDroneId; prefix: string }[] = [
    { leaderId: 'alpha-1', prefix: 'alpha-' },
    { leaderId: 'bravo-2', prefix: 'bravo-' },
  ];

  for (const squad of squads) {
    const originalLeader = promotedDrones.find((drone) => drone.id === squad.leaderId);
    if (originalLeader && !originalLeader.isDestroyed) continue;

    const livingLeader = promotedDrones.find((drone) =>
      drone.id.startsWith(squad.prefix) && drone.role === 'LEADER' && !drone.isDestroyed
    );
    if (livingLeader) continue;

    const replacement = promotedDrones.find((drone) =>
      drone.id.startsWith(squad.prefix) && drone.id !== squad.leaderId && !drone.isDestroyed
    );
    if (!replacement) continue;

    promotedDrones = promotedDrones.map((drone) => {
      if (drone.id === replacement.id) {
        return { ...drone, role: 'LEADER', squadLeaderId: undefined };
      }
      if (drone.id.startsWith(squad.prefix) && !drone.isDestroyed) {
        return { ...drone, squadLeaderId: replacement.id };
      }
      return drone;
    });
  }

  return promotedDrones;
}

function assignTargetLocks(
  drones: Drone[],
  targets: Target[],
  excludedTargetIds: Set<string>,
  mode: 'GREEDY' | 'HUNGARIAN'
): Drone[] {
  const survivingDrones = drones.filter((drone) =>
    drone.role === 'LEADER' && !drone.isDestroyed && !drone.rtbActive
  );
  const availableTargets = targets.filter((target) =>
    target.type === 'CONVOY' && !target.destroyed && !excludedTargetIds.has(target.id)
  );
  const assignedTargetIds = new Set<string>();
  const targetByDrone = new Map<DroneId, string>();
  const unassignedDrones: Drone[] = [];

  for (const drone of survivingDrones) {
    const lockId = drone.targetLockId ?? drone.targetId;
    const lockedTarget = lockId && availableTargets.find((target) => target.id === lockId);
    if (lockedTarget && !assignedTargetIds.has(lockedTarget.id)) {
      targetByDrone.set(drone.id, lockedTarget.id);
      assignedTargetIds.add(lockedTarget.id);
    } else {
      unassignedDrones.push(drone);
    }
  }

  const unclaimedTargets = availableTargets.filter((target) => !assignedTargetIds.has(target.id));
  if (mode === 'HUNGARIAN') {
    const candidates = unclaimedTargets
      .slice()
      .sort((left, right) => right.value - left.value)
      .slice(0, unassignedDrones.length);
    const result = solveOptimalAssignment(unassignedDrones, candidates);
    for (const match of result.assignments) targetByDrone.set(match.drone.id, match.target.id);
  } else {
    const result = executeGreedyAllocator(unassignedDrones, unclaimedTargets, Infinity);
    for (const beam of result.beams) {
      const drone = unassignedDrones.find((candidate) => candidate.id === beam.droneId);
      if (drone) targetByDrone.set(drone.id, beam.targetId);
    }
  }

  return drones.map((drone) => {
    const targetLockId = drone.role !== 'LEADER' || drone.isDestroyed || drone.rtbActive
      ? null
      : targetByDrone.get(drone.id) ?? null;
    return {
      ...drone,
      strikeTargetId: drone.role === 'WINGMAN' && !drone.isDestroyed && !drone.rtbActive
        ? drone.strikeTargetId ?? null
        : null,
      targetLockId,
      targetId: targetLockId,
      activeBeams: drone.role === 'LEADER' && !drone.isDestroyed ? drone.activeBeams : [],
    };
  });
}

function assignWingmanStrikeTargets(drones: Drone[], targets: Target[]): Drone[] {
  const survivingTargetIds = new Set(
    targets.filter((target) => target.type === 'CONVOY' && !target.destroyed).map((target) => target.id)
  );
  const claimedTargetIds = new Set<string>();
  for (const drone of drones) {
    if (
      drone.role === 'WINGMAN' &&
      !drone.isDestroyed &&
      drone.strikeTargetId &&
      survivingTargetIds.has(drone.strikeTargetId)
    ) {
      claimedTargetIds.add(drone.strikeTargetId);
    }
  }
  const assignments = new Map<DroneId, string>();

  for (const leader of drones) {
    if (
      leader.role !== 'LEADER' ||
      leader.isDestroyed ||
      leader.rtbActive ||
      !leader.targetLockId
    ) continue;

    const idleWingmen = drones.filter((drone) =>
      drone.role === 'WINGMAN' &&
      !drone.isDestroyed &&
      !drone.rtbActive &&
      drone.squadLeaderId === leader.id &&
      !drone.strikeTargetId
    );
    if (idleWingmen.length === 0) continue;

    const nearbyTargets = targets
      .filter((target) =>
        target.type === 'CONVOY' &&
        !target.destroyed &&
        target.id !== leader.targetLockId &&
        !claimedTargetIds.has(target.id) &&
        Math.hypot(
          target.position.x - leader.position.x,
          target.position.y - leader.position.y
        ) <= CITY_ENGAGEMENT_RADIUS
      )
      .sort((left, right) =>
        Math.hypot(
          left.position.x - leader.position.x,
          left.position.y - leader.position.y
        ) -
        Math.hypot(
          right.position.x - leader.position.x,
          right.position.y - leader.position.y
        )
      );

    for (const target of nearbyTargets) {
      if (idleWingmen.length === 0) break;
      const closestWingmanIndex = idleWingmen.reduce((bestIndex, wingman, index) => {
        const bestDistance = Math.hypot(
          idleWingmen[bestIndex].position.x - target.position.x,
          idleWingmen[bestIndex].position.y - target.position.y
        );
        const distance = Math.hypot(
          wingman.position.x - target.position.x,
          wingman.position.y - target.position.y
        );
        return distance < bestDistance ? index : bestIndex;
      }, 0);
      const [wingman] = idleWingmen.splice(closestWingmanIndex, 1);
      assignments.set(wingman.id, target.id);
      claimedTargetIds.add(target.id);
    }
  }

  return drones.map((drone) => ({
    ...drone,
    strikeTargetId: assignments.get(drone.id) ?? drone.strikeTargetId ?? null,
  }));
}

import { useKeyboardControls } from './useKeyboardControls';
export function useGameLoop(isPlaying: boolean, assignmentMode: 'GREEDY' | 'HUNGARIAN') {
  const [state, setState] = useState<SimulationState>({
    drones: createInitialDrones(),
    cities: CITIES,
    highways: HIGHWAY_ROUTES,
    targets: createConvoys(),
    activeBombs: [],
    activeSamMissiles: [],
    explosions: [],
    radarDomes: RADAR_SITES.map((radar) => ({
      ...radar,
      rotation: 0,
      active: true,
      fireCooldown: 0,
    })),
    noFlyZones: [],
    particles: [],
    metrics: createInitialMetrics(),
    algorithmOverlays: { mstEdges: [], alphaHull: [], bravoHull: [], convoyHulls: [] },
    neutralizedCount: 0,
    missionStarted: false,
    rtbActive: false,
    missionComplete: false,
    missionElapsedSec: 0,
    missionStatus: 'ACTIVE',
    gameTime: 0,
  });

  const [activeDroneId, setActiveDroneId] = useState<DroneId>('alpha-1');
  const suiteFrameRef = useRef(0);
  const assignmentModeRef = useRef(assignmentMode);

  const keysRef = useKeyboardControls({
    activeDroneId,
    state,
    setState,
    setActiveDroneId,
  });


  const stateRef = useRef(state);
  stateRef.current = state;
  const resetSimulation = useCallback(() => {
    suiteFrameRef.current = 0;
    setActiveDroneId('alpha-1');
    setState({
      drones: createInitialDrones(),
      cities: CITIES,
      highways: HIGHWAY_ROUTES,
      targets: createConvoys(),
      activeBombs: [],
      activeSamMissiles: [],
      explosions: [],
      radarDomes: RADAR_SITES.map((radar) => ({
        ...radar,
        rotation: 0,
        active: true,
        fireCooldown: 0,
      })),
      noFlyZones: [],
      particles: [],
      metrics: createInitialMetrics(),
      algorithmOverlays: { mstEdges: [], alphaHull: [], bravoHull: [], convoyHulls: [] },
      neutralizedCount: 0,
      missionStarted: false,
      rtbActive: false,
      missionComplete: false,
      missionElapsedSec: 0,
      missionStatus: 'ACTIVE',
      gameTime: 0,
    });
  }, []);

  useEffect(() => {
    if (assignmentModeRef.current === assignmentMode) return;
    assignmentModeRef.current = assignmentMode;
    setState((previous) => ({
      ...previous,
      drones: previous.drones.map((drone) => ({
        ...drone,
        targetId: null,
        targetLockId: null,
        activeBeams: [],
      })),
    }));
  }, [assignmentMode]);

  // Main simulation tick loop using requestAnimationFrame
  useEffect(() => {
    let animationFrameId: number;
    let lastTime = performance.now();

    const updateLoop = (currentTime: number) => {
      const dt = Math.min(0.05, (currentTime - lastTime) / 1000);
      lastTime = currentTime;

      if (isPlaying) {
        setState((prevState) => {
          if (prevState.missionStatus && prevState.missionStatus !== 'ACTIVE') return prevState;
          if (!prevState.missionStarted) {
            const manualDrone = prevState.drones.find((drone) =>
              drone.id === activeDroneId &&
              drone.role === 'LEADER' &&
              drone.flightMode === 'MANUAL_OVERRIDE' &&
              !drone.isDestroyed
            );
            if (!manualDrone) return prevState;

            let inputX = 0;
            let inputY = 0;
            if (keysRef.current['W'] || keysRef.current['ARROWUP']) inputY -= 1;
            if (keysRef.current['S'] || keysRef.current['ARROWDOWN']) inputY += 1;
            if (keysRef.current['A'] || keysRef.current['ARROWLEFT']) inputX -= 1;
            if (keysRef.current['D'] || keysRef.current['ARROWRIGHT']) inputX += 1;
            const hasThrust = inputX !== 0 || inputY !== 0;
            if (manualDrone.isLanded && !hasThrust) return prevState;

            let velocity = manualDrone.isLanded
              ? { x: 0, y: 0 }
              : { ...manualDrone.velocity };
            const acceleration = { x: 0, y: 0 };
            if (hasThrust) {
              const magnitude = Math.hypot(inputX, inputY);
              inputX /= magnitude;
              inputY /= magnitude;
              acceleration.x = inputX * 320;
              acceleration.y = inputY * 320;
              velocity.x += acceleration.x * dt;
              velocity.y += acceleration.y * dt;
              const speed = Math.hypot(velocity.x, velocity.y);
              if (speed > 240) {
                velocity = { x: velocity.x * 240 / speed, y: velocity.y * 240 / speed };
              }
            }

            let position = {
              x: Math.max(50, Math.min(MAP_WIDTH - 50, manualDrone.position.x + velocity.x * dt)),
              y: Math.max(50, Math.min(MAP_HEIGHT - 50, manualDrone.position.y + velocity.y * dt)),
            };
            const nearHomePad = Math.hypot(
              position.x - manualDrone.homePad.x,
              position.y - manualDrone.homePad.y
            ) <= 28;
            const isLanded = nearHomePad && !hasThrust;
            if (isLanded) {
              position = { x: manualDrone.homePad.x, y: manualDrone.homePad.y };
              velocity = { x: 0, y: 0 };
            }
            const heading = Math.hypot(velocity.x, velocity.y) > 0
              ? Math.atan2(velocity.y, velocity.x)
              : manualDrone.heading;
            const missionStarted = Math.hypot(
              position.x - manualDrone.homePad.x,
              position.y - manualDrone.homePad.y
            ) > 38;
            const drones = prevState.drones.map((drone) => {
              if (drone.id === manualDrone.id) {
                return {
                  ...drone,
                  position,
                  velocity,
                  acceleration,
                  heading,
                  headingDeg: ((heading * 180 / Math.PI) + 360) % 360,
                  speedKts: isLanded ? 0 : Math.hypot(velocity.x, velocity.y),
                  isLanded,
                };
              }
              return missionStarted && !drone.isDestroyed
                ? { ...drone, isLanded: false }
                : drone;
            });
            return { ...prevState, drones, missionStarted };
          }

          const gameTime = prevState.gameTime + dt;
          suiteFrameRef.current++;
          const shouldRunSuite = suiteFrameRef.current % 10 === 0;

          let updatedRadarDomes = prevState.radarDomes.map((radar) => ({
            ...radar,
            sweepAngle: (radar.sweepAngle + 1.2 * dt) % (Math.PI * 2),
            fireCooldown: Math.max(0, radar.fireCooldown - dt),
          }));
          const activeRadarDomes = updatedRadarDomes.filter((radar) => radar.active);
          const activeNoFlyZones = prevState.noFlyZones.filter((zone) => zone.active);
          const routeAvoidanceKey = [
            ...activeNoFlyZones.map((zone) => `nfz:${zone.id}`),
            ...activeRadarDomes.map((radar) => `radar:${radar.id}`),
          ].sort().join('|');
          let dijkstraMs = 0;

          // 1. Follow existing convoy roads, replanning only when a new hazard blocks a route.
          let updatedTargets = prevState.targets.map((t) => {
            if (t.destroyed) return t;
            if (!t.routeId || t.routeProgress === undefined) return t;
            const route = prevState.highways.find((candidate) => candidate.id === t.routeId);
            if (!route) return t;

            let waypoints = t.waypoints ?? route.points;
            let routeProgress = t.routeProgress;
            let routeDirection = t.routeDirection ?? 1;
            let avoidanceKey = t.routeAvoidanceKey ?? '';
            if (avoidanceKey !== routeAvoidanceKey) {
              if (roadPathIntersectsHazard(waypoints, activeNoFlyZones, activeRadarDomes)) {
                const destinationId = route.cityIds[routeDirection > 0 ? 1 : 0];
                const destination = prevState.cities.find((city) => city.id === destinationId);
                if (destination) {
                  const startedAt = performance.now();
                  const detour = dijkstraRoadPath(
                    prevState.cities,
                    prevState.highways,
                    t.position,
                    destination.center,
                    activeNoFlyZones,
                    activeRadarDomes
                  );
                  dijkstraMs += performance.now() - startedAt;
                  waypoints = detour.waypoints;
                  routeProgress = 0;
                  routeDirection = 1;
                }
              }
              avoidanceKey = routeAvoidanceKey;
            }
            const routeLength = getPolylineLength(waypoints);
            routeProgress += (t.routeSpeed ?? 42) * dt * routeDirection;
            if (routeProgress > routeLength) {
              routeProgress = routeLength;
              routeDirection = -1;
            } else if (routeProgress < 0) {
              routeProgress = 0;
              routeDirection = 1;
            }
            const routePoint = getPolylinePoint(waypoints, routeProgress);
            return {
              ...t,
              waypoints,
              routeAvoidanceKey: avoidanceKey,
              position: routePoint.position,
              velocity: {
                x: routePoint.direction.x * (t.routeSpeed ?? 42) * routeDirection,
                y: routePoint.direction.y * (t.routeSpeed ?? 42) * routeDirection,
              },
              routeProgress,
              routeDirection,
            };
          });

          const targetsUnderBomb = new Set(prevState.activeBombs.map((bomb) => bomb.targetId));
          const assignedDrones = prevState.rtbActive
            ? prevState.drones.map((drone) => ({
                ...drone,
                flightMode: 'AUTOPILOT' as const,
                targetId: null,
                targetLockId: null,
                strikeTargetId: null,
                activeBeams: [],
                rtbActive: !drone.isDestroyed,
              }))
            : assignTargetLocks(
                prevState.drones,
                updatedTargets,
                targetsUnderBomb,
                assignmentMode
              );
          const dronesForMovement = prevState.rtbActive
            ? assignedDrones
            : assignWingmanStrikeTargets(assignedDrones, updatedTargets);

          const avoidanceObstacles: AvoidanceObstacle[] = [
            ...activeNoFlyZones.map((zone) => ({
              center: zone.center,
              safeRadius: zone.radius + 26,
            })),
            ...activeRadarDomes.map((radar) => ({
              center: radar.position,
              safeRadius: radar.scanRadius + 26,
            })),
          ];

          let dpPathfinderMs = 0;
          let dpNodesEvaluated = 0;
          const leadersById = new Map<string, Drone>(
            dronesForMovement
              .filter((drone) => drone.role === 'LEADER' && !drone.isDestroyed)
              .map((drone): [string, Drone] => [drone.id, drone])
          );
          const originalDroneOrder = new Map(
            dronesForMovement.map((drone, index) => [drone.id, index])
          );
          const movementOrder = dronesForMovement.slice().sort((left, right) =>
            Number(right.role === 'LEADER') - Number(left.role === 'LEADER')
          );
          const pendingWingmanBombTargets = new Map<DroneId, string>();

          // 2. Update Drones (Autopilot towards targets or manual)
          let updatedDrones: Drone[] = movementOrder.map((drone) => {
            if (drone.isDestroyed) {
              return {
                ...drone,
                velocity: { x: 0, y: 0 },
                acceleration: { x: 0, y: 0 },
                targetId: null,
                targetLockId: null,
                strikeTargetId: null,
                activeBeams: [],
              };
            }
            const isWingman = drone.role === 'WINGMAN';
            const squadLeader = isWingman && drone.squadLeaderId
              ? leadersById.get(drone.squadLeaderId)
              : undefined;
            let strikeTargetId = isWingman ? drone.strikeTargetId ?? null : null;
            const isReturningToBase = prevState.rtbActive ||
              drone.rtbActive === true ||
              (isWingman && squadLeader?.isLanded === true);
            const hasManualThrust = drone.id === activeDroneId &&
              drone.flightMode === 'MANUAL_OVERRIDE' &&
              (keysRef.current['W'] || keysRef.current['ARROWUP'] ||
                keysRef.current['S'] || keysRef.current['ARROWDOWN'] ||
                keysRef.current['A'] || keysRef.current['ARROWLEFT'] ||
                keysRef.current['D'] || keysRef.current['ARROWRIGHT']);
            const homeDistance = Math.hypot(
              drone.position.x - drone.homePad.x,
              drone.position.y - drone.homePad.y
            );
            const cruiseSpeed = AUTOPILOT_CRUISE_SPEEDS[drone.id];
            const returnSpeed = isReturningToBase && homeDistance < 90
              ? cruiseSpeed * Math.max(0.25, homeDistance / 90)
              : cruiseSpeed;
            if (
              drone.isLanded &&
              !hasManualThrust &&
              (!isReturningToBase || homeDistance <= 32)
            ) {
              const stationaryDrone: Drone = {
                ...drone,
                velocity: { x: 0, y: 0 },
                acceleration: { x: 0, y: 0 },
                speedKts: 0,
                targetId: null,
                targetLockId: null,
                strikeTargetId: isWingman ? null : drone.strikeTargetId,
                activeBeams: [],
                rtbActive: isReturningToBase ? true : drone.rtbActive,
              };
              if (stationaryDrone.role === 'LEADER') {
                leadersById.set(stationaryDrone.id, stationaryDrone);
              }
              return stationaryDrone;
            }
            let targetX = drone.position.x;
            let targetY = drone.position.y;
             let velocity = { ...drone.velocity };
             let acceleration = { x: 0, y: 0 };
             let heading = drone.heading;
            const flightMode = isReturningToBase || isWingman ? 'AUTOPILOT' : drone.flightMode;

            if (flightMode === 'MANUAL_OVERRIDE' && drone.role === 'LEADER' && drone.id === activeDroneId) {
               let ix = 0;
               let iy = 0;
               if (keysRef.current['W'] || keysRef.current['ARROWUP']) iy -= 1;
               if (keysRef.current['S'] || keysRef.current['ARROWDOWN']) iy += 1;
               if (keysRef.current['A'] || keysRef.current['ARROWLEFT']) ix -= 1;
               if (keysRef.current['D'] || keysRef.current['ARROWRIGHT']) ix += 1;

               if (ix === 0 && iy === 0) {
                 // Zero drag: preserve the exact current velocity.
                 acceleration = { x: 0, y: 0 };
               } else {
                 const inputMagnitude = Math.hypot(ix, iy);
                 ix /= inputMagnitude;
                 iy /= inputMagnitude;
                 const ACCEL = 320;
                 acceleration = { x: ix * ACCEL, y: iy * ACCEL };
                 velocity = {
                   x: velocity.x + acceleration.x * dt,
                   y: velocity.y + acceleration.y * dt,
                 };

                 const speed = Math.hypot(velocity.x, velocity.y);
                 if (speed > 240) {
                   velocity = {
                     x: velocity.x * (240 / speed),
                     y: velocity.y * (240 / speed),
                   };
                 }
               }

               targetX = drone.position.x + velocity.x * dt;
               targetY = drone.position.y + velocity.y * dt;
            } else if (flightMode === 'AUTOPILOT') {
              if (isWingman) {
                let activeStrikeTarget = strikeTargetId
                  ? updatedTargets.find((target) =>
                      target.id === strikeTargetId &&
                      target.type === 'CONVOY' &&
                      !target.destroyed
                    )
                  : undefined;
                if (
                  strikeTargetId &&
                  (!squadLeader || squadLeader.isDestroyed || !activeStrikeTarget ||
                    Math.hypot(
                      activeStrikeTarget.position.x - squadLeader.position.x,
                      activeStrikeTarget.position.y - squadLeader.position.y
                    ) > 650)
                ) {
                  strikeTargetId = null;
                  activeStrikeTarget = undefined;
                }

                if (isReturningToBase) {
                  const dx = drone.homePad.x - drone.position.x;
                  const dy = drone.homePad.y - drone.position.y;
                  const distance = Math.hypot(dx, dy);
                  if (distance > 0.001) {
                    const speed = returnSpeed;
                    const step = Math.min(speed * dt, distance);
                    velocity = { x: (dx / distance) * speed, y: (dy / distance) * speed };
                    targetX = drone.position.x + (dx / distance) * step;
                    targetY = drone.position.y + (dy / distance) * step;
                  } else {
                    velocity = { x: 0, y: 0 };
                  }
                } else if (strikeTargetId && activeStrikeTarget && squadLeader) {
                  const dx = activeStrikeTarget.position.x - drone.position.x;
                  const dy = activeStrikeTarget.position.y - drone.position.y;
                  const distance = Math.hypot(dx, dy);
                  if (distance <= 48 && drone.bombCooldown <= 0) {
                    pendingWingmanBombTargets.set(drone.id, activeStrikeTarget.id);
                    strikeTargetId = null;
                  } else if (distance > 0.001) {
                    const attackSpeed = cruiseSpeed * 1.15;
                    const step = Math.min(attackSpeed * dt, distance);
                    velocity = { x: (dx / distance) * attackSpeed, y: (dy / distance) * attackSpeed };
                    targetX = drone.position.x + (dx / distance) * step;
                    targetY = drone.position.y + (dy / distance) * step;
                    heading = Math.atan2(dy, dx);
                  }
                }

                if (!isReturningToBase && !strikeTargetId) {
                  if (squadLeader && !squadLeader.isDestroyed) {
                    const slot = getWingmanFormationSlot(
                      squadLeader,
                      drone.id,
                      gameTime,
                      activeRadarDomes
                    );
                    const dx = slot.x - drone.position.x;
                    const dy = slot.y - drone.position.y;
                    const distance = Math.hypot(dx, dy);
                    const leaderCruiseSpeed = AUTOPILOT_CRUISE_SPEEDS[squadLeader.id];
                    const catchupSpeed = Math.min(distance * 2.2, leaderCruiseSpeed * 0.42);
                    const dirX = distance > 0.1 ? dx / distance : 0;
                    const dirY = distance > 0.1 ? dy / distance : 0;
                    let desiredVx = squadLeader.velocity.x + dirX * catchupSpeed;
                    let desiredVy = squadLeader.velocity.y + dirY * catchupSpeed;
                    const desiredSpeed = Math.hypot(desiredVx, desiredVy);
                    const wingmanMaxSpeed = leaderCruiseSpeed * 1.28;
                    if (desiredSpeed > wingmanMaxSpeed) {
                      desiredVx *= wingmanMaxSpeed / desiredSpeed;
                      desiredVy *= wingmanMaxSpeed / desiredSpeed;
                    }

                    const accelBlend = 1 - Math.exp(-3.4 * dt);
                    velocity = {
                      x: drone.velocity.x + (desiredVx - drone.velocity.x) * accelBlend,
                      y: drone.velocity.y + (desiredVy - drone.velocity.y) * accelBlend,
                    };
                    acceleration = dt > 0
                      ? {
                          x: (velocity.x - drone.velocity.x) / dt,
                          y: (velocity.y - drone.velocity.y) / dt,
                        }
                      : { x: 0, y: 0 };
                    targetX = drone.position.x + velocity.x * dt;
                    targetY = drone.position.y + velocity.y * dt;
                  } else {
                    velocity = { x: 0, y: 0 };
                  }
                }
              } else {
                const lockedTarget = drone.targetLockId
                  ? updatedTargets.find((target) => target.id === drone.targetLockId && !target.destroyed)
                  : undefined;
                let goal: { x: number; y: number };
                if (isReturningToBase) {
                  goal = drone.homePad;
                } else if (lockedTarget) {
                  goal = lockedTarget.position;
                } else {
                  const patrolWaypoints = [
                    { x: MAP_WIDTH * 0.22, y: MAP_HEIGHT * 0.22 },
                    { x: MAP_WIDTH * 0.32, y: MAP_HEIGHT * 0.22 },
                    { x: MAP_WIDTH * 0.32, y: MAP_HEIGHT * 0.32 },
                    { x: MAP_WIDTH * 0.22, y: MAP_HEIGHT * 0.32 },
                  ];
                  const isBravoSquad = drone.id.startsWith('bravo-');
                  const patrolOffsetX = isBravoSquad ? MAP_WIDTH * 0.46 : 0;
                  const patrolOffsetY = isBravoSquad ? MAP_HEIGHT * 0.46 : 0;
                  const patrolIndex = Math.floor(gameTime / 12) % patrolWaypoints.length;
                  const patrolWaypoint = patrolWaypoints[patrolIndex];
                  goal = {
                    x: patrolWaypoint.x + patrolOffsetX,
                    y: patrolWaypoint.y + patrolOffsetY,
                  };
                }

                const path = executeDPPathfinder(
                  drone.position,
                  goal,
                  activeRadarDomes,
                  activeNoFlyZones,
                  MAP_WIDTH,
                  MAP_HEIGHT,
                  DP_GRID_CELL_SIZE
                );
                dpPathfinderMs += path.metrics.dpPathfinderMs;
                dpNodesEvaluated += path.metrics.dpNodesEvaluated;

                const nextWaypoint = path.waypoints.find((waypoint, index) =>
                  index > 0 && Math.hypot(waypoint.x - drone.position.x, waypoint.y - drone.position.y) > 24
                ) || goal;
                const lastWaypoint = path.waypoints[path.waypoints.length - 1];
                const movementGoal = lastWaypoint &&
                  Math.hypot(lastWaypoint.x - goal.x, lastWaypoint.y - goal.y) <= 40 &&
                  nextWaypoint === lastWaypoint
                  ? goal
                  : nextWaypoint;
                const dx = movementGoal.x - drone.position.x;
                const dy = movementGoal.y - drone.position.y;
                const distance = Math.hypot(dx, dy);

                if (distance <= ARRIVAL_RADIUS) {
                  velocity = { x: 0, y: 0 };
                  targetX = drone.position.x;
                  targetY = drone.position.y;
                } else {
                  const movementAngle = Math.atan2(dy, dx);
                  const step = Math.min(returnSpeed * dt, distance);
                  velocity = {
                    x: (dx / distance) * returnSpeed,
                    y: (dy / distance) * returnSpeed,
                  };
                  targetX = drone.position.x + (dx / distance) * step;
                  targetY = drone.position.y + (dy / distance) * step;

                  let headingDifference = movementAngle - heading;
                  headingDifference = Math.atan2(Math.sin(headingDifference), Math.cos(headingDifference));
                  const turnRate = 2.5 * dt;
                  heading += Math.max(-turnRate, Math.min(turnRate, headingDifference));
                }

                const avoidanceVelocity = getTangentialAvoidanceVelocity(
                  drone.position,
                  goal,
                  heading,
                  drone.velocity,
                  drone.id,
                  avoidanceObstacles,
                  returnSpeed
                );
                if (avoidanceVelocity) {
                  velocity = avoidanceVelocity;
                  targetX = drone.position.x + velocity.x * dt;
                  targetY = drone.position.y + velocity.y * dt;

                  const avoidanceHeading = Math.atan2(velocity.y, velocity.x);
                  let headingDifference = avoidanceHeading - heading;
                  headingDifference = Math.atan2(Math.sin(headingDifference), Math.cos(headingDifference));
                  const turnRate = 2.6 * dt;
                  heading += Math.max(-turnRate, Math.min(turnRate, headingDifference));
                }
              }
            } else {
              // Standard manual or other mode if not the active drone
               targetX = drone.position.x + velocity.x * dt;
               targetY = drone.position.y + velocity.y * dt;
             }

            let nextPosition = {
              x: Math.max(50, Math.min(MAP_WIDTH - 50, targetX)),
              y: Math.max(50, Math.min(MAP_HEIGHT - 50, targetY)),
            };
            const distanceToHomePad = Math.hypot(
              nextPosition.x - drone.homePad.x,
              nextPosition.y - drone.homePad.y
            );
            const shouldLand = distanceToHomePad <= 32 &&
              (isReturningToBase || (flightMode === 'MANUAL_OVERRIDE' && !hasManualThrust));
            if (shouldLand) {
              nextPosition = { x: drone.homePad.x, y: drone.homePad.y };
              velocity = { x: 0, y: 0 };
              acceleration = { x: 0, y: 0 };
            }
            if (flightMode === 'AUTOPILOT' && !shouldLand) {
              const safeState = enforceNoFlyBoundary(
                nextPosition,
                velocity,
                heading,
                activeNoFlyZones
              );
              nextPosition = safeState.position;
              velocity = safeState.velocity;
            }
            if (isWingman) {
              acceleration = dt > 0
                ? {
                    x: (velocity.x - drone.velocity.x) / dt,
                    y: (velocity.y - drone.velocity.y) / dt,
                  }
                : { x: 0, y: 0 };
              if (Math.hypot(velocity.x, velocity.y) > 0.01) {
                heading = Math.atan2(velocity.y, velocity.x);
              }
            }
             const liveSpeed = Math.hypot(velocity.x, velocity.y);
             const headingDeg = ((heading * 180) / Math.PI + 360) % 360;

            const updatedDrone: Drone = {
              ...drone,
              flightMode: isWingman ? 'AUTOPILOT' : flightMode,
              position: nextPosition,
               velocity,
               acceleration,
              heading,
               headingDeg: Math.round(headingDeg),
              speedKts: shouldLand ? 0 : liveSpeed,
               bombCooldown: Math.max(0, drone.bombCooldown - dt),
              battery: Math.max(5, drone.battery - dt * 0.02),
              isLanded: shouldLand ? true : hasManualThrust ? false : drone.isLanded,
              rtbActive: isReturningToBase ? true : drone.rtbActive,
              strikeTargetId: isWingman && !isReturningToBase ? strikeTargetId : null,
            };
            if (updatedDrone.role === 'LEADER') {
              leadersById.set(updatedDrone.id, updatedDrone);
            }
            return updatedDrone;
          });
          updatedDrones.sort((left, right) =>
            (originalDroneOrder.get(left.id) ?? 0) - (originalDroneOrder.get(right.id) ?? 0)
          );

          if (prevState.missionStarted) {
            const newlyLandedLeaders = updatedDrones.filter((drone) => {
              const previous = prevState.drones.find((candidate) => candidate.id === drone.id);
              return drone.role === 'LEADER' &&
                !drone.isDestroyed &&
                drone.isLanded &&
                previous?.isLanded !== true;
            });
            for (const leader of newlyLandedLeaders) {
              const squadPrefix = leader.id.startsWith('alpha-') ? 'alpha-' : 'bravo-';
              updatedDrones = updatedDrones.map((drone) =>
                drone.id !== leader.id &&
                drone.id.startsWith(squadPrefix) &&
                drone.role === 'WINGMAN' &&
                !drone.isDestroyed
                  ? {
                      ...drone,
                      rtbActive: true,
                      targetId: null,
                      targetLockId: null,
                      activeBeams: [],
                    }
                  : drone
              );
            }
          }

          let neutralizedCount = prevState.neutralizedCount;
          let explosions: ExplosionBlast[] = prevState.explosions
            .map((explosion) => ({ ...explosion, elapsed: explosion.elapsed + dt }))
            .filter((explosion) => explosion.elapsed < explosion.duration);
          const hitTargetIds = new Set<string>();
          const activeBombs: ActiveBomb[] = [];

          for (const bomb of prevState.activeBombs) {
            const target = updatedTargets.find((candidate) =>
               candidate.id === bomb.targetId && !candidate.destroyed
            );
            if (!target) continue;

            const elapsed = bomb.elapsed + dt;
            const progress = Math.min(1, elapsed / bomb.duration);
            if (elapsed >= bomb.duration) {
               hitTargetIds.add(target.id);
               neutralizedCount++;
               explosions.push({
                 id: `blast-${bomb.id}`,
                 x: target.position.x,
                 y: target.position.y,
                 elapsed: 0,
                 duration: 0.75,
                 maxRadius: 68,
               });
               continue;
            }

            activeBombs.push({
               ...bomb,
               elapsed,
               targetX: target.position.x,
               targetY: target.position.y,
               x: bomb.startX + (target.position.x - bomb.startX) * progress,
               y: bomb.startY + (target.position.y - bomb.startY) * progress,
            });
          }

          if (hitTargetIds.size > 0) {
            updatedTargets = updatedTargets.map((target) => hitTargetIds.has(target.id)
               ? { ...target, destroyed: true, health: 0 }
               : target);
            for (const drone of updatedDrones) {
               if (drone.targetLockId && hitTargetIds.has(drone.targetLockId)) drone.targetLockId = null;
               if (drone.targetId && hitTargetIds.has(drone.targetId)) drone.targetId = null;
               if (drone.strikeTargetId && hitTargetIds.has(drone.strikeTargetId)) {
                 drone.strikeTargetId = null;
               }
               drone.activeBeams = drone.activeBeams.filter((beam) => !hitTargetIds.has(beam.targetId));
            }
          }

          const reservedTargetIds = new Set(activeBombs.map((bomb) => bomb.targetId));
          for (const drone of updatedDrones) {
            const pendingStrikeTargetId = pendingWingmanBombTargets.get(drone.id);
            if (
              prevState.rtbActive ||
              drone.rtbActive ||
              (drone.role !== 'LEADER' && drone.role !== 'WINGMAN') ||
              (drone.role === 'WINGMAN' && !pendingStrikeTargetId) ||
              drone.bombCooldown > 0
            ) continue;
            if (drone.isDestroyed) continue;
            const truck = pendingStrikeTargetId
              ? updatedTargets.find((target) =>
                  target.id === pendingStrikeTargetId &&
                  target.type === 'CONVOY' &&
                  !target.destroyed &&
                  !reservedTargetIds.has(target.id)
                )
              : drone.role === 'LEADER'
                ? updatedTargets.find((target) =>
                    !target.destroyed &&
                    target.type === 'CONVOY' &&
                    !reservedTargetIds.has(target.id) &&
                    Math.hypot(
                      drone.position.x - target.position.x,
                      drone.position.y - target.position.y
                    ) <= 32
                  )
                : undefined;
            if (!truck) continue;

            const squadColor = drone.id.startsWith('alpha-') ||
              drone.squadLeaderId?.startsWith('alpha-') === true
               ? '#38bdf8'
               : '#facc15';
            const bombId = `bomb-${drone.id}-${Math.floor(gameTime * 1000)}`;
            activeBombs.push({
               id: bombId,
               droneId: drone.id,
               x: drone.position.x,
               y: drone.position.y,
               startX: drone.position.x,
               startY: drone.position.y,
               targetX: truck.position.x,
               targetY: truck.position.y,
               targetId: truck.id,
               elapsed: 0,
               duration: 0.45,
               squadColor,
            });
            reservedTargetIds.add(truck.id);
            drone.targetLockId = null;
            drone.targetId = null;
            drone.strikeTargetId = null;
            drone.bombCooldown = 2.2;
          }

          let activeSamMissiles: SamMissile[] = [];
          let droneDestroyedThisFrame = false;
          for (const missile of prevState.activeSamMissiles) {
            const radar = updatedRadarDomes.find((candidate) =>
              candidate.id === missile.radarId && candidate.active
            );
            const targetDrone = updatedDrones.find((drone) => drone.id === missile.targetDroneId);
            if (!radar) continue;

            const targetDistanceFromRadar = targetDrone
              ? Math.hypot(
                  targetDrone.position.x - radar.position.x,
                  targetDrone.position.y - radar.position.y
                )
              : Infinity;
            if (!targetDrone || targetDrone.isDestroyed || targetDistanceFromRadar > radar.scanRadius) {
              const edgeDirection = targetDrone
                ? { x: targetDrone.position.x - radar.position.x, y: targetDrone.position.y - radar.position.y }
                : { x: missile.x - radar.position.x, y: missile.y - radar.position.y };
              const edgeLength = Math.hypot(edgeDirection.x, edgeDirection.y) || 1;
              explosions.push({
                id: `sam-self-destruct-${missile.id}`,
                x: radar.position.x + (edgeDirection.x / edgeLength) * radar.scanRadius,
                y: radar.position.y + (edgeDirection.y / edgeLength) * radar.scanRadius,
                elapsed: 0,
                duration: 0.3,
                maxRadius: 18,
              });
              continue;
            }

            const dx = targetDrone.position.x - missile.x;
            const dy = targetDrone.position.y - missile.y;
            const distance = Math.hypot(dx, dy);
            const step = missile.speed * dt;
            if (distance <= step + 22) {
              targetDrone.isDestroyed = true;
              targetDrone.targetId = null;
              targetDrone.targetLockId = null;
              targetDrone.activeBeams = [];
              droneDestroyedThisFrame = true;
              explosions.push({
                id: `sam-hit-${missile.id}`,
                x: targetDrone.position.x,
                y: targetDrone.position.y,
                elapsed: 0,
                duration: 0.85,
                maxRadius: 80,
              });
              continue;
            }

            const x = missile.x + (dx / distance) * step;
            const y = missile.y + (dy / distance) * step;
            activeSamMissiles.push({
              ...missile,
              x,
              y,
              trail: [...missile.trail, { x, y }].slice(-12),
            });
          }

          for (let radarIndex = 0; radarIndex < updatedRadarDomes.length; radarIndex++) {
            const radar = updatedRadarDomes[radarIndex];
            if (!radar.active || radar.fireCooldown > 0) continue;
            const intruder = updatedDrones
              .filter((drone) => !drone.isDestroyed)
              .map((drone) => ({
                drone,
                distance: Math.hypot(
                  drone.position.x - radar.position.x,
                  drone.position.y - radar.position.y
                ),
              }))
              .filter(({ distance }) => distance <= radar.scanRadius)
              .sort((left, right) => left.distance - right.distance)[0];
            if (!intruder) continue;

            activeSamMissiles.push({
              id: `sam-${radar.id}-${intruder.drone.id}-${Math.floor(gameTime * 1000)}`,
              radarId: radar.id,
              x: radar.position.x,
              y: radar.position.y,
              targetDroneId: intruder.drone.id,
              speed: 460,
              trail: [{ x: radar.position.x, y: radar.position.y }],
            });
            updatedRadarDomes[radarIndex] = { ...radar, fireCooldown: 1.4 };
          }

          if (droneDestroyedThisFrame && !prevState.rtbActive) {
            updatedDrones = promoteOrphanedSquadLeaders(updatedDrones);
            updatedDrones = assignTargetLocks(
              updatedDrones,
              updatedTargets,
              new Set(activeBombs.map((bomb) => bomb.targetId)),
              assignmentMode
            );
          }

          // 3. Reallocate surviving targets and refresh DAA telemetry.
          const targetsNotUnderBomb = updatedTargets.filter((target) =>
            !target.destroyed && !reservedTargetIds.has(target.id)
          );
          const activeTrucks = updatedTargets.filter((target) =>
            target.type === 'CONVOY' && !target.destroyed
          );
          const survivingDrones = updatedDrones.filter((drone) => !drone.isDestroyed);
          const allocatingDrones = survivingDrones.filter((drone) =>
            drone.role === 'LEADER' && !drone.rtbActive
          );
          const allConvoysNeutralized = neutralizedCount >= INITIAL_CONVOY_COUNT &&
            activeTrucks.length === 0 &&
            activeBombs.length === 0;
          const rtbActive = prevState.rtbActive || allConvoysNeutralized;
          const allDronesReturned = survivingDrones.every((drone) =>
            drone.isLanded &&
            Math.hypot(
              drone.position.x - drone.homePad.x,
              drone.position.y - drone.homePad.y
            ) <= 28
          );
          const missionComplete = allConvoysNeutralized && allDronesReturned;
          const missionFailed = updatedDrones.every((drone) => drone.isDestroyed === true) &&
            activeTrucks.length > 0;
          const missionStatus = missionComplete
            ? 'COMPLETE'
            : missionFailed ? 'FAILED' : 'ACTIVE';
          const qtRes = executeQuadtree(updatedTargets, MAP_WIDTH, MAP_HEIGHT);
          const greedyRes = executeGreedyAllocator(allocatingDrones, targetsNotUnderBomb);
          const activeTargets = (rtbActive ? [] : targetsNotUnderBomb)
            .sort((left, right) => right.value - left.value)
            .slice(0, 8);
          const hungarianStartedAt = performance.now();
          const assignment = solveOptimalAssignment(allocatingDrones, activeTargets);
          const hungarianMs = performance.now() - hungarianStartedAt;
          const greedyDistance = greedyRes.beams.reduce((total, beam) => {
            const drone = updatedDrones.find((candidate) => candidate.id === beam.droneId);
            const target = updatedTargets.find((candidate) => candidate.id === beam.targetId);
            return total + (drone && target
              ? Math.hypot(drone.position.x - target.position.x, drone.position.y - target.position.y)
              : 0);
          }, 0);
          const beams = rtbActive
            ? []
            : assignmentMode === 'HUNGARIAN'
            ? assignment.assignments
                .filter((match) => match.distance <= ENGAGEMENT_RANGE)
                .map((match) => ({
                  id: `beam-${match.drone.id}-${match.target.id}`,
                  droneId: match.drone.id,
                  targetId: match.target.id,
                  start: { ...match.drone.position },
                  end: { ...match.target.position },
                  intensity: Math.min(100, Math.max(30, Math.round(
                    match.target.value / (Math.max(1, match.distance) * Math.max(0.1, match.target.risk)) * 10
                  ))),
                }))
            : greedyRes.beams;

          for (const drone of updatedDrones) {
            drone.activeBeams = beams.filter((b) => b.droneId === drone.id);
          }

          const btRes = executeBacktrackingSolver(
            'alpha-1',
            allocatingDrones[0]?.position ?? updatedDrones[0].position,
            prevState.noFlyZones
          );

          let algorithmOverlays = prevState.algorithmOverlays;
          let suiteMetrics = {
            mstMs: prevState.metrics.mstMs,
            mstComponents: prevState.metrics.mstComponents,
            knapsackMs: prevState.metrics.knapsackMs,
            knapsackPriority: prevState.metrics.knapsackPriority,
            knapsackTargets: prevState.metrics.knapsackTargets,
            convexHullMs: prevState.metrics.convexHullMs,
          };
          if (shouldRunSuite) {
            const mstStartedAt = performance.now();
            const mst = computeCityMST(prevState.cities, prevState.highways);
            const mstMs = performance.now() - mstStartedAt;

            const knapsackStartedAt = performance.now();
            const alphaLeader = updatedDrones.find((drone) =>
              drone.role === 'LEADER' && drone.id.startsWith('alpha-') && !drone.isDestroyed
            );
            const bravoLeader = updatedDrones.find((drone) =>
              drone.role === 'LEADER' && drone.id.startsWith('bravo-') && !drone.isDestroyed
            );
            const squadKnapsack = [alphaLeader, bravoLeader]
              .filter((leader): leader is Drone => leader !== undefined)
              .map((leader) => solveTargetKnapsack(
                updatedTargets.filter((target) => !target.destroyed).map((target) => ({
                  id: target.id,
                  priorityValue: target.value,
                  energyCost: Math.max(1, Math.ceil(
                    Math.hypot(target.position.x - leader.position.x, target.position.y - leader.position.y) / 100
                  )),
                })),
                100
              ));
            const knapsackMs = performance.now() - knapsackStartedAt;

            const hullStartedAt = performance.now();
            const alphaHull = computeConvexHull(updatedDrones
              .filter((drone) => !drone.isDestroyed &&
                drone.id.startsWith('alpha-'))
              .map((drone) => drone.position));
            const bravoHull = computeConvexHull(updatedDrones
              .filter((drone) => !drone.isDestroyed &&
                drone.id.startsWith('bravo-'))
              .map((drone) => drone.position));
            const convoyGroups = new Map<string, Vector2D[]>();
            for (const target of updatedTargets) {
              if (target.destroyed || target.type !== 'CONVOY') continue;
              const routeId = target.routeId ?? 'unrouted';
              const positions = convoyGroups.get(routeId) ?? [];
              positions.push(target.position);
              convoyGroups.set(routeId, positions);
            }
            const convoyHulls = [...convoyGroups.values()].map(computeConvexHull);
            const convexHullMs = performance.now() - hullStartedAt;
            algorithmOverlays = {
              mstEdges: mst.edges,
              alphaHull,
              bravoHull,
              convoyHulls,
            };
            suiteMetrics = {
              mstMs,
              mstComponents: mst.componentCount,
              knapsackMs,
              knapsackPriority: squadKnapsack.reduce((total, result) => total + result.totalPriority, 0),
              knapsackTargets: squadKnapsack.reduce((total, result) => total + result.selected.length, 0),
              convexHullMs,
            };
          }

          const metrics: DAAExecutionMetrics = {
            quadtreeMs: Number(qtRes.metrics.quadtreeMs.toFixed(2)),
            quadtreeCount: qtRes.metrics.quadtreeCount,
            greedyMs: Number(greedyRes.metrics.greedyMs.toFixed(2)),
            greedyAllocations: greedyRes.metrics.greedyAllocations,
            dpPathfinderMs: Number(dpPathfinderMs.toFixed(2)),
            dpNodesEvaluated,
            backtrackingMs: Number(btRes.metrics.backtrackingMs.toFixed(2)),
            backtrackingSolutionsFound: btRes.metrics.backtrackingSolutionsFound,
            ...suiteMetrics,
            dijkstraMs: Number((dijkstraMs > 0 ? dijkstraMs : prevState.metrics.dijkstraMs).toFixed(2)),
            hungarianMs: Number(hungarianMs.toFixed(2)),
            greedyDistance: Number(greedyDistance.toFixed(0)),
            hungarianDistance: Number(assignment.totalDistance.toFixed(0)),
          };

          const particles = prevState.particles
            .map((p) => ({
              ...p,
              x: p.x + p.vx,
              y: p.y + p.vy,
              life: p.life + 1,
            }))
            .filter((p) => p.life < p.maxLife);

          return {
            ...prevState,
            drones: updatedDrones,
            targets: updatedTargets,
            activeBombs,
            activeSamMissiles,
            explosions,
            radarDomes: updatedRadarDomes,
            particles,
            metrics,
            algorithmOverlays,
            neutralizedCount,
            rtbActive,
            missionComplete,
            missionElapsedSec: missionStatus !== 'ACTIVE'
              ? (prevState.missionComplete ? prevState.missionElapsedSec : gameTime)
              : gameTime,
            missionStatus,
            gameTime,
          };
        });
      }

      animationFrameId = requestAnimationFrame(updateLoop);
    };

    animationFrameId = requestAnimationFrame(updateLoop);
    return () => cancelAnimationFrame(animationFrameId);
  }, [isPlaying, activeDroneId, assignmentMode]);

  return { state, setState, resetSimulation, activeDroneId, setActiveDroneId };
}

