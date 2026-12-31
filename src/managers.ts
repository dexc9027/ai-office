import { PIPELINE, ROLES, department, type BuildStyle, type ClientRequest, type DeptId, type ManagerId } from "./data.ts";
import {
  MAX_INBOX,
  MAX_OPENINGS,
  STYLES,
  projectDeadline,
  typicalPay,
  type Opening,
  type Project,
  type Simulation,
} from "./simulation.ts";

interface Load {
  dept: DeptId;
  /** Seconds of work waiting for each person. */
  seconds: number;
}

const THINK_EVERY = 12;
/** Part of a deadline that Sales plans with. The rest is for bugs and breaks. */
const PLANNED_SHARE = 0.9;
/** Work per person at which Project Management asks for more people. */
const BUSY = 360;
/** HR also notices this by itself, when nobody asked. */
const OVERLOADED = 420;
/** Below this, a request for more people is withdrawn. */
const CALM = 200;
/** HR only hires if the money would last this many months. */
const RUNWAY_MONTHS = 12;
const SAFE_MONEY = 100_000;
/** Largest part of the money that Project Management may spend on a bigger office. */
const EXPANSION_SHARE = 0.2;
const RESTED = 60;
const STYLE_REASONS: Record<BuildStyle, string> = {
  careful: "We have enough time to do it well.",
  standard: "That should be ready on time.",
  fast: "We need to hurry to finish on time.",
};

const minutes = (seconds: number): string => {
  const whole = Math.max(1, Math.round(seconds / 60));
  return `${whole} ${whole === 1 ? "minute" : "minutes"}`;
};

/** Lets Sales, Project Management and HR run their part of the company. */
export class Managers {
  private readonly sim: Simulation;
  private thinkIn = THINK_EVERY;

  constructor(sim: Simulation) {
    this.sim = sim;
  }

  tick(seconds: number): void {
    this.thinkIn -= seconds;
    if (this.thinkIn > 0) return;
    this.thinkIn = THINK_EVERY;
    if (this.isManaging("sales")) this.sell();
    if (this.isManaging("pm")) this.plan();
    if (this.isManaging("hr")) this.recruit();
  }

  /** What a manager thinks right now. Useful when the boss makes the decisions. */
  advice(id: ManagerId): string {
    switch (id) {
      case "sales":
        return this.salesAdvice();
      case "pm":
        return this.planningAdvice();
      case "hr":
        return this.hiringAdvice();
    }
  }

  // ---- Sales: which projects can we accept?

  private sell(): void {
    const { sim } = this;
    const { inbox, money, cooldowns } = sim.state;
    const best = this.bestRequest();
    if (best) {
      sim.accept(inbox.indexOf(best));
      this.tell("sales", `We can finish ${best.name} on time, so I accepted it.`);
      return;
    }
    if (inbox.length >= MAX_INBOX) {
      const worst = [...inbox].sort((a, b) => this.value(a) - this.value(b))[0];
      sim.decline(inbox.indexOf(worst));
      this.tell("sales", `We're full, so I turned down ${worst.name}. It would have earned the least.`);
      return;
    }
    if (inbox.length === 0 && !cooldowns.sales && money > SAFE_MONEY && this.canFinish(2)) {
      sim.giveOrder("sales");
      this.tell("sales", "The team has time, so I found us a new merchant.");
    }
  }

  private salesAdvice(): string {
    const { inbox } = this.sim.state;
    const best = this.bestRequest();
    if (best) return `Accept ${best.name}. We can finish it on time.`;
    if (inbox.length > 0) return "Wait before accepting more. The team is too busy to finish on time.";
    return this.canFinish(2) ? "We have time for a new merchant." : "The team is busy enough for now.";
  }

  /** The request that earns the most for the work it takes, out of those we can finish on time. */
  private bestRequest(): ClientRequest | undefined {
    return this.sim.state.inbox
      .filter((request) => this.canFinish(request.size))
      .sort((a, b) => this.value(b) - this.value(a))[0];
  }

  private value(request: ClientRequest): number {
    return this.sim.expectedMdr(request) / request.size;
  }

  private canFinish(size: number): boolean {
    const work = PIPELINE.reduce((sum, { seconds }) => sum + seconds * size, 0);
    return work + this.busiest().seconds <= projectDeadline(size) * PLANNED_SHARE;
  }

  // ---- Project Management: how can we go faster?

  private plan(): void {
    const { sim } = this;
    const { state } = sim;
    for (const project of this.waitingForApproval()) {
      const style = this.styleFor(project);
      sim.approve(project.id, style, "Project Management");
      this.tell("pm", `I approved a ${style} build of ${project.name}. ${STYLE_REASONS[style]}`);
    }
    state.staffRequests = state.staffRequests.filter((dept) => this.load(dept, true).seconds > CALM);

    const busiest = this.busiest(true);
    if (busiest.seconds > BUSY && !state.staffRequests.includes(busiest.dept)) {
      state.staffRequests.push(busiest.dept);
      this.tell("pm", `${this.describe(busiest)} I asked HR for more people.`);
      return;
    }
    const cost = sim.expansionCost;
    const needsDesks = sim.freeDesks === 0 && state.staffRequests.length > 0 && state.building === 0;
    if (needsDesks && cost !== undefined && cost <= state.money * EXPANSION_SHARE) {
      sim.expand();
      this.tell("pm", "We need more people but have no desks left, so I called the builders.");
      return;
    }
    if (this.atRisk().length > 0) this.speedUp();
  }

  /** Starts with what costs the least. */
  private speedUp(): void {
    const { sim } = this;
    const { cooldowns, speedLeft, money } = sim.state;
    if (!cooldowns.pm) {
      sim.giveOrder("pm");
      this.tell("pm", "Some projects might be late, so I agreed more time with our merchants.");
      return;
    }
    if (speedLeft > 0 || money < SAFE_MONEY) return;
    if (!cooldowns.architecture && sim.canTakeOrders("architecture")) {
      sim.giveOrder("architecture");
      this.tell("pm", "We're at risk of being late, so Architecture is simplifying the designs.");
      return;
    }
    const developers = sim.team("development");
    const mood = developers.reduce((sum, worker) => sum + worker.mood, 0) / developers.length;
    if (this.busiest().dept !== "development" || mood < RESTED) return;
    if (!cooldowns.development && sim.canTakeOrders("development")) {
      sim.giveOrder("development");
      this.tell("pm", "Development is holding us up, so I asked for some overtime.");
    }
  }

  private planningAdvice(): string {
    const [waiting] = this.waitingForApproval();
    const approval = waiting ? ` Approve a ${this.styleFor(waiting)} build of ${waiting.name}.` : "";
    const late = this.atRisk().length;
    const busiest = this.busiest(true);
    if (busiest.seconds > BUSY) return `${this.describe(busiest)} Hire more people there.${approval}`;
    if (late > 0) return `${late} ${late === 1 ? "project" : "projects"} might be late. Speed up the work.${approval}`;
    return `Everything is on track.${approval}`;
  }

  private waitingForApproval(): Project[] {
    return this.sim.state.projects.filter((p) => p.status === "approval");
  }

  /** The most careful build that still finishes on time. */
  private styleFor(project: Project): BuildStyle {
    if (this.finishTime(project, "careful") <= project.dueIn * PLANNED_SHARE) return "careful";
    return this.finishTime(project, "standard") <= project.dueIn ? "standard" : "fast";
  }

  /** Projects that will probably miss their deadline. */
  private atRisk(): Project[] {
    return this.sim.state.projects.filter(
      (project) => project.status === "active" && this.finishTime(project, project.style) > project.dueIn,
    );
  }

  /** Seconds until a project is probably finished, including waiting behind other projects. */
  private finishTime(project: Project, style: BuildStyle): number {
    let own = 0;
    let longestQueue = 0;
    PIPELINE.forEach(({ id }, stage) => {
      const left = workLeft(project, stage);
      if (left === 0) return;
      own += id === "development" ? left / STYLES[style].speed : left;
      longestQueue = Math.max(longestQueue, this.load(id).seconds - left / this.people(id));
    });
    return own + longestQueue;
  }

  // ---- HR: when do we hire, and whom?

  private recruit(): void {
    const { sim } = this;
    const { openings, staffRequests } = sim.state;
    const mine = openings.filter((opening) => opening.byHr);
    for (const opening of mine) this.fill(opening);

    const dept = this.hiringNeed();
    if (!dept || !this.canAfford(dept) || openings.length >= MAX_OPENINGS || sim.freeDesks <= mine.length) return;
    const asked = staffRequests.includes(dept);
    sim.openPosition(this.roleFor(dept), "mid", "board", true);
    sim.state.staffRequests = staffRequests.filter((d) => d !== dept);
    const { name } = department(dept);
    this.tell("hr", asked ? `I'm looking for someone for ${name}, as requested.` : `${name} is overloaded, so I'm hiring.`);
  }

  /** Interviews everyone, then makes an offer to the best person. */
  private fill(opening: Opening): void {
    const { applicants } = opening;
    if (applicants.length === 0) return;
    for (const { name, interview } of applicants) {
      if (interview === "none") this.sim.interview(opening.id, name);
    }
    if (this.sim.freeDesks < 1 || applicants.some(({ interview }) => interview !== "done")) return;
    const [best] = [...applicants].sort((a, b) => b.skill - a.skill || a.salary - b.salary);
    this.sim.makeOffer(opening.id, best.name, "asking");
  }

  private hiringAdvice(): string {
    const dept = this.hiringNeed();
    const coming = this.sim.state.joining.length + this.sim.state.openings.length;
    if (!dept) return coming > 0 ? "We're hiring, and that should be enough for now." : "The team is the right size for the work.";
    const { name } = department(dept);
    if (this.sim.freeDesks < 1) return `${name} needs help, but there are no free desks.`;
    return this.canAfford(dept) ? `Hire someone for ${name}.` : `${name} needs help, but we can't afford more people yet.`;
  }

  private hiringNeed(): DeptId | undefined {
    const [requested] = this.sim.state.staffRequests;
    if (requested) return requested;
    const busiest = this.busiest(true);
    return busiest.seconds > OVERLOADED ? busiest.dept : undefined;
  }

  private canAfford(dept: DeptId): boolean {
    const { sim } = this;
    const loss = sim.payroll + typicalPay(this.roleFor(dept), "mid") - sim.monthlyMdr;
    return sim.state.money > Math.max(SAFE_MONEY, loss * RUNWAY_MONTHS);
  }

  /** Takes turns, so a department gets different specialists. */
  private roleFor(dept: DeptId): string {
    const roles = ROLES.filter((r) => r.dept === dept);
    return roles[this.sim.team(dept).length % roles.length].id;
  }

  // ---- Shared

  private isManaging(id: ManagerId): boolean {
    return this.sim.state.managing[id] && this.sim.canTakeOrders(id);
  }

  private tell(id: ManagerId, text: string): void {
    const team = this.sim.team(id);
    const present = team.find((w) => !w.away && this.sim.activity(w) !== "meeting");
    this.sim.announce(present ?? team[0], text);
  }

  private describe({ dept, seconds }: Load): string {
    return `${department(dept).name} has ${minutes(seconds)} of work waiting per person.`;
  }

  private busiest(withNewPeople = false): Load {
    return PIPELINE.map(({ id }) => this.load(id, withNewPeople)).reduce((a, b) => (b.seconds > a.seconds ? b : a));
  }

  private load(dept: DeptId, withNewPeople = false): Load {
    const stage = PIPELINE.findIndex((d) => d.id === dept);
    const work = this.sim.state.projects.reduce((sum, project) => sum + workLeft(project, stage), 0);
    return { dept, seconds: work / this.people(dept, withNewPeople) };
  }

  /** New people are those who are about to start, or whose job is open. */
  private people(dept: DeptId, withNewPeople = false): number {
    const { joining, openings } = this.sim.state;
    const now = this.sim.team(dept).length;
    if (!withNewPeople) return now;
    const starting = joining.filter(({ profile }) => profile.dept === dept).length;
    const open = openings.filter(({ role }) => ROLES.find((r) => r.id === role)!.dept === dept).length;
    return now + starting + open;
  }
}

/** Seconds of work a project still needs from one department. */
function workLeft({ stage, status, progress, size }: Project, index: number): number {
  if (status === "done" || index < stage) return 0;
  const total = PIPELINE[index].seconds * size;
  return index === stage ? total * (1 - progress / 100) : total;
}
