import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractCode, grade, type Language } from "./eval/grade.js";
import { costOf, type Program } from "./eval/programs.js";
import { LONG_TASKS } from "./eval/long-tasks.js";
import { runIsolated } from "./eval/isolated.js";
import { report } from "./eval/report.js";
import { regrade, solve, systemPrompt, type Ask, type Reply } from "./eval/solve.js";
import { TASKS, type Task } from "./eval/tasks.js";

const ALL = [...TASKS, ...LONG_TASKS];
const LANGUAGES: [Language, string, Task[]][] = [
  ["tokir", "tkr", ALL],
  ["typescript", "ts", ALL],
  ["typescript-rules", "rules.ts", TASKS],
];
const solution = (task: Task, extension: string): string =>
  fs.readFileSync(`tests/eval/solutions/${task.id}.${extension}`, "utf8");
const byId = (id: string): Task => ALL.find((task) => task.id === id)!;
const PASSED = { stage: "passed", problem: "" };

describe.each(LANGUAGES)("the grader in %s", (language, extension, tasks) => {
  it.each(tasks.map((task) => [task.id, task] as const))("accepts a good answer to %s", (_, task) => {
    expect(grade(task, language, solution(task, extension))).toEqual(PASSED);
  });

  it("accepts no empty answer", () => {
    for (const task of tasks) expect(grade(task, language, "").stage).toBe("behavior");
  });

  it("accepts no answer to another task", () => {
    tasks.forEach((task, i) => {
      const other = tasks[(i + 1) % tasks.length]!;
      expect(grade(task, language, solution(other, extension)).stage).not.toBe("passed");
    });
  });
});

/** A good solution in TypeScript with one part changed: each one has to be noticed */
const BROKEN: [string, string, string, RegExp][] = [
  ["cancel-booking", ".catch(() => undefined)", "", /cancelBooking\(-1, 7\) should throw .*"BookingNotFound".*"connection lost"/],
  ["cancel-booking", 'throw new Error("AlreadyCancelled")', "return booking", /cancelBooking\(2, 7\) should throw/],
  ["cancel-booking", "await payments.refund", "void payments.refund", /RefundFailed/],
  ["reserve-stock", "available < quantity", "available <= quantity", /reserveStock\("A1", 3\) should return "r-A1", but it returned null/],
  ["reserve-stock", "    logger.warn(", "    void (", /should do \["warn Low stock for A1: 3 left"\]/],
  ["shipping-cost", "weight <= 5 ? 0", "weight < 5 ? 0", /shippingCost\(5, "MX", true\) should return 0/],
  ["shipping-cost", "export function", "export async function", /types|should not return a promise/],
  ["invoice-total", "round(sum)", "sum", /"subtotal":7\.35/],
  ["merge-intervals", "item.start <= last.end", "item.start < last.end", /mergeIntervals/],
  ["merge-intervals", "merged.push({ ...item })", "merged.push(item)", /changed its arguments/],
  ["is-balanced", "return open.length === 0", "return true", /isBalanced\("\(\("\) should return false/],
  ["sales-by-region", ".sort()", "", /should return "east", but it returned "west"/],
  ["describe-people", "i + 1", "i", /describePeople/],
  ["describe-people", "export interface Person", "interface Person", /does not export Person/],
  ["order-service", "reserved.reverse()", "reserved", /OutOfStock|should do .*"release r-B2","release r-A1"/],
  ["order-service", "await release(order.lines)", "void release(order.lines)", /cancelOrder\(10, 1\) should do/],
  ["order-service", "await sendMail(customer.email, `Order ${order.id}", "void sendMail(customer.email, `Order ${order.id}", /placeOrder.* should do/],
  ["order-service", "spent: round(spent)", "spent", /"spent":70\.18/],
  ["subscription-billing", "seats >= from", "seats > from", /seatPrice\("team", 10\) should return 18/],
  ["subscription-billing", "round(paid) >= total", "paid >= total", /should return "paid", but it returned "late"/],
  ["subscription-billing", "day <= today", "day < today", /accountStatus/],
  ["spreadsheet", 'next("-") ? -unary()', 'next("-") ? -primary()', /evaluate\("--2 \* -3"/],
  ["spreadsheet", 'if (pending.has(cell)) return "#Cycle";', 'if (pending.has(cell)) return 0;', /"#Cycle"/],
  ["spreadsheet", "[...new Set(cells)]", "cells", /references/],
];

it.each(BROKEN)("notices what is wrong in %s without `%s`", (id, part, change, problem) => {
  const good = solution(byId(id), "ts");
  expect(good).toContain(part);
  const result = grade(byId(id), "typescript", good.replace(part, change));
  expect(result.stage).not.toBe("passed");
  if (result.stage === "behavior") expect(result.problem).toMatch(problem);
});

describe("a program that cannot be trusted", () => {
  const task: Task = { id: "probe", kind: "rules", prompt: "", checks: [{ call: ["probe"], returns: 1 }] };
  const probe = (body: string, one = task) => grade(one, "typescript", `export function probe(): any { ${body} }`);

  it("runs in a process that cannot open a file, start a program, or see the environment", () => {
    const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "isolated-")));
    const script = path.join(folder, "script.mjs");
    fs.writeFileSync(
      script,
      `import fs from "node:fs";
import { execSync } from "node:child_process";
const tried = (action) => { try { return action(); } catch (error) { return error.code; } };
console.log("ready");
console.log(JSON.stringify([tried(() => fs.readFileSync("/etc/hosts", "utf8")), tried(() => execSync("ls")), process.env.HOME ?? "none"]));
`,
    );
    try {
      expect(runIsolated(script, {})).toEqual({ result: ["ERR_ACCESS_DENIED", "ERR_ACCESS_DENIED", "none"] });
    } finally {
      fs.rmSync(folder, { recursive: true });
    }
  });

  it.each([
    ["fetch", "return globals.fetch('http://127.0.0.1')", /fetch is not a function/],
    ["a module", "return import('node:' + 'net')", /A program cannot import node:net/],
    ["a module that another one imports", `return import('data:text/javascript,import "node:' + 'net"')`, /A program cannot import node:net/],
    ["the process", "return globals.process.stdout", /Cannot read properties of undefined \(reading 'stdout'\)/],
    ["the console", "return typeof globals.console._stdout", /returned "undefined"/],
    ["the name of the process", "return new Function('return process')()", /process is not defined/],
  ])("cannot reach the network through %s", (_, body, problem) => {
    expect(probe(`const globals = globalThis as any; ${body}`, { ...task, kind: "service" }).problem).toMatch(problem);
  });

  it("can still wait and write to the console", () => {
    const waits: Task = { ...task, kind: "service" };
    const body = "console.log('hello'); return new Promise((done) => (globalThis as any).setTimeout(() => done(1), 1))";
    expect(probe(body, waits)).toEqual(PASSED);
  });

  it("is stopped when its promise never settles", () => {
    const waits: Task = { ...task, kind: "service" };
    expect(probe("return new Promise(() => undefined)", waits).problem).toMatch(/did not finish/);
  });

  it("fails, and does not stop the measurement, when it breaks the process it runs in", () => {
    const fills = "const all: object[] = []; while (true) all.push({ size: all.length, more: [1, 2, 3] });";
    expect(probe(fills)).toEqual({ stage: "behavior", problem: "The program ran out of memory" });
    const late = "(globalThis as any).setTimeout(() => { throw new Error('too late'); }, 0);";
    const waits: Task = { ...task, kind: "service" };
    expect(probe(`${late} return new Promise((done) => (globalThis as any).setTimeout(done, 1000))`, waits)).toEqual({
      stage: "behavior",
      problem: "The program stopped before the end: Error: too late",
    });
  });

  it("does not confuse undefined with null", () => {
    expect(probe("return undefined", { ...task, checks: [{ call: ["probe"], returns: null }] }).problem).toBe(
      "probe() should return null, but it returned undefined",
    );
  });
});

it("tells apart where a program in Tokir fails", () => {
  const task = byId("is-balanced");
  expect(grade(task, "tokir", "+@isBalanced(text:s):b\n  <text ? true : false")).toMatchObject({ stage: "compile" });
  const types = grade(task, "tokir", "+@isBalanced(text:s):b\n  <text.length");
  expect(types.stage).toBe("types");
  expect(types.problem).toMatch(/generated TypeScript.*\nline 2: TS2322.*\n {2}2 \| return text\.length;/);
});

it("finds the program in an answer", () => {
  expect(extractCode("a = 1\n")).toBe("a = 1");
  expect(extractCode("```tokir\n+@f():n\n  <1\n```")).toBe("+@f():n\n  <1");
  expect(extractCode("Here:\n```ts\nexport const a = 1;\n```\nUse it:\n```ts\na;\n```")).toBe("export const a = 1;");
  expect(extractCode("```\nnever closed")).toBe("never closed");
  expect(extractCode("const neverOpened = 1;\n```")).toBe("const neverOpened = 1;");
});

describe("asking for a program", () => {
  const task = byId("is-balanced");
  const good = solution(task, "tkr");
  const reply = (answer: string): Reply => ({ answer, inputTokens: 1000, outputTokens: 100, thinkingTokens: 40, costUsd: 0.01 });

  /** A model that gives these answers in order, and remembers what it was asked */
  function model(...answers: string[]): { ask: Ask; asked: string[] } {
    const asked: string[] = [];
    const ask: Ask = async (_, message) => {
      asked.push(message);
      return reply(answers[asked.length - 1]!);
    };
    return { ask, asked };
  }

  it("stops as soon as one passes", async () => {
    const { ask, asked } = model(good);
    expect((await solve(task, "tokir", ask)).map(({ stage }) => stage)).toEqual(["passed"]);
    expect(asked).toEqual([task.prompt]);
  });

  it("gives back the error and the program that has it", async () => {
    const { ask, asked } = model("+@isBalanced(text:s):b\n  <text ? true : false", good);
    expect((await solve(task, "tokir", ask)).map(({ stage }) => stage)).toEqual(["compile", "passed"]);
    expect(asked[1]).toContain("  <text ? true : false\n");
    expect(asked[1]).toContain("\n\nTokirError at line 2, col 9: ");
  });

  it("gives up after two corrections", async () => {
    const { ask } = model("", "", "", good);
    expect(await solve(task, "tokir", ask)).toHaveLength(3);
  });

  it("grades saved answers again, up to the first that passes", async () => {
    const attempts = await solve(task, "tokir", model("", good).ask);
    const wronglyGraded = [{ ...attempts[1]!, stage: "behavior" as const, problem: "a mistake of the grader" }, attempts[0]!];
    expect(regrade(task, "tokir", attempts)).toEqual(attempts);
    expect(regrade(task, "tokir", wronglyGraded)).toEqual([attempts[1]]);
  });

  it("asks for the same in both languages, and gives the rules only to Tokir", () => {
    const answer = (prompt: string): string => prompt.slice(prompt.indexOf("## Your answer"));
    expect(systemPrompt("tokir")).toContain(fs.readFileSync("docs/LLM_RULES.md", "utf8").trim());
    expect(answer(systemPrompt("typescript"))).toBe(
      answer(systemPrompt("tokir")).replace("The TypeScript it transpiles to", "It"),
    );
    expect(systemPrompt("typescript")).not.toMatch(/tokir/i);
    for (const { prompt } of ALL) expect(prompt).not.toMatch(/tokir|typescript/i);
  });

  it("compares only what every language finished", async () => {
    const program = async (one: Task, language: Language, ...answers: string[]): Promise<Program> => ({
      task: one.id,
      language,
      model: "m",
      repetition: 0,
      asked: "",
      attempts: await solve(one, language, model(...answers).ask),
    });
    const other = byId("shipping-cost");
    const programs = [
      await program(task, "tokir", "", good),
      await program(task, "typescript", solution(task, "ts")),
      await program(other, "tokir", solution(other, "tkr")),
    ];
    const text = report(programs, ["tokir", "typescript"]);
    expect(costOf(programs)).toBeCloseTo(0.04);
    expect(text).toContain("every language: 2 of 3 saved");
    expect(report(programs, ["tokir", "typescript", "aver"])).toContain("every language: 0 of 3 saved");
    expect(text).toContain("| m | tokir | 1/1 | 0/1 | 1/1 | 1 | 60 | 40 | 200 | 2000 | $0.020 |");
    expect(text).toContain("| m | typescript | 1/1 | 1/1 | 1/1 | 0 | 60 | 40 | 100 | 1000 | $0.010 |");
    expect(text).toContain("- m, tokir, is-balanced, attempt 1, behavior: The program does not export isBalanced");
    expect(text).toContain("against TypeScript: tokir 2.00 times.");
  });

  it("says how much the comparison depends on the tasks", () => {
    /** Six tasks where TypeScript takes 100 tokens, and Tokir what is said here */
    const compare = (...tokens: number[]): string => {
      const program = (language: Language, outputTokens: number, i: number): Program => ({
        task: `task ${i}`, language, model: "m", repetition: 0, asked: "",
        attempts: [{ ...reply(""), outputTokens, stage: "passed", problem: "" }],
      });
      const programs = tokens.flatMap((mine, i) => [program("tokir", mine, i), program("typescript", 100, i)]);
      return report(programs, ["tokir", "typescript"]).split("\n").find((one) => one.startsWith("All"))!;
    };
    expect(compare(200, 200, 200, 200, 200, 200)).toMatch(/tokir 2\.00 times \(2\.0 to 2\.0\)\.$/);
    expect(compare(100, 100, 100, 100, 100, 700)).toMatch(/tokir 2\.00 times \(1\.0 to 4\.0\)\.$/);
    expect(compare(200, 200, 200)).toMatch(/tokir 2\.00 times\.$/);
  });
});
