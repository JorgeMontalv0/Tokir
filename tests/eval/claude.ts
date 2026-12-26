/**
 * Asks a model through Claude Code, with the subscription of whoever runs it. The model gets the
 * system prompt and the message, plus a note about the machine that Claude Code always adds: no
 * tools, no `CLAUDE.md`, no settings, and an empty folder.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Reply } from "./solve.js";

const TIMEOUT_MS = 10 * 60_000;

/** What `claude -p --output-format json` prints, only the part this uses */
interface Output {
  is_error: boolean;
  result?: string;
  stop_reason: string | null;
  total_cost_usd: number;
  usage: {
    input_tokens: number;
    cache_creation_input_tokens: number;
    cache_read_input_tokens: number;
    output_tokens: number;
    output_tokens_details?: { thinking_tokens?: number };
  };
  modelUsage: Record<string, unknown>;
}

function claude(args: string[], input = "", cwd = os.tmpdir()): Promise<string> {
  // Without these variables an API key cannot take the place of the subscription, and be charged
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC|CLAUDE)/.test(name)),
  );
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.env["CLAUDE_BIN"] ?? "claude",
      args,
      { cwd, env, timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        // With an error in the answer it exits with 1 and still prints the JSON that explains it
        const isUsable = error ? stdout.trimStart().startsWith("{") : stdout.trim() !== "";
        if (isUsable) resolve(stdout);
        else reject(new Error(stderr.trim() || error?.message || "Claude Code printed nothing"));
      },
    );
    child.stdin?.on("error", () => undefined); // it can end before reading; the callback says why
    child.stdin?.end(input);
  });
}

/** The version of Claude Code, which is what adds that note */
export async function version(): Promise<string> {
  return (await claude(["--version"])).trim();
}

/** Throws unless Claude Code is signed in with a subscription */
export async function checkLogin(): Promise<void> {
  const status = JSON.parse(await claude(["auth", "status"])) as {
    loggedIn: boolean;
    subscriptionType?: string | null;
  };
  if (!status.loggedIn) throw new Error("Claude Code is not signed in: run `claude auth login`");
  if (!status.subscriptionType) throw new Error("Claude Code is not signed in with a subscription, so this would be charged");
}

/**
 * Claude Code writes 0 when the API does not say how much the model thought. Text never takes more
 * tokens than letters, so what is left over is thinking that would be counted as code.
 */
function thinkingTokens({ output_tokens, output_tokens_details }: Output["usage"], answer: string): number {
  const thinking = output_tokens_details?.thinking_tokens;
  if (thinking === undefined || output_tokens - thinking > answer.length + 50) {
    throw new Error("Claude Code did not report the thinking tokens, and they would be counted as code");
  }
  return thinking;
}

/** Throws when the answer cannot be counted: a usage limit, a refusal, or another model */
export async function askClaude(model: string, effort: string, system: string, message: string): Promise<Reply> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "work-"));
  try {
    const args = ["-p", "--model", model, "--effort", effort, "--system-prompt", system, "--tools", ""];
    const isolation = ["--safe-mode", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence"];
    const text = await claude([...args, ...isolation, "--output-format", "json"], message, folder);
    const output = JSON.parse(text) as Output;
    if (output.is_error || output.result === undefined) throw new Error(output.result ?? "Claude Code gave no answer");
    if (output.stop_reason !== "end_turn") throw new Error(`The answer stopped with ${String(output.stop_reason)}`);
    const others = Object.keys(output.modelUsage).filter((name) => !name.startsWith(model));
    if (others.length > 0) throw new Error(`${others.join(", ")} answered instead of ${model}`);
    const { usage } = output;
    return {
      answer: output.result,
      inputTokens: usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens,
      outputTokens: usage.output_tokens,
      thinkingTokens: thinkingTokens(usage, output.result),
      costUsd: output.total_cost_usd,
    };
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
