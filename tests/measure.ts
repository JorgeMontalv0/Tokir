/**
 * Repeats every token figure published in `AGENTS.md`: `pnpm measure`. It counts the way
 * `tokir stats` does, with `o200k_base`.
 *
 * Each sample is compared with three versions of the same program in TypeScript: the one Tokir
 * generates, the shortest one a person would write that does the same (`samples/by-hand`), and
 * that one without the `cause` of its guards, which is how a guard is usually written.
 */
import fs from "node:fs";
import { getEncoding } from "js-tiktoken";
import { computeStats, transpile } from "../src/index.js";
import { AVER_TASKS, averRules, missingDownloads } from "./eval/aver.js";
import { LONG_TASKS } from "./eval/long-tasks.js";
import { TASKS, type Task } from "./eval/tasks.js";

const read = (file: string): string => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const byHand = (name: string): string => read(`tests/samples/by-hand/${name}.ts`);
const encoder = getEncoding("o200k_base"); // slow to build, so only once
const tokens = (text: string): number => encoder.encode(text).length;

const KEEPS_CAUSE = /\.catch\(\(cause\) => \{\n.*\n *\}\)/g;

/** Tokens of one program: in Tokir, and in each version of its TypeScript */
interface Count {
  tokir: number;
  ts: number[];
}

/** Counts several files as one text, as the total of `tokir stats` does */
function count(sources: string[], writtenByHand: string[]): Count {
  const tokir = sources.join("\n");
  const written = writtenByHand.join("\n");
  const versions = [sources.map((one) => transpile(one)).join("\n"), written, written.replace(KEEPS_CAUSE, "")];
  return {
    tokir: computeStats(tokir, "").tokirTokensO200k,
    ts: versions.map((ts) => computeStats("", ts).tsTokensO200k),
  };
}

const sum = (counts: Count[]): Count => ({
  tokir: counts.reduce((total, one) => total + one.tokir, 0),
  ts: [0, 1, 2].map((version) => counts.reduce((total, one) => total + one.ts[version]!, 0)),
});

const saving = (tokir: number, ts: number): number => 1 - tokir / ts;

function print(name: string, { tokir, ts }: Count): void {
  const versions = ts.map(
    (n) => `${String(n).padStart(7)} ${`${(saving(tokir, n) * 100).toFixed(1)}%`.padStart(6)}`,
  );
  console.log(`${name.padEnd(34)}${String(tokir).padStart(6)}${versions.join("")}`);
}

/** Splits the order processor into its rules and the demo that calls them */
function splitDemo(source: string): [string, string] {
  const demoAt = source.indexOf("// Demo execution");
  if (demoAt < 0) throw new Error("order-processor no longer marks where its demo starts");
  return [source.slice(0, demoAt), source.slice(demoAt)];
}

const order = read("examples/order-processor.tkr");
const user = read("examples/user-service.tkr");
const [rules, demo] = splitDemo(order);
const [rulesByHand, demoByHand] = splitDemo(byHand("order-processor"));

const guard = count([user], [byHand("user-service")]);
const service = count([read("tests/samples/service.tkr")], [byHand("service")]);
const business = count([rules], [rulesByHand]);
const algorithms = count([read("tests/samples/algorithms.tkr")], [byHand("algorithms")]);
const data = count([demo], [demoByHand]);
const all = sum([guard, service, business, algorithms, data]);

console.log(`${"o200k_base".padEnd(34)} Tokir     generated       by hand      no cause`);
print("one guard (user-service)", guard);
print("service with guards and await", service);
print("business rules (order-processor)", business);
print("algorithms", algorithms);
print("data and calls (order-processor)", data);
print("all of the above", all);
const solved = (tasks: Task[]): Count => {
  const solutions = (extension: string) => tasks.map(({ id }) => read(`tests/eval/solutions/${id}.${extension}`));
  return count(solutions("tkr"), solutions("ts"));
};
print("the short tasks of pnpm eval", solved(TASKS));
for (const task of LONG_TASKS) print(`long: ${task.id}`, solved([task]));
print("the long tasks of pnpm eval", solved(LONG_TASKS));
print("the short tasks that Aver has", solved(AVER_TASKS));
print("the two examples", count([order, user], [byHand("order-processor"), byHand("user-service")]));

const prompt = tokens(read("docs/LLM_RULES.md"));
const breakEven = all.ts.map((ts) => Math.round(prompt / saving(all.tokir, ts))).join(", ");
console.log(`\nLLM_RULES.md: ${prompt} tokens, paid back after this much TypeScript: ${breakEven}`);

const inAver = tokens(AVER_TASKS.map(({ id }) => read(`tests/eval/solutions/${id}.av`)).join("\n"));
const itsRules = missingDownloads() ? "are not downloaded" : `cost ${tokens(averRules())}`;
console.log(`Aver: ${inAver} tokens in the short tasks it has, and its rules ${itsRules}`);

const withRules = tokens(AVER_TASKS.map(({ id }) => read(`tests/eval/solutions/${id}.rules.ts`)).join("\n"));
const styleRules = tokens(read("tests/eval/typescript-rules.md"));
console.log(`TypeScript with style rules: ${withRules} tokens in those same tasks, and its rules cost ${styleRules}`);

/** What a symbol adds in front of a name, which is how it is written */
const symbolCost = (symbol: string): number => tokens(`${symbol}user`) - tokens("user");

/** The most common cost in a range of Unicode */
function typicalCost(from: number, to: number): number {
  const costs = Array.from({ length: to - from + 1 }, (_, i) => symbolCost(String.fromCodePoint(from + i)));
  const times = (cost: number) => costs.filter((one) => one === cost).length;
  return costs.reduce((best, cost) => (times(cost) > times(best) ? cost : best), 0);
}

const list = (costs: [string, number][]): string => costs.map((pair) => pair.join(" ")).join("  ");
console.log(`\nTokens per symbol:   ${list(["@", "#", "~", "^", "<", ">", "?", "*", "!"].map((symbol) => [symbol, symbolCost(symbol)]))}`);
console.log(
  `Tokens per keyword:  ${list(["function", "return", "await"].map((word) => [word, tokens(` ${word}`)]))}`,
);
console.log(
  `Off the keyboard:    ${list([
    ["Latin-1 signs", typicalCost(0xa1, 0xbf)],
    ["Greek", typicalCost(0x3b1, 0x3c9)],
    ["arrows", typicalCost(0x2190, 0x21ff)],
    ["math", typicalCost(0x2200, 0x22ff)],
    ["runes", typicalCost(0x16a0, 0x16ea)],
  ])}`,
);
