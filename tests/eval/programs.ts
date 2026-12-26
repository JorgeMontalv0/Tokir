/** The programs of a measurement: which ones are saved, which ones are missing, and when to stop. */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Language } from "./grade.js";
import { isFinished, regrade, request, solve, systemPrompt, type Attempt, type Reply } from "./solve.js";
import type { Task } from "./tasks.js";

export interface Program {
  task: string;
  language: Language;
  model: string;
  repetition: number;
  /** Changes with the rules and with the task, so that answers to something else are not mixed in */
  asked: string;
  attempts: Attempt[];
  /** Every attempt with the grade it had when it was asked for, when the one of now is another */
  original?: Attempt[];
  /** When it ended, and the version of Claude Code. The programs of December 25, 2026 do not say it */
  date?: string;
  client?: string;
}

/** A program to ask for, with the attempts it already has */
export interface Missing extends Omit<Program, "task" | "original" | "date" | "client"> {
  task: Task;
}

export interface Plan {
  tasks: Task[];
  languages: Language[];
  models: string[];
  repetitions: number;
}

export const keyOf = ({ task, language, model, repetition }: Pick<Program, "task" | "language" | "model" | "repetition">): string =>
  [task, language, model, repetition].join(" ");

const total = <T>(items: T[], value: (item: T) => number): number =>
  items.reduce((sum, item) => sum + value(item), 0);

export const costOf = (programs: Program[]): number =>
  total(programs, (one) => total(one.attempts, (attempt) => attempt.costUsd));

/** A new version of Tokir is not a new rule. It counts as the first one, which is what was asked with */
const withoutVersion = (prompt: string): string => prompt.replace(/\(v\d+\.\d+\.\d+\)/, "(v0.0.1)");

export const fingerprint = (task: Task, language: Language): string =>
  createHash("sha256").update(`${withoutVersion(systemPrompt(language))}\n\n${request(task, language)}`).digest("hex").slice(0, 12);

/** Every attempt that was asked for, also the ones that would not be asked for with the grades of now */
const allAttempts = (program?: Program): Attempt[] => program?.original ?? program?.attempts ?? [];

/**
 * Compares the lines of the file with the plan. Answers are graded again, so a program that no longer
 * passes is missing until it uses the corrections it has left. The last line of a program is the good one.
 * What the plan does not ask for, such as another language, is not counted.
 *
 * The languages in `trusted` cannot be graded here, because this machine does not have the compiler
 * they were measured with: what is saved in them is taken as it is.
 */
export function load(
  lines: string[],
  { tasks, languages, models, repetitions }: Plan,
  trusted: Language[] = [],
): { saved: Program[]; missing: Missing[]; outdated: number } {
  const programs = lines.map((line) => JSON.parse(line) as Program);
  const answers = new Map(programs.map((one) => [`${keyOf(one)} ${one.asked}`, one]));
  const last = new Map(programs.map((one) => [keyOf(one), one]));
  const saved: Program[] = [];
  const missing: Missing[] = [];
  for (let repetition = 0; repetition < repetitions; repetition++) {
    // The languages of a task go together, so that a run that stops halfway can still be compared
    for (const task of tasks) {
      for (const model of models) {
        for (const language of languages) {
          const key = keyOf({ task: task.id, language, model, repetition });
          const isTrusted = trusted.includes(language);
          const asked = isTrusted ? (last.get(key)?.asked ?? "") : fingerprint(task, language);
          const program = { task: task.id, language, model, repetition, asked };
          const before = answers.get(`${key} ${asked}`);
          const attempts = isTrusted ? (before?.attempts ?? []) : regrade(task, language, allAttempts(before));
          if (isFinished(attempts)) saved.push({ ...program, attempts });
          else missing.push({ ...program, task, attempts });
        }
      }
    }
  }
  const current = new Map([
    ...saved.map((one) => [keyOf(one), one.asked] as const),
    ...missing.map((one) => [keyOf({ ...one, task: one.task.id }), one.asked] as const),
  ]);
  const isOutdated = (one: Program): boolean => (current.get(keyOf(one)) ?? one.asked) !== one.asked;
  return { saved, missing, outdated: [...answers.values()].filter(isOutdated).length };
}

/**
 * The lines of the file with the grades of now, so that whoever reads it finds what the report says.
 * The ones that answer other rules, another task, or a language in `trusted` stay as they are.
 */
export function regradeLines(lines: string[], tasks: Task[], trusted: Language[] = []): string[] {
  return lines.map((line) => {
    const { original, ...program } = JSON.parse(line) as Program;
    const task = tasks.find(({ id }) => id === program.task);
    if (!task || trusted.includes(program.language)) return line;
    if (program.asked !== fingerprint(task, program.language)) return line;
    const before = original ?? program.attempts;
    const attempts = regrade(task, program.language, before);
    return JSON.stringify({ ...program, attempts, ...(isDeepStrictEqual(attempts, before) ? {} : { original: before }) });
  });
}

export interface Run {
  ask: (model: string, system: string, message: string) => Promise<Reply>;
  save: (program: Program) => void;
  atOnce: number;
  /** Starts no more programs after this */
  maxCostUsd: number;
  /** The version of Claude Code, to save it with each program */
  client: string;
}

/**
 * Asks for what is missing and adds it to `saved`. One failure outside the programs stops all of it.
 * Returns why it stopped before the end, or nothing.
 */
export async function runMissing(
  saved: Program[],
  missing: Missing[],
  { ask, save, atOnce, maxCostUsd, client }: Run,
): Promise<string> {
  let stopped = "";
  const work = async (): Promise<void> => {
    while (!stopped) {
      const next = missing.shift();
      if (!next) return;
      if (costOf(saved) >= maxCostUsd) {
        stopped = `The reference cost reached $${maxCostUsd}`;
        return;
      }
      const { task, language, model, attempts } = next;
      try {
        const all = await solve(task, language, (system, message) => ask(model, system, message), attempts);
        const program: Program = { ...next, task: task.id, attempts: all, date: new Date().toISOString().slice(0, 10), client };
        saved.push(program);
        save(program);
      } catch (error) {
        stopped = `${task.id} ${language} ${model}: ${(error as Error).message}`;
      }
    }
  };
  await Promise.all(Array.from({ length: atOnce }, work));
  return stopped;
}
