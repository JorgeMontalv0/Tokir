#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { TokirError } from "./errors.js";
import { compile } from "./index.js";
import { computeStats, formatStatsTable } from "./stats.js";

const VERSION = "0.0.1";

const HELP_TEXT = `tokir v${VERSION} — Ultra-compact, AI-first programming language (.tkr -> TypeScript)

Usage:
  tokir build <file.tkr|dir>... [-o <out.ts>] [--stdout]   Transpile .tkr to TypeScript (-o: one file)
  tokir check <file.tkr|dir>...                            Validate Tokir syntax & indentation
  tokir run   <file.tkr> [args...]                         Transpile and execute a .tkr script
  tokir stats <file.tkr|dir>...                            Compare BPE token savings (.tkr vs .ts)
  tokir --help | -h                                        Show this help message
  tokir --version | -v                                     Show version
`;

function collectTokirFiles(targetPath: string): string[] {
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    return [targetPath];
  }
  const results: string[] = [];
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const full = path.join(targetPath, entry.name);
    if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith(".")) {
      results.push(...collectTokirFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".tkr")) {
      results.push(full);
    }
  }
  return results.sort();
}

/** A command that cannot run as it was written. `usage` is shown after the message. */
class UsageError extends Error {
  constructor(
    message: string,
    public readonly usage?: string,
  ) {
    super(message);
  }
}

/** Splits the arguments of a command. An option it does not know is an error, not something to ignore. */
function readArgs(args: string[], usage: string, options: ParseArgsConfig["options"] = {}) {
  try {
    return parseArgs({ args, options, allowPositionals: true });
  } catch (error) {
    throw new UsageError((error as Error).message, usage);
  }
}

/** Every .tkr file the given paths lead to, each one once */
function resolveInputs(paths: string[], usage: string): string[] {
  if (paths.length === 0) throw new UsageError("Missing input .tkr file or directory.", usage);

  const files = new Map<string, string>();
  for (const inputPath of paths) {
    if (!fs.existsSync(inputPath)) throw new UsageError(`Path not found: ${inputPath}`);
    const found = collectTokirFiles(inputPath);
    if (found.length === 0) throw new UsageError(`No .tkr files found in ${inputPath}`);
    for (const file of found) {
      const absolute = path.resolve(file);
      if (!files.has(absolute)) files.set(absolute, file);
    }
  }
  return [...files.values()];
}

function cmdBuild(args: string[]): number {
  const usage = "tokir build <file.tkr|dir>... [-o <out.ts>] [--stdout]";
  const { values, positionals } = readArgs(args, usage, {
    out: { type: "string", short: "o" },
    stdout: { type: "boolean" },
  });
  const { out, stdout } = values as { out?: string; stdout?: boolean };
  const files = resolveInputs(positionals, usage);
  if (out === "") throw new UsageError("-o needs the path of the file to write", usage);
  if (out !== undefined && files.length > 1) {
    throw new UsageError(
      `-o takes a single file, and there are ${files.length}; leave it out to write each .ts next to its .tkr`,
    );
  }
  if (out !== undefined && (/\.tkr$/i.test(out) || path.resolve(out) === path.resolve(files[0]!))) {
    throw new UsageError(`-o would overwrite ${out}, which is Tokir; name the TypeScript file to write`, usage);
  }

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const { code } = compile(source, { filePath: file });

    if (stdout) {
      process.stdout.write(code);
      continue;
    }

    const dest = out ?? file.replace(/\.tkr$/, "") + ".ts";

    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, code, "utf8");
    console.log(`Built ${file} -> ${dest}`);
  }

  return 0;
}

function cmdCheck(args: string[]): number {
  const usage = "tokir check <file.tkr|dir>...";
  const files = resolveInputs(readArgs(args, usage).positionals, usage);

  let broken = 0;
  for (const file of files) {
    try {
      compile(fs.readFileSync(file, "utf8"), { filePath: file });
      console.log(`OK ${file}`);
    } catch (error) {
      if (!(error instanceof TokirError)) throw error;
      console.error(error.message);
      broken++;
    }
  }

  return broken > 0 ? 1 : 0;
}

function cmdRun(args: string[]): number {
  const inputPath = args[0];
  if (!inputPath || inputPath.startsWith("-")) {
    console.error("Error: Missing input .tkr file.\nUsage: tokir run <file.tkr> [args...]");
    return 1;
  }

  if (!fs.existsSync(inputPath)) {
    console.error(`Error: File not found: ${inputPath}`);
    return 1;
  }

  const absInput = path.resolve(inputPath);
  const source = fs.readFileSync(absInput, "utf8");
  const { code } = compile(source, { filePath: inputPath });

  const dir = path.dirname(absInput);
  const base = path.basename(absInput, ".tkr");
  const tempFile = path.join(dir, `.tokir-run-${base}-${process.pid}.mts`);

  fs.writeFileSync(tempFile, code, "utf8");
  try {
    const scriptArgs = args.slice(1);
    const result = spawnSync(
      process.execPath,
      ["--no-warnings", tempFile, ...scriptArgs],
      { stdio: "inherit" },
    );
    return result.status ?? 1;
  } finally {
    try {
      fs.unlinkSync(tempFile);
    } catch {
      // Ignore cleanup failures
    }
  }
}

function cmdStats(args: string[]): number {
  const usage = "tokir stats <file.tkr|dir>...";
  const files = resolveInputs(readArgs(args, usage).positionals, usage);

  let totalTokir = "";
  let totalTs = "";

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const { code } = compile(source, { filePath: file });
    const stats = computeStats(source, code, file);
    console.log(formatStatsTable(stats));
    console.log("");
    totalTokir += source + "\n";
    totalTs += code + "\n";
  }

  if (files.length > 1) {
    const aggregate = computeStats(totalTokir, totalTs, `Total (${files.length} files)`);
    console.log(formatStatsTable(aggregate));
  }

  return 0;
}

function runCommand(command: string | undefined, args: string[]): number {
  switch (command) {
    case undefined:
    case "--help":
    case "-h":
    case "help":
      console.log(HELP_TEXT);
      return 0;
    case "--version":
    case "-v":
    case "version":
      console.log(VERSION);
      return 0;
    case "build":
      return cmdBuild(args);
    case "check":
      return cmdCheck(args);
    case "run":
      return cmdRun(args);
    case "stats":
      return cmdStats(args);
    default:
      console.error(`Unknown command: '${command}'\n`);
      console.error(HELP_TEXT);
      return 1;
  }
}

function main(): void {
  // Whoever reads the output may leave early, as `head` does
  process.stdout.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") throw error;
  });

  const [command, ...args] = process.argv.slice(2);
  // Not `process.exit`: it would drop what a pipe has not taken yet
  try {
    process.exitCode = runCommand(command, args);
  } catch (error) {
    if (error instanceof TokirError) {
      console.error(error.message);
    } else if (error instanceof UsageError) {
      console.error(`Error: ${error.message}${error.usage ? `\nUsage: ${error.usage}` : ""}`);
    } else {
      throw error;
    }
    process.exitCode = 1;
  }
}

main();
