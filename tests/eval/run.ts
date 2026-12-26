/**
 * Measures whether a model writes Tokir well with only `docs/LLM_RULES.md`, against the same tasks
 * in TypeScript. It uses the Claude subscription of whoever runs it, through Claude Code. What it
 * found is in `README.md`, in this folder.
 *
 *   pnpm eval          what is missing and what the results say; it asks no model anything
 *   pnpm eval run      asks for the programs that are missing, and saves each one as it ends
 *   pnpm eval regrade  writes the grades of now in the file, after changing a check or the compiler
 *
 * With `mine` it works on results of your own, which git does not see, and not on the published ones:
 * `pnpm eval run mine` starts from nothing.
 *
 * All of them take an effort, `low`, `medium` (the default), or `high`: how much the model thinks.
 * With `long` it is about the long programs instead of the short ones. Each combination is a
 * measurement of its own, with its own results.
 *
 * With `aver` it also compares Aver, another language made for models, in the short tasks it can
 * solve. What was already saved in the other two languages is not asked again.
 *
 * With `rules` it also asks for TypeScript with a page of style rules as long as Tokir's. It tells
 * apart what a new language costs from what it costs to have rules to obey.
 *
 * A number, such as `3`, is how many times each program is asked for. It is 1 without it.
 */
import fs from "node:fs";
import path from "node:path";
import { changedDownloads, missingDownloads } from "./aver.js";
import { askClaude, checkLogin, version } from "./claude.js";
import type { Language } from "./grade.js";
import { LONG_TASKS } from "./long-tasks.js";
import { readOptions } from "./options.js";
import { keyOf, load, regradeLines, runMissing, type Program } from "./programs.js";
import { report } from "./report.js";
import { TASKS } from "./tasks.js";

/** With a subscription the cost is a reference, not a charge */
const LIMITS = { atOnce: 3, maxCostUsd: 5 };

/** Why the programs in Aver cannot be graded here, or nothing. The published ones need the Aver they were measured with */
function averProblem(isMine: boolean): string {
  const changed = isMine ? "" : changedDownloads();
  return missingDownloads() || (changed && `This is not the Aver that was measured: ${changed} changed. Use it with \`mine\`.`);
}

async function main(): Promise<void> {
  const { run, regrade, effort, isLong, isMine, file, plan } = readOptions(process.argv.slice(2));
  const problem = averProblem(isMine);
  const trusted: Language[] = problem ? ["aver"] : [];
  if (problem && plan.languages.includes("aver")) {
    if (run) throw new Error(problem);
    console.log(`${problem}\nThe programs in Aver keep the grades they were saved with.\n`);
  }
  let lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
  if (regrade && lines.length > 0) {
    lines = regradeLines(lines, [...TASKS, ...LONG_TASKS], trusted);
    fs.writeFileSync(file, `${lines.join("\n")}\n`);
  }

  const { saved, missing, outdated } = load(lines, plan, trusted);
  console.log(`${isLong ? "Long" : "Short"} programs, effort ${effort}: ${saved.length} saved, ${missing.length} missing.`);
  if (outdated > 0) console.log(`${outdated} more are left out: they answer other rules or another task.`);

  if (run && missing.length > 0) {
    await checkLogin();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const save = (program: Program): void => {
      fs.appendFileSync(file, `${JSON.stringify(program)}\n`);
      console.log(`${keyOf(program)}: ${program.attempts.map(({ stage }) => stage).join(", ")}`);
    };
    const ask = (model: string, system: string, message: string) => askClaude(model, effort, system, message);
    const stopped = await runMissing(saved, missing, { ...LIMITS, ask, save, client: await version() });
    if (stopped) {
      console.error(`\nStopped: ${stopped}\nWhat ended is saved; the same command goes on from there.`);
      process.exitCode = 1;
    }
  } else if (run) {
    console.log("There is nothing to ask for. To measure again from the start, add `mine`.");
  }
  if (saved.length > 0) console.log(`\n${report(saved, plan.languages)}`);
}

await main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
