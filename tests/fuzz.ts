/**
 * Compares compiled Tokir with an independent reference on random programs, to find
 * code that compiles and does something else. It is not part of `pnpm test`: run
 * `pnpm fuzz` after changing the parser, the analyzer, or the generator.
 *
 *   pnpm fuzz [seed]     the seed is printed: the same one gives the same programs, in
 *                        the same order, however many of them the machine has time for
 */
import { stripTypeScriptTypes } from "node:module";
import { TokirError, transpile } from "../src/index.js";

const SECONDS_PER_PART = 10;
const MAX_REPORTS = 3;

const seed = Number(process.argv[2] ?? Date.now() % 100_000);
let state = seed;

/** mulberry32: small, repeatable, and good enough to reach rare combinations */
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const below = (limit: number): number => Math.floor(random() * limit);
const pick = <T>(items: readonly T[]): T => items[below(items.length)]!;

/** Runs JavaScript this file generated and returns what it returns */
function evaluate(js: string): any {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, sonarjs/code-eval -- running generated code is the point of this file
  return new Function(js)();
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let failures = 0;

function report(title: string, ...details: unknown[]): void {
  failures++;
  if (failures <= MAX_REPORTS) console.log(`\n── ${title}\n`, ...details);
}

// ─── Expressions: the reference is JavaScript with every operation in parentheses ───

interface ExprPair {
  tokir: string;
  js: string;
}

const OPERATORS = ["+", "-", "*", "/", "%", "<", "<=", ">", ">=", "==", "!=", "&&", "||", "??"];
const ATOMS = ["a", "b", "c", "z", "7", "2.5", '"s"', "null", "true"];
const EXPR_ENV = "const a = 3, b = 5, c = -2, z = 0, id = (x) => x;";

function randomExpr(depth: number): ExprPair {
  if (depth === 0 || random() < 0.15) {
    const atom = pick(ATOMS);
    return { tokir: atom, js: atom };
  }
  const form = random();
  const inner = randomExpr(depth - 1);
  if (form < 0.12) {
    const operator = pick(["-", "!"]);
    return { tokir: `${operator}(${inner.tokir})`, js: `(${operator}(${inner.js}))` };
  }
  if (form < 0.18) return { tokir: `id(${inner.tokir})`, js: `id(${inner.js})` };
  if (form < 0.24) {
    const second = randomExpr(depth - 1);
    return { tokir: `[(${inner.tokir}) (${second.tokir})]`, js: `[(${inner.js}),(${second.js})]` };
  }
  if (form < 0.28) {
    const plain = (code: string) => code.replaceAll('"s"', "b");
    return { tokir: `"<\${${plain(inner.tokir)}}>"`, js: `\`<\${${plain(inner.js)}}>\`` };
  }
  if (form < 0.36) return randomSpread(inner, randomExpr(depth - 1), randomExpr(depth - 1));
  const operator = pick(OPERATORS);
  const right = randomExpr(depth - 1);
  const isEquality = operator === "==" || operator === "!=";
  const strict = isEquality && inner.tokir !== "null" && right.tokir !== "null";
  return {
    tokir: `(${inner.tokir}) ${operator} (${right.tokir})`,
    js: `((${inner.js}) ${operator}${strict ? "=" : ""} (${right.js}))`,
  };
}

/** What follows the three dots is one whole operation, and it can always be copied */
function randomSpread(a: ExprPair, b: ExprPair, c: ExprPair): ExprPair {
  const operator = pick(["??", "||"]);
  const list = {
    tokir: `...[(${a.tokir})] ${operator} (${b.tokir}) (${c.tokir})`,
    js: `...([(${a.js})] ${operator} (${b.js})), (${c.js})`,
  };
  const wrap = (open: string, close: string): ExprPair => ({
    tokir: `${open}${list.tokir}${close}`,
    js: `${open}${list.js}${close}`,
  });
  return pick([
    wrap("[", "]"),
    wrap("id(", ")"),
    {
      tokir: `Object.values({ ...{ p: (${a.tokir}) } ${operator} (${b.tokir}) q: (${c.tokir}) })`,
      js: `Object.values({ ...({ p: (${a.js}) } ${operator} (${b.js})), q: (${c.js}) })`,
    },
  ]);
}

/** Accepts TypeScript too: code that does not even parse is one more way to be wrong */
function evaluateToText(code: string): string {
  try {
    return JSON.stringify(evaluate(`return ${stripTypeScriptTypes(`(() => { ${code} })()`)}`));
  } catch (error) {
    return `throws ${messageOf(error)}`;
  }
}

function fuzzExpressions(until: number): void {
  let compared = 0;
  let rejected = 0;
  while (Date.now() < until) {
    const { tokir, js } = randomExpr(4);
    if (/"<.*"</.test(tokir)) continue; // a string inside another string's `${...}`

    let code: string;
    try {
      code = transpile(`r = ${tokir}\n`);
    } catch (error) {
      if (error instanceof TokirError && error.message.includes("chained")) rejected++;
      else report("the compiler rejected a valid expression, or crashed on it", `${tokir}\n`, error);
      continue;
    }
    const want = evaluateToText(`${EXPR_ENV} return [${js}].map(String);`);
    const got = evaluateToText(`${EXPR_ENV} ${code}; return [r].map(String);`);
    compared++;
    if (got !== want) report("expression", `${tokir}\n\n${code}\n want ${want}\n got  ${got}`);
  }
  console.log(`expressions: ${compared} compared, ${rejected} rejected as chained comparisons`);
}

// ─── Variables: the reference is an interpreter with one table of variables per function ───

type Stmt =
  | { kind: "set" | "add"; name: string; value: number }
  | { kind: "copy"; name: string; from: string }
  | { kind: "print" | "arrow"; name: string }
  | { kind: "when"; test: number; name: string; value: number }
  | { kind: "guard"; name: string; value: number; test: number; adds: boolean; returns: boolean }
  | { kind: "if"; tests: number[]; blocks: Stmt[][]; otherwise: Stmt[] | undefined }
  | { kind: "loop"; item: string; times: number; body: Stmt[] }
  | { kind: "break" | "continue" | "return" };

type Exit = "break" | "continue" | "return" | undefined;
type Test = (n: number) => boolean;

let nextValue = 0;
const randomName = (): string => pick(["x", "y"]);
const randomBlock = (depth: number, inLoop: boolean): Stmt[] =>
  Array.from({ length: 1 + below(4) }, () => randomStmt(depth, inLoop));

function randomIf(depth: number, inLoop: boolean): Stmt {
  // Half of the time every branch assigns the same variable, so it can be read afterwards
  const shared = random() < 0.45 ? randomName() : undefined;
  const branch = (): Stmt[] => {
    const block = randomBlock(depth - 1, inLoop);
    if (shared) {
      block.splice(below(block.length + 1), 0, { kind: "set", name: shared, value: nextValue++ });
    }
    return block;
  };
  const blocks = [branch()];
  while (random() < 0.3) blocks.push(branch());
  const otherwise = shared || random() < 0.7 ? branch() : undefined;
  return { kind: "if", tests: blocks.map(() => below(4)), blocks, otherwise };
}

function randomStmt(depth: number, inLoop: boolean): Stmt {
  const form = random();
  if (depth > 0 && form < 0.28) return randomIf(depth, inLoop);
  if (depth > 0 && form < 0.4) {
    return { kind: "loop", item: pick(["i", "j"]), times: below(3), body: randomBlock(depth - 1, true) };
  }
  const name = randomName();
  if (form < 0.42) {
    const [test, adds, returns] = [below(4), random() < 0.3, random() < 0.5];
    return { kind: "guard", name, value: nextValue++, test, adds, returns };
  }
  if (form < 0.43) return { kind: "when", test: below(4), name, value: nextValue++ };
  if (form < 0.45 && inLoop) return { kind: pick(["continue", "break"] as const) };
  if (form < 0.47) return { kind: "return" };
  if (form < 0.68) return { kind: "set", name, value: nextValue++ };
  if (form < 0.76) return { kind: "copy", name, from: randomName() };
  if (form < 0.83) return { kind: "add", name, value: nextValue++ };
  return { kind: form < 0.87 ? "arrow" : "print", name };
}

function toTokir(block: Stmt[], pad: string): string {
  return block.map((stmt) => pad + stmtToTokir(stmt, pad)).join("\n");
}

function stmtToTokir(stmt: Stmt, pad: string): string {
  const inner = `${pad}  `;
  switch (stmt.kind) {
    case "set":
      return `${stmt.name} = ${stmt.value}`;
    case "add":
      return `${stmt.name} += ${stmt.value}`;
    case "copy":
      return `${stmt.name} = ${stmt.from} + 1`;
    case "print":
      return `out(${stmt.name})`;
    case "arrow":
      return `out((() => ${stmt.name})())`;
    case "when":
      return `p(${stmt.test}) => ${stmt.name} = ${stmt.value}`;
    case "guard": {
      const action = stmt.returns ? "<" : `^"G${stmt.value}"`;
      return `${stmt.name} ${stmt.adds ? "+=" : "="} g(${stmt.value} ${stmt.test}) ! ${action}`;
    }
    case "if": {
      const branches = stmt.blocks.map(
        (block, i) => `${i ? ":?" : "?"} p(${stmt.tests[i]!})\n${toTokir(block, inner)}`,
      );
      if (stmt.otherwise) branches.push(`:\n${toTokir(stmt.otherwise, inner)}`);
      return branches.join(`\n${pad}`);
    }
    case "loop":
      return `* ${stmt.item} : 0..${stmt.times}\n${toTokir(stmt.body, inner)}`;
    case "return":
      return "<";
    default:
      return stmt.kind;
  }
}

class Unassigned extends Error {}

class Interpreter {
  public readonly output: number[] = [];
  private readonly variables = new Map<string, number>();

  constructor(private readonly test: Test) {}

  public run(block: Stmt[]): Exit {
    for (const stmt of block) {
      const exit = this.step(stmt);
      if (exit) return exit;
    }
    return undefined;
  }

  private get(name: string): number {
    const value = this.variables.get(name);
    if (value === undefined) throw new Unassigned(name);
    return value;
  }

  private step(stmt: Stmt): Exit {
    switch (stmt.kind) {
      case "set":
        this.variables.set(stmt.name, stmt.value);
        return undefined;
      case "add":
        this.variables.set(stmt.name, this.get(stmt.name) + stmt.value);
        return undefined;
      case "copy":
        this.variables.set(stmt.name, this.get(stmt.from) + 1);
        return undefined;
      case "when":
        if (this.test(stmt.test)) this.variables.set(stmt.name, stmt.value);
        return undefined;
      case "guard": {
        const before = stmt.adds ? this.get(stmt.name) : 0;
        if (this.test(stmt.test)) {
          this.variables.set(stmt.name, before + stmt.value);
          return undefined;
        }
        if (stmt.returns) return "return";
        throw new Error(`G${stmt.value}`);
      }
      case "if": {
        const taken = stmt.blocks.find((_, i) => this.test(stmt.tests[i]!)) ?? stmt.otherwise;
        return taken && this.run(taken);
      }
      case "loop":
        for (let i = 0; i < stmt.times; i++) {
          const exit = this.run(stmt.body);
          if (exit === "return") return exit;
          if (exit === "break") break;
        }
        return undefined;
      case "print":
      case "arrow":
        this.output.push(this.get(stmt.name));
        return undefined;
      default:
        return stmt.kind;
    }
  }
}

/** Answers that look random but are the same for the interpreter and the compiled code */
function repeatableTest(start: number): Test {
  let value = start;
  return (n) => {
    value = (value * 31 + n * 7 + 1) % 101;
    return value % 2 === 0;
  };
}

type Compiled = (p: Test, out: (v: number) => void, g: (value: number, test: number) => unknown) => void;

/** Returns a description of the difference, or undefined if both did the same */
function difference(block: Stmt[], source: string, compiled: Compiled, start: number): string | undefined {
  const reference = new Interpreter(repeatableTest(start));
  let wantError: unknown;
  try {
    reference.run(block);
  } catch (error) {
    wantError = error;
  }

  const output: number[] = [];
  const test = repeatableTest(start);
  let gotError: unknown;
  try {
    compiled(test, (v) => output.push(v), (value, n) => {
      if (test(n)) return value;
      if (value % 3 === 0) throw new Error("boom"); // the guard must cover both ways to fail
      return value % 3 === 1 ? null : undefined;
    });
  } catch (error) {
    gotError = error;
  }

  const [want, got] = [wantError ? messageOf(wantError) : "", gotError ? messageOf(gotError) : ""];
  const sameOutput = JSON.stringify(reference.output) === JSON.stringify(output);
  if (sameOutput && want === got) return undefined;
  // Too early a read from an arrow function: JavaScript reports it when it runs. Without an
  // arrow function, the same error means the compiler declared the variable in the wrong place
  if (got.startsWith("Cannot access") && source.includes("(() =>")) return undefined;
  // A name that is never assigned is a global for Tokir, and fails when it runs
  if (sameOutput && wantError instanceof Unassigned && gotError && !/^G\d/.test(got)) return undefined;
  return `${source}\n want ${JSON.stringify(reference.output)} ${want}\n got  ${JSON.stringify(output)} ${got}`;
}

function fuzzVariables(until: number): void {
  let accepted = 0;
  let rejected = 0;
  let compared = 0;
  while (Date.now() < until) {
    const block = randomBlock(3, false);
    if (random() < 0.5) block.unshift({ kind: "set", name: "y", value: nextValue++ });
    const source = `@f(p:a out:a g:a)\n${toTokir(block, "  ")}\n`;

    let code: string;
    let compiled: Compiled;
    try {
      code = transpile(source);
      compiled = evaluate(`${stripTypeScriptTypes(code)}; return f;`) as Compiled;
    } catch (error) {
      if (error instanceof TokirError) rejected++;
      else report("the compiler crashed, or its output does not parse", `${source}\n`, error);
      continue;
    }
    accepted++;
    for (let start = 0; start < 8; start++) {
      compared++;
      const found = difference(block, source, compiled, start * 13);
      if (found) {
        report("variables", `${found}\n\n${code}`);
        break;
      }
    }
  }
  console.log(`variables: ${accepted} programs accepted, ${rejected} rejected, ${compared} runs compared`);
}

console.log(`seed ${seed}`);
fuzzExpressions(Date.now() + SECONDS_PER_PART * 1000);
state = seed; // how far the first part got depends on the machine, and must not change the second
fuzzVariables(Date.now() + SECONDS_PER_PART * 1000);
console.log(failures === 0 ? "no differences" : `${failures} differences`);
process.exitCode = failures === 0 ? 0 : 1;
