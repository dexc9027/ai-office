import type { Line, Message } from "./brain.ts";
import {
  ACTIVITY_LABELS,
  BOSS_LINES,
  CHANNELS,
  DEPARTMENTS,
  EVENTS,
  LEVELS,
  OFFERS,
  PIPELINE,
  PRODUCTS,
  ROLES,
  TOPICS,
  TRAITS,
  department,
  jobTitle,
  type BuildStyle,
  type ChannelId,
  type ClientRequest,
  type DeptId,
  type LevelId,
  type ManagerId,
  type ProductId,
  type TopicId,
} from "./data.ts";
import { button, countdown, dollars, h, timeOfDay } from "./dom.ts";
import type { Managers } from "./managers.ts";
import {
  DESKS_PER_EXPANSION,
  MAX_ATTENDEES,
  MAX_OPENINGS,
  MAX_SKILL,
  TRAINING_COST,
  monthlyPayments,
  typicalPay,
  type Applicant,
  type LiveProduct,
  type Opening,
  type Project,
  type Simulation,
  type Worker,
} from "./simulation.ts";

export type View =
  | { kind: "worker"; id: string }
  | { kind: "departments" }
  | { kind: "projects" }
  | { kind: "hiring" }
  | { kind: "income" }
  | { kind: "meeting" }
  | { kind: "news" };

interface Actions {
  setPaused(paused: boolean): void;
  setSpeed(speed: number): void;
  reset(): void;
}

const SIZES = ["Small", "Medium", "Large"];
const STYLES: { id: BuildStyle; label: string; hint: string }[] = [
  { id: "fast", label: "Fast", hint: "Quicker, but more bugs" },
  { id: "standard", label: "Standard", hint: "A balance of both" },
  { id: "careful", label: "Careful", hint: "Slower, with few bugs" },
];
const MANAGER_JOBS: Record<ManagerId, string> = {
  sales: "Sales chooses the projects",
  pm: "Project Management approves builds and speeds up the work",
  hr: "HR decides who to hire",
};
/** The fast forward button goes through these in turn. */
const SPEEDS = [1, 3, 10];
const TOAST_MS = 7000;

const transcript = (lines: { name: string; text: string }[]): HTMLElement[] =>
  lines.map(({ name, text }) => h("p", { className: "line" }, h("strong", {}, `${name}: `), text));

const stars = (skill: number): string =>
  `Skill: ${"★".repeat(skill)}${"☆".repeat(MAX_SKILL - skill)} (${skill} of ${MAX_SKILL})`;

const muted = (text: string): HTMLElement => h("p", { className: "muted" }, text);

export class Panels {
  private readonly sim: Simulation;
  private readonly managers: Managers;
  private readonly actions: Actions;
  private readonly status = h("span", { className: "status" });
  private readonly pauseButton = button("Pause", () => this.togglePause());
  private readonly speedButton = button("Fast forward", () => this.nextSpeed());
  private readonly projectsButton = button("Projects", () => this.open({ kind: "projects" }));
  private readonly hiringButton = button("Hiring", () => this.open({ kind: "hiring" }));
  private readonly meetingsButton = button("Meetings", () => this.open({ kind: "meeting" }));
  private readonly toast = h("p", { className: "toast", role: "status", hidden: true });
  private readonly eventCard = h("section", { className: "event", hidden: true, ariaLabel: "Decision needed" });
  private readonly title = h("h2");
  /** Built once per view, so forms and chats survive updates. */
  private readonly fixed = h("div");
  /** Rebuilt whenever the simulation changes. */
  private readonly changing = h("div");
  private readonly panel = h(
    "section",
    { className: "panel", hidden: true },
    h("header", {}, this.title, button("Close", () => this.close())),
    this.fixed,
    this.changing,
  );
  private readonly openDocuments = new Set<number>();
  private live: (() => void)[] = [];
  private view: View | null = null;
  private paused = false;
  private speed = SPEEDS[0];
  private shownEvent: Simulation["state"]["event"] = null;
  private shownNews = "";
  private toastTimer = 0;

  constructor(root: HTMLElement, sim: Simulation, managers: Managers, actions: Actions) {
    this.sim = sim;
    this.managers = managers;
    this.actions = actions;
    this.shownNews = this.newsKey();
    root.append(this.toolbar(), this.toast, this.eventCard, this.panel);
    this.refresh();
  }

  open(view: View): void {
    this.view = view;
    this.panel.hidden = false;
    this.panel.scrollTop = 0;
    this.title.textContent = this.titleFor(view);
    this.fixed.replaceChildren(...this.fixedContent(view));
    this.refresh();
  }

  /** Call when something in the company changes. */
  refresh(): void {
    const { inbox, projects, openings, meeting } = this.sim.state;
    const attention = inbox.length + projects.filter((p) => p.status === "approval").length;
    this.projectsButton.textContent = attention > 0 ? `Projects (${attention})` : "Projects";
    const applied = openings.filter((o) => o.applicants.length > 0).length;
    this.hiringButton.textContent = applied > 0 ? `Hiring (${applied})` : "Hiring";
    const waiting = meeting?.phase === "boss" || meeting?.phase === "deciding";
    this.meetingsButton.textContent = waiting ? "Meetings (1)" : "Meetings";

    if (this.view?.kind === "worker" && !this.sim.worker(this.view.id)) this.close();
    this.live = [];
    if (this.view) this.changing.replaceChildren(...this.changingContent(this.view));
    if (this.view?.kind === "meeting" && meeting) this.panel.scrollTop = this.panel.scrollHeight;
    this.showEvent();
    this.showToast();
    this.updateLive();
  }

  /** Call often. Updates only the clock, countdowns and progress bars. */
  updateLive(): void {
    const { money, reputation } = this.sim.state;
    const text = `${timeOfDay(Date.now())}  ·  ${dollars(money)}  ·  MDR ${dollars(this.sim.monthlyMdr)}/month  ·  Reputation ${Math.round(reputation)}`;
    if (this.status.textContent !== text) this.status.textContent = text;
    this.status.classList.toggle("bad", money < 0);
    for (const update of this.live) update();
  }

  private close(): void {
    this.view = null;
    this.panel.hidden = true;
  }

  private togglePause(): void {
    this.paused = !this.paused;
    this.pauseButton.textContent = this.paused ? "Resume" : "Pause";
    this.pauseButton.ariaPressed = String(this.paused);
    this.actions.setPaused(this.paused);
  }

  private nextSpeed(): void {
    this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length];
    const fast = this.speed > 1;
    this.speedButton.textContent = fast ? `Fast forward ${this.speed}×` : "Fast forward";
    this.speedButton.ariaPressed = String(fast);
    this.actions.setSpeed(this.speed);
  }

  private toolbar(): HTMLElement {
    return h(
      "nav",
      { className: "toolbar" },
      h("strong", {}, "My AI Office"),
      this.status,
      h(
        "span",
        { className: "group" },
        this.pauseButton,
        this.speedButton,
        button("Departments", () => this.open({ kind: "departments" })),
        this.projectsButton,
        this.hiringButton,
        button("Income", () => this.open({ kind: "income" })),
        this.meetingsButton,
        button("News", () => this.open({ kind: "news" })),
      ),
    );
  }

  private titleFor(view: View): string {
    switch (view.kind) {
      case "worker":
        return this.sim.worker(view.id)?.name ?? "";
      case "departments":
        return "Departments";
      case "projects":
        return "Projects";
      case "hiring":
        return "Hiring";
      case "income":
        return "Income";
      case "meeting":
        return "Meetings";
      case "news":
        return "Office news";
    }
  }

  private fixedContent(view: View): HTMLElement[] {
    switch (view.kind) {
      case "worker":
        return this.chat(this.sim.worker(view.id)!);
      case "projects":
        return [this.projectForm()];
      case "hiring":
        return [this.positionForm()];
      case "meeting":
        return this.sim.state.meeting ? [] : [this.meetingForm()];
      default:
        return [];
    }
  }

  private changingContent(view: View): HTMLElement[] {
    switch (view.kind) {
      case "worker":
        return this.workerDetails(this.sim.worker(view.id)!);
      case "departments":
        return DEPARTMENTS.map(({ id }) => this.departmentCard(id));
      case "projects":
        return this.projectList();
      case "hiring":
        return this.hiringDetails();
      case "income":
        return this.incomeDetails();
      case "meeting":
        return this.meetingDetails();
      case "news":
        return [
          h("ul", {}, ...this.sim.state.news.map(({ at, text }) => h("li", {}, `${timeOfDay(at)}  ${text}`))),
          button("Start again", () => {
            if (confirm("Delete all progress and start a new company?")) this.actions.reset();
          }),
        ];
    }
  }

  /** A button that turns itself on and off. The reason is shown when it's off. */
  private action(label: string, run: () => void, blockedBy: () => string | false): HTMLElement {
    return this.choices([button(label, run)], blockedBy);
  }

  /** Like action(), for several buttons that are blocked by the same thing. */
  private choices(controls: HTMLButtonElement[], blockedBy: () => string | false): HTMLElement {
    const reason = h("small", { className: "muted" });
    this.live.push(() => {
      const problem = blockedBy();
      for (const control of controls) control.disabled = problem !== false;
      reason.textContent = problem || "";
    });
    return h("div", { className: "action" }, ...controls, reason);
  }

  private readonly tooExpensive = (cost: number): string | false =>
    cost > 0 && this.sim.state.money < cost ? "Not enough money" : false;

  private readonly nobodyThere = (dept: DeptId): string | false =>
    this.sim.canTakeOrders(dept) ? false : `Nobody in ${department(dept).name} is available`;

  // ---- Workers

  private chat(worker: Worker): HTMLElement[] {
    const log = h("div", { className: "chat", role: "log" });
    const say = async (kind: Message["kind"], text: string): Promise<void> => {
      const answer = h("p", { className: "line" }, "Thinking…");
      log.append(h("p", { className: "line you" }, text), answer);
      log.scrollTop = log.scrollHeight;
      answer.textContent = await this.sim.talk(worker.id, { kind, text });
      log.scrollTop = log.scrollHeight;
    };

    const { name, job } = department(worker.dept);
    const trait = TRAITS[worker.trait];
    const parts: HTMLElement[] = [
      h("p", {}, h("strong", {}, jobTitle(worker.role, worker.level)), `, ${name}`),
      muted(`${trait.name}: ${trait.hint.toLowerCase()}. Earns ${dollars(worker.salary)} a month.`),
      muted(job),
      log,
      h(
        "div",
        { className: "group" },
        button("Ask for an update", () => void say("status", "How is it going?")),
        button("Praise", () => void say("praise", "Great work!")),
        button("Send on a break", () => void say("break", "Take a break.")),
      ),
    ];
    if (this.sim.canChat) parts.push(this.textForm("Your question", "Ask", (text) => void say("question", text)));
    return parts;
  }

  private workerDetails(worker: Worker): HTMLElement[] {
    const { sim } = this;
    const activity = h("p");
    const mood = h("progress", { max: 100, ariaLabel: "Mood" });
    this.live.push(() => {
      activity.textContent = ACTIVITY_LABELS[sim.activity(worker)];
      mood.value = worker.mood;
    });
    const parts: HTMLElement[] = [h("h3", {}, "Now"), activity];

    const project = sim.task(worker);
    if (project) {
      const progress = h("progress", { max: 100, ariaLabel: "Task progress" });
      this.live.push(() => { progress.value = project.progress; });
      parts.push(h("label", { className: "meter" }, project.name, progress));
    }
    parts.push(
      h("label", { className: "meter" }, "Mood", mood),
      h("p", {}, stars(worker.skill)),
      this.action(
        `Train (${dollars(TRAINING_COST)})`,
        () => sim.train(worker.id),
        () => {
          if (worker.skill >= MAX_SKILL) return "Already at the top level";
          if (sim.activity(worker) === "training") return "In training now";
          if (worker.away || sim.activity(worker) === "meeting") return "Not at their desk";
          return this.nobodyThere("hr") || this.tooExpensive(TRAINING_COST);
        },
      ),
    );
    if (sim.team(worker.dept).length > 1) {
      parts.push(
        this.action(
          `Let go (${dollars(worker.salary)})`,
          () => {
            const question = `Let ${worker.name} go with a month's pay? This also lowers the team's mood.`;
            if (confirm(question)) sim.letGo(worker.id);
          },
          () => (sim.canLetGo(worker) ? this.tooExpensive(worker.salary) : "Not possible right now"),
        ),
      );
    }
    parts.push(h("h3", {}, `Orders for ${department(worker.dept).name}`), ...this.orders(worker.dept));
    return parts;
  }

  // ---- Departments

  private departmentCard(dept: DeptId): HTMLElement {
    const { sim } = this;
    const waiting = sim.queue(dept);
    const card = h("article", {}, h("h3", {}, department(dept).name));
    card.style.borderLeftColor = `#${department(dept).color.toString(16).padStart(6, "0")}`;
    for (const worker of sim.team(dept)) {
      const activity = h("small", { className: "muted" });
      this.live.push(() => {
        activity.textContent = `${ACTIVITY_LABELS[sim.activity(worker)]}, mood ${Math.round(worker.mood)}, skill ${worker.skill}`;
      });
      card.append(
        h("p", { className: "row" }, button(worker.name, () => this.open({ kind: "worker", id: worker.id })), activity),
      );
    }
    if (waiting.length > 0) card.append(muted(`Projects here: ${waiting.map((p) => p.name).join(", ")}`));
    card.append(...this.orders(dept));
    return card;
  }

  /** A switch that lets a manager decide on their own, and what they think right now. */
  private manager(id: ManagerId): HTMLElement {
    const { sim } = this;
    const box = h("input", { type: "checkbox", checked: sim.state.managing[id] });
    box.addEventListener("change", () => sim.setManaging(id, box.checked));
    const advice = muted("");
    this.live.push(() => {
      const text = `${sim.team(id)[0].name}: "${this.managers.advice(id)}"`;
      if (advice.textContent !== text) advice.textContent = text;
    });
    return h("div", { className: "manager" }, h("label", { className: "check" }, box, MANAGER_JOBS[id]), advice);
  }

  private orders(dept: DeptId): HTMLElement[] {
    const { sim } = this;
    const { order } = department(dept);
    const price = order.cost > 0 ? ` (${dollars(order.cost)})` : "";
    const orders = [
      this.action(
        `${order.label}${price}`,
        () => sim.giveOrder(dept),
        () => {
          const wait = sim.state.cooldowns[dept] ?? 0;
          if (wait > 0) return `Ready again in ${countdown(wait)}`;
          return this.nobodyThere(dept) || this.tooExpensive(order.cost);
        },
      ),
    ];
    if (dept === "sales" || dept === "pm" || dept === "hr") orders.unshift(this.manager(dept));
    if (dept === "pm") orders.push(...this.managerOrders());
    if (dept === "hr") orders.push(button("Hire people", () => this.open({ kind: "hiring" })));
    return orders;
  }

  private managerOrders(): HTMLElement[] {
    const { sim } = this;
    const orders = [
      this.action(
        "Call a meeting",
        () => this.open({ kind: "meeting" }),
        () => (sim.state.meeting ? "A meeting is already running" : this.nobodyThere("pm")),
      ),
    ];
    const cost = sim.expansionCost;
    if (cost === undefined) return [...orders, muted("The office is at its largest size.")];
    return [
      ...orders,
      this.action(
        `Expand the office (${dollars(cost)})`,
        () => sim.expand(),
        () => {
          if (sim.state.building > 0) return `Builders finish in ${countdown(sim.state.building)}`;
          return this.nobodyThere("pm") || this.tooExpensive(cost);
        },
      ),
      muted(`Adds ${DESKS_PER_EXPANSION} desks. Free desks now: ${sim.freeDesks}.`),
    ];
  }

  // ---- Hiring

  private positionForm(): HTMLElement {
    const { sim } = this;
    const job = h(
      "select",
      {},
      ...DEPARTMENTS.map(({ id, name }) =>
        h(
          "optgroup",
          { label: name },
          ...ROLES.filter((r) => r.dept === id).map((r) => h("option", { value: r.id }, r.title)),
        ),
      ),
    );
    job.value = "backend";
    const experience = h(
      "select",
      {},
      ...LEVELS.map(({ id, name, years }) => h("option", { value: id }, `${name}, ${years[0]} to ${years[1]} years`)),
    );
    experience.value = "mid";
    const source = h(
      "select",
      {},
      ...CHANNELS.map(({ id, name, cost }) => h("option", { value: id }, cost > 0 ? `${name} (${dollars(cost)})` : name)),
    );
    const pay = muted("");
    const hint = muted("");
    const describe = (): void => {
      pay.textContent = `Typical salary: ${dollars(typicalPay(job.value, experience.value as LevelId))} a month`;
      hint.textContent = `${CHANNELS.find((c) => c.id === source.value)!.hint}.`;
    };
    describe();
    const error = h("p", { className: "error", role: "alert" });
    return h(
      "form",
      {
        onchange: describe,
        onsubmit: (event) => {
          event.preventDefault();
          const { cost } = CHANNELS.find((c) => c.id === source.value)!;
          const full = sim.state.openings.length >= MAX_OPENINGS && `You can have ${MAX_OPENINGS} open positions at a time`;
          error.textContent = full || this.nobodyThere("hr") || this.tooExpensive(cost) || "";
          if (!error.textContent) sim.openPosition(job.value, experience.value as LevelId, source.value as ChannelId);
        },
      },
      h("label", {}, "Job", job),
      h("label", {}, "Experience", experience),
      pay,
      h("label", {}, "Find people through", source),
      hint,
      error,
      h("button", { type: "submit" }, "Open position"),
    );
  }

  private hiringDetails(): HTMLElement[] {
    const { sim } = this;
    const { openings, joining, workers } = sim.state;
    return [
      this.manager("hr"),
      muted(`${workers.length} people cost ${dollars(sim.payroll)} a month. Free desks: ${sim.freeDesks} of ${sim.desks}.`),
      h("h3", {}, "Open positions"),
      ...(openings.length === 0 ? [muted("No open positions.")] : []),
      ...openings.map((opening) => this.openingCard(opening)),
      ...(joining.length > 0 ? [h("h3", {}, "Starting soon")] : []),
      ...joining.map((person) => {
        const { name, role, level } = person.profile;
        const left = h("small", { className: "muted" });
        this.live.push(() => { left.textContent = `in ${countdown(person.left)}`; });
        return h("p", { className: "row" }, `${name}, ${jobTitle(role, level)}`, left);
      }),
    ];
  }

  private openingCard(opening: Opening): HTMLElement {
    const card = h("article", {}, h("h3", {}, jobTitle(opening.role, opening.level)));
    if (opening.byHr) card.append(muted("HR opened this position and will choose the person."));
    if (opening.left > 0) {
      const status = muted("");
      this.live.push(() => { status.textContent = `Waiting for people to apply, ${countdown(opening.left)} left`; });
      card.append(status);
    }
    card.append(
      ...opening.applicants.map((applicant) => this.applicantCard(opening, applicant)),
      button("Close position", () => this.sim.closePosition(opening.id)),
    );
    return card;
  }

  private applicantCard(opening: Opening, applicant: Applicant): HTMLElement {
    const { sim } = this;
    const { name, years, background, noticeWeeks, salary, skill, interview } = applicant;
    const trait = TRAITS[applicant.trait];
    const experience = years === 0 ? "Recent graduate, internship" : `${years} ${years === 1 ? "year" : "years"} of experience, last`;
    const start = noticeWeeks === 0 ? "right away" : `in ${noticeWeeks} ${noticeWeeks === 1 ? "week" : "weeks"}`;
    const card = h(
      "div",
      { className: "candidate" },
      h("strong", {}, name),
      h("p", {}, `${experience} at ${background}. Asks for ${dollars(salary)} a month and can start ${start}.`),
    );
    if (interview === "done") {
      card.append(h("p", {}, stars(skill)), muted(`${trait.name}: ${trait.hint.toLowerCase()}.`));
    } else {
      card.append(
        this.action(
          "Interview",
          () => sim.interview(opening.id, name),
          () =>
            applicant.interview === "running"
              ? `Interview finishes in ${countdown(applicant.interviewLeft)}`
              : this.nobodyThere("hr"),
        ),
        muted("Skill and personality are unknown until the interview."),
      );
    }
    const offers = OFFERS.map(({ id, hint }) =>
      h(
        "button",
        { type: "button", onclick: () => sim.makeOffer(opening.id, name, id) },
        `Offer ${dollars(sim.offerSalary(applicant, id))}`,
        h("small", {}, hint),
      ),
    );
    const highestCost = Math.max(...OFFERS.map(({ id }) => sim.hireCost(opening, sim.offerSalary(applicant, id))));
    card.append(
      this.choices(offers, () => {
        if (sim.freeDesks < 1) return "No free desk. Ask Project Management to expand the office.";
        return this.nobodyThere("hr") || this.tooExpensive(highestCost);
      }),
    );
    if (highestCost > 0) card.append(muted(`Hiring fee: ${dollars(sim.hireCost(opening, salary))} at the salary they ask for.`));
    return card;
  }

  // ---- Income

  private incomeDetails(): HTMLElement[] {
    const { sim } = this;
    const { products } = sim.state;
    const summary = h("p");
    const payday = muted("");
    this.live.push(() => {
      const { monthMdr, payIn } = sim.state;
      summary.textContent = `${dollars(monthMdr)} earned in MDR this month`;
      payday.textContent = `${dollars(sim.payroll)} in salaries due in ${countdown(payIn)}. A month lasts 5 minutes.`;
    });
    const best = [...products].sort((a, b) => b.earned - a.earned);
    return [
      summary,
      payday,
      h("h3", {}, "Live products"),
      ...(best.length === 0 ? [muted("Finish a project and it earns MDR on every payment from then on.")] : []),
      ...best.map((product) => this.productCard(product)),
    ];
  }

  private productCard(product: LiveProduct): HTMLElement {
    const { name, ticket } = PRODUCTS[product.product];
    const payments = h("p");
    const earned = h("p");
    this.live.push(() => {
      payments.textContent = `${product.transactions.toLocaleString("en-US")} payments, ${dollars(product.processed)} in total`;
      earned.textContent = `You earned ${dollars(product.earned)}, now about ${dollars(this.sim.mdrOf(product))} a month`;
    });
    const share = Math.round((monthlyPayments(product) / product.volume) * 100);
    return h(
      "article",
      {},
      h("strong", {}, `${product.name} for ${product.client}`),
      muted(`${name}, ${Number(product.rate.toFixed(2))}% MDR, about ${dollars(ticket)} per payment`),
      payments,
      earned,
      ...(share < 100 ? [muted("Still growing as customers start using it.")] : []),
    );
  }

  // ---- Projects

  private projectForm(): HTMLElement {
    const name = h("input", { required: true, maxLength: 40 });
    const client = h("input", { required: true, maxLength: 40 });
    const product = h(
      "select",
      {},
      ...Object.entries(PRODUCTS).map(([id, { name, rate }]) => h("option", { value: id }, `${name}, ${rate}% MDR`)),
    );
    const size = h("select", {}, ...SIZES.map((label, i) => h("option", { value: String(i + 1) }, label)));
    const form = h(
      "form",
      {
        onsubmit: (event) => {
          event.preventDefault();
          this.sim.addProject({
            name: name.value,
            client: client.value,
            product: product.value as ProductId,
            size: Number(size.value),
          });
          form.reset();
        },
      },
      h("label", {}, "Project", name),
      h("label", {}, "Merchant", client),
      h("label", {}, "Payment type", product),
      h("label", {}, "Size", size),
      h("button", { type: "submit" }, "Start project"),
    );
    return h("details", {}, h("summary", {}, "Create your own project"), form);
  }

  private projectList(): HTMLElement[] {
    const { inbox, projects } = this.sim.state;
    const open = projects.filter((p) => p.status !== "done");
    const delivered = projects.filter((p) => p.status === "done").reverse();
    return [
      this.manager("sales"),
      this.manager("pm"),
      h("h3", {}, "Merchant requests"),
      ...(inbox.length === 0 ? [muted("No new requests.")] : []),
      ...inbox.map((request, index) =>
        h(
          "article",
          {},
          h("strong", {}, `${request.name} for ${request.client}`),
          h("p", {}, `${SIZES[request.size - 1]}, pays ${dollars(this.sim.feeFor(request.size))} for the setup`),
          this.mdrPromise(request),
          h(
            "div",
            { className: "group" },
            button("Accept", () => this.sim.accept(index), "primary"),
            button("Turn down", () => this.sim.decline(index)),
          ),
        ),
      ),
      h("h3", {}, "Open projects"),
      ...(open.length === 0 ? [muted("Accept a request to begin.")] : []),
      ...open.map((project, index) => this.projectCard(project, index)),
      ...(delivered.length > 0 ? [h("h3", {}, "Delivered")] : []),
      ...delivered.map((project) => this.projectCard(project, 0)),
    ];
  }

  private mdrPromise(request: ClientRequest): HTMLElement {
    const { name, rate } = PRODUCTS[request.product];
    return muted(`${name}: ${rate}% MDR, up to ${dollars(this.sim.expectedMdr(request))} a month once live`);
  }

  private projectCard(project: Project, position: number): HTMLElement {
    const card = h("article", {}, h("strong", {}, `${project.name} for ${project.client}`));
    if (project.status === "done") {
      card.append(h("p", {}, `Paid ${dollars(project.fee)}. ${project.stars} out of 5 stars. Now earning MDR.`));
    } else {
      const status = h("p");
      const progress = h("progress", { max: PIPELINE.length, ariaLabel: `${project.name} progress` });
      const where = project.status === "approval" ? "Waiting for approval" : `With ${PIPELINE[project.stage].name}`;
      this.live.push(() => {
        const due = project.dueIn >= 0 ? `due in ${countdown(project.dueIn)}` : `late by ${countdown(-project.dueIn)}`;
        status.textContent = `${where}, ${due}. Pays ${dollars(project.fee)} for the setup.`;
        status.classList.toggle("bad", project.dueIn < 0);
        progress.value = project.stage + project.progress / 100;
      });
      card.append(status, progress, this.mdrPromise(project));
    }
    if (project.status === "approval") {
      card.append(
        h("p", {}, "How should Development build it?"),
        h(
          "div",
          { className: "group" },
          ...STYLES.map(({ id, label, hint }) =>
            h("button", { type: "button", title: hint, onclick: () => this.sim.approve(project.id, id) }, label, h("small", {}, hint)),
          ),
        ),
      );
    }
    if (project.status === "active" && position > 0) {
      card.append(button("Do this first", () => this.sim.prioritise(project.id)));
    }
    if (project.documents.length > 0) card.append(this.documents(project));
    return card;
  }

  private documents({ id, documents }: Project): HTMLElement {
    const details = h(
      "details",
      { open: this.openDocuments.has(id) },
      h("summary", {}, `Documents (${documents.length})`),
      ...transcript(documents.map(({ by, author, text }) => ({ name: `${author}, ${department(by).name}`, text }))),
    );
    details.addEventListener("toggle", () => {
      if (details.open) this.openDocuments.add(id);
      else this.openDocuments.delete(id);
    });
    return details;
  }

  // ---- Meetings

  private meetingForm(): HTMLElement {
    const topic = h("select", {}, ...TOPICS.map(({ id, name }) => h("option", { value: id }, name)));
    // One person from each department is invited unless you choose otherwise.
    const people = this.sim.state.workers.map((worker) => ({
      worker,
      box: h("input", { type: "checkbox", checked: this.sim.team(worker.dept)[0] === worker }),
    }));
    const error = h("p", { className: "error", role: "alert" });
    return h(
      "form",
      {
        onsubmit: (event) => {
          event.preventDefault();
          const invited = people.filter(({ box }) => box.checked).map(({ worker }) => worker.id);
          if (invited.length < 2 || invited.length > MAX_ATTENDEES) {
            error.textContent = `Invite between 2 and ${MAX_ATTENDEES} people.`;
            return;
          }
          this.sim.callMeeting(topic.value as TopicId, invited);
          this.open({ kind: "meeting" });
        },
      },
      h("label", {}, "Topic", topic),
      h(
        "fieldset",
        {},
        h("legend", {}, "Invite"),
        ...people.map(({ worker, box }) =>
          h("label", { className: "check" }, box, `${worker.name}, ${jobTitle(worker.role, worker.level)}`),
        ),
      ),
      error,
      h("button", { type: "submit" }, "Call meeting"),
    );
  }

  private meetingDetails(): HTMLElement[] {
    const { meeting } = this.sim.state;
    if (!meeting) return this.meetingHistory();

    const topic = this.sim.topic!;
    const parts: HTMLElement[] = [h("h3", {}, topic.name)];
    if (meeting.phase === "gathering") parts.push(muted("Everyone is walking to the meeting table…"));
    parts.push(...transcript(meeting.lines as Line[]));
    if (meeting.phase === "boss") {
      parts.push(
        h("h3", {}, "It's your turn. What do you say?"),
        ...BOSS_LINES.map(({ id, label, text }) =>
          h(
            "button",
            { type: "button", className: "say", onclick: () => this.sim.speak(text, id) },
            h("strong", {}, label),
            h("small", {}, text),
          ),
        ),
      );
      if (this.sim.canChat) parts.push(this.textForm("Your own words", "Say", (text) => this.sim.speak(text)));
    }
    if (meeting.phase === "deciding") {
      parts.push(
        h("h3", {}, "What do you decide?"),
        h(
          "div",
          { className: "group" },
          ...topic.decisions.map(({ id, label }) =>
            button(label, () => {
              this.sim.decide(id);
              this.open({ kind: "meeting" });
            }, "primary"),
          ),
        ),
      );
    }
    parts.push(
      button("End meeting early", () => {
        this.sim.endMeeting();
        this.open({ kind: "meeting" });
      }),
    );
    return parts;
  }

  private meetingHistory(): HTMLElement[] {
    const { minutes, tasks } = this.sim.state;
    return [
      h("h3", {}, "Tasks from meetings"),
      ...(tasks.length === 0 ? [muted("No open tasks.")] : []),
      ...tasks.map((task) => {
        const left = h("small", { className: "muted" });
        this.live.push(() => { left.textContent = `ready in ${countdown(task.left)}`; });
        return h("p", { className: "row" }, `${task.text} (${task.owner})`, left);
      }),
      h("h3", {}, "Past minutes"),
      ...(minutes.length === 0 ? [muted("No meetings yet.")] : []),
      ...minutes.map(({ at, topic, attendees, lines, decision }) =>
        h(
          "details",
          {},
          h("summary", {}, `${timeOfDay(at)}: ${topic}`),
          h("p", {}, `Attended: ${attendees.join(", ")}`),
          ...transcript(lines),
          h("p", {}, h("strong", {}, `Decision: ${decision}`)),
        ),
      ),
    ];
  }

  // ---- Events and news

  private showEvent(): void {
    const { event } = this.sim.state;
    if (event === this.shownEvent) return;
    this.shownEvent = event;
    this.eventCard.hidden = !event;
    if (!event) return;
    const { choices } = EVENTS.find((e) => e.id === event.id)!;
    this.eventCard.replaceChildren(
      h("p", { role: "status" }, event.text),
      h(
        "div",
        { className: "group" },
        ...choices.map(({ label, money }, index) =>
          h(
            "button",
            {
              type: "button",
              onclick: () => {
                if (this.sim.canChoose(money)) this.sim.answerEvent(index);
                else this.say("You don't have enough money for that.");
              },
            },
            label,
          ),
        ),
      ),
    );
  }

  private newsKey(): string {
    const [latest] = this.sim.state.news;
    return latest ? `${latest.at}${latest.text}` : "";
  }

  private showToast(): void {
    const key = this.newsKey();
    if (key === this.shownNews) return;
    this.shownNews = key;
    this.say(this.sim.state.news[0].text);
  }

  private say(text: string): void {
    this.toast.textContent = text;
    this.toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { this.toast.hidden = true; }, TOAST_MS);
  }

  private textForm(label: string, action: string, onText: (text: string) => void): HTMLElement {
    const input = h("input", { required: true, maxLength: 500, ariaLabel: label });
    return h(
      "form",
      {
        onsubmit: (event) => {
          event.preventDefault();
          const text = input.value;
          input.value = "";
          onText(text);
        },
      },
      input,
      h("button", { type: "submit" }, action),
    );
  }
}
