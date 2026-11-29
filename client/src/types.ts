export type FlightMode = 'AUTOPILOT' | 'MANUAL_OVERRIDE';
export type LeaderDroneId = 'alpha-1' | 'bravo-2';
export type DroneId =
  | LeaderDroneId
  | 'alpha-2'
  | 'alpha-3'
  | 'alpha-4'
  | 'bravo-3'
  | 'bravo-4'
  | 'bravo-5';

export const WORLD_WIDTH = 28800;
export const WORLD_HEIGHT = 17280;

export interface Vector2D {
  x: number;
  y: number;
}

export interface HomeBase extends Vector2D {
  radius: number;
  name: string;
}

export const HOME_BASE: HomeBase = {
  x: 24800,
  y: 3400,
  radius: 1150,
  name: 'AEGIS COMMAND BASE',
};

export interface HomePad extends Vector2D {
  label: string;
}

export interface BaseBuilding extends Vector2D {
  id: 'MAIN_HELIDECK' | 'ATC' | 'MAINTENANCE';
  width: number;
  height: number;
}

export const MAIN_HELIDECK: BaseBuilding = {
  id: 'MAIN_HELIDECK',
  x: HOME_BASE.x,
  y: HOME_BASE.y + 240,
  width: 640,
  height: 300,
};

export const BASE_BUILDINGS: readonly BaseBuilding[] = [
  MAIN_HELIDECK,
  {
    id: 'ATC',
    x: HOME_BASE.x - 500,
    y: HOME_BASE.y + 210,
    width: 220,
    height: 180,
  },
  {
    id: 'MAINTENANCE',
    x: HOME_BASE.x + 500,
    y: HOME_BASE.y + 260,
    width: 240,
    height: 140,
  },
];

export interface BaseHelipad extends HomePad {
  droneId: DroneId;
  squad: 'ALPHA' | 'BRAVO';
}

export const BASE_HELIPADS: readonly BaseHelipad[] = [
  { droneId: 'alpha-1', squad: 'ALPHA', label: 'H1', x: MAIN_HELIDECK.x - 220, y: MAIN_HELIDECK.y - 72 },
  { droneId: 'alpha-2', squad: 'ALPHA', label: 'H2', x: MAIN_HELIDECK.x - 90, y: MAIN_HELIDECK.y - 72 },
  { droneId: 'alpha-3', squad: 'ALPHA', label: 'H3', x: MAIN_HELIDECK.x - 220, y: MAIN_HELIDECK.y + 72 },
  { droneId: 'alpha-4', squad: 'ALPHA', label: 'H4', x: MAIN_HELIDECK.x - 90, y: MAIN_HELIDECK.y + 72 },
  { droneId: 'bravo-2', squad: 'BRAVO', label: 'H5', x: MAIN_HELIDECK.x + 90, y: MAIN_HELIDECK.y - 72 },
  { droneId: 'bravo-3', squad: 'BRAVO', label: 'H6', x: MAIN_HELIDECK.x + 220, y: MAIN_HELIDECK.y - 72 },
  { droneId: 'bravo-4', squad: 'BRAVO', label: 'H7', x: MAIN_HELIDECK.x + 90, y: MAIN_HELIDECK.y + 72 },
  { droneId: 'bravo-5', squad: 'BRAVO', label: 'H8', x: MAIN_HELIDECK.x + 220, y: MAIN_HELIDECK.y + 72 },
];

export function getBaseHelipad(droneId: DroneId): BaseHelipad {
  const helipad = BASE_HELIPADS.find((pad) => pad.droneId === droneId);
  if (!helipad) throw new Error(`Missing base helipad assignment for drone "${droneId}"`);
  return helipad;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface City {
  id: string;
  name: string;
  center: Vector2D;
  radius: number;
}

export interface HighwayRoute {
  id: string;
  cityIds: [string, string];
  points: Vector2D[];
  highwayPoints?: Vector2D[];
}

export interface Drone {
  id: DroneId;
  role?: 'LEADER' | 'WINGMAN';
  squadLeaderId?: DroneId;
  homePad: HomePad;
  position: Vector2D;
  velocity: Vector2D;
  acceleration: Vector2D;
  heading: number; // in radians
  headingDeg: number;
  speedKts: number;
  battery: number; // 0 to 100%
  bombCooldown: number;
  flightMode: FlightMode;
  targetId: string | null;
  targetLockId: string | null;
  strikeTargetId?: string | null;
  activeBeams: Beam[];
  radioChannel: number; // Backtracking channel assignment
  isDestroyed?: boolean;
  isLanded: boolean;
  rtbActive?: boolean;
}

export interface Target {
  id: string;
  type: 'CONVOY' | 'RADAR_DOME' | 'STATIC_POST';
  position: Vector2D;
  velocity?: Vector2D;
  radius: number;
  value: number; // Strategic value
  risk: number;  // Threat / proximity risk factor
  health: number; // 0 to 100
  destroyed: boolean;
  routeId?: string;
  waypoints?: Vector2D[];
  routeProgress?: number;
  routeDirection?: 1 | -1;
  routeSpeed?: number;
  routeAvoidanceKey?: string;
}

export interface RadarDome {
  id: string;
  position: Vector2D;
  scanRadius: number;
  rotation: number;
  sweepAngle: number;
  active: boolean;
  fireCooldown: number;
}

export interface Beam {
  id: string;
  droneId: string;
  targetId: string;
  start: Vector2D;
  end: Vector2D;
  intensity: number;
}

export interface BlastParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface ActiveBomb {
  id: string;
  droneId: DroneId;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetId: string;
  elapsed: number;
  duration: number;
  squadColor: string;
  startX: number;
  startY: number;
}

export interface ExplosionBlast {
  id: string;
  x: number;
  y: number;
  elapsed: number;
  duration: number;
  maxRadius: number;
}

export interface SamMissile {
  id: string;
  radarId: string;
  x: number;
  y: number;
  targetDroneId: DroneId;
  speed: number;
  trail: Vector2D[];
}

export interface NoFlyZone {
  id: string;
  center: Vector2D;
  radius: number;
  active: boolean;
}

export interface DAAExecutionMetrics {
  quadtreeMs: number;
  quadtreeCount: number;
  greedyMs: number;
  greedyAllocations: number;
  dpPathfinderMs: number;
  dpNodesEvaluated: number;
  backtrackingMs: number;
  backtrackingSolutionsFound: number;
  mstMs: number;
  mstComponents: number;
  dijkstraMs: number;
  knapsackMs: number;
  knapsackPriority: number;
  knapsackTargets: number;
  convexHullMs: number;
  hungarianMs: number;
  greedyDistance: number;
  hungarianDistance: number;
}

export interface DAAAlgorithmOverlays {
  mstEdges: HighwayRoute[];
  alphaHull: Vector2D[];
  bravoHull: Vector2D[];
  convoyHulls: Vector2D[][];
}

export interface SimulationState {
  drones: Drone[];
  cities: City[];
  highways: HighwayRoute[];
  targets: Target[];
  activeBombs: ActiveBomb[];
  activeSamMissiles: SamMissile[];
  explosions: ExplosionBlast[];
  radarDomes: RadarDome[];
  noFlyZones: NoFlyZone[];
  particles: BlastParticle[];
  metrics: DAAExecutionMetrics;
  algorithmOverlays: DAAAlgorithmOverlays;
  neutralizedCount: number;
  missionStarted: boolean;
  rtbActive: boolean;
  missionComplete: boolean;
  missionElapsedSec: number;
  missionStatus?: 'ACTIVE' | 'COMPLETE' | 'FAILED';
  gameTime: number;
}
