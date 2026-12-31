export type DeptId =
  | "sales"
  | "pm"
  | "architecture"
  | "development"
  | "qa"
  | "security"
  | "hr";
/** Departments that can make decisions on their own. */
export type ManagerId = "sales" | "pm" | "hr";
export type TopicId = "status" | "problems" | "quality" | "growth" | "morale";
export type TraitId = "quick" | "careful" | "calm" | "friendly";
export type Activity = "idle" | "working" | "break" | "training" | "meeting";
export type LevelId = "junior" | "mid" | "senior" | "lead";
export type ChannelId = "board" | "agency" | "referral";
export type OfferId = "below" | "asking" | "above";
export type ProductId = "qr" | "terminal" | "gateway" | "wallet" | "billing" | "crossborder" | "bnpl";
export type BuildStyle = "fast" | "standard" | "careful";
export type Effect =
  | "speed"
  | "quality"
  | "morale"
  | "reputation"
  | "lead"
  | "time"
  | "overtime";

export interface Order {
  label: string;
  cost: number;
  effect: Effect;
  /** Seconds before the order can be given again. */
  cooldown: number;
  result: string;
}

export interface Department {
  id: DeptId;
  name: string;
  color: number;
  /** Seconds of work for a small project. 0 means the department isn't part of client projects. */
  seconds: number;
  /** Job description. A future AI brain can use this as the worker's instructions. */
  job: string;
  /** Simulated work result. {project} and {client} are filled in. */
  output: string;
  order: Order;
  views: Record<TopicId, string>;
}

export interface Decision {
  id: string;
  label: string;
  effect: Effect;
}

export interface Topic {
  id: TopicId;
  name: string;
  decisions: Decision[];
}

export interface ClientRequest {
  name: string;
  client: string;
  product: ProductId;
  /** 1 small, 2 medium, 3 large. */
  size: number;
}

/** A way to pay. Every project launches one, and it then earns MDR on each payment. */
export interface Product {
  name: string;
  /** Percentage of each payment we keep, after bank and card network costs. */
  rate: number;
  /** Average payment. */
  ticket: number;
}

export interface Role {
  id: string;
  dept: DeptId;
  title: string;
  /** Typical monthly salary for a mid-level person. */
  pay: number;
}

export interface Level {
  id: LevelId;
  name: string;
  /** Goes before the job title. */
  prefix: string;
  pay: number;
  /** Lowest skill. People can be one higher. */
  skill: number;
  years: [number, number];
}

export interface Channel {
  id: ChannelId;
  name: string;
  hint: string;
  cost: number;
  /** Paid when somebody is hired. */
  hireFee: number;
  /** Paid when somebody is hired, as a share of their yearly salary. */
  hireShare: number;
  seconds: number;
  applicants: number;
  /** Chance that an applicant is better than their level suggests. */
  talent: number;
}

export interface EventChoice {
  label: string;
  result: string;
  money?: number;
  reputation?: number;
  mood?: number;
  /** Percentage points added to the worker's current task. */
  progress?: number;
  /** Seconds added to the project's deadline. */
  time?: number;
  breakSeconds?: number;
  /** Multiplies the MDR of the live product. */
  rate?: number;
  /** Multiplies the payments going through the live product. */
  volume?: number;
}

export interface OfficeEvent {
  id: string;
  /** What must exist for this event to happen. A task is a worker busy with a project. */
  needs: "none" | "worker" | "project" | "task" | "live";
  text: string;
  choices: EventChoice[];
}

export const ACTIVITY_LABELS: Record<Activity, string> = {
  idle: "Free",
  working: "Working",
  break: "On a break",
  training: "In training",
  meeting: "In a meeting",
};

/** Client projects move through these in order. HR supports everyone else. */
export const DEPARTMENTS: Department[] = [
  {
    id: "sales",
    name: "Sales",
    color: 0xe07a5f,
    seconds: 45,
    job: "Understand how the merchant takes payments and turn it into a clear proposal with scope, MDR and assumptions.",
    output: "Proposal for {client}: launch {project} for a setup fee plus MDR on every payment. Expected payment volumes are listed separately.",
    order: { label: "Find a new merchant", cost: 5000, effect: "lead", cooldown: 120, result: "Sales brought in a new merchant." },
    views: {
      status: "Merchants mostly ask me when they can take their first payment.",
      problems: "We sometimes promise too much before Architecture has looked at it.",
      quality: "A checkout that never fails sells better than a low rate.",
      growth: "Every merchant we launch keeps earning MDR, so speed matters.",
      morale: "Hearing what happened after a delivery would keep me motivated.",
    },
  },
  {
    id: "pm",
    name: "Project Management",
    color: 0x3d85c6,
    seconds: 45,
    job: "Plan the project: tasks, order, risks and what counts as finished. Call meetings and keep every department aligned.",
    output: "Plan for {project}: agree the scope, design, build, test, check compliance, go live. Main risk: bank approval for {client}.",
    order: { label: "Negotiate more time", cost: 0, effect: "time", cooldown: 420, result: "Clients agreed to 3 more minutes on every open project." },
    views: {
      status: "The plan holds as long as the scope stays as agreed.",
      problems: "Work waits too long between departments.",
      quality: "I'd rather plan time for testing than explain a late fix.",
      growth: "More people only helps if everyone has a desk and a clear task.",
      morale: "Fewer urgent changes would help everyone.",
    },
  },
  {
    id: "architecture",
    name: "Architecture",
    color: 0x8e6bbf,
    seconds: 60,
    job: "Design the simplest reliable payment flow that meets the plan, including settlement and failures, and explain the main choices.",
    output: "Design for {project}: a payment API, a ledger that records every movement, and daily settlement to {client}. A retry never charges twice.",
    order: { label: "Simplify the designs", cost: 8000, effect: "speed", cooldown: 300, result: "Simpler designs are speeding everyone up." },
    views: {
      status: "The designs are simple enough to build without surprises.",
      problems: "A shortcut in the ledger becomes very expensive later.",
      quality: "Most bugs start as an unclear design.",
      growth: "One shared payment platform would let us take on bigger merchants.",
      morale: "I'd like more time to review designs with Development.",
    },
  },
  {
    id: "development",
    name: "Development",
    color: 0x2a9d8f,
    seconds: 120,
    job: "Build the approved design as working, tested code, and note anything the next departments should know.",
    output: "Build of {project}: payments, refunds and settlement reports work and have automated tests. Setup steps for {client} are in the notes.",
    order: { label: "Ask for overtime", cost: 6000, effect: "overtime", cooldown: 300, result: "Development is working overtime. It's faster, but tiring." },
    views: {
      status: "Building takes the most time, so interruptions cost us here.",
      problems: "Unclear requirements cause most of the rework.",
      quality: "Give us a little more time and we'll send fewer bugs to QA.",
      growth: "A second developer would remove our biggest queue.",
      morale: "A quiet afternoon to focus would be the best reward.",
    },
  },
  {
    id: "qa",
    name: "QA",
    color: 0xd9a21b,
    seconds: 60,
    job: "Test the result against the plan, try to break it, and report problems clearly.",
    output: "Test report for {project}: payments, refunds, declined cards and timeouts pass. Totals match the ledger to the cent.",
    order: { label: "Run extra tests", cost: 6000, effect: "quality", cooldown: 300, result: "Extra tests are catching problems early." },
    views: {
      status: "I need enough time at the end to test properly.",
      problems: "A payment bug is cheaper to fix before real money is moving.",
      quality: "Let's agree what good looks like before we start building.",
      growth: "More projects means more testing, so plan for that too.",
      morale: "It helps when finding a bug is seen as good news.",
    },
  },
  {
    id: "security",
    name: "Security",
    color: 0xc0504d,
    seconds: 45,
    job: "Review the solution for security, fraud, privacy and compliance risks, and say what must be fixed before going live.",
    output: "Security review of {project}: card data, access rules, fraud limits and customer checks reviewed. {client} can go live.",
    order: { label: "Publish a security audit", cost: 15000, effect: "reputation", cooldown: 420, result: "Merchants were impressed by our security audit." },
    views: {
      status: "Nothing should go live until card data and fraud limits are checked.",
      problems: "Security questions reach me too late in the project.",
      quality: "Secure and well built usually turn out to be the same thing.",
      growth: "Banks and bigger merchants will ask for proof that we handle card data safely.",
      morale: "I like being asked for advice before there's a problem.",
    },
  },
  {
    id: "hr",
    name: "HR",
    color: 0xd46a9f,
    seconds: 0,
    job: "Hire and train people, look after their wellbeing, and help the company grow at a healthy pace.",
    output: "",
    order: { label: "Organise a team lunch", cost: 2000, effect: "morale", cooldown: 300, result: "The team lunch lifted everyone's mood." },
    views: {
      status: "I'm watching how tired people are, not only how busy.",
      problems: "People leave when problems are ignored for too long.",
      quality: "Training is the cheapest way to get better work.",
      growth: "Good people have notice periods, so tell me early who we need.",
      morale: "A short break and a thank you go a long way.",
    },
  },
];

export const PIPELINE: Department[] = DEPARTMENTS.filter((d) => d.seconds > 0);

export const TOPICS: Topic[] = [
  {
    id: "status",
    name: "Project status",
    decisions: [
      { id: "faster", label: "Remove blockers this week", effect: "speed" },
      { id: "deadlines", label: "Agree new dates with clients", effect: "time" },
    ],
  },
  {
    id: "problems",
    name: "Solving problems",
    decisions: [
      { id: "handover", label: "Speed up handovers", effect: "speed" },
      { id: "early", label: "Bring QA in earlier", effect: "quality" },
    ],
  },
  {
    id: "quality",
    name: "Quality of our work",
    decisions: [
      { id: "checklist", label: "Write a quality checklist", effect: "quality" },
      { id: "showcase", label: "Show clients our best work", effect: "reputation" },
    ],
  },
  {
    id: "growth",
    name: "Growing the company",
    decisions: [
      { id: "campaign", label: "Run a small campaign", effect: "lead" },
      { id: "brand", label: "Improve our reputation", effect: "reputation" },
    ],
  },
  {
    id: "morale",
    name: "Team morale",
    decisions: [
      { id: "outing", label: "Plan a team outing", effect: "morale" },
      { id: "focus", label: "Protect quiet focus time", effect: "speed" },
    ],
  },
];

/** What the boss can say in a meeting. */
export const BOSS_LINES: { id: string; label: string; text: string; mood: number; effect?: Effect }[] = [
  { id: "encourage", label: "Encourage", text: "You're doing good work, and I want to make it easier for you.", mood: 6 },
  { id: "ideas", label: "Ask for ideas", text: "What is the one change that would help most?", mood: 2, effect: "quality" },
  { id: "push", label: "Push for results", text: "Merchants are waiting to go live. I need us to move faster.", mood: -6, effect: "speed" },
];

export const TRAITS: Record<TraitId, { name: string; hint: string; speed: number; reply: string }> = {
  quick: { name: "Quick", hint: "Works faster than most", speed: 1.15, reply: "Let's decide and get going." },
  careful: { name: "Careful", hint: "Causes fewer bugs", speed: 0.95, reply: "Let's write it down so we don't miss anything." },
  calm: { name: "Calm", hint: "Tires more slowly", speed: 1, reply: "No rush, we'll get there step by step." },
  friendly: { name: "Friendly", hint: "Cheers colleagues up", speed: 1, reply: "I'm happy to help anyone who needs it." },
};

export const NAMES = [
  "Alex", "Sam", "Robin", "Kai", "Noor", "Mika", "Jules", "Ari", "Remy", "Sasha",
  "Devi", "Quinn", "Tal", "Yuki", "Rowan", "Ines", "Omar", "Lena", "Hugo", "Priya",
  "Theo", "Mei", "Nico", "Zara", "Ivan", "Leila", "Jonas", "Aiko", "Bruno", "Fatima",
  "Wei", "Aisha", "Diego", "Hana", "Marcus", "Siti", "Arjun", "Clara", "Farid", "Grace",
  "Haruto", "Imani", "Joon", "Kavya", "Liam", "Maya", "Nadia", "Oscar", "Paula", "Rashid",
  "Sofia", "Tomas", "Uma", "Victor", "Wanda", "Xin", "Yusuf", "Zoe", "Amir", "Bella",
  "Chen", "Dina", "Emil", "Freya", "Gita", "Hassan", "Irene", "Jia", "Karim", "Lucia",
];

export const PRODUCTS: Record<ProductId, Product> = {
  qr: { name: "QR payments", rate: 0.5, ticket: 12 },
  wallet: { name: "E-wallet", rate: 0.7, ticket: 18 },
  terminal: { name: "Card terminals", rate: 0.8, ticket: 45 },
  billing: { name: "Subscription billing", rate: 1, ticket: 30 },
  gateway: { name: "Online payment gateway", rate: 1.1, ticket: 65 },
  crossborder: { name: "Cross-border payments", rate: 1.5, ticket: 420 },
  bnpl: { name: "Buy now, pay later", rate: 1.8, ticket: 160 },
};

export const SAMPLE_REQUESTS: ClientRequest[] = [
  { name: "Night market QR payments", client: "Lantern Street Food", product: "qr", size: 1 },
  { name: "Web checkout", client: "Maple Fashion", product: "gateway", size: 2 },
  { name: "Cafe card terminals", client: "Corner Cafe Group", product: "terminal", size: 1 },
  { name: "Commuter wallet", client: "Metroline Transit", product: "wallet", size: 3 },
  { name: "Gym membership billing", client: "Hilltop Fitness", product: "billing", size: 1 },
  { name: "Pay-in-3 checkout", client: "Oak and Pine Furniture", product: "bnpl", size: 2 },
  { name: "Supermarket terminals", client: "Freshway Markets", product: "terminal", size: 3 },
  { name: "Travel booking payments", client: "Blue River Travel", product: "crossborder", size: 2 },
  { name: "Parking QR payments", client: "CityPark", product: "qr", size: 2 },
  { name: "Clinic card terminals", client: "Harbour Dental", product: "terminal", size: 1 },
  { name: "Marketplace gateway", client: "Bazaar Online", product: "gateway", size: 3 },
  { name: "Student wallet", client: "Riverside College", product: "wallet", size: 1 },
  { name: "Streaming subscriptions", client: "Popcorn TV", product: "billing", size: 3 },
  { name: "Export payments", client: "Granite Supplies", product: "crossborder", size: 1 },
  { name: "Phone instalments", client: "Volt Electronics", product: "bnpl", size: 3 },
  { name: "Ticket checkout", client: "Riverside Hall", product: "gateway", size: 1 },
];

export const ROLES: Role[] = [
  { id: "merchant-sales", dept: "sales", title: "Merchant Sales Executive", pay: 5500 },
  { id: "partnerships", dept: "sales", title: "Partnerships Manager", pay: 8000 },
  { id: "project-manager", dept: "pm", title: "Project Manager", pay: 8000 },
  { id: "product-owner", dept: "pm", title: "Product Owner", pay: 8500 },
  { id: "solutions-architect", dept: "architecture", title: "Solutions Architect", pay: 11000 },
  { id: "payments-architect", dept: "architecture", title: "Payments Architect", pay: 12000 },
  { id: "backend", dept: "development", title: "Backend Engineer", pay: 8000 },
  { id: "frontend", dept: "development", title: "Frontend Engineer", pay: 7200 },
  { id: "mobile", dept: "development", title: "Mobile App Engineer", pay: 7800 },
  { id: "integration", dept: "development", title: "Payment Integration Engineer", pay: 8500 },
  { id: "devops", dept: "development", title: "DevOps Engineer", pay: 8800 },
  { id: "qa-engineer", dept: "qa", title: "QA Engineer", pay: 6000 },
  { id: "automation", dept: "qa", title: "Test Automation Engineer", pay: 7000 },
  { id: "security-engineer", dept: "security", title: "Security Engineer", pay: 9000 },
  { id: "compliance", dept: "security", title: "Compliance Officer", pay: 8000 },
  { id: "fraud", dept: "security", title: "Fraud and Risk Analyst", pay: 7000 },
  { id: "hr-executive", dept: "hr", title: "HR Executive", pay: 5000 },
  { id: "recruiter", dept: "hr", title: "Talent Acquisition Specialist", pay: 6000 },
];

export const LEVELS: Level[] = [
  { id: "junior", name: "Junior", prefix: "Junior ", pay: 0.6, skill: 1, years: [0, 2] },
  { id: "mid", name: "Mid-level", prefix: "", pay: 1, skill: 2, years: [3, 5] },
  { id: "senior", name: "Senior", prefix: "Senior ", pay: 1.5, skill: 3, years: [6, 9] },
  { id: "lead", name: "Lead", prefix: "Lead ", pay: 2, skill: 4, years: [10, 16] },
];

export const CHANNELS: Channel[] = [
  { id: "board", name: "Job board", hint: "Most applicants, mixed quality", cost: 2000, hireFee: 0, hireShare: 0, seconds: 45, applicants: 4, talent: 0.35 },
  { id: "agency", name: "Recruitment agency", hint: "Fast and well matched, but takes 15% of a year's salary", cost: 0, hireFee: 0, hireShare: 0.15, seconds: 25, applicants: 3, talent: 0.7 },
  { id: "referral", name: "Staff referral", hint: "Few but good people, with a $3,000 bonus for your colleague", cost: 0, hireFee: 3000, hireShare: 0, seconds: 60, applicants: 2, talent: 0.6 },
];

/** Salary offers, compared with what the applicant asks for. */
export const OFFERS: { id: OfferId; hint: string; pay: number; chance: number; mood: number }[] = [
  { id: "below", hint: "Below asking", pay: 0.9, chance: 0.4, mood: 65 },
  { id: "asking", hint: "What they ask", pay: 1, chance: 0.8, mood: 80 },
  { id: "above", hint: "Hard to refuse", pay: 1.1, chance: 0.97, mood: 95 },
];

export const BACKGROUNDS = [
  "a card processor", "a digital bank", "an e-wallet startup", "a retail bank", "a consulting firm",
  "an online marketplace", "a telecom company", "an insurance company", "a software agency", "a government agency",
];

/** Pairs of lines: one colleague says the first, another answers with the second. */
export const SMALL_TALK: [string, string][] = [
  ["Every time I buy lunch, I think about the MDR.", "Same. I always check who runs the terminal."],
  ["My card was declined at the cafe.", "Please tell me it wasn't our terminal."],
  ["The ledger balanced on the first try.", "Frame it. That never happens."],
  ["Did anyone refill the coffee?", "I did. You're welcome!"],
  ["This chair squeaks every time I think.", "So that's why it's been so quiet."],
  ["Lunch at noon?", "Yes please. Anywhere but the usual place."],
  ["My code worked first time.", "That's suspicious. Check it again."],
  ["The plant looks happier today.", "I've been talking to it."],
  ["Is it Friday yet?", "It is if you believe hard enough."],
  ["Has anyone seen my notebook?", "Under your keyboard, like last time."],
  ["I like the new desk layout.", "Me too. I can finally see the window."],
  ["How was your weekend?", "Too short, but good."],
  ["The boss is walking around again.", "Quick, look busy!"],
];

export const EVENTS: OfficeEvent[] = [
  {
    id: "urgent",
    needs: "project",
    text: "{client} is on the phone. They want {project} 90 seconds sooner.",
    choices: [
      { label: "Promise it", result: "{client} is delighted. {project} is now due sooner.", reputation: 4, time: -90 },
      { label: "Say no politely", result: "{client} was a little disappointed.", reputation: -2 },
    ],
  },
  {
    id: "stuck",
    needs: "task",
    text: "{worker} is stuck on {project} and could use some help.",
    choices: [
      { label: "Help out yourself", result: "You solved it together with {worker}.", mood: 10, progress: 20 },
      { label: "Let them work it out", result: "{worker} is on it, but feels a bit alone.", mood: -10 },
    ],
  },
  {
    id: "laptop",
    needs: "worker",
    text: "{worker}'s laptop has stopped working.",
    choices: [
      { label: "Buy a new one ($2,500)", result: "{worker} loves the new laptop.", money: -2500, mood: 8 },
      { label: "Have it repaired", result: "{worker} takes a break while the laptop is repaired.", breakSeconds: 75 },
    ],
  },
  {
    id: "offer",
    needs: "worker",
    text: "{worker} has been offered a job somewhere else.",
    choices: [
      { label: "Pay a bonus ($10,000)", result: "{worker} feels valued and is staying.", money: -10000, mood: 25 },
      { label: "Hope they stay", result: "{worker} is staying for now, but isn't happy.", mood: -25 },
    ],
  },
  {
    id: "outage",
    needs: "live",
    text: "Payments are failing for {client}. {project} is down.",
    choices: [
      { label: "Bring in experts ($20,000)", result: "{project} was back within minutes, and {client} is impressed.", money: -20000, reputation: 2 },
      { label: "Let the team fix it", result: "{project} is back, but some shoppers have switched to other ways to pay.", reputation: -4, volume: 0.9 },
    ],
  },
  {
    id: "rate",
    needs: "live",
    text: "{client} has a cheaper offer and wants a lower MDR on {project}.",
    choices: [
      { label: "Cut the MDR by 10%", result: "{client} is staying, at a lower MDR.", reputation: 3, rate: 0.9 },
      { label: "Keep the MDR", result: "{client} moved some payments to a competitor.", volume: 0.85 },
    ],
  },
  {
    id: "fraud",
    needs: "live",
    text: "Unusual payments were spotted on {project}. It looks like card fraud.",
    choices: [
      { label: "Refund the victims ($15,000)", result: "Every victim was refunded, and {client} trusts us more.", money: -15000, reputation: 5 },
      { label: "Block suspicious payments", result: "The fraud stopped, but some real payments were blocked too.", volume: 0.93 },
    ],
  },
  {
    id: "cashback",
    needs: "live",
    text: "{client} wants to run a cashback campaign on {project} with you.",
    choices: [
      { label: "Share the cost ($25,000)", result: "Shoppers love the cashback. {project} is handling more payments.", money: -25000, volume: 1.2 },
      { label: "Not this time", result: "{client} understands. Maybe next season." },
    ],
  },
  {
    id: "press",
    needs: "none",
    text: "A finance magazine wants to interview you about the company.",
    choices: [
      { label: "Give the interview", result: "The article made us look great.", reputation: 5 },
      { label: "Sponsor a special issue ($20,000)", result: "Everyone in payments is talking about us.", money: -20000, reputation: 12 },
    ],
  },
];

export function department(id: DeptId): Department {
  return DEPARTMENTS.find((d) => d.id === id)!;
}

export function role(id: string): Role {
  return ROLES.find((r) => r.id === id)!;
}

export function level(id: LevelId): Level {
  return LEVELS.find((l) => l.id === id)!;
}

export function jobTitle(roleId: string, levelId: LevelId): string {
  return level(levelId).prefix + role(roleId).title;
}

export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
