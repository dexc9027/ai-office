import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ACTIVITY_LABELS, department } from "./data.ts";
import {
  BOSS_MEETING_SEAT,
  BOSS_SEAT,
  DOOR,
  FRONT,
  FloorPlan,
  backWall,
  breakSpot,
  deskSeat,
  meetingSeat,
  type Point,
  type Spot,
} from "./layout.ts";
import { Person, lookFor } from "./person.ts";
import { Room } from "./room.ts";
import type { Simulation, Worker } from "./simulation.ts";

interface Tag {
  root: HTMLElement;
  label: HTMLElement;
  bubble: HTMLElement;
  /** Where the tag is now, so the page only changes when it moves. */
  place: string;
}

interface Figure {
  person: Person;
  tag: Tag;
  path: Point[];
  spot: Spot;
}

const WALK_SPEED = 3.2;
const BOSS_SPEED = 4.5;
const CLICK_DISTANCE = 6;
const CHAIR_SNAP = 0.9;
/** The whole office fits at the normal camera distance when the window is at least this wide for its height. */
const ROOMY_ASPECT = 1.7;
/** Beyond this camera distance, name tags leave out the department. */
const SHORT_TAG_DISTANCE = 50;
/** Frames per second. Nothing is drawn while the office is paused and still. */
const MOVING_FPS = 30;
const CALM_FPS = 15;
/** Sharper than this is hard to see in 3D, but costs a lot of power. */
const MAX_PIXEL_RATIO = 1.25;
/** Matches the narrow layout in style.css, where panels cover the lower half. */
const NARROW = 640;
const KEYS: Record<string, Point> = {
  KeyW: [0, 1], ArrowUp: [0, 1],
  KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

const sameSpot = (a: Spot, b: Spot): boolean => a.at[0] === b.at[0] && a.at[1] === b.at[1];
const standing = (at: Point): Spot => ({ at, facing: 0, sitting: false });

export class Office {
  private readonly sim: Simulation;
  private readonly tags: HTMLElement;
  private readonly onWorker: (id: string) => void;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 300);
  private readonly controls: OrbitControls;
  private readonly workers = new Map<string, Figure>();
  private readonly boss: Figure;
  private readonly keys = new Set<string>();
  private room!: Room;
  private plan!: FloorPlan;
  private level = -1;
  private inMeeting = false;
  private walking = false;
  /** The view changed for another reason than people moving, such as the camera. */
  private changed = true;
  private staleShadows = true;
  private oddFrame = false;
  private time = 0;

  constructor(canvas: HTMLCanvasElement, tags: HTMLElement, sim: Simulation, onWorker: (id: string) => void) {
    this.sim = sim;
    this.tags = tags;
    this.onWorker = onWorker;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.maxPolarAngle = 1.4;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 170;
    this.controls.addEventListener("change", () => { this.changed = true; });

    this.scene.background = new THREE.Color(0xdfe7ef);
    this.addLights();
    this.updateRoom();

    // People who already work here start at their desks.
    for (const worker of sim.state.workers) this.addWorker(worker, this.spotFor(worker));
    this.boss = this.addFigure(
      new Person({ shirt: 0x27313b, skin: 0xe0ad85, hair: 0x4a4a50, hairStyle: 0, trousers: 0x27313b, tie: true }),
      BOSS_SEAT,
      this.addTag("You"),
    );

    this.listen(canvas);
    this.resize();
  }

  /** How often update() needs to be called right now. */
  get fps(): number {
    return this.walking || this.changed || this.keys.size > 0 ? MOVING_FPS : CALM_FPS;
  }

  /** `seconds` is real time. `motion` is time for the workers, and is 0 while paused. */
  update(seconds: number, motion: number): void {
    this.time += motion;
    this.updateRoom();
    this.updateWorkers(motion);
    this.updateBoss(seconds);
    this.controls.update();

    const wasWalking = this.walking;
    const figures = [...this.workers.values(), this.boss];
    // You can still walk around while the office is paused, but the workers can't.
    const movers = motion > 0 ? figures : [this.boss];
    this.walking = this.keys.size > 0 || movers.some(({ path }) => path.length > 0);
    if (motion === 0 && !this.walking && !wasWalking && !this.changed) return;
    // Shadows only move when people do. Every other frame is enough to look smooth.
    this.oddFrame = !this.oddFrame;
    if (this.staleShadows || wasWalking !== this.walking || (this.walking && this.oddFrame)) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.staleShadows = false;
    this.changed = false;
    this.renderer.render(this.scene, this.camera);
    this.tags.classList.toggle("short", this.controls.getDistance() > SHORT_TAG_DISTANCE);
    for (const figure of figures) this.placeTag(figure);
  }

  // ---- People

  private updateWorkers(motion: number): void {
    const { state } = this.sim;
    for (const [id, figure] of this.workers) {
      if (this.sim.worker(id)) continue;
      figure.person.dispose();
      figure.tag.root.remove();
      this.workers.delete(id);
      this.changed = true;
      this.staleShadows = true;
    }
    for (const screen of this.room.screens) screen.visible = false;

    for (const worker of state.workers) {
      // New people come in through the door.
      const figure = this.workers.get(worker.id) ?? this.addWorker(worker, standing(DOOR));
      const activity = this.sim.activity(worker);
      const spot = this.spotFor(worker);
      if (!sameSpot(spot, figure.spot)) this.sendTo(figure, spot);
      this.walk(figure, motion * WALK_SPEED);

      const arrived = figure.path.length === 0;
      const busy = activity === "working" || activity === "training";
      if (arrived) this.settle(figure, busy);
      else figure.person.pose("walk", this.time);
      if (arrived && busy) {
        const screen = this.room.screens[worker.desk];
        screen.material.color.set(department(worker.dept).color);
        screen.visible = true;
      }

      const label = `${worker.name}, ${department(worker.dept).name}: ${ACTIVITY_LABELS[activity]}`;
      if (figure.tag.label.ariaLabel !== label) {
        figure.tag.root.dataset.activity = activity;
        figure.tag.label.ariaLabel = label;
        figure.tag.label.title = label;
      }
      this.setBubble(figure.tag, this.speech(worker.id));
    }
  }

  private updateBoss(seconds: number): void {
    const { boss } = this;
    const { meeting } = this.sim.state;
    if (meeting && !this.inMeeting) this.sendTo(boss, BOSS_MEETING_SEAT);
    this.inMeeting = Boolean(meeting);

    let right = 0;
    let forward = 0;
    for (const key of this.keys) {
      right += KEYS[key][0];
      forward += KEYS[key][1];
    }
    const steering = right !== 0 || forward !== 0;
    if (steering) this.steerBoss(right, forward, seconds * BOSS_SPEED);
    else this.walk(boss, seconds * BOSS_SPEED);

    if (steering || boss.path.length > 0) boss.person.pose("walk", performance.now() / 1000);
    else this.settle(boss, false);
    this.setBubble(boss.tag, this.speech("boss"));
  }

  private steerBoss(right: number, forward: number, distance: number): void {
    const { root } = this.boss.person;
    const ahead = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const sideways = new THREE.Vector3(-ahead.z, 0, ahead.x);
    const move = ahead.multiplyScalar(forward).add(sideways.multiplyScalar(right)).normalize();
    root.rotation.y = Math.atan2(move.x, move.z);

    // Each direction is tried alone, so you slide along furniture instead of getting stuck.
    const { x, z } = root.position;
    if (this.plan.isFree([x + move.x * distance, z])) root.position.x += move.x * distance;
    if (this.plan.isFree([root.position.x, z + move.z * distance])) root.position.z += move.z * distance;
    this.boss.path = [];
    this.boss.spot = { at: [root.position.x, root.position.z], facing: root.rotation.y, sitting: false };
  }

  private spotFor(worker: Worker): Spot {
    const { meeting } = this.sim.state;
    const seat = meeting?.attendees.indexOf(worker.id) ?? -1;
    if (seat >= 0) return meetingSeat(seat);
    return worker.away?.kind === "break" ? breakSpot(worker.desk) : deskSeat(worker.desk);
  }

  private speech(id: string): string | undefined {
    const { meeting } = this.sim.state;
    const line = meeting?.lines.at(-1);
    const speaking = meeting && (meeting.phase === "talking" || meeting.phase === "replying") && meeting.timer > 0;
    if (speaking && line?.speaker === id) return line.text;
    const { chatter } = this.sim;
    return chatter?.workerId === id ? chatter.text : undefined;
  }

  private sendTo(figure: Figure, spot: Spot): void {
    const { x, z } = figure.person.root.position;
    figure.path = this.plan.path([x, z], spot.at);
    const end = figure.path.at(-1) ?? [x, z];
    // Remembers the wish, unless the spot can't be reached exactly.
    figure.spot = sameSpot(spot, standing(end)) ? spot : { ...standing(end), facing: figure.person.root.rotation.y };
  }

  private walk(figure: Figure, distance: number): void {
    const { position, rotation } = figure.person.root;
    let left = distance;
    while (left > 0 && figure.path.length > 0) {
      const [x, z] = figure.path[0];
      const dx = x - position.x;
      const dz = z - position.z;
      const length = Math.hypot(dx, dz);
      if (length > 0.01) rotation.y = Math.atan2(dx, dz);
      if (length <= left) {
        position.set(x, 0, z);
        figure.path.shift();
      } else {
        position.x += (dx / length) * left;
        position.z += (dz / length) * left;
      }
      left -= length;
    }
  }

  private settle({ person, spot }: Figure, busy: boolean): void {
    person.root.rotation.y = spot.facing;
    person.pose(spot.sitting ? (busy ? "type" : "sit") : "stand", this.time);
  }

  private addWorker(worker: Worker, spot: Spot): Figure {
    const { color, name } = department(worker.dept);
    const tag = this.addTag(worker.name, name, () => this.onWorker(worker.id));
    const figure = this.addFigure(new Person(lookFor(worker.name, color)), spot, tag);
    figure.person.root.traverse((object) => { object.userData.id = worker.id; });
    this.workers.set(worker.id, figure);
    return figure;
  }

  private addFigure(person: Person, spot: Spot, tag: Tag): Figure {
    person.root.position.set(spot.at[0], 0, spot.at[1]);
    this.scene.add(person.root);
    return { person, tag, path: [], spot };
  }

  // ---- Input

  private listen(canvas: HTMLCanvasElement): void {
    let down: { x: number; y: number } | null = null;
    canvas.addEventListener("pointerdown", ({ clientX: x, clientY: y }) => { down = { x, y }; });
    canvas.addEventListener("pointerup", ({ clientX: x, clientY: y }) => {
      // A longer movement is a camera drag, not a click.
      if (down && Math.hypot(x - down.x, y - down.y) < CLICK_DISTANCE) this.click(x, y);
      down = null;
    });
    window.addEventListener("keydown", (event) => {
      const typing = event.target instanceof Element && event.target.closest("input, select, textarea");
      if (typing || event.ctrlKey || event.metaKey || event.altKey || !(event.code in KEYS)) return;
      event.preventDefault();
      this.keys.add(event.code);
    });
    window.addEventListener("keyup", (event) => this.keys.delete(event.code));
    window.addEventListener("blur", () => this.keys.clear());
    window.addEventListener("resize", () => this.resize());
  }

  private click(x: number, y: number): void {
    const pointer = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, this.camera);
    const people = [...this.workers.values()].map(({ person }) => person.root);
    const [hit] = ray.intersectObjects([this.room.floor, ...people], true);
    if (!hit) return;
    if (hit.object !== this.room.floor) {
      this.onWorker(hit.object.userData.id as string);
      return;
    }
    const target: Point = [hit.point.x, hit.point.z];
    const chair = [BOSS_SEAT, BOSS_MEETING_SEAT].find(
      ({ at }) => Math.hypot(at[0] - target[0], at[1] - target[1]) < CHAIR_SNAP,
    );
    this.sendTo(this.boss, chair ?? standing(target));
  }

  // ---- Scene

  private updateRoom(): void {
    const { level } = this.sim.state;
    if (level === this.level) return;
    this.room?.dispose();
    this.level = level;
    this.changed = true;
    this.staleShadows = true;
    this.room = new Room(level, this.sim.desks);
    this.plan = new FloorPlan(level);
    this.scene.add(this.room.group);
    this.showWholeOffice();
  }

  private showWholeOffice(): void {
    const { target } = this.controls;
    const distance = Math.max(1, (ROOMY_ASPECT * window.innerHeight) / window.innerWidth);
    target.set(0, 0, (FRONT + backWall(this.level)) / 2);
    this.camera.position.set(0, 27 + this.level * 4, 32 + this.level * 3).multiplyScalar(distance).add(target);
  }

  private resize(): void {
    const { innerWidth, innerHeight } = window;
    this.camera.aspect = innerWidth / innerHeight;
    // Moves the scene up where panels open over the lower half.
    const shift = innerWidth <= NARROW ? innerHeight * 0.16 : 0;
    this.camera.setViewOffset(innerWidth, innerHeight, 0, shift, innerWidth, innerHeight);
    this.renderer.setSize(innerWidth, innerHeight);
    this.changed = true;
  }

  private addLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xa89a88, 2.1));
    const sun = new THREE.DirectionalLight(0xfff3df, 2.2);
    sun.position.set(14, 30, 8);
    sun.target.position.set(0, 0, -8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 30, bottom: -30, far: 100 });
    this.scene.add(sun, sun.target);
  }

  // ---- Name tags and speech bubbles

  private placeTag({ person, tag, path, spot }: Figure): void {
    const seated = spot.sitting && path.length === 0;
    const position = person.root.position.clone().setY(seated ? 2.05 : 2.5).project(this.camera);
    const x = ((position.x + 1) / 2) * window.innerWidth;
    const y = ((1 - position.y) / 2) * window.innerHeight;
    const place = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    if (tag.place === place) return;
    tag.place = place;
    tag.root.hidden = position.z > 1;
    tag.root.style.transform = place;
  }

  private setBubble({ bubble }: Tag, text = ""): void {
    if (bubble.textContent === text) return;
    bubble.textContent = text;
    bubble.hidden = text === "";
  }

  private addTag(name: string, detailText = "", onClick?: () => void): Tag {
    const root = document.createElement("div");
    root.className = "tag";
    const bubble = document.createElement("p");
    bubble.className = "bubble";
    bubble.hidden = true;
    const label = document.createElement(onClick ? "button" : "span");
    label.className = "tag-label";
    label.textContent = name;
    if (detailText) {
      const detail = document.createElement("small");
      detail.textContent = detailText;
      label.append(detail);
    }
    if (onClick) label.addEventListener("click", onClick);
    root.append(bubble, label);
    this.tags.append(root);
    return { root, label, bubble, place: "" };
  }
}
