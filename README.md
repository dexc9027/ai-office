# My AI Office

A 3D office simulation where you run a fintech company that builds payment products and earns MDR on them. It runs in the browser, with no AI, API key or server.

## Run it

Needs Node 22.18 or later. On Windows, double-click `Start Office.bat`. Or use the commands:

```
npm install
npm run dev
```

`npm test` checks the company rules and walking paths. `npm run build` checks the types and builds the site.

## Controls

- Walk: WASD, arrow keys, or click the floor. Click a red chair to sit down.
- Camera: drag to rotate, right-drag to move, scroll to zoom
- Talk: click a worker or their name

## Running the company

You start with $5,000,000, 7 people and 24 desks.

- **Time is real** unless you click **Fast forward**, which switches between 3×, 10× and normal speed. At normal speed, an office month lasts 5 minutes. Time stops while you pause, close or hide the page.
- **Projects** are all payment products. They go through Sales, Project Management, Architecture, approval, Development, QA and Security. A small one takes about 6 minutes of work.
- **MDR** is your passive income. When a project is finished it goes live, and you keep a percentage of every payment from then on. Payments grow over the first two months. Late or buggy projects get fewer stars and handle fewer payments. **Income** shows what each product earns.
- **Hiring** starts with an open position: choose the job, the experience and where to find people. Interview applicants to learn their skill, then make an offer. They can say no, and may have a notice period.
- **Managers** decide on their own, and explain why. Sales accepts the projects the team can finish on time. Project Management approves builds, finds the bottleneck, speeds up late work, asks HR for more people and expands the office. HR hires when there's too much work and enough money. Switch each one off to decide yourself and only get their advice.
- **Departments** each take orders while somebody is at their desk. HR also trains people and lets them go. Project Management calls meetings and expands the office.
- **Meetings** give everyone a turn, then you speak and decide. The decision becomes a task that helps the company when it's done.
- **Salaries** are paid every month. Debt lowers everyone's mood, and tired people work more slowly.

The MDR rates are examples of what you keep after bank and card network costs. Salaries are examples too.

Prices, durations and other rules are at the top of `src/simulation.ts`. How managers decide is in `src/managers.ts`. MDR rates, jobs, salaries, departments, events and dialogue are in `src/data.ts`.

## Publish on GitHub

1. Push to the `main` branch, including `package-lock.json`.
2. In **Settings > Pages**, set **Source** to **GitHub Actions**.

Assume anyone with the link can open the site, so keep real client details out of the code.

## Connecting real AI

Everything a worker answers or produces comes from a `WorkerBrain` (`src/brain.ts`). Small talk is always prewritten.

1. Create `src/brains/ai.ts` with an `aiBrain` that implements `WorkerBrain`. Use each department's `job` as its instructions, and set `canChat: true` to let you type to workers and in meetings.
2. In `src/config.ts`, change the type to `"scripted" | "ai"` and set `brain: "ai"`.
3. In `src/main.ts`, add `ai: withFallback(aiBrain, scriptedBrain)` to `BRAINS`.

**Never put an API key in this project's code or in the web page.** Visitors could copy it and spend your credit. `ai.ts` should call a small server or a GitHub Actions workflow that holds the key.
