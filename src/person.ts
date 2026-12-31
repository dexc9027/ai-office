import * as THREE from "three";
import { merged, paint } from "./shapes.ts";

export type Pose = "stand" | "walk" | "sit" | "type";

export interface Look {
  shirt: number;
  skin: number;
  hair: number;
  /** 0 short, 1 long, 2 bun. */
  hairStyle: number;
  trousers?: number;
  tie?: boolean;
}

const SCALE = 1.15;
const HIP = 0.84;
const SEAT_DROP = -0.38;
const SKINS = [0xf1c9a5, 0xd9a57f, 0xa8754f, 0x7a4e33, 0xe8b98f];
const HAIRS = [0x2b1d16, 0x5a3825, 0x15151a, 0xa66a34, 0x8b8b90];

/** The same person always looks the same. */
export function lookFor(name: string, shirt: number): Look {
  let hash = 7;
  for (const letter of name) hash = (hash * 31 + letter.charCodeAt(0)) % 9973;
  return {
    shirt,
    skin: SKINS[hash % SKINS.length],
    hair: HAIRS[Math.floor(hash / 5) % HAIRS.length],
    hairStyle: Math.floor(hash / 25) % 3,
  };
}

interface Place {
  x?: number;
  y?: number;
  z?: number;
  scale?: [number, number, number];
  tilt?: number;
}

function part(
  geometry: THREE.BufferGeometry,
  color: number,
  { x = 0, y = 0, z = 0, scale = [1, 1, 1], tilt = 0 }: Place = {},
): THREE.BufferGeometry {
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0));
  return paint(geometry, color, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), turn, new THREE.Vector3(...scale)));
}

/** A limb hangs down from its joint. */
const limb = (radius: number, length: number, color: number): THREE.BufferGeometry =>
  part(new THREE.CapsuleGeometry(radius, length - radius * 2, 3, 8), color, { y: -length / 2 });

function solid(...parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = merged(parts);
  mesh.castShadow = true;
  return mesh;
}

function hairParts(color: number, style: number): THREE.BufferGeometry[] {
  const cap = new THREE.SphereGeometry(0.208, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const parts = [part(cap, color, { y: 1.75, z: -0.015, tilt: -0.35 })];
  if (style === 1) {
    parts.push(part(new THREE.CapsuleGeometry(0.15, 0.2, 4, 10), color, { y: 1.6, z: -0.1, scale: [1, 1, 0.6] }));
  }
  if (style === 2) parts.push(part(new THREE.SphereGeometry(0.09, 10, 8), color, { y: 1.94, z: -0.1 }));
  return parts;
}

export class Person {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly arms: THREE.Object3D[] = [];
  private readonly thighs: THREE.Object3D[] = [];
  private readonly knees: THREE.Object3D[] = [];

  constructor({ shirt, skin, hair, hairStyle, trousers = 0x37424d, tie = false }: Look) {
    this.root.add(this.body);
    this.body.scale.setScalar(SCALE);

    const trunk = [
      part(new THREE.CapsuleGeometry(0.23, 0.36, 4, 12), shirt, { y: 1.13, scale: [1, 1, 0.72] }),
      part(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 8), skin, { y: 1.52 }),
      part(new THREE.SphereGeometry(0.19, 16, 12), skin, { y: 1.71, scale: [1, 1.12, 1] }),
      ...[-0.07, 0.07].map((x) => part(new THREE.SphereGeometry(0.022, 6, 5), 0x1c2126, { x, y: 1.73, z: 0.18 })),
      ...hairParts(hair, hairStyle),
    ];
    if (tie) trunk.push(part(new THREE.BoxGeometry(0.07, 0.34, 0.03), 0xb3303a, { y: 1.22, z: 0.17 }));
    this.body.add(solid(...trunk));

    for (const side of [-1, 1]) {
      const arm = solid(limb(0.065, 0.56, shirt), part(new THREE.SphereGeometry(0.07, 8, 6), skin, { y: -0.58 }));
      arm.position.set(side * 0.29, 1.4, 0);
      arm.rotation.z = side * 0.1;

      const thigh = solid(limb(0.095, 0.46, trousers));
      thigh.position.set(side * 0.12, HIP, 0);
      const shoe = part(new THREE.BoxGeometry(0.14, 0.08, 0.26), 0x22262b, { y: -0.38, z: 0.05 });
      const knee = solid(limb(0.08, 0.42, trousers), shoe);
      knee.position.y = -0.42;
      thigh.add(knee);

      this.body.add(arm, thigh);
      this.arms.push(arm);
      this.thighs.push(thigh);
      this.knees.push(knee);
    }
  }

  pose(pose: Pose, time: number): void {
    const seated = pose === "sit" || pose === "type";
    const swing = pose === "walk" ? Math.sin(time * 9) : 0;
    this.body.position.y = seated ? SEAT_DROP : Math.abs(swing) * 0.04;

    [1, -1].forEach((side, i) => {
      this.thighs[i].rotation.x = seated ? -Math.PI / 2 : swing * side * 0.55;
      this.knees[i].rotation.x = seated ? Math.PI / 2 : Math.max(0, -swing * side) * 0.7;
      if (pose === "type") this.arms[i].rotation.x = -1.15 + Math.sin(time * 11 + i * 2) * 0.07;
      else if (pose === "sit") this.arms[i].rotation.x = -0.75;
      else this.arms[i].rotation.x = -swing * side * 0.5;
    });
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
  }
}
