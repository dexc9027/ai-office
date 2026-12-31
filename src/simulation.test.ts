import assert from "node:assert/strict";
import test from "node:test";
import { withFallback, type WorkerBrain } from "./brain.ts";
import { scriptedBrain } from "./brains/scripted.ts";
import { DEPARTMENTS, NAMES, PIPELINE, PRODUCTS, ROLES, SAMPLE_REQUESTS, type ClientRequest } from "./data.ts";
import {
  DESKS_AT_START,
  DESKS_PER_EXPANSION,
  EXPANSIONS,
  MAX_OPENINGS,
  MONTH,
  START_MONEY,
  Simulation,
  monthlyPayments,
  parseState,
} from "./simulation.ts";

const PROJECT: ClientRequest = { name: "Shop", client: "Acme", product: "gateway", size: 1 };
const DEVELOPMENT = PIPELINE.findIndex((d) => d.id === "development");
const flush = () => new Promise((resolve) => setImmediate(resolve));

async function runUntil(sim: Simulation, done: () => boolean): Promise<void> {
  for (let i = 0; i < 5000 && !done(); i++) {
    sim.tick(1);
    await flush();
  }
  assert.ok(done(), "the simulation did not get there in time");
}

function setup(roll = 0.99, brain: WorkerBrain = scriptedBrain) {
  const dice = { roll };
  const sim = new Simulation(brain, { random: () => dice.roll });
  sim.addProject(PROJECT);
  return { sim, dice, project: sim.state.projects[0] };
}

/** Opens a position and waits until people have applied. */
async function openAndWait(sim: Simulation, role: string, channel: "board" | "agency" | "referral" = "board") {
  sim.openPosition(role, "mid", channel);
  const opening = sim.state.openings.at(-1)!;
  await runUntil(sim, () => opening.applicants.length > 0);
  return opening;
}

test("a project waits for approval, then is delivered and paid", async () => {
  const { sim, project } = setup();
  await runUntil(sim, () => project.status === "approval");
  for (let i = 0; i < 60; i++) sim.tick(1);
  assert.equal(project.status, "approval");
  assert.equal(project.stage, DEVELOPMENT);

  sim.approve(project.id, "standard");
  await runUntil(sim, () => project.status === "done");
  assert.deepEqual(project.documents.map((d) => d.by), PIPELINE.map((d) => d.id));
  assert.equal(project.stars, 5);
  assert.ok(sim.state.news.some((n) => n.text.includes("went live on time")));
  assert.ok(sim.state.reputation > 60);
});

test("late work pays less and disappoints the client", async () => {
  const { sim, project } = setup();
  const { fee } = project;
  await runUntil(sim, () => project.status === "approval");
  project.dueIn = 0;
  sim.approve(project.id, "standard");
  await runUntil(sim, () => project.status === "done");
  assert.ok(project.fee < fee);
  assert.equal(project.stars, 3);
});

test("QA can send a project back to Development", async () => {
  const { sim, dice, project } = setup();
  await runUntil(sim, () => project.status === "approval");
  sim.approve(project.id, "fast");
  await runUntil(sim, () => PIPELINE[project.stage].id === "qa");
  dice.roll = 0;
  await runUntil(sim, () => project.reworks === 1);
  assert.equal(project.stage, DEVELOPMENT);
  dice.roll = 0.99;
  await runUntil(sim, () => project.status === "done");
  assert.equal(project.stars, 4);
  assert.equal(project.documents.length, PIPELINE.length);
});

test("the company starts with 5 million and a large office", () => {
  const sim = new Simulation(scriptedBrain);
  assert.equal(START_MONEY, 5_000_000);
  assert.equal(sim.state.money, START_MONEY);
  assert.equal(sim.desks, 24);
  assert.equal(sim.freeDesks, 17);
  assert.match(sim.state.news[0].text, /\$5,000,000/);
});

test("a finished project earns MDR on every payment, growing over time", async () => {
  const { sim, project } = setup();
  assert.equal(sim.monthlyMdr, 0);
  await runUntil(sim, () => project.status === "approval");
  sim.approve(project.id, "standard");
  await runUntil(sim, () => project.status === "done");

  const [product] = sim.state.products;
  const { rate, ticket } = PRODUCTS.gateway;
  const early = monthlyPayments(product);
  const { money } = sim.state;
  const { earned } = product;
  sim.state.payIn = 10_000;
  for (let i = 0; i < 100; i++) sim.tick(0.5);
  assert.ok(product.transactions > 0);
  assert.ok(Number.isInteger(product.transactions));
  assert.equal(product.processed, product.transactions * ticket);
  assert.ok(Math.abs(product.earned - (product.processed * rate) / 100) < 0.01);
  assert.ok(Math.abs(sim.state.money - money - (product.earned - earned)) < 0.01);
  assert.ok(monthlyPayments(product) > early);

  product.age = 100 * MONTH;
  assert.equal(monthlyPayments(product), product.volume);
  assert.equal(Math.round(sim.monthlyMdr), Math.round(sim.expectedMdr(PROJECT)), "5 stars reach the full amount");
});

test("a merchant can negotiate the MDR of a live product", async () => {
  const { sim, project } = setup();
  await runUntil(sim, () => project.status === "approval");
  sim.approve(project.id, "standard");
  await runUntil(sim, () => project.status === "done");
  const [product] = sim.state.products;
  const { rate, volume } = product;
  sim.state.event = { id: "rate", text: "", productId: product.id };
  sim.answerEvent(0);
  assert.ok(product.rate < rate);
  sim.state.event = { id: "rate", text: "", productId: product.id };
  sim.answerEvent(1);
  assert.ok(product.volume < volume);
});

test("hiring goes from open position to interview, offer, notice and first day", async () => {
  const { sim, dice } = setup();
  const opening = await openAndWait(sim, "backend");
  assert.equal(new Set(opening.applicants.map((a) => a.name)).size, 4);
  const [applicant] = opening.applicants;
  sim.interview(opening.id, applicant.name);
  await runUntil(sim, () => applicant.interview === "done");

  dice.roll = 0;
  sim.makeOffer(opening.id, applicant.name, "asking");
  assert.equal(sim.state.openings.length, 0);
  assert.equal(sim.state.joining.length, 1);
  assert.equal(sim.freeDesks, 16, "the desk is kept free");
  assert.equal(sim.team("development").length, 1, "still serving notice");

  const { payroll } = sim;
  dice.roll = 0.99;
  await runUntil(sim, () => sim.team("development").length === 2);
  assert.equal(sim.payroll, payroll + applicant.salary);
  assert.equal(sim.team("development")[1].role, "backend");
});

test("people can turn down an offer and then leave the list", async () => {
  const { sim } = setup();
  const opening = await openAndWait(sim, "fraud", "referral");
  for (const { name } of [...opening.applicants]) sim.makeOffer(opening.id, name, "below");
  assert.equal(sim.state.openings.length, 0);
  assert.equal(sim.state.joining.length, 0);
});

test("a recruitment agency charges a share of the yearly salary", async () => {
  const { sim, dice } = setup();
  const opening = await openAndWait(sim, "compliance", "agency");
  const [applicant] = opening.applicants;
  dice.roll = 0;
  const { money } = sim.state;
  sim.makeOffer(opening.id, applicant.name, "asking");
  assert.equal(money - sim.state.money, Math.round(applicant.salary * 12 * 0.15));
});

test("no offers without a free desk, until the office is expanded", async () => {
  const { sim, dice } = setup();
  const [qa] = sim.team("qa");
  while (sim.freeDesks > 0) {
    const desk = sim.state.workers.length;
    sim.state.workers.push({ ...qa, id: "x" + desk, name: "Extra " + desk, desk });
  }
  assert.equal(sim.state.workers.length, DESKS_AT_START);
  const opening = await openAndWait(sim, "backend");
  const [{ name }] = opening.applicants;
  dice.roll = 0;
  sim.makeOffer(opening.id, name, "above");
  assert.equal(sim.state.joining.length, 0);

  dice.roll = 0.99;
  sim.expand();
  await runUntil(sim, () => sim.state.level === 1);
  assert.equal(sim.freeDesks, DESKS_PER_EXPANSION);
  dice.roll = 0;
  sim.makeOffer(opening.id, name, "above");
  dice.roll = 0.99;
  await runUntil(sim, () => sim.team("development").length === 2);
  assert.equal(new Set(sim.state.workers.map((w) => w.desk)).size, sim.state.workers.length);
});

test("nothing can be bought without the money", () => {
  const { sim } = setup();
  sim.state.money = EXPANSIONS[0] - 1;
  sim.expand();
  assert.equal(sim.state.building, 0);
  sim.state.money = 0;
  sim.openPosition("backend", "mid", "board");
  sim.giveOrder("sales");
  assert.equal(sim.state.openings.length, 0);
  assert.equal(sim.state.money, 0);
});

test("the lists are complete enough for a full office", () => {
  const people = DESKS_AT_START + EXPANSIONS.length * DESKS_PER_EXPANSION;
  assert.equal(new Set(NAMES).size, NAMES.length);
  assert.ok(NAMES.length >= people + MAX_OPENINGS * 4);
  for (const { id } of DEPARTMENTS) assert.ok(ROLES.some((r) => r.dept === id), id);
  for (const { product } of SAMPLE_REQUESTS) assert.ok(PRODUCTS[product]);
});

test("two people in a department work on two projects, and cover for each other", () => {
  const { sim } = setup();
  sim.addProject({ ...PROJECT, name: "Second" });
  const [sales] = sim.team("sales");
  sim.state.workers.push({ ...sales, id: "extra", name: "Extra", desk: 20 });
  const [first, second] = sim.team("sales");
  assert.equal(sim.task(first)?.name, "Shop");
  assert.equal(sim.task(second)?.name, "Second");
  void sim.talk(first.id, { kind: "break", text: "" });
  assert.equal(sim.activity(first), "break");
  assert.equal(sim.task(second)?.name, "Shop");
});

test("every department has an order, with a waiting time", () => {
  for (const { id } of DEPARTMENTS) {
    const { sim } = setup();
    sim.giveOrder(id);
    const { money } = sim.state;
    assert.ok(sim.state.cooldowns[id]! > 0, id);
    sim.giveOrder(id);
    assert.equal(sim.state.money, money, `${id} can't be ordered twice in a row`);
  }
});

test("a department can't take orders while everyone is away, and must keep one person", () => {
  const { sim } = setup();
  const [hr] = sim.team("hr");
  sim.letGo(hr.id);
  assert.equal(sim.team("hr").length, 1);
  void sim.talk(hr.id, { kind: "break", text: "" });
  sim.openPosition("qa-engineer", "mid", "board");
  assert.equal(sim.state.openings.length, 0);
});

test("training raises skill", async () => {
  const { sim } = setup();
  const [worker] = sim.team("qa");
  sim.train(worker.id);
  assert.equal(sim.activity(worker), "training");
  await runUntil(sim, () => worker.skill === 3);
});

test("a meeting survives a reload, hears the boss and creates a task", async () => {
  const { sim: first } = setup();
  const ids = [...first.team("qa"), ...first.team("development")].map((w) => w.id);
  first.callMeeting("quality", ids);
  await runUntil(first, () => first.state.meeting?.lines.length === 1);

  const sim = new Simulation(scriptedBrain, { state: parseState(JSON.stringify(first.state)), random: () => 0.99 });
  await runUntil(sim, () => sim.state.meeting?.phase === "boss");
  assert.equal(sim.activity(sim.worker(ids[0])!), "meeting");
  sim.speak("Let's fix this.", "encourage");
  await runUntil(sim, () => sim.state.meeting?.phase === "deciding");
  assert.equal(sim.state.meeting?.lines.length, 5);
  sim.decide("checklist");
  assert.equal(sim.state.meeting, null);
  assert.equal(sim.state.minutes.length, 1);
  assert.equal(sim.state.tasks.length, 1);
  await runUntil(sim, () => sim.state.tasks.length === 0);
  assert.ok(sim.state.qualityLeft > 0);
});

test("events wait for an answer, then have an effect", async () => {
  const { sim } = setup();
  await runUntil(sim, () => sim.state.event !== null);
  assert.equal(sim.state.event?.id, "press");
  const { reputation } = sim.state;
  sim.answerEvent(0);
  assert.equal(sim.state.event, null);
  assert.equal(sim.state.reputation, reputation + 5);
});

test("salaries are paid each month, and debt worries the team", () => {
  const { sim } = setup();
  sim.state.money = 1000;
  const [worker] = sim.team("hr");
  const { mood } = worker;
  const { payroll } = sim;
  assert.ok(payroll > 0);
  sim.tick(MONTH);
  assert.equal(sim.state.money, 1000 - payroll);
  assert.ok(worker.mood < mood);
});

test("a stage waits for a slow brain", async () => {
  let finish: (text: string) => void = () => {};
  const slow: WorkerBrain = { ...scriptedBrain, doWork: () => new Promise((resolve) => { finish = resolve; }) };
  const { sim, project } = setup(0.99, slow);
  for (let i = 0; i < 100; i++) sim.tick(1);
  assert.equal(project.stage, 0);
  finish("Finished");
  await flush();
  sim.tick(1);
  assert.equal(project.stage, 1);
});

test("a failing brain falls back to the scripted one", async () => {
  const failing: WorkerBrain = { ...scriptedBrain, reply: async () => { throw new Error("AI unavailable"); } };
  const { sim } = setup(0.99, withFallback(failing, scriptedBrain));
  assert.match(await sim.talk(sim.team("qa")[0].id, { kind: "status", text: "" }), /nothing to work on/);
});

test("progress can be saved, and old or bad saves are ignored", () => {
  const { sim } = setup();
  assert.deepEqual(parseState(JSON.stringify(sim.state)), JSON.parse(JSON.stringify(sim.state)));
  assert.equal(parseState('{"version":2}'), undefined);
  assert.equal(parseState("{bad"), undefined);
  assert.equal(parseState(null), undefined);
});
