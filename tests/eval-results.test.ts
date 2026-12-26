/** The published results, and that both READMEs say what they say. Nothing is graded again here */
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { Language } from "./eval/grade.js";
import { readOptions } from "./eval/options.js";
import { costOf, load, type Program } from "./eval/programs.js";
import { report } from "./eval/report.js";
import type { Attempt } from "./eval/solve.js";

const README = fs.readFileSync("tests/eval/README.md", "utf8");
const NAMES: Record<Language, string> = {
  tokir: "Tokir", aver: "Aver", "typescript-rules": "TypeScript with rules", typescript: "TypeScript",
};
const ORDER: Language[] = ["tokir", "aver", "typescript-rules", "typescript"];

function published(...args: string[]): Program[] {
  const { file, plan } = readOptions(args);
  const { saved, missing } = load(fs.readFileSync(file, "utf8").split("\n").filter(Boolean), plan, plan.languages);
  expect(missing).toEqual([]);
  return saved;
}

const total = <T>(items: T[], value: (item: T) => number): number => items.reduce((sum, item) => sum + value(item), 0);
const written = (programs: Program[]): number => total(programs, (one) => total(one.attempts, ({ outputTokens }) => outputTokens));
const of = (language: Language, programs: Program[]): Program[] => programs.filter((one) => one.language === language);
const ratio = (language: Language, programs: Program[]): number => written(of(language, programs)) / written(of("typescript", programs));
const cost = (language: Language): string => (costOf(of(language, main)) / costOf(of("typescript", main))).toFixed(2);
const row = (name: string, cells: string[]): string => `| ${[name, ...cells].join(" | ")} |`;

/** The table of a measurement, as the README has to show it */
function table(programs: Program[]): string {
  const languages = ORDER.filter((language) => of(language, programs).length > 0);
  const cells = (value: (mine: Program[], language: Language) => string): string[] =>
    languages.map((language) => value(of(language, programs), language));
  const count = (mine: Program[], isRight: (attempts: Attempt[]) => boolean): string =>
    `${mine.filter(({ attempts }) => isRight(attempts)).length} of ${mine.length}`;
  const tokens = (mine: Program[], value: (attempts: Attempt[]) => number): string =>
    total(mine, ({ attempts }) => value(attempts)).toLocaleString("en-US");
  const againstIt = cells((_, language) => (language === "typescript" ? "" : `**${ratio(language, programs).toFixed(2)} times**`));
  return [
    row("", languages.map((language) => NAMES[language])),
    row("---", languages.map(() => "---")),
    row("Right at the first attempt", cells((mine) => count(mine, ([first]) => first?.stage === "passed"))),
    row("Right in the end", cells((mine) => count(mine, (all) => all.at(-1)?.stage === "passed"))),
    row("Tokens of code, first attempt", cells((mine) => tokens(mine, ([first]) => first!.outputTokens - first!.thinkingTokens))),
    row("Tokens of thinking, first attempt", cells((mine) => tokens(mine, ([first]) => first!.thinkingTokens))),
    row("Tokens of corrections", cells((mine) => tokens(mine, ([, ...rest]) => total(rest, ({ outputTokens }) => outputTokens)))),
    row("**All that the model writes**", cells((mine) => `**${written(mine).toLocaleString("en-US")}**`)),
    row("**Against TypeScript**", againstIt),
  ].join("\n");
}

const main = published("aver", "rules", "3");

describe("the README of the measurement", () => {
  it.each([
    ["the main one", main],
    ["the low effort", published("low")],
    ["the same tasks with the medium one", published("medium")],
    ["the long programs", published("long")],
  ])("shows the table of %s", (_, programs) => {
    expect(README).toContain(table(programs));
  });

  it("shows how each model does", () => {
    for (const [model, name] of [["haiku", "Haiku 5.5"], ["sonnet", "Sonnet 5.6"], ["opus", "Opus 5.6"]] as const) {
      const mine = main.filter((one) => one.model.includes(model));
      expect(README).toContain(row(name, ORDER.slice(0, 3).map((language) => ratio(language, mine).toFixed(2))));
    }
  });

  it("says how much is of the tasks, of the rules, and of the language", () => {
    const margins = [...report(main, ORDER).matchAll(/ (\S+) \d\.\d\d times \((\d\.\d to \d\.\d)\)/g)];
    expect(margins.map(([, language]) => language)).toEqual(ORDER.slice(0, 3));
    for (const [, language, range] of margins) expect(README).toContain(`${range} for ${NAMES[language as Language]}`);
    const extra = (language: Language): number => ratio(language, main) - 1;
    expect(README).toContain(`${Math.round((extra("typescript-rules") / extra("tokir")) * 100)} % of what Tokir costs`);
    expect(README).toContain(`still takes ${(ratio("tokir", main) / ratio("typescript-rules", main)).toFixed(2)} times`);
    expect(README).toContain(`$${costOf(main).toFixed(2)}`);
    const text = README.replace(/\s+/g, " ");
    expect(text).toContain(`Tokir cost ${cost("tokir")} times as much as TypeScript, Aver ${cost("aver")} times`);
    expect(text).toContain(`TypeScript with rules ${cost("typescript-rules")} times`);
  });
});

it("says in the front page what was measured", () => {
  const front = fs.readFileSync("README.md", "utf8");
  const code = (language: Language): number =>
    total(of(language, main), ({ attempts: [first] }) => first!.outputTokens - first!.thinkingTokens);
  expect(front).toContain(row("Tokens of code", [`${Math.round((1 - code("tokir") / code("typescript")) * 100)} % fewer`]));
  expect(front).toContain(row("All the tokens the model writes, thinking included", [`${ratio("tokir", main).toFixed(2)} times as many`]));
  expect(front).toContain(row("Cost that Claude Code reported", [`${cost("tokir")} times as much`]));
});

it("publishes nothing of the machine it ran on", () => {
  const folder = "tests/eval/results";
  for (const name of fs.readdirSync(folder)) {
    expect(fs.readFileSync(`${folder}/${name}`, "utf8")).not.toMatch(/\/Users\/|\/home\/|\/private\/|\/var\/folders\/|sk-ant-/);
  }
});
