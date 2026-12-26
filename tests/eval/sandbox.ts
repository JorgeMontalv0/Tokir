/**
 * Runs a program that a model wrote and prints, as JSON, what it did wrong. `grade.ts` starts it as
 * a separate process that cannot open files or start programs, and that it stops if it takes long.
 * Here the program also loses the network, which that process still has.
 */
import { registerHooks } from "node:module";
import { isDeepStrictEqual } from "node:util";
import { runInNewContext } from "node:vm";
import type { Check } from "./tasks.js";

export interface Job {
  js: string;
  world: string;
  checks: Check[];
  isAsync: boolean;
  keepsInput: boolean;
}

/** Keeps apart what JSON would mix up: `undefined` and `NaN` would both become null */
const show = (value: unknown): string =>
  value === undefined
    ? "undefined"
    : JSON.stringify(value, (_, one: unknown) =>
        one === undefined || (typeof one === "number" && !Number.isFinite(one)) ? `<${String(one)}>` : one,
      );
const plain = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(show(value)));
const same = (a: unknown, b: unknown): boolean => isDeepStrictEqual(plain(a), plain(b));

/** Runs one check on a fresh copy of the program, so that nothing is left from the one before */
async function failures(job: Job, check: Check, index: number): Promise<string[]> {
  const [name, ...args] = check.call;
  const call = `${name}(${args.map(show).join(", ")})`;
  let effects: string[] = [];
  // eslint-disable-next-line sonarjs/code-eval, @typescript-eslint/no-implied-eval -- `world` is written in tasks.ts
  new Function("did", job.world)((text: string) => effects.push(text));
  const program = await import(`data:text/javascript,${encodeURIComponent(`${job.js}\n// check ${index}`)}`);
  effects = []; // what the program does while it loads is not part of the call

  const wrong: string[] = [];
  const before = show(args);
  let got: string;
  let ok: boolean;
  try {
    const result = program[name](...args);
    if (result instanceof Promise !== job.isAsync) {
      wrong.push(`${call} should ${job.isAsync ? "" : "not "}return a promise`);
    }
    const value = await result;
    got = `returned ${show(value)}`;
    ok = check.throws === undefined && same(value, check.returns);
  } catch (error) {
    const message = (error as Error | undefined)?.message;
    got = `threw an error with the message ${show(message)}`;
    ok = check.throws !== undefined && message === check.throws;
  }

  const expected =
    check.throws === undefined
      ? `return ${show(check.returns)}`
      : `throw an error with the message ${show(check.throws)}`;
  if (!ok) wrong.push(`${call} should ${expected}, but it ${got}`);
  if (check.does && !same(effects, check.does)) {
    wrong.push(`${call} should do ${show(check.does)}, in that order, but it did ${show(effects)}`);
  }
  if (job.keepsInput && show(args) !== before) wrong.push(`${call} changed its arguments to ${show(args)}`);
  return wrong;
}

/**
 * Leaves the program only what JavaScript itself has, timers, and a silent console. The network can be
 * reached from `fetch`, from any module, and from the streams in `process` and in Node's own console.
 */
function closeOutside(): void {
  const kept = new Set(runInNewContext("Object.getOwnPropertyNames(globalThis)") as string[]);
  for (const name of ["setTimeout", "clearTimeout", "setInterval", "clearInterval"]) kept.add(name);
  for (const name of Object.getOwnPropertyNames(globalThis)) {
    if (!kept.has(name)) Reflect.deleteProperty(globalThis, name);
  }
  // The output of this process is only the result
  Object.assign(globalThis, { console: { log: () => undefined, error: () => undefined } });
  registerHooks({
    resolve: (specifier, context, next) => {
      if (!specifier.startsWith("data:")) throw new Error(`A program cannot import ${specifier}`);
      return next(specifier, context);
    },
  });
}

const { stdin, stdout } = process;
const exit = process.exit.bind(process);
let input = "";
for await (const chunk of stdin) input += String(chunk);
const job = JSON.parse(input) as Job;
stdout.write("ready\n"); // from here on, a failure is of the program
closeOutside();

const wrong: string[] = [];
for (const [index, check] of job.checks.entries()) {
  try {
    wrong.push(...(await failures(job, check, index)));
  } catch (error) {
    wrong.push(`The program fails while it loads: ${String(error)}`);
    break;
  }
}
// The program may have left a timer running
stdout.write(JSON.stringify(wrong), () => exit());
