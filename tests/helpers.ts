import ts from "typescript";
import { vi } from "vitest";
import { transpile } from "../src/index.js";

const CONSOLE_DTS =
  "declare const console: { log(...args: unknown[]): void; error(...args: unknown[]): void };\n";

const libCache = new Map<string, ts.SourceFile | undefined>();

/** Strict `tsc` diagnostics for generated TypeScript. `ambient` declares names the snippet expects. */
export function typeErrors(code: string, ambient = ""): string[] {
  const files = new Map([
    ["/main.ts", code],
    ["/ambient.d.ts", CONSOLE_DTS + ambient],
  ]);
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleDetection: ts.ModuleDetectionKind.Force,
    lib: ["lib.es2022.d.ts"],
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const readFromDisk = host.getSourceFile.bind(host);
  host.getSourceFile = (name, target) => {
    const text = files.get(name);
    if (text !== undefined) return ts.createSourceFile(name, text, target);
    if (!libCache.has(name)) libCache.set(name, readFromDisk(name, target));
    return libCache.get(name);
  };
  const program = ts.createProgram([...files.keys()], options, host);
  return ts
    .getPreEmitDiagnostics(program)
    .map((d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
}

interface Result {
  exports: Record<string, any>;
  logs: unknown[];
  code: string;
}

let moduleCount = 0;

/** Compiles Tokir, requires the output to pass strict `tsc`, runs it, and returns its exports and output. */
export function run(tokir: string): Promise<Result> {
  return runTypeScript(transpile(tokir));
}

/** The same for TypeScript. `ambient` declares the globals the code expects. */
export async function runTypeScript(code: string, ambient = ""): Promise<Result> {
  const errors = typeErrors(code, ambient);
  if (errors.length > 0) {
    throw new Error(`The TypeScript is invalid:\n${errors.join("\n")}\n\n${code}`);
  }

  const js = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const url = `data:text/javascript,${encodeURIComponent(`${js}\n// module ${moduleCount++}`)}`;

  const logs: unknown[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((value) => void logs.push(value));
  try {
    const exports = await import(/* @vite-ignore */ url);
    return { exports, logs, code };
  } finally {
    spy.mockRestore();
  }
}
