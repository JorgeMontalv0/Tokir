import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AVER_TASKS, averTypes, changedDownloads, hiddenChecks, missingDownloads } from "./eval/aver.js";
import { grade } from "./eval/grade.js";
import { request, solve, systemPrompt } from "./eval/solve.js";
import type { Task } from "./eval/tasks.js";

const solution = (task: Task): string => fs.readFileSync(`tests/eval/solutions/${task.id}.av`, "utf8");
const byId = (id: string): Task => AVER_TASKS.find((task) => task.id === id)!;

it("says the types of a task, and nothing else of its solution", () => {
  expect(averTypes(byId("sales-by-region"))).toBe(`The module is called \`Solution\`, and it exposes these types and functions:

\`\`\`
record Sale
    region: String
    amount: Float
    refunded: Option<Bool>

fn salesByRegion(sales: List<Sale>) -> Map<String, Float>
fn topRegion(totals: Map<String, Float>) -> Option<String>
\`\`\``);
});

it("writes the checks of the other languages in Aver", () => {
  const count = (task: Task): number => hiddenChecks(task, "M").split("\n").filter((line) => line.includes(" => ")).length;
  for (const task of AVER_TASKS) expect(count(task)).toBe(task.checks.length);

  const checks = hiddenChecks(byId("sales-by-region"), "M");
  expect(checks).toContain('salesByRegion([M.Sale(region = "north", amount = 10.0, refunded = Option.Some(true))');
  expect(checks).toContain('topRegion({"west" => 7.0, "east" => 7.0, "north" => 1.0}) => Option.Some("east")');
  expect(checks).toContain("topRegion({}) => Option.None");
  expect(hiddenChecks(byId("is-balanced"), "M")).toContain('isBalanced("a(b[c]{{d}})") => true');
  expect(hiddenChecks(byId("shipping-cost"), "M")).toContain('shippingCost(20.1, "US", true) => Result.Err("TooHeavy")');
});

it("says what to download, and what is not what was measured", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "aver-"));
  try {
    expect(missingDownloads(folder)).toMatch(/^Aver needs aver\.js, aver_bg\.wasm, llms\.txt in .*https:\/\/averlang\.dev\//);
    expect(changedDownloads(folder)).toBe("");
    for (const name of ["aver.js", "aver_bg.wasm", "llms.txt"]) fs.writeFileSync(path.join(folder, name), "another version");
    expect(missingDownloads(folder)).toBe("");
    expect(changedDownloads(folder)).toBe("aver.js, aver_bg.wasm, llms.txt");
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
});

/** The compiler is not in the repository: without it, these cannot run */
describe.skipIf(missingDownloads())("the grader in Aver", () => {
  it.each(AVER_TASKS.map((task) => [task.id, task] as const))("accepts a good answer to %s", (_, task) => {
    expect(grade(task, "aver", solution(task))).toEqual({ stage: "passed", problem: "" });
  });

  it("accepts no empty answer, and no answer to another task", () => {
    AVER_TASKS.forEach((task, i) => {
      expect(grade(task, "aver", "").stage).toBe("behavior");
      expect(grade(task, "aver", solution(AVER_TASKS[(i + 1) % AVER_TASKS.length]!)).stage).toBe("behavior");
    });
  });

  it.each([
    ["shipping-cost", "weight <= 5.0\n            true -> 0.0", "weight < 5.0\n            true -> 0.0", 'shippingCost(5, "MX", true) should give back Result.Ok(0), but it gave back Result.Ok(4.5)'],
    ["shipping-cost", '"TooHeavy"', '"Heavy"', 'should give back Result.Err("TooHeavy"), but it gave back Result.Err("Heavy")'],
    ["invoice-total", "round2(sum(lines, 0.0)?)", "sum(lines, 0.0)?", "subtotal: 7.35"],
    ["invoice-total", "line.quantity < 1", "line.quantity < 0", 'Result.Err("InvalidQuantity: Paper")'],
    ["merge-intervals", "b.start <= a.end", "b.start < a.end", "mergeIntervals("],
    ["merge-intervals", "join(sort(intervals))", "join(intervals)", "mergeIntervals("],
    ["is-balanced", "[] -> open == []", "[] -> true", 'isBalanced("((") should give back false, but it gave back true'],
    ["sales-by-region", "y > x", "y >= x", 'should give back Option.Some("east"), but it gave back Option.Some("west")'],
    ["describe-people", "position + 1", "position", '2. Eve (40) - Lima\\n3. Kim (0) - unknown owes $7.00", but it gave back "1. Bob'],
    ["describe-people", "[] -> []", '[] -> ["nobody"]', 'describePeople([]) should give back "", but it gave back "nobody"'],
    ["describe-people", "n < 10", "n < 0", 'unknown owes $7.0"'],
  ])("notices what is wrong in %s without `%s`", (id, part, change, problem) => {
    const good = solution(byId(id));
    expect(good).toContain(part);
    const result = grade(byId(id), "aver", good.replace(part, change));
    expect(result.stage).toBe("behavior");
    expect(result.problem).toContain(problem);
  });

  const task = byId("is-balanced");
  const good = solution(task);
  const change = (part: string, other: string): string => {
    expect(good).toContain(part);
    return good.replace(part, other);
  };

  it("says where a program does not compile", () => {
    expect(grade(task, "aver", change('"{{" ->', '"{" ->'))).toMatchObject({
      stage: "compile",
      problem: expect.stringMatching(/^line 15: Expected match pattern .*\n {2}15 \| +"\{" -> walk.*\n {2}Replace the unexpected token/) as string,
    });
    const types = grade(task, "aver", change("open == []", "List.len(open)"));
    expect(types).toMatchObject({ stage: "compile", problem: expect.stringContaining("returns Int but declared return type is Bool") as string });
  });

  it("says what the module has to expose", () => {
    const hidden = grade(task, "aver", change("exposes [isBalanced]", "exposes [walk]"));
    expect(hidden.stage).toBe("behavior");
    expect(hidden.problem).toContain("does not expose what the task asks for:\nfn isBalanced(text: String) -> Bool\n");
    const other = grade(task, "aver", change("fn isBalanced(text: String) -> Bool\n    walk(String.chars(text), [])", "fn isBalanced(text: String) -> Int\n    1"));
    expect(other).toMatchObject({ stage: "behavior", problem: expect.stringContaining("body returns Int") as string });
  });

  it("does not wait for a program that never ends", () => {
    const loops = change("walk(String.chars(text), [])", "isBalanced(text)");
    expect(grade(task, "aver", loops).problem).toMatch(/isBalanced\(""\) did not give back anything: .*step budget/);
  });

  it("does not look at the tests a program brings, or at the name of its module", () => {
    const wrongTest = '\nverify isBalanced\n    isBalanced("(") => true\n';
    expect(grade(task, "aver", good + wrongTest).stage).toBe("passed");
    expect(grade(task, "aver", change("module Solution", "module Brackets")).stage).toBe("passed");
  });

  it("asks for the same text, with the types after it", async () => {
    const asked: string[] = [];
    await solve(task, "aver", async (system, message) => {
      expect(system).toBe(systemPrompt("aver"));
      asked.push(message);
      return { answer: asked.length === 1 ? "" : good, inputTokens: 1, outputTokens: 1, thinkingTokens: 0, costUsd: 0 };
    });
    expect(asked[0]).toBe(`${task.prompt}\n\n${averTypes(task)}`);
    expect(asked[1]!.startsWith(`${asked[0]}\n\nYou already answered this:`)).toBe(true);
    expect(request(task, "typescript")).toBe(task.prompt);
    expect(systemPrompt("aver")).toMatch(/^# Aver\n/);
    expect(systemPrompt("aver")).not.toMatch(/tokir/i);
  });
});
