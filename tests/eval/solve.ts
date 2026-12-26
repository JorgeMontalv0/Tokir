/** One program: asks for it, grades it, and gives back the error for up to two corrections. */
import fs from "node:fs";
import { averRules, averTypes } from "./aver.js";
import { extractCode, grade, type Language, type Stage } from "./grade.js";
import type { Task } from "./tasks.js";

const MAX_ATTEMPTS = 3;

export interface Reply {
  answer: string;
  /** Everything the model read, cached or not */
  inputTokens: number;
  /** Everything the model wrote, thinking included */
  outputTokens: number;
  thinkingTokens: number;
  /** At API prices. With a subscription it is a reference, not a charge */
  costUsd: number;
}

export interface Attempt extends Reply {
  stage: Stage;
  problem: string;
}

export type Ask = (system: string, message: string) => Promise<Reply>;

const read = (file: string): string => fs.readFileSync(new URL(file, import.meta.url), "utf8").trim();

const RULES: Record<Exclude<Language, "aver">, string> = {
  tokir: read("../../docs/LLM_RULES.md"),
  typescript: "You are writing **TypeScript**.",
  "typescript-rules": read("typescript-rules.md"),
};

/** The same request in every language; TypeScript needs no rules, because every model knows it */
export function systemPrompt(language: Language): string {
  if (language === "aver") {
    return `${averRules()}

## Your answer
Answer with the whole program in one code block and nothing else: no explanation and no example of use. It has to pass \`aver check\`, except that here a function needs no \`verify\` block and no description: leave them out, and \`decision\` blocks too.

Where the task says to throw an error with a message, give back \`Result.Err\` with that message. Its null is \`Option.None\`, and its \`Math.round\` is \`Float.round\`.`;
  }
  const result = language === "tokir" ? "The TypeScript it transpiles to" : "It";
  return `${RULES[language]}

## Your answer
Answer with the whole program in one code block and nothing else: no explanation and no example of use. ${result} has to pass \`tsc\` in strict mode, with only the ES2022 library.`;
}

/** What the model is asked: the text of the task, and in Aver also the types it does not say */
export const request = (task: Task, language: Language): string =>
  language === "aver" ? `${task.prompt}\n\n${averTypes(task)}` : task.prompt;

function correction(asked: string, { answer, problem }: Attempt): string {
  return `${asked}

You already answered this:

\`\`\`
${extractCode(answer)}
\`\`\`

It is not right:

${problem}

Answer with the whole program again, corrected.`;
}

/**
 * The same answers with the grader and the compiler of now, so that fixing one of them does not ask
 * a model again. What came after the first one that passes would not have been asked.
 */
export function regrade(task: Task, language: Language, attempts: Attempt[]): Attempt[] {
  const now = attempts.map((one) => ({ ...one, ...grade(task, language, extractCode(one.answer)) }));
  const passed = now.findIndex(({ stage }) => stage === "passed");
  return passed < 0 ? now : now.slice(0, passed + 1);
}

/** The last attempt passed, or there are no more left */
export const isFinished = (attempts: Attempt[]): boolean =>
  attempts.length >= MAX_ATTEMPTS || attempts.at(-1)?.stage === "passed";

/** Every attempt, in order, going on from the ones it already had */
export async function solve(
  task: Task,
  language: Language,
  ask: Ask,
  before: Attempt[] = [],
): Promise<Attempt[]> {
  const system = systemPrompt(language);
  const asked = request(task, language);
  const attempts = [...before];
  while (!isFinished(attempts)) {
    const last = attempts.at(-1);
    // Each correction starts a new conversation, so that an attempt depends only on what is saved
    const reply = await ask(system, last ? correction(asked, last) : asked);
    attempts.push({ ...reply, ...grade(task, language, extractCode(reply.answer)) });
  }
  return attempts;
}
