import type { Situation, WorkerBrain } from "../brain.ts";
import { TRAITS, fill } from "../data.ts";

const pick = (lines: string[]): string => lines[Math.floor(Math.random() * lines.length)];

function statusLine({ activity, department, mood, project, waiting }: Situation): string {
  if (activity === "break") return "I'm on a break. I'll be back at my desk soon.";
  if (activity === "training") return "I'm in training. I'll be better at my job after this.";
  if (department.id === "hr") return "Tell me which position to open and I'll find applicants.";
  if (!project) return "I have nothing to work on right now. I'm ready for the next project.";
  const next = waiting.length > 0 ? ` ${waiting.join(" and ")} ${waiting.length > 1 ? "are" : "is"} waiting after that.` : "";
  const tired = mood < 50 ? " I'm getting tired, though." : "";
  const progress =
    project.progress < 5 ? "I've just started" : `I'm ${Math.floor(project.progress)}% through`;
  return `${progress} my part of ${project.name} for ${project.client}.${next}${tired}`;
}

/** Prewritten answers and simulated work. No AI and no cost. */
export const scriptedBrain: WorkerBrain = {
  canChat: false,

  async reply(situation, message) {
    if (message.kind === "praise") {
      return situation.mood > 70
        ? pick(["Thanks, boss! I'm enjoying this.", "That's great to hear. Thank you!", "Tell the whole team, it was a joint effort."])
        : pick(["Thank you. I needed to hear that.", "Thanks. It's been a long day.", "That helps more than you think."]);
    }
    if (message.kind === "break") {
      return situation.mood < 50 ? "Thank you, I really need one." : "Thanks! I won't be long.";
    }
    return statusLine(situation);
  },

  async discuss(situation, topic, earlier) {
    const own = situation.department.views[topic.id];
    const afterBoss = earlier.findIndex((line) => line.speaker === "boss");
    if (afterBoss < 0) {
      const colleague = earlier.find((line) => line.text.includes(own));
      if (colleague) return `${colleague.name} already said what I was going to say. ${TRAITS[situation.trait].reply}`;
      return topic.id === "status" && situation.project ? `${statusLine(situation)} ${own}` : own;
    }

    const previous = earlier[earlier.length - 1];
    const who = previous.speaker === "boss" ? "you" : previous.name;
    const replies = [
      `I agree with ${who}.`,
      `I can adjust how I work to support that.`,
      `I see it a little differently from ${who}, but I'm willing to try.`,
      `That would help me too.`,
    ];
    // Taken in turn, so neighbours don't repeat each other.
    return `${replies[earlier.length % replies.length]} ${TRAITS[situation.trait].reply}`;
  },

  async doWork(situation, project) {
    return fill(situation.department.output, { project: project.name, client: project.client });
  },
};
