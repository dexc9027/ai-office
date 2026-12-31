/** Where everything stands, and how to walk around it. No 3D code here. */
export type Point = [x: number, z: number];

/** A spot where someone sits or stands, and the direction they face. */
export interface Spot {
  at: Point;
  facing: number;
  sitting: boolean;
}

interface Block {
  at: Point;
  width: number;
  depth: number;
}

export const HALF_WIDTH = 22;
export const FRONT = 12;
export const ROW_DEPTH = 5;
export const DESK = { width: 2.6, depth: 1.2 };
export const TABLE: Block = { at: [-12, 7.5], width: 9.8, depth: 2 };
export const BOSS_DESK: Block = { at: [1.5, 8], width: 3, depth: 1.3 };
export const SOFA: Block = { at: [15.5, 10.6], width: 6.4, depth: 1.2 };
export const COUNTER: Block = { at: [20.9, 6.5], width: 1.2, depth: 3.4 };
export const SERVERS: Block = { at: [21.2, -11.5], width: 1, depth: 5.6 };
export const PLANTS: Point[] = [[-21, 11], [-3, 11], [6, 11], [21, 11], [21, -4.5]];
export const DOOR: Point = [-21.2, 2.5];
export const COLUMNS = [-17.5, -10.5, -3.5, 3.5, 10.5, 17.5];
export const DESKS_PER_ROW = COLUMNS.length;
export const ROWS_AT_START = 4;
export const MEETING_SEATS = 12;

const PERSON = 0.38;
const CELL = 0.5;

export function backWall(level: number): number {
  return -(ROWS_AT_START + level) * ROW_DEPTH;
}

export function deskAt(index: number): Point {
  const row = Math.floor(index / DESKS_PER_ROW);
  // The first row is closest to the front. Expansions add rows at the back.
  return [COLUMNS[index % DESKS_PER_ROW], -2 - row * ROW_DEPTH];
}

export function deskSeat(index: number): Spot {
  const [x, z] = deskAt(index);
  return { at: [x, z - 1.15], facing: 0, sitting: true };
}

export function meetingSeat(index: number): Spot {
  const [x, z] = TABLE.at;
  const front = index % 2 === 1;
  const offset = (Math.floor(index / 2) - (MEETING_SEATS / 2 - 1) / 2) * 1.6;
  return { at: [x + offset, z + (front ? 1.75 : -1.75)], facing: front ? Math.PI : 0, sitting: true };
}

export function breakSpot(index: number): Spot {
  return { at: [11.4 + (index % 5) * 1.7, 6.2 + (Math.floor(index / 5) % 3) * 1.3], facing: index % 2 ? 0.7 : -0.7, sitting: false };
}

export const BOSS_SEAT: Spot = { at: [BOSS_DESK.at[0], BOSS_DESK.at[1] - 1.2], facing: 0, sitting: true };
export const BOSS_MEETING_SEAT: Spot = { at: [TABLE.at[0] + TABLE.width / 2 + 0.8, TABLE.at[1]], facing: -Math.PI / 2, sitting: true };

function blocks(level: number): Block[] {
  const desks = Array.from({ length: DESKS_PER_ROW * (ROWS_AT_START + level) }, (_, i) => ({ at: deskAt(i), ...DESK }));
  const plants = PLANTS.map((at) => ({ at, width: 0.7, depth: 0.7 }));
  return [...desks, ...plants, TABLE, BOSS_DESK, SOFA, COUNTER, SERVERS];
}

const inside = ([x, z]: Point, { at, width, depth }: Block): boolean =>
  Math.abs(x - at[0]) < width / 2 + PERSON && Math.abs(z - at[1]) < depth / 2 + PERSON;

/** Knows where people can stand in an office of a given size. */
export class FloorPlan {
  private readonly blocks: Block[];
  private readonly back: number;
  private readonly columns = (HALF_WIDTH * 2) / CELL;
  private readonly rows: number;
  private readonly free: boolean[];

  constructor(level: number) {
    this.blocks = blocks(level);
    this.back = backWall(level);
    this.rows = (FRONT - this.back) / CELL;
    this.free = Array.from({ length: this.columns * this.rows }, (_, i) => this.isFree(this.center(i)));
  }

  isFree(point: Point): boolean {
    const [x, z] = point;
    const onFloor = Math.abs(x) < HALF_WIDTH - PERSON && z > this.back + PERSON && z < FRONT - PERSON;
    return onFloor && !this.blocks.some((block) => inside(point, block));
  }

  /** The corners to walk to, ending at the target or the nearest place that can be reached. */
  path(from: Point, to: Point): Point[] {
    const start = this.nearestFree(from);
    const goal = this.nearestFree(to);
    const cameFrom = new Int32Array(this.free.length).fill(-1);
    cameFrom[start] = start;
    const queue = [start];
    for (let i = 0; i < queue.length && cameFrom[goal] < 0; i++) {
      for (const next of this.neighbours(queue[i])) {
        if (cameFrom[next] >= 0) continue;
        cameFrom[next] = queue[i];
        queue.push(next);
      }
    }
    const end = this.isFree(to) ? to : this.center(goal);
    if (cameFrom[goal] < 0) return [];

    const cells: Point[] = [end];
    for (let cell = goal; cell !== start; cell = cameFrom[cell]) cells.unshift(this.center(cell));
    return this.straighten(from, cells);
  }

  /** Skips corners that can be cut without bumping into anything. */
  private straighten(from: Point, cells: Point[]): Point[] {
    const corners: Point[] = [];
    let here = from;
    for (let i = 0; i < cells.length; ) {
      let far = i;
      for (let j = cells.length - 1; j > i; j--) {
        if (this.isClear(here, cells[j])) {
          far = j;
          break;
        }
      }
      here = cells[far];
      corners.push(here);
      i = far + 1;
    }
    return corners;
  }

  private isClear(a: Point, b: Point): boolean {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!this.isFree([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) return false;
    }
    return true;
  }

  private center(cell: number): Point {
    return [
      -HALF_WIDTH + ((cell % this.columns) + 0.5) * CELL,
      this.back + (Math.floor(cell / this.columns) + 0.5) * CELL,
    ];
  }

  private nearestFree([x, z]: Point): number {
    let best = 0;
    let bestDistance = Infinity;
    for (let cell = 0; cell < this.free.length; cell++) {
      if (!this.free[cell]) continue;
      const [cx, cz] = this.center(cell);
      const distance = Math.hypot(cx - x, cz - z);
      if (distance < bestDistance) [best, bestDistance] = [cell, distance];
    }
    return best;
  }

  private neighbours(cell: number): number[] {
    const column = cell % this.columns;
    const row = Math.floor(cell / this.columns);
    const open = (dc: number, dr: number): boolean => {
      const [c, r] = [column + dc, row + dr];
      return c >= 0 && r >= 0 && c < this.columns && r < this.rows && this.free[r * this.columns + c];
    };
    const found: number[] = [];
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      if (open(dc, dr) && open(dc, 0) && open(0, dr)) found.push(cell + dc + dr * this.columns);
    }
    return found;
  }
}
