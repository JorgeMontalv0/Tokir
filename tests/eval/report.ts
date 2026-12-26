/** Turns the saved programs into the comparison between the languages. */
import type { Language } from "./grade.js";
import { costOf, keyOf, type Program } from "./programs.js";

const total = <T>(items: T[], value: (item: T) => number): number =>
  items.reduce((sum, item) => sum + value(item), 0);

/** Only what every language finished, so that they are compared on the same work */
function finishedInAll(programs: Program[], languages: Language[]): Program[] {
  const done = new Set(programs.map(keyOf));
  return programs.filter((one) => languages.every((language) => done.has(keyOf({ ...one, language }))));
}

const written = (one: Program): number => total(one.attempts, (attempt) => attempt.outputTokens);

const DRAWS = 10_000;
/** With fewer tasks the margin would only look precise */
const ENOUGH_TASKS = 6;

/**
 * Between what numbers the ratio stays 95 % of the times when the tasks are drawn again, with
 * repetition: how much it depends on which tasks were chosen. The same programs give the same margin.
 */
function margin(byTask: { mine: number; base: number }[]): [number, number] {
  let seed = 1;
  const next = (): number => (seed = (seed * 48_271) % 2_147_483_647); // always the same sequence
  const ratios = Array.from({ length: DRAWS }, () => {
    const drawn = byTask.map(() => byTask[next() % byTask.length]!);
    return total(drawn, ({ mine }) => mine) / total(drawn, ({ base }) => base);
  }).sort((a, b) => a - b);
  return [ratios[Math.floor(DRAWS * 0.025)]!, ratios[Math.floor(DRAWS * 0.975)]!];
}

/** Everything a language made the models write, thinking and corrections included, against TypeScript */
function againstTypeScript(language: Language, programs: Program[]): string {
  const of = (task: string, one: Language): number =>
    total(programs.filter((program) => program.task === task && program.language === one), written);
  const byTask = [...new Set(programs.map(({ task }) => task))].map((task) => ({
    mine: of(task, language),
    base: of(task, "typescript"),
  }));
  const ratio = total(byTask, ({ mine }) => mine) / total(byTask, ({ base }) => base);
  const [low, high] = margin(byTask);
  const range = byTask.length < ENOUGH_TASKS ? "" : ` (${low.toFixed(1)} to ${high.toFixed(1)})`;
  return `${language} ${ratio.toFixed(2)} times${range}`;
}

const HEADER = [
  "model", "language", "compiles at first", "right at first", "right in the end", "corrections",
  "code tokens", "thinking tokens", "output, all attempts", "input, all attempts", "reference cost",
];

function row(model: string, language: Language, programs: Program[]): string[] {
  const mine = programs.filter((one) => one.model === model && one.language === language);
  const first = mine.map((one) => one.attempts[0]!);
  const all = mine.flatMap((one) => one.attempts);
  const share = (count: number): string => `${count}/${mine.length}`;
  return [
    model,
    language,
    share(first.filter(({ stage }) => stage === "behavior" || stage === "passed").length),
    share(first.filter(({ stage }) => stage === "passed").length),
    share(mine.filter((one) => one.attempts.at(-1)?.stage === "passed").length),
    String(all.length - mine.length),
    String(total(first, (one) => one.outputTokens - one.thinkingTokens)),
    String(total(first, (one) => one.thinkingTokens)),
    String(total(mine, written)),
    String(total(all, (one) => one.inputTokens)),
    `$${costOf(mine).toFixed(3)}`,
  ];
}

export function report(programs: Program[], languages: Language[]): string {
  const compared = finishedInAll(programs, languages);
  const models = [...new Set(compared.map((one) => one.model))].sort();
  const rows = models.flatMap((model) =>
    languages.map((language) => row(model, language, compared)),
  );
  const table = [HEADER, HEADER.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`);

  const failures = compared.flatMap((one) =>
    one.attempts
      .filter(({ stage }) => stage !== "passed")
      .map(({ stage, problem }, i) => `- ${one.model}, ${one.language}, ${one.task}, attempt ${i + 1}, ${stage}: ${problem.split("\n").slice(0, 3).join(" ⏎ ")}`),
  );
  return [
    `Programs finished in every language: ${compared.length} of ${programs.length} saved.`,
    `Code and thinking tokens are those of the first attempt.`,
    "",
    ...table,
    "",
    ...(compared.length > 0
      ? [
          `All that is written, against TypeScript: ${languages
            .filter((language) => language !== "typescript")
            .map((language) => againstTypeScript(language, compared))
            .join(", ")}.`,
          "",
        ]
      : []),
    failures.length > 0 ? `What went wrong:\n${failures.join("\n")}` : "Nothing went wrong.",
  ].join("\n");
}
