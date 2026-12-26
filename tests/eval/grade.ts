/** Decides whether a program does what its task asks, by compiling it and running it. */
import { fileURLToPath } from "node:url";
import { TokirError, transpile } from "../../src/index.js";
import { checkTypes, toJavaScript, type TypeProblem } from "../typecheck.js";
import { gradeAver } from "./aver.js";
import { runIsolated } from "./isolated.js";
import type { Job } from "./sandbox.js";
import { styleProblems } from "./style.js";
import type { Task } from "./tasks.js";

/** `typescript-rules` is TypeScript with a page of rules to obey. Aver only has the tasks of `AVER_TASKS` */
export type Language = "tokir" | "typescript" | "typescript-rules" | "aver";

/**
 * How far a program got: `crash` is a failure of the compiler itself, Tokir's or Aver's, `compile` an
 * error it reported or a style rule that was not followed, `types` an error from strict `tsc`, and
 * `behavior` a program that does something else.
 */
export type Stage = "crash" | "compile" | "types" | "behavior" | "passed";

export interface Grade {
  stage: Stage;
  /** What to tell whoever wrote it; empty when it passed */
  problem: string;
}

const SANDBOX = fileURLToPath(new URL("sandbox.ts", import.meta.url));

/** The program inside an answer: its longest code block, or all of it when there is none */
export function extractCode(answer: string): string {
  const parts = answer.split("```");
  // One fence alone: the model forgot to open the block, or to close it
  const neverOpened = parts.length === 2 && parts[0]!.length > parts[1]!.length;
  if (parts.length === 1 || neverOpened) return parts[0]!.trim();
  const blocks = parts.filter((_, i) => i % 2 === 1);
  const longest = blocks.reduce((best, one) => (one.length > best.length ? one : best), "");
  return longest.slice(longest.indexOf("\n") + 1).trimEnd();
}

function describe({ message, line, text }: TypeProblem): string {
  return line === undefined ? message : `line ${line}: ${message}\n  ${line} | ${text}`;
}

/** What the program does wrong when it runs */
function runAway(job: Job): string[] {
  const outcome = runIsolated<string[]>(SANDBOX, job);
  return "stopped" in outcome ? [outcome.stopped] : outcome.result;
}

export function grade(task: Task, language: Language, source: string): Grade {
  if (language === "aver") return gradeAver(task, source);
  let code = source;
  if (language === "tokir") {
    try {
      code = transpile(source);
    } catch (error) {
      if (error instanceof TokirError) return { stage: "compile", problem: error.message };
      return { stage: "crash", problem: `The Tokir compiler failed: ${String(error)}` };
    }
  }

  if (language === "typescript-rules") {
    const broken = styleProblems(code);
    if (broken.length > 0) return { stage: "compile", problem: `It breaks the rules:\n${broken.map(describe).join("\n")}` };
  }

  const { problems, exported } = checkTypes(code, task.ambient);
  if (problems.length > 0) {
    const where = language === "tokir" ? "The generated TypeScript does not pass tsc:\n" : "";
    return { stage: "types", problem: where + problems.map(describe).join("\n") };
  }

  const names = new Set([...task.checks.map((check) => check.call[0]), ...(task.types ?? [])]);
  const missing = [...names].filter((name) => !exported.includes(name));
  const wrong =
    missing.length > 0
      ? [`The program does not export ${missing.join(", ")}`]
      : runAway({
          js: toJavaScript(code),
          world: task.world ?? "",
          checks: task.checks,
          isAsync: task.kind === "service",
          keepsInput: task.keepsInput ?? false,
        });
  return wrong.length > 0 ? { stage: "behavior", problem: wrong.join("\n") } : { stage: "passed", problem: "" };
}
