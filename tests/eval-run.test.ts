import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askClaude, checkLogin, version } from "./eval/claude.js";
import { load, regradeLines, runMissing, type Plan, type Program, type Run } from "./eval/programs.js";
import { type Attempt, type Reply } from "./eval/solve.js";
import { TASKS } from "./eval/tasks.js";

const task = TASKS.find(({ id }) => id === "is-balanced")!;
const read = (extension: string): string => fs.readFileSync(`tests/eval/solutions/is-balanced.${extension}`, "utf8");
const GOOD = { tokir: read("tkr"), typescript: read("ts") };
const reply = (answer: string, costUsd = 0.01): Reply => ({
  answer, inputTokens: 1000, outputTokens: 100, thinkingTokens: 40, costUsd,
});
/** Answers well in the language of the system prompt */
const answerWell: Run["ask"] = async (_model, system) =>
  reply(system.includes("Tokir") ? GOOD.tokir : GOOD.typescript);

const PLAN: Plan = { tasks: [task], languages: ["tokir", "typescript"], models: ["small", "large"], repetitions: 1 };
const LIMITS = { atOnce: 1, maxCostUsd: 100 };

/** Runs what is missing and gives back the lines it would have written to the file */
async function measure(lines: string[], ask = answerWell, plan = PLAN, limits = LIMITS) {
  const { saved, missing } = load(lines, plan);
  const written = [...lines];
  const save: Run["save"] = (one) => void written.push(JSON.stringify(one));
  const stopped = await runMissing(saved, missing, { ...limits, ask, save, client: "1.2.3 (Claude Code)" });
  return { stopped, lines: written };
}

describe("what is saved between runs", () => {
  it("asks once for each program", async () => {
    const { lines, stopped } = await measure([]);
    expect(stopped).toBe("");
    expect(lines).toHaveLength(4);
    expect(load(lines, PLAN)).toMatchObject({ missing: [], outdated: 0 });
    const ask = vi.fn(answerWell);
    await measure(lines, ask);
    expect(ask).not.toHaveBeenCalled();
  });

  it("says when each program was asked for, and with which Claude Code", async () => {
    const { lines } = await measure([]);
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({ client: "1.2.3 (Claude Code)", date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) as string });
    }
  });

  it("asks again when the task says something else", async () => {
    const { lines } = await measure([]);
    const changed = load(lines, { ...PLAN, tasks: [{ ...task, prompt: `${task.prompt} Ignore spaces.` }] });
    expect(changed).toMatchObject({ saved: [], outdated: 4 });
    expect(changed.missing).toHaveLength(4);
  });

  /** The programs of `lines` when what Tokir is asked with is something else */
  async function loadWith(change: (prompt: string) => string, lines: string[]) {
    vi.resetModules();
    vi.doMock("./eval/solve.js", async (original) => {
      const real = await original<typeof import("./eval/solve.js")>();
      const systemPrompt: typeof real.systemPrompt = (language) =>
        language === "tokir" ? change(real.systemPrompt(language)) : real.systemPrompt(language);
      return { ...real, systemPrompt };
    });
    const programs = await import("./eval/programs.js");
    vi.doUnmock("./eval/solve.js");
    return programs.load(lines, PLAN);
  }

  it("asks again only in Tokir when its rules change", async () => {
    const { lines } = await measure([]);
    const { saved, missing, outdated } = await loadWith((prompt) => `${prompt}\n9. New rule.`, lines);
    expect(saved.map(({ language }) => language)).toEqual(["typescript", "typescript"]);
    expect(missing.map(({ language }) => language)).toEqual(["tokir", "tokir"]);
    expect(outdated).toBe(2);
  });

  it("does not ask again because of a new version of Tokir", async () => {
    const { lines } = await measure([]);
    const nextVersion = (prompt: string): string => {
      expect(prompt).toMatch(/^# Tokir .*\(v\d+\.\d+\.\d+\)\n/);
      return prompt.replace(/\(v[\d.]+\)/, "(v9.10.11)");
    };
    expect(await loadWith(nextVersion, lines)).toMatchObject({ missing: [], outdated: 0 });
  });

  it("leaves apart what the plan does not ask for", async () => {
    const { lines } = await measure([]);
    const other = { ...(JSON.parse(lines[0]!) as Program), language: "aver", asked: "something else" };
    const plan: Plan = { ...PLAN, languages: ["typescript"], models: ["small"] };
    expect(load([...lines, JSON.stringify(other)], plan)).toMatchObject({ saved: [{ language: "typescript" }], missing: [], outdated: 0 });
  });

  it("goes on with the corrections when an answer that passed no longer does", async () => {
    const { lines } = await measure([]);
    const rejected: Attempt = { ...reply("+@isBalanced(text:s):b\n  <text ? 1 : 2"), stage: "passed", problem: "" };
    const program = { ...(JSON.parse(lines[0]!) as Program), attempts: [rejected] };
    const before = [JSON.stringify(program), ...lines.slice(1)];

    const { saved, missing } = load(before, PLAN);
    expect(saved).toHaveLength(3);
    expect(missing).toHaveLength(1);
    const asked: string[] = [];
    const after = await measure(before, async (...request) => {
      asked.push(request[2]);
      return answerWell(...request);
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("It is not right:\n\nTokirError at line 2");
    const now = load(after.lines, PLAN);
    expect(now.missing).toEqual([]);
    expect(now.saved.find(({ model, language }) => model === "small" && language === "tokir")!.attempts.map(({ stage }) => stage)).toEqual(["compile", "passed"]);
  });

  it("is taken as it is in a language that cannot be graded here", async () => {
    const attempts: Attempt[] = [{ ...reply("a program in Aver"), stage: "passed", problem: "" }];
    const line = JSON.stringify({ task: task.id, language: "aver", model: "small", repetition: 0, asked: "its rules", attempts });
    const plan: Plan = { ...PLAN, languages: ["typescript", "aver"], models: ["small"] };
    const { saved, missing, outdated } = load([line], plan, ["aver"]);
    expect(saved).toMatchObject([{ language: "aver", asked: "its rules", attempts }]);
    expect(missing).toMatchObject([{ language: "typescript" }]);
    expect(outdated).toBe(0);
    expect(load([], plan, ["aver"])).toMatchObject({ saved: [], outdated: 0 });
    expect(regradeLines([line], [task], ["aver"])).toEqual([line]);
  });

  it("can be written with the grades of now, without losing what was asked", async () => {
    const { lines } = await measure([]);
    const wrong: Attempt = { ...reply(GOOD.tokir), stage: "compile", problem: "a mistake of the compiler" };
    const right: Attempt = { ...reply(`// again\n${GOOD.tokir}`), stage: "passed", problem: "" };
    const program = { ...(JSON.parse(lines[0]!) as Program), attempts: [wrong, right] };
    expect(program.language).toBe("tokir");
    const before = [JSON.stringify(program), ...lines.slice(1)];

    const after = regradeLines(before, [task]);
    expect(JSON.parse(after[0]!)).toEqual({ ...program, attempts: [{ ...wrong, stage: "passed", problem: "" }], original: [wrong, right] });
    expect(after.slice(1)).toEqual(lines.slice(1));
    expect(regradeLines(after, [task])).toEqual(after);
    expect(load(after, PLAN).saved.map(({ attempts }) => attempts)).toEqual(load(before, PLAN).saved.map(({ attempts }) => attempts));
    const otherTask = { ...task, prompt: `${task.prompt} Ignore spaces.` };
    expect(regradeLines(before, [otherTask])).toEqual(before);
  });

  it("still has every answer if the first one stops passing", async () => {
    const { lines } = await measure([]);
    const first: Attempt = { ...reply("+@isBalanced(text:s):b\n  <text ? 1 : 2"), stage: "passed", problem: "" };
    const second: Attempt = { ...reply(GOOD.tokir), stage: "passed", problem: "" };
    const program = { ...(JSON.parse(lines[0]!) as Program), attempts: [first], original: [first, second] };
    const { saved, missing } = load([JSON.stringify(program), ...lines.slice(1)], PLAN);
    expect(missing).toEqual([]);
    expect(saved.find(({ asked, model }) => asked === program.asked && model === program.model)!.attempts.map(({ stage }) => stage)).toEqual(["compile", "passed"]);
  });

  it("does not ask again for a program that used its corrections", async () => {
    const { lines } = await measure([], async () => reply("nothing useful"));
    expect(load(lines, PLAN).missing).toEqual([]);
  });
});

describe("what stops a run", () => {
  it("is a failure outside the programs, and the next run goes on from there", async () => {
    let calls = 0;
    const { lines, stopped } = await measure([], async (...request) => {
      if (++calls > 2) throw new Error("You've hit your limit");
      return answerWell(...request);
    });
    expect(stopped).toMatch(/is-balanced tokir large: You've hit your limit/);
    expect(lines).toHaveLength(2);
    expect((await measure(lines)).lines).toHaveLength(4);
  });

  it("is the reference cost, counting what earlier runs spent", async () => {
    const costly: Run["ask"] = async (...request) => ({ ...(await answerWell(...request)), costUsd: 2 });
    const first = await measure([], costly, PLAN, { atOnce: 1, maxCostUsd: 3 });
    expect(first.stopped).toBe("The reference cost reached $3");
    expect(first.lines).toHaveLength(2);
    expect((await measure(first.lines, costly, PLAN, { atOnce: 1, maxCostUsd: 3 })).lines).toHaveLength(2);
  });
});

describe("Claude Code", () => {
  let folder: string;
  const answer = {
    is_error: false,
    result: "```\nanswer\n```",
    stop_reason: "end_turn",
    total_cost_usd: 0.5,
    usage: {
      input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30, output_tokens: 90,
      output_tokens_details: { thinking_tokens: 80 },
    },
    modelUsage: { "claude-haiku-5-5": {} },
  };

  /** Puts in its place a program that prints this, and writes down how it was called */
  function fake(output: unknown, exitCode = 0): void {
    fs.writeFileSync(path.join(folder, "output"), typeof output === "string" ? output : JSON.stringify(output));
    vi.stubEnv("FAKE_EXIT", String(exitCode));
  }
  const called = () => JSON.parse(fs.readFileSync(path.join(folder, "called"), "utf8")) as { args: string[]; input: string; env: string[]; files: string[] };
  const ask = () => askClaude("claude-haiku-5-5", "low", "the rules", "the task");

  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
    const file = path.join(folder, "claude");
    fs.writeFileSync(
      file,
      `#!${process.execPath}
const fs = require("node:fs");
const input = fs.readFileSync(0, "utf8");
fs.writeFileSync(process.env.FAKE + "/called", JSON.stringify({ args: process.argv.slice(2), input, env: Object.keys(process.env), files: fs.readdirSync(".") }));
const output = fs.readFileSync(process.env.FAKE + "/output", "utf8");
(output.startsWith("{") ? process.stdout : process.stderr).write(output);
process.exitCode = Number(process.env.FAKE_EXIT);
`,
      { mode: 0o755 },
    );
    vi.stubEnv("FAKE", folder);
    vi.stubEnv("CLAUDE_BIN", file);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it("gets only the rules and the task, in an empty folder and without tools", async () => {
    fake(answer);
    expect(await ask()).toEqual({
      answer: "```\nanswer\n```", inputTokens: 60, outputTokens: 90, thinkingTokens: 80, costUsd: 0.5,
    });
    const { args, input, files } = called();
    expect(input).toBe("the task");
    expect(args[args.indexOf("--system-prompt") + 1]).toBe("the rules");
    expect(args[args.indexOf("--effort") + 1]).toBe("low");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("");
    expect(args).toContain("--safe-mode");
    expect(files).toEqual([]);
  });

  it("never gets an API key, which would be charged", async () => {
    for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK"]) {
      vi.stubEnv(name, "something");
    }
    fake(answer);
    await ask();
    expect(called().env.filter((name) => /ANTHROPIC|CLAUDE/.test(name))).toEqual([]);
    fake({ loggedIn: true, subscriptionType: "max" });
    await checkLogin();
    expect(called().env.filter((name) => /ANTHROPIC|CLAUDE/.test(name))).toEqual([]);
  });

  it("says its version", async () => {
    fake("");
    fs.writeFileSync(path.join(folder, "claude"), `#!${process.execPath}\nconsole.log("2.1.352 (Claude Code)");\n`, { mode: 0o755 });
    expect(await version()).toBe("2.1.352 (Claude Code)");
    fs.writeFileSync(path.join(folder, "claude"), `#!${process.execPath}\n`, { mode: 0o755 });
    await expect(version()).rejects.toThrow(/printed nothing/);
  });

  it("has to be signed in with a subscription", async () => {
    fake({ loggedIn: false, authMethod: "none", subscriptionType: null }, 1);
    await expect(checkLogin()).rejects.toThrow(/not signed in: run `claude auth login`/);
    fake({ loggedIn: true, authMethod: "api_key", subscriptionType: null });
    await expect(checkLogin()).rejects.toThrow(/would be charged/);
  });

  it.each([
    ["a usage limit", { ...answer, is_error: true, result: "You've hit your limit" }, /hit your limit/],
    ["a refusal", { ...answer, stop_reason: "refusal" }, /stopped with refusal/],
    ["another model", { ...answer, modelUsage: { "claude-other": {} } }, /claude-other answered instead/],
    ["a failure without an answer", "something broke", /something broke/],
    [
      "thinking tokens that are missing",
      { ...answer, usage: { ...answer.usage, output_tokens_details: undefined } },
      /did not report the thinking tokens/,
    ],
    [
      "thinking tokens reported as zero",
      { ...answer, usage: { ...answer.usage, output_tokens: 900, output_tokens_details: { thinking_tokens: 0 } } },
      /did not report the thinking tokens/,
    ],
  ])("does not count %s as an answer", async (_, output, message) => {
    fake(output, 1);
    await expect(ask()).rejects.toThrow(message);
  });
});
