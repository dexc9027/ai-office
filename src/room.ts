import * as THREE from "three";
import {
  BOSS_DESK,
  BOSS_MEETING_SEAT,
  BOSS_SEAT,
  COLUMNS,
  COUNTER,
  DESK,
  DOOR,
  FRONT,
  HALF_WIDTH,
  MEETING_SEATS,
  PLANTS,
  SERVERS,
  SOFA,
  TABLE,
  backWall,
  deskAt,
  deskSeat,
  meetingSeat,
  type Spot,
} from "./layout.ts";
import { PAINTED, merged, paint } from "./shapes.ts";

type Size = [width: number, height: number, depth: number];
type Position = [x: number, y: number, z: number];

const WALL_HEIGHT = 3.2;
const COLORS = {
  floor: 0xd2b48c,
  wall: 0xf3efe6,
  trim: 0xc9bfae,
  wood: 0x9a7352,
  darkWood: 0x6b4a35,
  metal: 0x565e66,
  screen: 0x1f252b,
  chair: 0x3a444e,
  glass: 0xcdeefc,
  leaf: 0x4d8a57,
  pot: 0xb8694a,
};

/** Builds the furniture for an office of a given size. */
export class Room {
  readonly group = new THREE.Group();
  readonly floor: THREE.Mesh;
  /** One light per desk, visible while somebody works there. */
  readonly screens: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly solid: THREE.BufferGeometry[] = [];
  private readonly glowing: THREE.BufferGeometry[] = [];

  constructor(level: number, desks: number) {
    const back = backWall(level);
    const depth = FRONT - back;
    const middle = (FRONT + back) / 2;
    // Kept apart from the furniture, so clicks can find it.
    this.floor = new THREE.Mesh(
      new THREE.BoxGeometry(HALF_WIDTH * 2, 0.2, depth),
      new THREE.MeshLambertMaterial({ color: COLORS.floor }),
    );
    this.floor.position.set(0, -0.1, middle);
    this.floor.receiveShadow = true;

    this.box([HALF_WIDTH * 2, WALL_HEIGHT, 0.2], COLORS.wall, [0, WALL_HEIGHT / 2, back - 0.1]);
    this.box([0.2, WALL_HEIGHT, depth], COLORS.wall, [-HALF_WIDTH - 0.1, WALL_HEIGHT / 2, middle]);
    this.box([HALF_WIDTH * 2, 0.2, 0.08], COLORS.trim, [0, 0.1, back + 0.04]);
    for (const x of COLUMNS) this.window(x, back);
    this.box([0.1, 2.5, 1.5], COLORS.darkWood, [DOOR[0] - 0.75, 1.25, DOOR[1]]);
    this.box([0.12, 0.12, 0.12], 0xe0c060, [DOOR[0] - 0.66, 1.2, DOOR[1] + 0.5]);

    for (let i = 0; i < desks; i++) this.desk(i);
    this.meetingArea();
    this.bossDesk();
    this.breakArea();
    this.servers();
    for (const [x, z] of PLANTS) this.plant(x, z);

    const furniture = merged(this.solid);
    furniture.castShadow = true;
    furniture.receiveShadow = true;
    const lights = merged(this.glowing, new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.group.add(this.floor, furniture, lights, ...this.screens);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      if (object.material !== PAINTED) (object.material as THREE.Material).dispose();
    });
  }

  private window(x: number, back: number): void {
    this.box([4, 1.7, 0.08], 0xffffff, [x, 1.9, back + 0.03]);
    this.box([3.7, 1.45, 0.08], COLORS.glass, [x, 1.9, back + 0.06], this.glowing);
    this.box([0.08, 1.45, 0.1], 0xffffff, [x, 1.9, back + 0.08]);
  }

  private desk(index: number): void {
    const [x, z] = deskAt(index);
    this.table([x, z], DESK.width, DESK.depth, COLORS.wood);
    this.monitor(x, z + 0.1);
    this.screens.push(this.screenLight(x, z + 0.1));
    this.box([0.8, 0.04, 0.26], 0xdadfe3, [x, 1.0, z - 0.32]);
    const mug = new THREE.CylinderGeometry(0.07, 0.06, 0.16, 12);
    this.add(mug, [0xe07a5f, 0xf2c14e, 0x81b29a, 0x6a8caf][index % 4], [x + 1, 1.05, z - 0.2]);
    this.box([0.36, 0.05, 0.48], 0xffffff, [x - 0.95, 1.0, z - 0.1]);
    this.chair(deskSeat(index));
  }

  private monitor(x: number, z: number): void {
    this.box([0.08, 0.25, 0.08], COLORS.metal, [x, 1.08, z]);
    this.box([1, 0.58, 0.07], COLORS.screen, [x, 1.45, z]);
    this.box([0.5, 0.07, 0.03], COLORS.metal, [x, 1.45, z + 0.05]);
  }

  /** The light on the back of a monitor. */
  private screenLight(x: number, z: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.09, 0.03), new THREE.MeshBasicMaterial());
    light.position.set(x, 1.45, z + 0.06);
    light.visible = false;
    return light;
  }

  private meetingArea(): void {
    const { at, width, depth } = TABLE;
    this.box([width + 3.6, 0.03, depth + 4], 0x9db7c4, [at[0] + 0.3, 0.015, at[1]]);
    this.table(at, width, depth, COLORS.darkWood);
    for (let i = 0; i < MEETING_SEATS; i++) this.chair(meetingSeat(i));
    this.chair(BOSS_MEETING_SEAT, 0x7d2e35);

    // Whiteboard with a small plan drawn on it
    this.box([0.06, 1.5, 3.4], 0xffffff, [-HALF_WIDTH + 0.05, 1.8, at[1]]);
    [0x3d85c6, 0xe07a5f, 0x2a9d8f].forEach((color, i) => {
      this.box([0.04, 0.12, 0.8 + i * 0.5], color, [-HALF_WIDTH + 0.1, 2.2 - i * 0.35, at[1] - 0.6]);
    });
  }

  private bossDesk(): void {
    const { at, width, depth } = BOSS_DESK;
    const [x, z] = at;
    this.box([width + 2.6, 0.03, depth + 3.6], 0xa85b52, [x, 0.015, z - 0.4]);
    this.table(at, width, depth, COLORS.darkWood);
    this.monitor(x - 0.6, z);
    this.box([0.52, 0.09, 0.03], 0xf2c14e, [x - 0.6, 1.45, z + 0.06], this.glowing);
    this.box([1, 0.22, 0.08], 0xe0c060, [x + 0.8, 1.08, z + 0.45]);
    this.chair(BOSS_SEAT, 0x7d2e35);
  }

  private breakArea(): void {
    this.box([11.6, 0.03, 7], 0xb9cfae, [16, 0.015, 8.4]);
    const { at: [x, z], width, depth } = SOFA;
    this.box([width, 0.5, depth], 0x5f8a78, [x, 0.35, z]);
    this.box([width, 0.7, 0.3], 0x52796a, [x, 0.8, z + depth / 2 - 0.1]);
    for (const side of [-1, 1]) this.box([0.3, 0.75, depth], 0x52796a, [x + (side * width) / 2, 0.45, z]);

    const [cx, cz] = COUNTER.at;
    this.box([COUNTER.width, 1.05, COUNTER.depth], COLORS.wood, [cx, 0.52, cz]);
    this.box([COUNTER.width + 0.1, 0.08, COUNTER.depth + 0.1], 0xf3efe6, [cx, 1.09, cz]);
    this.box([0.6, 0.7, 0.6], COLORS.screen, [cx, 1.48, cz - 0.8]);
    this.box([0.05, 0.1, 0.3], 0xd9534f, [cx - 0.32, 1.6, cz - 0.8]);
    for (let i = 0; i < 3; i++) {
      this.add(new THREE.CylinderGeometry(0.07, 0.06, 0.16, 12), 0xffffff, [cx - 0.1, 1.21, cz + 0.2 + i * 0.3]);
    }
  }

  /** The machines that handle the payments. */
  private servers(): void {
    const { at: [x, z], width, depth } = SERVERS;
    const racks = 4;
    for (let i = 0; i < racks; i++) {
      const rackZ = z + ((i + 0.5) / racks - 0.5) * depth;
      this.box([width, 2.3, depth / racks - 0.1], COLORS.screen, [x, 1.15, rackZ]);
      for (let row = 0; row < 5; row++) {
        const color = row === i ? 0x4aa8ff : 0x2fd08c;
        this.box([0.03, 0.05, 0.7], color, [x - width / 2 - 0.01, 0.5 + row * 0.38, rackZ], this.glowing);
      }
    }
  }

  private table([x, z]: [number, number], width: number, depth: number, color: number): void {
    this.box([width, 0.1, depth], color, [x, 0.93, z]);
    for (const sx of [-1, 1]) {
      this.box([0.1, 0.88, depth - 0.2], COLORS.metal, [x + sx * (width / 2 - 0.12), 0.44, z]);
    }
  }

  private chair({ at: [x, z], facing }: Spot, color = COLORS.chair): void {
    const place = new THREE.Matrix4().makeRotationY(facing).setPosition(x, 0, z);
    const add = (geometry: THREE.BufferGeometry, partColor: number, y: number, back = 0): void => {
      this.solid.push(paint(geometry.translate(0, y, back), partColor, place));
    };
    add(new THREE.BoxGeometry(0.62, 0.1, 0.58), color, 0.5);
    add(new THREE.BoxGeometry(0.58, 0.62, 0.08), color, 0.88, -0.32);
    add(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 6), COLORS.metal, 0.25);
    add(new THREE.CylinderGeometry(0.28, 0.3, 0.05, 12), COLORS.metal, 0.04);
  }

  private plant(x: number, z: number): void {
    this.add(new THREE.CylinderGeometry(0.32, 0.24, 0.5, 16), COLORS.pot, [x, 0.25, z]);
    for (const [dx, y, dz, r] of [[0, 1.1, 0, 0.42], [0.25, 0.85, 0.1, 0.3], [-0.22, 0.9, -0.1, 0.32], [0.05, 1.5, 0, 0.28]]) {
      this.add(new THREE.IcosahedronGeometry(r, 1), COLORS.leaf, [x + dx, y, z + dz]);
    }
  }

  private box(size: Size, color: number, position: Position, shapes = this.solid): void {
    this.add(new THREE.BoxGeometry(...size), color, position, shapes);
  }

  private add(geometry: THREE.BufferGeometry, color: number, position: Position, shapes = this.solid): void {
    shapes.push(paint(geometry, color, new THREE.Matrix4().makeTranslation(...position)));
  }
}
