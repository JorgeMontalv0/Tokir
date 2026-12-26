import { vi } from "vitest";
import { transpile } from "../src/index.js";
import { toJavaScript, typeErrors } from "./typecheck.js";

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

  const url = `data:text/javascript,${encodeURIComponent(`${toJavaScript(code)}\n// module ${moduleCount++}`)}`;

  const logs: unknown[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((value) => void logs.push(value));
  try {
    const exports = await import(/* @vite-ignore */ url);
    return { exports, logs, code };
  } finally {
    spy.mockRestore();
  }
}
