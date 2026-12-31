import assert from "node:assert/strict";
import test from "node:test";
import { scriptedBrain } from "./brains/scripted.ts";
import type { ClientRequest, DeptId } from "./data.ts";
import { Managers } from "./managers.ts";
import { MAX_INBOX, Simulation, parseState } from "./simulation.ts";

const request = (name: string, product: ClientRequest["product"], size: number): ClientRequest => ({
  name,
  client: "Acme",
  product,
  size,
});
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Only the given managers decide on their own. */
function setup(...managing: ("sales" | "pm" | "hr")[]) {
  const dice = { roll: 0.99 };
  const sim = new Simulation(scriptedBrain, { random: () => dice.roll });
  sim.state.inbox = [];
  sim.state.managing = { sales: false, pm: false, hr: false };
  for (const id of managing) sim.state.managing[id] = true;
  return { sim, dice, managers: new Managers(sim) };
}

/** Fills one department with work. */
function overload(sim: Simulation, dept: "development" | "qa" | "security", projects: number): void {
  const stage = { development: 3, qa: 4, security: 5 }[dept];
  for (let i = 0; i < projects; i++) {
    sim.addProject(request(`Project ${i}`, "qr", 3));
    Object.assign(sim.state.projects.at(-1)!, { stage, dueIn: 100_000 });
  }
}

test("Sales accepts the project that earns the most for its work", () => {
  const { sim, managers } = setup("sales");
  sim.state.inbox = [request("Low", "qr", 1), request("High", "bnpl", 1)];
  managers.tick(12);
  assert.deepEqual(sim.state.projects.map((p) => p.name), ["High"]);
});

test("Sales waits when the team can't finish on time, and turns down the worst when full", () => {
  const { sim, managers } = setup("sales");
  overload(sim, "development", 4);
  sim.state.inbox = [request("Next", "bnpl", 2)];
  managers.tick(12);
  assert.equal(sim.state.inbox.length, 1);
  assert.match(managers.advice("sales"), /Wait/);

  sim.state.inbox = Array.from({ length: MAX_INBOX }, (_, i) => request(`R${i}`, i === 2 ? "qr" : "gateway", 1));
  managers.tick(12);
  assert.equal(sim.state.inbox.length, MAX_INBOX - 1);
  assert.ok(!sim.state.inbox.some((r) => r.name === "R2"));
});

test("Sales looks for a new merchant when the team has time", () => {
  const { sim, managers } = setup("sales");
  managers.tick(12);
  assert.equal(sim.state.inbox.length, 1);
});

for (const dept of ["development", "qa", "security"] as const) {
  test(`Project Management asks for people when ${dept} is the bottleneck, and HR hires them`, async () => {
    const { sim, dice, managers } = setup("pm", "hr");
    // High enough that nobody leaves for coffee, low enough that applicants say yes.
    dice.roll = 0.5;
    overload(sim, dept, 6);
    const working = () => sim.team(dept as DeptId).length;
    managers.tick(12);
    assert.ok(sim.state.openings.some((o) => o.byHr), "HR opened a position in the same round");

    for (let i = 0; i < 400 && working() < 2; i++) {
      sim.tick(1);
      managers.tick(1);
      await flush();
    }
    assert.ok(working() >= 2);
  });
}

test("Project Management speeds up the work when a project might be late", () => {
  const { sim, managers } = setup("pm");
  sim.addProject(request("Urgent", "qr", 1));
  const [project] = sim.state.projects;
  project.dueIn = 200;
  managers.tick(12);
  assert.ok(project.dueIn > 200, "first asks for more time, which is free");
  project.dueIn = 100;
  managers.tick(12);
  assert.ok(sim.state.speedLeft > 0, "then speeds up the work");
});

test("Project Management approves the most careful build that finishes on time", () => {
  for (const [dueIn, style] of [[2000, "careful"], [240, "standard"], [150, "fast"]] as const) {
    const { sim, managers } = setup("pm");
    sim.addProject(request("Checkout", "gateway", 1));
    const [project] = sim.state.projects;
    Object.assign(project, { stage: 3, status: "approval", dueIn });
    assert.match(managers.advice("pm"), new RegExp(`Approve a ${style} build`));
    managers.tick(12);
    assert.equal(project.status, "active");
    assert.equal(project.style, style);
    assert.ok(sim.state.news.some((n) => n.text.startsWith(`Project Management approved a ${style} build`)));
  }
});

test("builds wait for the boss when Project Management is switched off", () => {
  const { sim, managers } = setup("sales", "hr");
  sim.addProject(request("Checkout", "gateway", 1));
  const [project] = sim.state.projects;
  Object.assign(project, { stage: 3, status: "approval" });
  managers.tick(12);
  assert.equal(project.status, "approval");
});

test("nothing is sped up while everything is on time", () => {
  const { sim, managers } = setup("pm");
  sim.addProject(request("Relaxed", "qr", 1));
  const { money } = sim.state;
  managers.tick(12);
  assert.equal(sim.state.money, money);
  assert.match(managers.advice("pm"), /on track/);
});

test("Project Management expands the office when people are needed but desks are full", () => {
  const { sim, managers } = setup("pm");
  overload(sim, "development", 6);
  const [hr] = sim.team("hr");
  while (sim.freeDesks > 0) {
    const desk = sim.state.workers.length;
    sim.state.workers.push({ ...hr, id: `x${desk}`, name: `Extra ${desk}`, desk });
  }
  managers.tick(12);
  managers.tick(12);
  assert.ok(sim.state.building > 0);
});

test("HR hires nobody without a need or without the money", () => {
  const { sim, managers } = setup("hr");
  managers.tick(12);
  assert.equal(sim.state.openings.length, 0);

  overload(sim, "development", 6);
  sim.state.money = 200_000;
  managers.tick(12);
  assert.equal(sim.state.openings.length, 0);
  assert.match(managers.advice("hr"), /can't afford/);

  sim.state.money = 5_000_000;
  managers.tick(12);
  assert.equal(sim.state.openings.length, 1);
});

test("managers do nothing when the boss switches them off, but still give advice", () => {
  const { sim, managers } = setup();
  sim.state.inbox = [request("Offer", "bnpl", 1)];
  overload(sim, "qa", 6);
  const before = JSON.stringify(sim.state);
  managers.tick(12);
  assert.equal(JSON.stringify(sim.state), before);
  assert.match(managers.advice("pm"), /QA has/);
  assert.match(managers.advice("hr"), /Hire someone for QA/);
});

test("games saved before managers existed still load", () => {
  const { sim } = setup();
  const { managing: _, staffRequests: __, ...old } = sim.state;
  const state = parseState(JSON.stringify(old));
  assert.deepEqual(state?.managing, { sales: true, pm: true, hr: true });
  assert.deepEqual(state?.staffRequests, []);
});
