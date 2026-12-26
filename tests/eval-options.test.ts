import path from "node:path";
import { describe, expect, it } from "vitest";
import { readOptions } from "./eval/options.js";

const fileOf = (...args: string[]): string => path.relative("tests/eval", readOptions(args).file);

describe("the options of pnpm eval", () => {
  it("ask no model and compare the two languages, unless told otherwise", () => {
    const { run, regrade, isMine, plan } = readOptions([]);
    expect({ run, regrade, isMine }).toEqual({ run: false, regrade: false, isMine: false });
    expect(plan).toMatchObject({ languages: ["tokir", "typescript"], repetitions: 1 });
    expect(plan.tasks).toHaveLength(8);
  });

  it("say what the published comparison is", () => {
    const { run, plan } = readOptions(["run", "aver", "rules", "3"]);
    expect(run).toBe(true);
    expect(plan).toMatchObject({ languages: ["tokir", "typescript", "typescript-rules", "aver"], repetitions: 3 });
    expect(plan.tasks.length * plan.languages.length * plan.models.length * plan.repetitions).toBe(216);
  });

  it("keep each measurement apart, and what somebody else measures away from what is published", () => {
    expect(fileOf()).toBe("results/medium.jsonl");
    expect(fileOf("aver", "rules", "3")).toBe("results/medium.jsonl");
    expect(fileOf("low")).toBe("results/low.jsonl");
    expect(fileOf("long")).toBe("results/long-medium.jsonl");
    expect(fileOf("run", "mine", "aver", "rules", "3")).toBe("my-results/medium.jsonl");
    expect(fileOf("mine", "long", "high")).toBe("my-results/long-high.jsonl");
  });

  it.each([
    [["runn"], /Unknown option runn: use run, regrade, mine/],
    [["0"], /Unknown option 0/],
    [["long", "aver"], /long tasks are not in Aver/],
    [["long", "rules"], /no solution that follows the style rules/],
  ])("reject %j", (args, message) => {
    expect(() => readOptions(args)).toThrow(message);
  });
});
