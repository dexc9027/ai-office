import "./style.css";
import type { WorkerBrain } from "./brain.ts";
import { scriptedBrain } from "./brains/scripted.ts";
import { CONFIG, type BrainName } from "./config.ts";
import { Managers } from "./managers.ts";
import { Office } from "./office.ts";
import { Panels } from "./panels.ts";
import { Simulation, parseState } from "./simulation.ts";

const SAVE_KEY = "ai-office";
const SAVE_EVERY_MS = 5000;
/** A longer gap means the page was hidden or asleep. The office stops while nobody is watching. */
const MAX_GAP_SECONDS = 1;
/** Screen refreshes don't come at exact times. */
const FRAME_TOLERANCE_MS = 4;
/** Keeps people from jumping when the page is slow. */
const MAX_STEP_SECONDS = 0.1;

// Real AI plugs in here later: ai: withFallback(aiBrain, scriptedBrain)
const BRAINS: Record<BrainName, WorkerBrain> = {
  scripted: scriptedBrain,
};

const byId = (id: string): HTMLElement => document.getElementById(id)!;

let paused = false;
let speed = 1;
let resetting = false;

const sim = new Simulation(BRAINS[CONFIG.brain], { state: parseState(localStorage.getItem(SAVE_KEY)) });

const managers = new Managers(sim);

function save(): void {
  if (!resetting) localStorage.setItem(SAVE_KEY, JSON.stringify(sim.state));
}

const panels = new Panels(byId("ui"), sim, managers, {
  setPaused: (value) => { paused = value; },
  setSpeed: (value) => { speed = value; },
  reset: () => {
    resetting = true;
    localStorage.removeItem(SAVE_KEY);
    location.reload();
  },
});
sim.onChange = () => panels.refresh();

function start(office: Office): void {
  let last = performance.now();
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    // Screens refresh 60 times a second or more. Drawing less often keeps the computer cool.
    if (now - last < 1000 / office.fps - FRAME_TOLERANCE_MS) return;
    // One second in the office is one real second, unless you fast forward.
    const seconds = Math.min((now - last) / 1000, MAX_GAP_SECONDS);
    last = now;
    // Several normal steps instead of one big one, so nothing is skipped.
    for (let i = 0; i < (paused ? 0 : speed); i++) {
      sim.tick(seconds);
      managers.tick(seconds);
    }
    const step = Math.min(seconds, MAX_STEP_SECONDS);
    office.update(step, paused ? 0 : step * speed);
  };
  requestAnimationFrame(frame);
  setInterval(() => panels.updateLive(), 250);
  setInterval(save, SAVE_EVERY_MS);
  window.addEventListener("pagehide", save);
}

let office: Office | null = null;
try {
  office = new Office(byId("scene") as HTMLCanvasElement, byId("tags"), sim, (id) => panels.open({ kind: "worker", id }));
} catch (error) {
  console.error(error);
  const message = document.createElement("p");
  message.className = "fatal";
  message.textContent = "The 3D office couldn't start. Check that WebGL is turned on in your browser.";
  document.body.append(message);
}
if (office) start(office);
