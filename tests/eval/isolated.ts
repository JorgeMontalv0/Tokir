/** Runs a script on something a model wrote, in a process that cannot do harm or hang the measurement. */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("../../package.json", import.meta.url));
const TIMEOUT_MS = 10_000;
const MEMORY_MB = 256;

/** What the script printed, or why the program did not let it end */
export type Outcome<T> = { result: T } | { stopped: string };

/**
 * The process gets the job as JSON, and can only read the script and `readable`. It prints `ready`
 * when what comes next depends on the program, and then its result as JSON.
 */
export function runIsolated<T>(script: string, job: unknown, readable: string[] = []): Outcome<T> {
  const allowed = [script, PACKAGE, ...readable].map((file) => `--allow-fs-read=${file}`);
  const { stdout, stderr, error } = spawnSync(
    process.execPath,
    ["--no-warnings", "--permission", ...allowed, `--max-old-space-size=${MEMORY_MB}`, script],
    { input: JSON.stringify(job), encoding: "utf8", timeout: TIMEOUT_MS, killSignal: "SIGKILL", env: {} },
  );
  const [ready, result] = stdout.split("\n", 2);
  if (ready !== "ready") throw new Error(`The sandbox failed: ${stderr || String(error)}`);
  return result ? { result: JSON.parse(result) as T } : { stopped: whyItStopped(stderr) };
}

/** The program ended the process it runs in, or had to be stopped */
function whyItStopped(stderr: string): string {
  if (stderr.includes("heap out of memory")) return "The program ran out of memory";
  // Nothing, or only Node's warning about a promise that never settles
  if (!stderr || stderr.includes("unsettled top-level await")) {
    return `The program did not finish in ${TIMEOUT_MS / 1000} seconds`;
  }
  const reason = stderr.split("\n").find((line) => /^\w*Error\b/.test(line)) ?? stderr.trim();
  return `The program stopped before the end: ${reason}`;
}
