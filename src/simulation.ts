import type { Line, Message, ProjectBrief, Situation, WorkerBrain } from "./brain.ts";
import {
  BACKGROUNDS,
  BOSS_LINES,
  CHANNELS,
  DEPARTMENTS,
  EVENTS,
  NAMES,
  OFFERS,
  PIPELINE,
  PRODUCTS,
  ROLES,
  SAMPLE_REQUESTS,
  SMALL_TALK,
  TOPICS,
  TRAITS,
  department,
  fill,
  jobTitle,
  level,
  role,
  type Activity,
  type BuildStyle,
  type Channel,
  type ChannelId,
  type ClientRequest,
  type DeptId,
  type Effect,
  type LevelId,
  type ManagerId,
  type OfferId,
  type OfficeEvent,
  type ProductId,
  type Topic,
  type TopicId,
  type TraitId,
} from "./data.ts";
import { DESKS_PER_ROW, MEETING_SEATS, ROWS_AT_START } from "./layout.ts";

export interface Profile {
  name: string;
  dept: DeptId;
  /** Id of one of the ROLES. */
  role: string;
  level: LevelId;
  trait: TraitId;
  /** 1 to 5. */
  skill: number;
  /** Per month. For applicants, this is what they ask for. */
  salary: number;
}

export interface Applicant extends Profile {
  years: number;
  background: string;
  noticeWeeks: number;
  /** Skill and personality are only known after the interview. */
  interview: "none" | "running" | "done";
  interviewLeft: number;
}

/** A job that HR is trying to fill. */
export interface Opening {
  id: number;
  role: string;
  level: LevelId;
  channel: ChannelId;
  /** Seconds until people have applied. */
  left: number;
  applicants: Applicant[];
  /** HR opened it without being told to, and also picks the person. */
  byHr: boolean;
}

/** A finished project that is live and earns MDR on every payment. */
export interface LiveProduct {
  id: number;
  name: string;
  client: string;
  product: ProductId;
  /** Percentage of each payment we keep. */
  rate: number;
  /** Monthly payments in dollars once everyone has started using it. */
  volume: number;
  /** Seconds since it went live. */
  age: number;
  /** Payments on their way. Only whole payments earn money. */
  pending: number;
  transactions: number;
  processed: number;
  earned: number;
}

export interface Worker extends Profile {
  id: string;
  desk: number;
  mood: number;
  away: { kind: "break" | "training"; left: number } | null;
  praiseIn: number;
}

export interface Project extends ProjectBrief {
  id: number;
  /** Index into PIPELINE. */
  stage: number;
  status: "active" | "approval" | "done";
  style: BuildStyle;
  /** Chance that QA finds a bug. */
  risk: number;
  reworks: number;
  /** Seconds until the deadline. Negative when late. */
  dueIn: number;
  fee: number;
  stars: number;
}

export interface Meeting {
  topicId: TopicId;
  attendees: string[];
  lines: Line[];
  turn: number;
  /** Seconds until the next thing happens. */
  timer: number;
  phase: "gathering" | "talking" | "boss" | "replying" | "deciding";
}

export interface Task {
  text: string;
  owner: string;
  effect: Effect;
  left: number;
}

export interface Minutes {
  at: number;
  topic: string;
  attendees: string[];
  lines: Line[];
  decision: string;
}

export interface State {
  version: 3;
  /** All times are office seconds. They match real seconds unless you fast forward. */
  money: number;
  reputation: number;
  level: number;
  building: number;
  workers: Worker[];
  openings: Opening[];
  /** People who said yes and are serving their notice. */
  joining: { profile: Profile; mood: number; left: number }[];
  products: LiveProduct[];
  /** Managers who decide on their own. The boss can switch each one off. */
  managing: Record<ManagerId, boolean>;
  /** Departments for which Project Management wants more people. */
  staffRequests: DeptId[];
  /** MDR earned since the last payday. */
  monthMdr: number;
  projects: Project[];
  inbox: ClientRequest[];
  tasks: Task[];
  meeting: Meeting | null;
  minutes: Minutes[];
  event: { id: string; text: string; workerId?: string; projectId?: number; productId?: number } | null;
  news: { at: number; text: string }[];
  cooldowns: Partial<Record<DeptId, number>>;
  speedLeft: number;
  qualityLeft: number;
  payIn: number;
  requestIn: number;
  eventIn: number;
  nextId: number;
  nextSample: number;
}

interface Options {
  state?: State;
  random?: () => number;
}

export const START_MONEY = 5_000_000;
/** An office month, in seconds. */
export const MONTH = 300;
export const TRAINING_COST = 5000;
export const MAX_SKILL = 5;
export const MAX_ATTENDEES = MEETING_SEATS;
export const MAX_OPENINGS = 5;
export const EXPANSIONS = [250_000, 400_000];
export const DESKS_AT_START = DESKS_PER_ROW * ROWS_AT_START;
export const DESKS_PER_EXPANSION = DESKS_PER_ROW;

/** Setup fee and monthly payments for small, medium and large projects. */
const FEES = [20_000, 50_000, 110_000];
const VOLUMES = [800_000, 2_000_000, 4_500_000];
/** Customers need time to start using a new way to pay. */
const RAMP_START = 0.25;
const RAMP_SECONDS = 2 * MONTH;
const INTERVIEW_SECONDS = 20;
const MAX_NOTICE_WEEKS = 2;
const LATE_PAY = 0.7;
const BREAK_SECONDS = 60;
const TRAINING_SECONDS = 60;
const BUILDING_SECONDS = 60;
const TASK_SECONDS = 90;
const REQUEST_EVERY = 100;
const EVENT_EVERY = 210;
const PRAISE_EVERY = 120;
const TIRED = 40;
const MAX_REWORKS = 2;
export const MAX_INBOX = 6;
const MAX_NEWS = 40;
const MAX_DELIVERED = 10;
const MAX_MINUTES = 15;

const DEVELOPMENT = PIPELINE.findIndex((d) => d.id === "development");
const QA = PIPELINE.findIndex((d) => d.id === "qa");
export const STYLES: Record<BuildStyle, { speed: number; risk: number }> = {
  fast: { speed: 1.35, risk: 0.2 },
  standard: { speed: 1, risk: 0 },
  careful: { speed: 0.75, risk: -0.25 },
};

const channel = (id: ChannelId): Channel => CHANNELS.find((c) => c.id === id)!;
const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));
const dollars = (amount: number): string => `$${Math.round(amount).toLocaleString("en-US")}`;

function newState(random: () => number): State {
  const traits = Object.keys(TRAITS) as TraitId[];
  const names = [...NAMES].sort(() => random() - 0.5);
  return {
    version: 3,
    money: START_MONEY,
    reputation: 60,
    level: 0,
    building: 0,
    workers: DEPARTMENTS.map(({ id: dept }, desk) => {
      const { id, pay } = ROLES.find((r) => r.dept === dept)!;
      return {
        id: `w${desk}`,
        name: names[desk],
        dept,
        role: id,
        level: "mid",
        trait: traits[desk % traits.length],
        skill: 2,
        salary: pay,
        desk,
        mood: 75,
        away: null,
        praiseIn: 0,
      };
    }),
    openings: [],
    joining: [],
    products: [],
    managing: { sales: true, pm: true, hr: true },
    staffRequests: [],
    monthMdr: 0,
    projects: [],
    inbox: SAMPLE_REQUESTS.slice(0, 3),
    tasks: [],
    meeting: null,
    minutes: [],
    event: null,
    news: [{ at: Date.now(), text: `Welcome, boss. You have ${dollars(START_MONEY)} to build a payments company, and three merchants are waiting.` }],
    cooldowns: {},
    speedLeft: 0,
    qualityLeft: 0,
    payIn: MONTH,
    requestIn: REQUEST_EVERY,
    eventIn: EVENT_EVERY,
    nextId: 100,
    nextSample: 3,
  };
}

export function parseState(json: string | null): State | undefined {
  try {
    const state = JSON.parse(json ?? "null") as State | null;
    if (state?.version !== 3) return undefined;
    // Games saved before managers could decide on their own.
    state.managing ??= { sales: true, pm: true, hr: true };
    state.staffRequests ??= [];
    return state;
  } catch {
    return undefined;
  }
}

/** The company's rules. Knows nothing about the 3D view or the page. */
export class Simulation {
  readonly state: State;
  /** Small talk being said right now. */
  chatter: { workerId: string; text: string } | null = null;
  onChange: () => void = () => {};

  private readonly brain: WorkerBrain;
  private readonly random: () => number;
  private readonly inProgress = new Set<string>();
  private upcomingChatter: { workerId: string; text: string }[] = [];
  private chatterIn = 12;

  constructor(brain: WorkerBrain, options: Options = {}) {
    this.brain = brain;
    this.random = options.random ?? Math.random;
    this.state = options.state ?? newState(this.random);
  }

  get canChat(): boolean {
    return this.brain.canChat;
  }

  // ---- Looking things up

  worker(id: string): Worker | undefined {
    return this.state.workers.find((w) => w.id === id);
  }

  team(dept: DeptId): Worker[] {
    return this.state.workers.filter((w) => w.dept === dept);
  }

  /** Projects waiting for a department, most important first. */
  queue(dept: DeptId): Project[] {
    return this.state.projects.filter((p) => p.status === "active" && PIPELINE[p.stage].id === dept);
  }

  /** The project a worker is busy with. Colleagues who are away are covered by the others. */
  task(worker: Worker): Project | undefined {
    if (!this.isAvailable(worker)) return undefined;
    const team = this.team(worker.dept).filter((w) => this.isAvailable(w));
    return this.queue(worker.dept)[team.indexOf(worker)];
  }

  activity(worker: Worker): Activity {
    if (this.state.meeting?.attendees.includes(worker.id)) return "meeting";
    if (worker.away) return worker.away.kind;
    return this.task(worker) ? "working" : "idle";
  }

  /** Departments can only take orders while somebody is at their desk. */
  canTakeOrders(dept: DeptId): boolean {
    return this.team(dept).some((w) => this.isAvailable(w));
  }

  get desks(): number {
    return DESKS_AT_START + this.state.level * DESKS_PER_EXPANSION;
  }

  get freeDesks(): number {
    return this.desks - this.state.workers.length - this.state.joining.length;
  }

  get topic(): Topic | undefined {
    return TOPICS.find((t) => t.id === this.state.meeting?.topicId);
  }

  feeFor(size: number): number {
    const reputationFactor = 0.7 + this.state.reputation / 200;
    return Math.round((FEES[size - 1] * reputationFactor) / 100) * 100;
  }

  /** Salaries per month. */
  get payroll(): number {
    return this.state.workers.reduce((sum, { salary }) => sum + salary, 0);
  }

  /** MDR per month at today's payment volumes. */
  get monthlyMdr(): number {
    return this.state.products.reduce((sum, product) => sum + this.mdrOf(product), 0);
  }

  /** What one live product earns per month at today's payment volume. */
  mdrOf(product: LiveProduct): number {
    return (monthlyPayments(product) * product.rate) / 100;
  }

  /** What a project can earn per month once it's live and everyone uses it. */
  expectedMdr({ product, size }: ClientRequest): number {
    return (VOLUMES[size - 1] * PRODUCTS[product].rate) / 100;
  }

  // ---- Time

  tick(seconds: number): void {
    const { state } = this;
    state.speedLeft = Math.max(0, state.speedLeft - seconds);
    state.qualityLeft = Math.max(0, state.qualityLeft - seconds);
    for (const dept of Object.keys(state.cooldowns) as DeptId[]) {
      state.cooldowns[dept] = Math.max(0, state.cooldowns[dept]! - seconds);
    }
    for (const project of state.projects) {
      if (project.status !== "done") project.dueIn -= seconds;
    }

    state.payIn -= seconds;
    if (state.payIn <= 0) this.payEveryone();
    state.requestIn -= seconds;
    if (state.requestIn <= 0) {
      state.requestIn = REQUEST_EVERY;
      this.receiveRequest();
    }
    if (!state.event) state.eventIn -= seconds;
    if (state.eventIn <= 0) this.startEvent();
    if (state.building > 0) this.build(seconds);

    this.takePayments(seconds);
    this.advanceHiring(seconds);
    this.advanceTasks(seconds);
    this.advanceMeeting(seconds);
    this.advanceChatter(seconds);
    for (const worker of [...state.workers]) this.advanceWorker(worker, seconds);
  }

  private advanceWorker(worker: Worker, seconds: number): void {
    worker.praiseIn = Math.max(0, worker.praiseIn - seconds);
    const minutes = seconds / 60;
    if (worker.away) {
      const { kind } = worker.away;
      if (kind === "break") worker.mood = clamp(worker.mood + 25 * minutes, 0, 100);
      worker.away.left -= seconds;
      if (worker.away.left > 0) return;
      worker.away = null;
      if (kind === "training") {
        worker.skill = Math.min(MAX_SKILL, worker.skill + 1);
        this.report(`${worker.name} finished training and is now skill level ${worker.skill}.`);
      } else {
        this.onChange();
      }
      return;
    }
    if (!this.isAvailable(worker)) return;

    const project = this.task(worker);
    if (project) {
      const tiring = worker.trait === "calm" ? 1.5 : 3;
      worker.mood = clamp(worker.mood - tiring * minutes, 0, 100);
      this.work(worker, project, seconds);
    } else {
      worker.mood = clamp(worker.mood + 2 * minutes, 0, 100);
    }
    const wantsCoffee = !project && this.random() < seconds / 300;
    if (worker.mood < TIRED || wantsCoffee) this.sendAway(worker, "break", BREAK_SECONDS);
  }

  // ---- Client projects

  accept(index: number): void {
    const [request] = this.state.inbox.splice(index, 1);
    if (request) this.addProject(request);
  }

  decline(index: number): void {
    const [request] = this.state.inbox.splice(index, 1);
    if (request) this.report(`You turned down ${request.name} for ${request.client}.`);
  }

  addProject({ name, client, product, size }: ClientRequest): void {
    this.state.projects.push({
      id: this.state.nextId++,
      name,
      client,
      product,
      size,
      stage: 0,
      progress: 0,
      status: "active",
      style: "standard",
      risk: 0.35,
      reworks: 0,
      dueIn: projectDeadline(size),
      fee: this.feeFor(size),
      stars: 0,
      documents: [],
    });
    this.report(`${name} started for ${client}.`);
  }

  approve(id: number, style: BuildStyle, by = "You"): void {
    const project = this.state.projects.find((p) => p.id === id);
    if (project?.status !== "approval") return;
    project.status = "active";
    project.style = style;
    project.risk += STYLES[style].risk;
    this.report(`${by} approved a ${style} build of ${project.name}.`);
  }

  prioritise(id: number): void {
    const { projects } = this.state;
    const index = projects.findIndex((p) => p.id === id);
    if (index < 0) return;
    projects.unshift(...projects.splice(index, 1));
    this.report(`${projects[0].name} is now the top priority.`);
  }

  private work(worker: Worker, project: Project, seconds: number): void {
    const stage = PIPELINE[project.stage];
    const speed =
      (0.7 + worker.mood / 250) *
      (0.8 + 0.1 * worker.skill) *
      TRAITS[worker.trait].speed *
      (this.state.speedLeft > 0 ? 1.25 : 1) *
      (stage.id === "development" ? STYLES[project.style].speed : 1);
    project.progress = Math.min(100, project.progress + (100 * seconds * speed) / (stage.seconds * project.size));

    // A stage ends only when its document exists, so a slow AI brain is waited for.
    if (!project.documents.some((d) => d.by === worker.dept)) this.requestDocument(worker, project);
    else if (project.progress >= 100) this.finishStage(worker, project);
  }

  private requestDocument(worker: Worker, project: Project): void {
    const { dept, name } = worker;
    const key = `${project.id}:${dept}`;
    if (this.inProgress.has(key)) return;
    this.inProgress.add(key);
    void this.brain.doWork(this.situation(worker), project).then((text) => {
      project.documents.push({ by: dept, author: name, text });
      this.inProgress.delete(key);
      this.onChange();
    });
  }

  private finishStage(worker: Worker, project: Project): void {
    project.progress = 0;
    if (worker.trait === "careful") project.risk -= 0.1;

    const bugChance = Math.max(0.03, project.risk - (this.state.qualityLeft > 0 ? 0.15 : 0));
    if (project.stage === QA && project.reworks < MAX_REWORKS && this.random() < bugChance) {
      project.reworks++;
      project.stage = DEVELOPMENT;
      project.progress = 50;
      project.documents = project.documents.filter((d) => d.by !== "development" && d.by !== "qa");
      this.report(`${worker.name} found a bug in ${project.name} and sent it back to Development.`);
      return;
    }
    if (project.stage === PIPELINE.length - 1) {
      this.deliver(project);
      return;
    }

    project.stage++;
    if (project.stage === DEVELOPMENT) {
      project.status = "approval";
      this.report(`${project.name} needs approval before Development starts.`);
    } else {
      this.onChange();
    }
  }

  private deliver(project: Project): void {
    const { state } = this;
    const late = project.dueIn < 0;
    const paid = late ? Math.round(project.fee * LATE_PAY) : project.fee;
    project.status = "done";
    project.stars = 5 - (late ? 2 : 0) - project.reworks;
    project.fee = paid;
    state.money += paid;
    this.changeReputation((project.stars - 3) * 2);
    this.goLive(project);

    const delivered = state.projects.filter((p) => p.status === "done");
    if (delivered.length > MAX_DELIVERED) state.projects.splice(state.projects.indexOf(delivered[0]), 1);
    this.report(
      `${project.name} went live ${late ? "late" : "on time"}. ${project.client} paid ${dollars(paid)}, gave ${project.stars} stars, and now earns you MDR on every payment.`,
    );
  }

  // ---- Live products

  /** Happy merchants send more payments through us. */
  private goLive({ id, name, client, product, size, stars }: Project): void {
    this.state.products.push({
      id,
      name,
      client,
      product,
      rate: PRODUCTS[product].rate,
      volume: VOLUMES[size - 1] * (0.5 + stars / 10),
      age: 0,
      pending: 0,
      transactions: 0,
      processed: 0,
      earned: 0,
    });
  }

  private takePayments(seconds: number): void {
    const { state } = this;
    for (const product of state.products) {
      const { ticket } = PRODUCTS[product.product];
      product.age += seconds;
      product.pending += ((monthlyPayments(product) / ticket) * seconds) / MONTH;
      const payments = Math.floor(product.pending);
      const amount = payments * ticket;
      const mdr = (amount * product.rate) / 100;
      product.pending -= payments;
      product.transactions += payments;
      product.processed += amount;
      product.earned += mdr;
      state.monthMdr += mdr;
      state.money += mdr;
    }
  }

  private receiveRequest(): void {
    const { state } = this;
    if (state.inbox.length >= MAX_INBOX) return;
    const request = SAMPLE_REQUESTS[state.nextSample++ % SAMPLE_REQUESTS.length];
    state.inbox.push(request);
    this.report(`New request from ${request.client}: ${request.name}.`);
  }

  // ---- Department orders

  giveOrder(dept: DeptId): void {
    const { order } = department(dept);
    if (!this.canTakeOrders(dept) || this.state.cooldowns[dept] || !this.pay(order.cost)) return;
    this.state.cooldowns[dept] = order.cooldown;
    this.apply(order.effect);
    this.report(order.result);
  }

  // ---- Hiring

  /** Opens a job. People apply after a while. */
  openPosition(roleId: string, levelId: LevelId, channelId: ChannelId, byHr = false): void {
    const { openings } = this.state;
    const { cost, seconds } = channel(channelId);
    if (openings.length >= MAX_OPENINGS || !this.canTakeOrders("hr") || !this.pay(cost)) return;
    openings.push({
      id: this.state.nextId++,
      role: roleId,
      level: levelId,
      channel: channelId,
      left: seconds,
      applicants: [],
      byHr,
    });
    this.report(`HR is looking for a ${jobTitle(roleId, levelId)}.`);
  }

  closePosition(id: number): void {
    this.state.openings = this.state.openings.filter((o) => o.id !== id);
    this.onChange();
  }

  interview(openingId: number, name: string): void {
    const { applicant } = this.findApplicant(openingId, name);
    if (applicant?.interview !== "none" || !this.canTakeOrders("hr")) return;
    applicant.interview = "running";
    applicant.interviewLeft = INTERVIEW_SECONDS;
    this.onChange();
  }

  offerSalary(applicant: Applicant, offerId: OfferId): number {
    const { pay } = OFFERS.find((o) => o.id === offerId)!;
    return Math.round((applicant.salary * pay) / 100) * 100;
  }

  /** One-off cost when somebody accepts, on top of their salary. */
  hireCost(opening: Opening, salary: number): number {
    const { hireFee, hireShare } = channel(opening.channel);
    return Math.round(hireFee + salary * 12 * hireShare);
  }

  /** The applicant may say no, and then looks for a job somewhere else. */
  makeOffer(openingId: number, name: string, offerId: OfferId): void {
    const { state } = this;
    const { opening, applicant } = this.findApplicant(openingId, name);
    if (!opening || !applicant || this.freeDesks < 1 || !this.canTakeOrders("hr")) return;
    const salary = this.offerSalary(applicant, offerId);
    const cost = this.hireCost(opening, salary);
    if (state.money < cost) return;

    const { chance, mood } = OFFERS.find((o) => o.id === offerId)!;
    // People prefer to work for a company they have heard good things about.
    if (this.random() >= chance + (state.reputation - 60) / 200) {
      opening.applicants = opening.applicants.filter((a) => a !== applicant);
      if (opening.applicants.length === 0) this.closePosition(opening.id);
      this.report(`${name} turned down your offer of ${dollars(salary)} a month.`);
      return;
    }

    this.pay(cost);
    this.closePosition(opening.id);
    const { dept, role: roleId, level: levelId, trait, skill, noticeWeeks } = applicant;
    state.joining.push({
      profile: { name, dept, role: roleId, level: levelId, trait, skill, salary },
      mood,
      left: (noticeWeeks * MONTH) / 4,
    });
    const start = noticeWeeks === 0 ? "right away" : `in ${noticeWeeks} ${noticeWeeks === 1 ? "week" : "weeks"}`;
    this.report(`${name} accepted your offer and starts ${start}.`);
  }

  private findApplicant(openingId: number, name: string): { opening?: Opening; applicant?: Applicant } {
    const opening = this.state.openings.find((o) => o.id === openingId);
    return { opening, applicant: opening?.applicants.find((a) => a.name === name) };
  }

  private advanceHiring(seconds: number): void {
    const { state } = this;
    for (const opening of state.openings) {
      if (opening.left > 0) {
        opening.left -= seconds;
        if (opening.left > 0) continue;
        opening.applicants = this.findApplicants(opening);
        this.report(
          `${opening.applicants.length} people applied for the ${jobTitle(opening.role, opening.level)} position.`,
        );
      }
      for (const applicant of opening.applicants) {
        if (applicant.interview !== "running") continue;
        applicant.interviewLeft -= seconds;
        if (applicant.interviewLeft > 0) continue;
        applicant.interview = "done";
        // HR's own interviews don't need the boss's attention.
        if (opening.byHr) this.onChange();
        else this.report(`The interview with ${applicant.name} is finished.`);
      }
    }

    for (const person of state.joining) person.left -= seconds;
    const starting = state.joining.filter((person) => person.left <= 0);
    if (starting.length === 0) return;
    state.joining = state.joining.filter((person) => person.left > 0);
    for (const { profile, mood } of starting) this.welcome(profile, mood);
  }

  private findApplicants(opening: Opening): Applicant[] {
    const { state } = this;
    const { applicants, talent } = channel(opening.channel);
    const { skill, years } = level(opening.level);
    const taken = new Set([
      ...state.workers.map((w) => w.name),
      ...state.joining.map((j) => j.profile.name),
      ...state.openings.flatMap((o) => o.applicants.map((a) => a.name)),
    ]);
    const names = NAMES.filter((name) => !taken.has(name));
    const traits = Object.keys(TRAITS) as TraitId[];
    return Array.from({ length: applicants }, () => ({
      name: names.splice(Math.floor(this.random() * names.length), 1)[0],
      dept: role(opening.role).dept,
      role: opening.role,
      level: opening.level,
      trait: this.pick(traits),
      skill: skill + (this.random() < talent ? 1 : 0),
      salary: Math.round((typicalPay(opening.role, opening.level) * (0.9 + this.random() * 0.3)) / 100) * 100,
      years: years[0] + Math.floor(this.random() * (years[1] - years[0] + 1)),
      background: this.pick(BACKGROUNDS),
      noticeWeeks: Math.floor(this.random() * (MAX_NOTICE_WEEKS + 1)),
      interview: "none" as const,
      interviewLeft: 0,
    }));
  }

  private welcome(profile: Profile, mood: number): void {
    const { state } = this;
    const used = new Set(state.workers.map((w) => w.desk));
    let desk = 0;
    while (used.has(desk)) desk++;
    state.workers.push({ ...profile, id: `w${state.nextId++}`, desk, mood, away: null, praiseIn: 0 });
    this.report(`${profile.name} joined ${department(profile.dept).name}. Say hello!`);
  }

  // ---- Staff

  /** Every department keeps at least one person. */
  canLetGo(worker: Worker): boolean {
    return this.team(worker.dept).length > 1 && this.activity(worker) !== "meeting" && this.canTakeOrders("hr");
  }

  letGo(id: string): void {
    const worker = this.worker(id);
    if (!worker || !this.canLetGo(worker) || !this.pay(worker.salary)) return;
    this.state.workers = this.state.workers.filter((w) => w !== worker);
    this.changeMood(this.state.workers, -8);
    this.report(`${worker.name} has left with a month's pay. The team is a little shaken.`);
  }

  train(id: string): void {
    const worker = this.worker(id);
    if (!worker || worker.skill >= MAX_SKILL || !this.isAvailable(worker)) return;
    if (!this.canTakeOrders("hr") || !this.pay(TRAINING_COST)) return;
    this.sendAway(worker, "training", TRAINING_SECONDS);
  }

  get expansionCost(): number | undefined {
    return EXPANSIONS[this.state.level];
  }

  expand(): void {
    const cost = this.expansionCost;
    if (cost === undefined || this.state.building > 0 || !this.canTakeOrders("pm") || !this.pay(cost)) return;
    this.state.building = BUILDING_SECONDS;
    this.report("The builders have arrived. The bigger office will be ready in a minute.");
  }

  private build(seconds: number): void {
    this.state.building = Math.max(0, this.state.building - seconds);
    if (this.state.building > 0) return;
    this.state.level++;
    this.report(`The office is bigger, with ${DESKS_PER_EXPANSION} new desks ready for new people.`);
  }

  // ---- Talking to one worker

  async talk(id: string, message: Message): Promise<string> {
    const worker = this.worker(id);
    if (!worker) return "";
    const situation = this.situation(worker);
    if (message.kind === "break" && this.isAvailable(worker)) this.sendAway(worker, "break", BREAK_SECONDS);
    if (message.kind === "praise" && worker.praiseIn === 0) {
      worker.praiseIn = PRAISE_EVERY;
      this.changeMood([worker], 10);
    }
    this.onChange();
    return this.brain.reply(situation, message);
  }

  // ---- Meetings

  callMeeting(topicId: TopicId, attendees: string[]): void {
    const invited = attendees.filter((id) => this.worker(id)).slice(0, MAX_ATTENDEES);
    if (this.state.meeting || invited.length < 2) return;
    this.state.meeting = { topicId, attendees: invited, lines: [], turn: 0, timer: 14, phase: "gathering" };
    this.onChange();
  }

  /** The boss speaks after everyone has given their view. */
  speak(text: string, lineId?: string): void {
    const { meeting } = this.state;
    if (meeting?.phase !== "boss") return;
    const line = BOSS_LINES.find((l) => l.id === lineId);
    if (line) this.changeMood(this.attendees(meeting), line.mood);
    if (line?.effect) this.apply(line.effect, 0.4);
    meeting.lines.push({ speaker: "boss", name: "You", text });
    Object.assign(meeting, { phase: "replying", turn: 0, timer: readingTime(text) });
    this.onChange();
  }

  decide(decisionId: string): void {
    const { meeting } = this.state;
    const decision = this.topic?.decisions.find((d) => d.id === decisionId);
    if (meeting?.phase !== "deciding" || !decision) return;
    const owner = this.pick(this.attendees(meeting)).name;
    this.state.tasks.push({ text: decision.label, owner, effect: decision.effect, left: TASK_SECONDS });
    this.closeMeeting(decision.label);
    this.report(`${owner} will take care of "${decision.label.toLowerCase()}".`);
  }

  endMeeting(): void {
    if (!this.state.meeting) return;
    this.closeMeeting("Ended early, no decision");
    this.report("You ended the meeting early.");
  }

  private closeMeeting(decision: string): void {
    const { state } = this;
    const meeting = state.meeting!;
    if (meeting.lines.length > 0) {
      state.minutes.unshift({
        at: Date.now(),
        topic: this.topic!.name,
        attendees: this.attendees(meeting).map((w) => w.name),
        lines: meeting.lines,
        decision,
      });
      state.minutes.length = Math.min(state.minutes.length, MAX_MINUTES);
    }
    state.meeting = null;
  }

  private attendees(meeting: Meeting): Worker[] {
    return meeting.attendees.flatMap((id) => this.worker(id) ?? []);
  }

  private advanceMeeting(seconds: number): void {
    const { meeting } = this.state;
    if (!meeting || meeting.phase === "boss" || meeting.phase === "deciding") return;
    meeting.timer -= seconds;
    if (meeting.timer > 0 || this.inProgress.has("meeting")) return;

    if (meeting.phase === "gathering") meeting.phase = "talking";
    const speaker = this.worker(meeting.attendees[meeting.turn]);
    if (!speaker) {
      meeting.phase = meeting.phase === "talking" ? "boss" : "deciding";
      this.onChange();
      return;
    }

    this.inProgress.add("meeting");
    void this.brain.discuss(this.situation(speaker), this.topic!, meeting.lines).then((text) => {
      this.inProgress.delete("meeting");
      if (this.state.meeting !== meeting) return;
      meeting.lines.push({ speaker: speaker.id, name: speaker.name, text });
      meeting.turn++;
      meeting.timer = readingTime(text);
      this.onChange();
    });
  }

  private advanceTasks(seconds: number): void {
    const { state } = this;
    for (const task of state.tasks) task.left -= seconds;
    const finished = state.tasks.filter((task) => task.left <= 0);
    if (finished.length === 0) return;
    state.tasks = state.tasks.filter((task) => task.left > 0);
    for (const task of finished) {
      this.apply(task.effect);
      this.report(`${task.owner} finished "${task.text.toLowerCase()}". The team is already feeling the benefit.`);
    }
  }

  // ---- Events and small talk

  answerEvent(index: number): void {
    const { event } = this.state;
    const choice = EVENTS.find((e) => e.id === event?.id)?.choices[index];
    if (!event || !choice || !this.canChoose(choice.money)) return;
    const worker = event.workerId ? this.worker(event.workerId) : undefined;
    const project = this.state.projects.find((p) => p.id === event.projectId && p.status !== "done");
    const product = this.state.products.find((p) => p.id === event.productId);
    this.state.event = null;

    this.state.money += choice.money ?? 0;
    this.changeReputation(choice.reputation ?? 0);
    if (worker) {
      this.changeMood([worker], choice.mood ?? 0);
      if (choice.breakSeconds && this.isAvailable(worker)) this.sendAway(worker, "break", choice.breakSeconds);
    }
    if (project) {
      project.progress = Math.min(100, project.progress + (choice.progress ?? 0));
      project.dueIn += choice.time ?? 0;
    }
    if (product) {
      product.rate *= choice.rate ?? 1;
      product.volume *= choice.volume ?? 1;
    }
    this.report(fill(choice.result, this.eventValues(worker, project ?? product)));
  }

  canChoose(money = 0): boolean {
    return money >= 0 || this.state.money + money >= 0;
  }

  private startEvent(): void {
    const { state } = this;
    state.eventIn = EVENT_EVERY;
    const busy = state.workers.filter((w) => this.task(w));
    const open = state.projects.filter((p) => p.status === "active");
    const possible = EVENTS.filter(
      ({ needs }: OfficeEvent) =>
        (needs !== "task" || busy.length > 0) &&
        (needs !== "project" || open.length > 0) &&
        (needs !== "live" || state.products.length > 0),
    );
    const event = this.pick(possible);
    const worker =
      event.needs === "task" ? this.pick(busy) : event.needs === "worker" ? this.pick(state.workers) : undefined;
    const project =
      event.needs === "project" ? this.pick(open) : event.needs === "task" ? this.task(worker!) : undefined;
    const product = event.needs === "live" ? this.pick(state.products) : undefined;
    state.event = {
      id: event.id,
      text: fill(event.text, this.eventValues(worker, project ?? product)),
      workerId: worker?.id,
      projectId: project?.id,
      productId: product?.id,
    };
    this.onChange();
  }

  private eventValues(worker?: Worker, project?: { name: string; client: string }): Record<string, string> {
    return {
      worker: worker?.name ?? "The team",
      project: project?.name ?? "the project",
      client: project?.client ?? "The client",
    };
  }

  /** Somebody tells the whole office something, in a speech bubble and in the news. */
  announce(worker: Worker, text: string): void {
    this.chatter = { workerId: worker.id, text };
    this.chatterIn = readingTime(text);
    this.upcomingChatter = [];
    this.report(`${worker.name}: ${text}`);
  }

  setManaging(id: ManagerId, managing: boolean): void {
    this.state.managing[id] = managing;
    this.onChange();
  }

  private advanceChatter(seconds: number): void {
    this.chatterIn -= seconds;
    if (this.chatterIn > 0) return;
    if (this.upcomingChatter.length > 0) {
      this.chatter = this.upcomingChatter.shift()!;
      this.chatterIn = readingTime(this.chatter.text);
      return;
    }
    if (this.chatter) {
      this.chatter = null;
      this.chatterIn = 12 + this.random() * 15;
      return;
    }

    const free = this.state.workers.filter((w) => this.activity(w) !== "meeting");
    if (free.length < 2) return;
    const first = this.pick(free);
    const second = this.pick(free.filter((w) => w !== first));
    const [question, answer] = this.pick(SMALL_TALK);
    this.upcomingChatter = [
      { workerId: first.id, text: question },
      { workerId: second.id, text: answer },
    ];
    if (first.trait === "friendly" || second.trait === "friendly") this.changeMood([first, second], 3);
  }

  // ---- Shared helpers

  private apply(effect: Effect, strength = 1): void {
    const { state } = this;
    switch (effect) {
      case "speed":
        state.speedLeft += 240 * strength;
        break;
      case "overtime":
        state.speedLeft += 240 * strength;
        this.changeMood(this.team("development"), -15);
        break;
      case "quality":
        state.qualityLeft += 360 * strength;
        break;
      case "morale":
        this.changeMood(state.workers, 12 * strength);
        break;
      case "reputation":
        this.changeReputation(6 * strength);
        break;
      case "lead":
        this.receiveRequest();
        break;
      case "time":
        for (const project of state.projects) {
          if (project.status !== "done") project.dueIn += 180 * strength;
        }
        break;
    }
  }

  private payEveryone(): void {
    const { state } = this;
    const { payroll } = this;
    const income = dollars(state.monthMdr);
    state.payIn = MONTH;
    state.monthMdr = 0;
    state.money -= payroll;
    if (state.money >= 0) {
      this.report(`Month end: you earned ${income} in MDR and paid ${dollars(payroll)} in salaries.`);
      return;
    }
    this.changeMood(state.workers, -12);
    this.report("Month end: the company is in debt, and the team is worried about their salaries.");
  }

  private pay(amount: number): boolean {
    if (amount > 0 && this.state.money < amount) return false;
    this.state.money -= amount;
    return true;
  }

  private isAvailable(worker: Worker): boolean {
    return !worker.away && !this.state.meeting?.attendees.includes(worker.id);
  }

  private sendAway(worker: Worker, kind: "break" | "training", left: number): void {
    worker.away = { kind, left };
    this.onChange();
  }

  private situation(worker: Worker): Situation {
    const queue = this.queue(worker.dept);
    // In a meeting or on a break, workers still know which project is theirs.
    const project = this.task(worker) ?? queue[this.team(worker.dept).indexOf(worker)];
    return {
      name: worker.name,
      title: jobTitle(worker.role, worker.level),
      trait: worker.trait,
      department: department(worker.dept),
      activity: this.activity(worker),
      mood: worker.mood,
      project: project ?? null,
      waiting: queue.slice(this.team(worker.dept).length).map((p) => p.name),
    };
  }

  private changeMood(workers: Worker[], amount: number): void {
    for (const worker of workers) worker.mood = clamp(worker.mood + amount, 0, 100);
  }

  private changeReputation(amount: number): void {
    this.state.reputation = clamp(this.state.reputation + amount, 0, 100);
  }

  private pick<T>(items: T[]): T {
    return items[Math.floor(this.random() * items.length)];
  }

  private report(text: string): void {
    this.state.news = [{ at: Date.now(), text }, ...this.state.news].slice(0, MAX_NEWS);
    this.onChange();
  }
}

/** Payments per month in dollars, growing while customers start using a new product. */
export function monthlyPayments({ volume, age }: LiveProduct): number {
  return volume * Math.min(1, RAMP_START + ((1 - RAMP_START) * age) / RAMP_SECONDS);
}

/** Seconds a merchant gives us to finish a project. */
export function projectDeadline(size: number): number {
  return 480 + 420 * size;
}

/** Typical monthly salary for a job. */
export function typicalPay(roleId: string, levelId: LevelId): number {
  return Math.round((role(roleId).pay * level(levelId).pay) / 100) * 100;
}

/** Seconds needed to read a speech bubble. */
function readingTime(text: string): number {
  return 2 + text.length / 22;
}
