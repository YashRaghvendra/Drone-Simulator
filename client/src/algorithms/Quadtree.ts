import { Vector2D, Target, RadarDome, NoFlyZone } from '../types';

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Circle {
  x: number;
  y: number;
  radius: number;
}

export class QuadTreeNode {
  boundary: Rectangle;
  capacity: number;
  targets: Target[];
  divided: boolean;
  northWest?: QuadTreeNode;
  northEast?: QuadTreeNode;
  southWest?: QuadTreeNode;
  southEast?: QuadTreeNode;

  constructor(boundary: Rectangle, capacity: number = 4) {
    this.boundary = boundary;
    this.capacity = capacity;
    this.targets = [];
    this.divided = false;
  }

  subdivide() {
    const { x, y, width, height } = this.boundary;
    const w = width / 2;
    const h = height / 2;

    this.northWest = new QuadTreeNode({ x, y, width: w, height: h }, this.capacity);
    this.northEast = new QuadTreeNode({ x: x + w, y, width: w, height: h }, this.capacity);
    this.southWest = new QuadTreeNode({ x, y: y + h, width: w, height: h }, this.capacity);
    this.southEast = new QuadTreeNode({ x: x + w, y: y + h, width: w, height: h }, this.capacity);
    this.divided = true;
  }

  insert(target: Target): boolean {
    if (!this.contains(this.boundary, target.position)) {
      return false;
    }

    if (this.targets.length < this.capacity && !this.divided) {
      this.targets.push(target);
      return true;
    }

    if (!this.divided) {
      this.subdivide();
    }

    if (
      this.northWest!.insert(target) ||
      this.northEast!.insert(target) ||
      this.southWest!.insert(target) ||
      this.southEast!.insert(target)
    ) {
      return true;
    }

    return false;
  }

  contains(rect: Rectangle, point: Vector2D): boolean {
    return (
      point.x >= rect.x &&
      point.x < rect.x + rect.width &&
      point.y >= rect.y &&
      point.y < rect.y + rect.height
    );
  }

  queryRange(range: Rectangle, found: Target[] = []): Target[] {
    if (!this.intersects(this.boundary, range)) {
      return found;
    }

    for (const t of this.targets) {
      if (this.contains(range, t.position)) {
        found.push(t);
      }
    }

    if (this.divided) {
      this.northWest!.queryRange(range, found);
      this.northEast!.queryRange(range, found);
      this.southWest!.queryRange(range, found);
      this.southEast!.queryRange(range, found);
    }

    return found;
  }

  queryCircle(circle: Circle, found: Target[] = []): Target[] {
    // Bounding box check first
    const range: Rectangle = {
      x: circle.x - circle.radius,
      y: circle.y - circle.radius,
      width: circle.radius * 2,
      height: circle.radius * 2,
    };

    if (!this.intersects(this.boundary, range)) {
      return found;
    }

    for (const t of this.targets) {
      const dx = t.position.x - circle.x;
      const dy = t.position.y - circle.y;
      if (dx * dx + dy * dy <= circle.radius * circle.radius) {
        found.push(t);
      }
    }

    if (this.divided) {
      this.northWest!.queryCircle(circle, found);
      this.northEast!.queryCircle(circle, found);
      this.southWest!.queryCircle(circle, found);
      this.southEast!.queryCircle(circle, found);
    }

    return found;
  }

  intersects(a: Rectangle, b: Rectangle): boolean {
    return !(
      b.x > a.x + a.width ||
      b.x + b.width < a.x ||
      b.y > a.y + a.height ||
      b.y + b.height < a.y
    );
  }

  getAllBounds(acc: Rectangle[] = []): Rectangle[] {
    acc.push(this.boundary);
    if (this.divided) {
      this.northWest!.getAllBounds(acc);
      this.northEast!.getAllBounds(acc);
      this.southWest!.getAllBounds(acc);
      this.southEast!.getAllBounds(acc);
    }
    return acc;
  }
}

export function executeQuadtree(
  targets: Target[],
  mapWidth: number,
  mapHeight: number,
  queryCircleRegion?: Circle
): { results: Target[]; bounds: Rectangle[]; metrics: { quadtreeMs: number; quadtreeCount: number } } {
  const t0 = performance.now();

  const root = new QuadTreeNode({ x: 0, y: 0, width: mapWidth, height: mapHeight }, 4);
  for (const t of targets) {
    root.insert(t);
  }

  let results: Target[] = [];
  if (queryCircleRegion) {
    results = root.queryCircle(queryCircleRegion);
  } else {
    results = targets;
  }

  const bounds = root.getAllBounds();
  const t1 = performance.now();

  return {
    results,
    bounds,
    metrics: {
      quadtreeMs: Number((t1 - t0).toFixed(2)),
      quadtreeCount: targets.length,
    },
  };
}
