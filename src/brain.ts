import type { Activity, ClientRequest, Department, DeptId, Topic, TraitId } from "./data.ts";

export interface WorkDocument {
  by: DeptId;
  author: string;
  text: string;
}

export interface ProjectBrief extends ClientRequest {
  progress: number;
  documents: WorkDocument[];
}

/** What a worker knows when they speak or work. */
export interface Situation {
  name: string;
  /** Job title, such as "Senior Backend Engineer". */
  title: string;
  trait: TraitId;
  department: Department;
  activity: Activity;
  mood: number;
  project: ProjectBrief | null;
  waiting: string[];
}

export interface Message {
  kind: "status" | "praise" | "break" | "question";
  text: string;
}

export interface Line {
  /** Worker id, or "boss". */
  speaker: string;
  name: string;
  text: string;
}

/**
 * Everything a worker answers or produces comes from here. Small talk is always prewritten.
 * The simulation expects these calls to succeed, so wrap any brain that can fail in withFallback().
 */
export interface WorkerBrain {
  /** True when workers can understand typed text. */
  canChat: boolean;
  reply(situation: Situation, message: Message): Promise<string>;
  discuss(situation: Situation, topic: Topic, earlier: Line[]): Promise<string>;
  doWork(situation: Situation, project: ProjectBrief): Promise<string>;
}

/** Uses the backup whenever the primary brain fails, for example when an AI service is down. */
export function withFallback(primary: WorkerBrain, backup: WorkerBrain): WorkerBrain {
  return {
    canChat: primary.canChat,
    reply: (...args) => primary.reply(...args).catch(() => backup.reply(...args)),
    discuss: (...args) => primary.discuss(...args).catch(() => backup.discuss(...args)),
    doWork: (...args) => primary.doWork(...args).catch(() => backup.doWork(...args)),
  };
}
