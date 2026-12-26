/** The control of the measurement: TypeScript with a page of style rules to obey */
import fs from "node:fs";
import { getEncoding } from "js-tiktoken";
import { describe, expect, it } from "vitest";
import { grade } from "./eval/grade.js";
import { solve, systemPrompt } from "./eval/solve.js";
import { styleProblems } from "./eval/style.js";
import { TASKS } from "./eval/tasks.js";

const PAGE = fs.readFileSync("tests/eval/typescript-rules.md", "utf8").trim();
const task = TASKS.find(({ id }) => id === "is-balanced")!;
const good = fs.readFileSync("tests/eval/solutions/is-balanced.rules.ts", "utf8");

describe("the page of rules for TypeScript", () => {
  it("is as long as the one of Tokir, so that only the language changes", () => {
    const encoder = getEncoding("o200k_base");
    const length = (text: string): number => encoder.encode(text).length;
    const ofTokir = length(fs.readFileSync("docs/LLM_RULES.md", "utf8").trim());
    expect(Math.abs(length(PAGE) - ofTokir) / ofTokir).toBeLessThan(0.02);
  });

  it("is all that changes from asking for TypeScript", () => {
    expect(systemPrompt("typescript-rules")).toBe(
      systemPrompt("typescript").replace("You are writing **TypeScript**.", () => PAGE),
    );
    expect(PAGE).not.toMatch(/tokir|aver/i);
  });

  it("follows its own rules in its example", () => {
    const example = PAGE.split("```ts\n")[1]!.split("```")[0]!;
    expect(example).toContain("export { User, getUser }");
    expect(styleProblems(example)).toEqual([]);
  });
});

/** What the page says, and a program that does only that wrong */
const BROKEN: [string, string][] = [
  ["Strictly 2 spaces", "function run(): void {\n   console.log('x')\n}"],
  ["NO `;` at the end of a line", "const name = 'x';"],
  ["also in an `interface`", "interface User {\n  id: number;\n}"],
  ["`{ }` around every block", "if (ready) console.log('x')"],
  ["NO `/* */`", "/* Says hello */\nconsole.log('hello')"],
  ["NO `export` in front of a declaration", "export function run(): void {}"],
  ["NO `export` in front of a declaration", "export interface User {\n  id: number\n}"],
  ["one field per line", "interface User { id: number; name: string }"],
  ["NO `type Name = { ... }`", "type User = {\n  id: number\n}"],
  ["always with the type it returns", "function run() {\n  return 1\n}"],
  ["NO `const name = () => ...`", "const run = (): number => 1"],
  ["NO `cond ? a : b`", "const size = big ? 1 : 2"],
  ["NO `switch`", "switch (size) {\n  default:\n    console.log('x')\n}"],
  ["NO `.forEach(...)`", "list.forEach((item) => item.run())"],
  ["NO `for (... in ...)`", "for (const key in list) {\n  console.log(key)\n}"],
  ["NO `.then(...)`", "run().then((value) => value.name)"],
  ["`.catch(...)`", "run().catch(() => null)"],
  ["`.finally(...)`", "run().finally(() => null)"],
  ["Never throw a string", "throw 'NotFound'"],
  ["NO `else` after a block that ends in `return`", "function run(): number {\n  if (ready) {\n    return 1\n  } else {\n    return 2\n  }\n}"],
  ["NO `T[]`", "const names: string[] = []"],
  ["NO `any`", "function run(value: any): void {}"],
  ["NO `value as T`", "const size = value as number"],
  ["NO `value!`", "const size = value!.length"],
  ["`let` only when it is assigned again", "let size = 1"],
  ["NO `var`", "var size = 1"],
  ["NO `++` or `--`", "size++"],
  ["NO `let a = 1, b = 2`", "const one = 1, two = 2"],
  ["Single quotes", 'const name = "x"'],
  ["NO joining a text with `+`", "const name = 'x' + value"],
  ["`===` and `!==`", "const same = first == second"],
  ["3 letters or more", "const id = 1"],
  ["also in an arrow function", "list.map((x) => x.name)"],
];

describe("the grader of those rules", () => {
  it.each(BROKEN)("notices what goes against %s", (rule, code) => {
    expect(PAGE).toContain(rule);
    expect(styleProblems(code)).toHaveLength(1);
  });

  it("accepts what the page allows", () => {
    const allowed = [
      "for (let index = 0; index < 9; index += 1) {\n  console.log(index)\n}",
      "const name = \"it's\"",
      "const text = `one\n   two;\n`",
      "const isMissing = value == null",
      "const ids = list.map((item) => item.id)",
      "const user = { id: 1 }",
      "const names: Array<string> = []",
      "function first<T>(list: Array<T>): T | null {\n  return list.at(0) ?? null\n}",
    ];
    for (const code of allowed) expect(styleProblems(code), code).toEqual([]);
  });

  it("is not turned off by a comment", () => {
    expect(styleProblems("// eslint-disable-next-line\nvar size = 1")).toHaveLength(1);
  });

  it("says every rule that was broken, and asks again", async () => {
    const answers = [good.replace("return false\n", "return false;\n").replace("Array<string>", "string[]"), good];
    const asked: string[] = [];
    const attempts = await solve(task, "typescript-rules", async (_, message) => {
      asked.push(message);
      return { answer: answers[asked.length - 1]!, inputTokens: 1, outputTokens: 1, thinkingTokens: 0, costUsd: 0 };
    });
    expect(attempts.map(({ stage }) => stage)).toEqual(["compile", "passed"]);
    expect(asked[1]).toContain("It breaks the rules:\nline 3: ");
    expect(asked[1]).toContain("\n  3 | const open: string[] = []\nline 8: No `;` at the end of a line.");
  });

  it("leaves a program that cannot be read to tsc", () => {
    expect(grade(task, "typescript-rules", "function isBalanced(").stage).toBe("types");
  });
});
