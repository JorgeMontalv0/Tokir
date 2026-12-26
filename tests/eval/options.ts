/** What `pnpm eval` was told to do, and what that measures. */
import { fileURLToPath } from "node:url";
import { AVER_TASKS } from "./aver.js";
import type { Language } from "./grade.js";
import { LONG_TASKS } from "./long-tasks.js";
import type { Plan } from "./programs.js";
import { TASKS } from "./tasks.js";

const MODELS = ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"];
const EFFORTS = ["low", "medium", "high"];
const OPTIONS = ["run", "regrade", "mine", "long", "aver", "rules", ...EFFORTS];

export interface Options {
  /** Asks the models for what is missing */
  run: boolean;
  /** Writes the grades of now in the file */
  regrade: boolean;
  effort: string;
  isLong: boolean;
  /** It works on results of whoever runs it, and not on the published ones */
  isMine: boolean;
  /** Where the programs are saved */
  file: string;
  plan: Plan;
}

const isTimes = (arg: string): boolean => /^[1-9]$/.test(arg);

/** Throws when the options do not go together, or when one does not exist */
export function readOptions(args: string[]): Options {
  const unknown = args.find((arg) => !OPTIONS.includes(arg) && !isTimes(arg));
  if (unknown !== undefined) throw new Error(`Unknown option ${unknown}: use ${OPTIONS.join(", ")}, or a number from 1 to 9`);
  const has = (option: string): boolean => args.includes(option);
  const isLong = has("long");
  if (isLong && has("aver")) throw new Error("The long tasks are not in Aver");
  if (isLong && has("rules")) throw new Error("The long tasks have no solution that follows the style rules");

  const languages: Language[] = ["tokir", "typescript"];
  if (has("rules")) languages.push("typescript-rules");
  if (has("aver")) languages.push("aver");
  const shortTasks = has("aver") ? AVER_TASKS : TASKS;
  const effort = args.find((arg) => EFFORTS.includes(arg)) ?? "medium";
  const isMine = has("mine");
  const name = `${isMine ? "my-results" : "results"}/${isLong ? "long-" : ""}${effort}.jsonl`;
  return {
    run: has("run"),
    regrade: has("regrade"),
    effort,
    isLong,
    isMine,
    file: fileURLToPath(new URL(name, import.meta.url)),
    plan: {
      tasks: isLong ? LONG_TASKS : shortTasks,
      languages,
      models: MODELS,
      repetitions: Number(args.find(isTimes) ?? 1),
    },
  };
}
