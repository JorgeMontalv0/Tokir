/**
 * Compiles a program in Aver and runs its checks, and prints what the compiler said of both.
 * `aver.ts` starts it as a separate process that can only read the compiler.
 */
import fs from "node:fs";
import type { AverJob, AverResult, Diagnostic } from "./aver.js";

interface Compiler {
  initSync(options: { module: Uint8Array }): void;
  aver_check(source: string): string;
  aver_verify_project(files: string, entry: string): string;
}
interface Analysis {
  diagnostics?: Diagnostic[];
  verify_summary?: { blocks: { total: number }[] };
}

let input = "";
for await (const chunk of process.stdin) input += String(chunk);
const { folder, source, file, checks } = JSON.parse(input) as AverJob;
const compiler = (await import(`${folder}/aver.js`)) as Compiler;
compiler.initSync({ module: fs.readFileSync(`${folder}/aver_bg.wasm`) });
process.stdout.write("ready\n");

const result: AverResult = { crash: "", own: [], checks: [], ran: 0 };
try {
  result.own = (JSON.parse(compiler.aver_check(source)) as Analysis).diagnostics ?? [];
} catch (error) {
  result.crash = String(error);
}
if (!result.crash) {
  const files = JSON.stringify({ [file]: source, "HiddenChecks.av": checks });
  const analysis = JSON.parse(compiler.aver_verify_project(files, "HiddenChecks.av")) as Analysis;
  result.checks = analysis.diagnostics ?? [];
  result.ran = (analysis.verify_summary?.blocks ?? []).reduce((sum, block) => sum + block.total, 0);
}
process.stdout.write(JSON.stringify(result));
