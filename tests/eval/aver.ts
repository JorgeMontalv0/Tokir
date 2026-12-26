/**
 * The short tasks in Aver (https://averlang.dev), another language made for models, to know what is
 * of Tokir and what is of any language that no model has seen. Aver tells an integer from a decimal
 * and gives back its errors instead of throwing them, so its request says the types that the other
 * two languages take from the text. The checks are the same.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import type { Grade } from "./grade.js";
import { runIsolated } from "./isolated.js";
import { TASKS, type Check, type Task } from "./tasks.js";

type Type =
  | "Bool"
  | "Float"
  | "Int"
  | "String"
  | { list: Type }
  | { option: Type }
  /** Its keys are texts */
  | { map: Type }
  | { record: string; fields: Record<string, Type> };

interface Signature {
  params: Record<string, Type>;
  returns: Type;
  /** It gives back a `Result`, because one of its rules is an error */
  fails?: boolean;
}

const LINE: Type = {
  record: "Line",
  fields: { description: "String", quantity: "Int", unitPrice: "Float", discount: { option: "Float" } },
};
const INVOICE: Type = { record: "Invoice", fields: { subtotal: "Float", tax: "Float", total: "Float" } };
const INTERVAL: Type = { record: "Interval", fields: { start: "Int", end: "Int" } };
const SALE: Type = { record: "Sale", fields: { region: "String", amount: "Float", refunded: { option: "Bool" } } };
const PERSON: Type = {
  record: "Person",
  fields: { name: "String", age: "Int", city: { option: "String" }, balance: "Float" },
};

/** The functions of each task. The services are not here: Aver has no `await` and no exceptions */
const SIGNATURES: Record<string, Record<string, Signature>> = {
  "shipping-cost": {
    shippingCost: { params: { weight: "Float", country: "String", member: "Bool" }, returns: "Float", fails: true },
  },
  "invoice-total": {
    invoiceTotal: { params: { lines: { list: LINE }, taxRate: "Float" }, returns: INVOICE, fails: true },
  },
  "merge-intervals": {
    mergeIntervals: { params: { intervals: { list: INTERVAL } }, returns: { list: INTERVAL } },
  },
  "is-balanced": { isBalanced: { params: { text: "String" }, returns: "Bool" } },
  "sales-by-region": {
    salesByRegion: { params: { sales: { list: SALE } }, returns: { map: "Float" } },
    topRegion: { params: { totals: { map: "Float" } }, returns: { option: "String" } },
  },
  "describe-people": { describePeople: { params: { people: { list: PERSON } }, returns: "String" } },
};

export const AVER_TASKS = TASKS.filter(({ id }) => id in SIGNATURES);

/** The compiler and the rules are not ours, so they are not in the repository */
const FOLDER = fileURLToPath(new URL("downloads/aver", import.meta.url));
/** The SHA-256 of what was measured on December 25, 2026, because the page can change; the rules, as `readRules` gives them */
const MEASURED: Record<string, string> = {
  "aver.js": "54fd39d79da9cac3c4176f389ba2250723773953a30e6042bd5bf9dce89f7346",
  "aver_bg.wasm": "c381699b9df3d0b3512086063d78b8ba763aba49f680749ef1a1c41f2b2b568a",
  "llms.txt": "cf98168097e35fcfaca5a4d9b859f727fff4ac85e92b07b2d036cdaea2c33545",
};
const RULES = `${FOLDER}/llms.txt`;
const SANDBOX = fileURLToPath(new URL("aver-sandbox.ts", import.meta.url));

/** What to download before using Aver, or nothing */
export function missingDownloads(folder = FOLDER): string {
  const missing = Object.keys(MEASURED).filter((name) => !fs.existsSync(`${folder}/${name}`));
  return missing.length === 0
    ? ""
    : `Aver needs ${missing.join(", ")} in ${folder}: llms.txt is in https://averlang.dev/ and the others are in https://averlang.dev/playground/wasm/`;
}

/** Which of the downloaded files are not the ones that were measured, or nothing */
export function changedDownloads(folder = FOLDER): string {
  const isOther = (name: string): boolean => {
    const file = `${folder}/${name}`;
    if (!fs.existsSync(file)) return false;
    const content = file.endsWith(".txt") ? readRules(file) : fs.readFileSync(file);
    return createHash("sha256").update(content).digest("hex") !== MEASURED[name];
  };
  return Object.keys(MEASURED).filter(isOther).join(", ");
}

/** One blank line more or less is not another rule, and the page gained one hours after it was measured */
function readRules(file: string): string {
  return fs.readFileSync(file, "utf8").trim().replace(/\n{3,}/g, "\n\n");
}

export function averRules(): string {
  const missing = missingDownloads();
  if (missing) throw new Error(missing);
  return readRules(RULES);
}

/** How a type is written; `owner` goes before the name of a record from another module */
function typeName(type: Type, owner = ""): string {
  if (typeof type === "string") return type;
  if ("list" in type) return `List<${typeName(type.list, owner)}>`;
  if ("option" in type) return `Option<${typeName(type.option, owner)}>`;
  if ("map" in type) return `Map<String, ${typeName(type.map, owner)}>`;
  return `${owner}${type.record}`;
}

function header(name: string, { params, returns, fails }: Signature, owner = ""): string {
  const list = Object.entries(params).map(([param, type]) => `${param}: ${typeName(type, owner)}`);
  const result = typeName(returns, owner);
  return `fn ${name}(${list.join(", ")}) -> ${fails ? `Result<${result}, String>` : result}`;
}

function recordsIn(type: Type): Extract<Type, { record: string }>[] {
  if (typeof type === "string") return [];
  if ("list" in type) return recordsIn(type.list);
  if ("option" in type) return recordsIn(type.option);
  if ("map" in type) return recordsIn(type.map);
  return [type];
}

/** What is added to the text of a task: the records and the functions the module has to expose */
export function averTypes(task: Task): string {
  const functions = Object.entries(SIGNATURES[task.id]!);
  const records = functions.flatMap(([, { params, returns }]) => [...Object.values(params), returns].flatMap(recordsIn));
  const parts = [
    ...[...new Set(records)].map(({ record, fields }) =>
      [`record ${record}`, ...Object.entries(fields).map(([name, type]) => `    ${name}: ${typeName(type)}`)].join("\n"),
    ),
    functions.map(([name, signature]) => header(name, signature)).join("\n"),
  ];
  return `The module is called \`Solution\`, and it exposes these types and functions:\n\n\`\`\`\n${parts.join("\n\n")}\n\`\`\``;
}

/** A value of a check, written in Aver */
function literal(value: unknown, type: Type, owner: string): string {
  if (type === "String") {
    return JSON.stringify(value).replace(/[{}]/g, "$&$&"); // one brace alone starts an interpolation
  }
  if (type === "Float") return Number.isInteger(value) ? `${String(value)}.0` : String(value);
  if (typeof type === "string") return String(value);
  if ("list" in type) return `[${(value as unknown[]).map((one) => literal(one, type.list, owner)).join(", ")}]`;
  if ("option" in type) {
    return value === undefined || value === null ? "Option.None" : `Option.Some(${literal(value, type.option, owner)})`;
  }
  if ("map" in type) {
    const entries = Object.entries(value as object);
    return `{${entries.map(([key, one]) => `${literal(key, "String", owner)} => ${literal(one, type.map, owner)}`).join(", ")}}`;
  }
  const fields = Object.entries(type.fields).map(
    ([name, field]) => `${name} = ${literal((value as Record<string, unknown>)[name], field, owner)}`,
  );
  return `${owner}${type.record}(${fields.join(", ")})`;
}

function expected({ returns, throws }: Check, signature: Signature, owner: string): string {
  if (throws !== undefined) return `Result.Err(${literal(throws, "String", owner)})`;
  const value = literal(returns, signature.returns, owner);
  return signature.fails ? `Result.Ok(${value})` : value;
}

/** A module that only sees what the program exposes, and calls it with the cases of the task */
export function hiddenChecks(task: Task, module: string): string {
  const owner = `${module}.`;
  const blocks = Object.entries(SIGNATURES[task.id]!).map(([name, signature]) => {
    const types = Object.values(signature.params);
    const cases = task.checks
      .filter(({ call }) => call[0] === name)
      .map((check) => {
        const args = check.call.slice(1).map((arg, i) => literal(arg, types[i]!, owner));
        return `    ${name}(${args.join(", ")}) => ${expected(check, signature, owner)}`;
      });
    const call = `    ${owner}${name}(${Object.keys(signature.params).join(", ")})`;
    return `${header(name, signature, owner)}\n${call}\n\nverify ${name}\n${cases.join("\n")}\n`;
  });
  return `module HiddenChecks\n    intent = "Checks."\n    depends [${module}]\n    effects []\n\n${blocks.join("\n")}`;
}

/** What the compiler says, only the part this uses */
export interface Diagnostic {
  severity: string;
  slug: string;
  summary: string;
  span?: { line: number };
  repair?: { primary?: string };
  fields?: [string, string][];
  regions?: { source_lines: { line_num: number; text: string }[] }[];
}

export interface AverJob {
  folder: string;
  source: string;
  /** The name of its file, which has to be the one of its module */
  file: string;
  checks: string;
}

export interface AverResult {
  /** Why the compiler itself failed */
  crash: string;
  /** What it says of the program */
  own: Diagnostic[];
  /** What it says of the checks, and how many of them ran */
  checks: Diagnostic[];
  ran: number;
}

function describe({ summary, span, repair, regions }: Diagnostic): string {
  const text = regions?.flatMap((region) => region.source_lines).find((line) => line.line_num === span?.line)?.text;
  return [
    span ? `line ${span.line}: ${summary}` : summary,
    ...(span && text ? [`  ${span.line} | ${text}`] : []),
    ...(repair?.primary ? [`  ${repair.primary}`] : []),
  ].join("\n");
}

function describeCheck({ slug, summary, fields }: Diagnostic): string {
  const about = Object.fromEntries(fields ?? []) as Record<string, string | undefined>;
  const [call, value] = (about["case"] ?? "").split(" == ", 2); // no text of the tasks has that sign
  // The compiler prints a text without its quotes, and an empty one could not be seen
  const show = (text = ""): string => (value?.startsWith('"') ? JSON.stringify(text) : text);
  if (slug === "verify-mismatch") {
    return `${call} should give back ${show(about["expected"])}, but it gave back ${show(about["actual"])}`;
  }
  return `${call} did not give back anything: ${about["reason"] ?? summary}`;
}

/** Tests inside the program are not asked for, so neither their absence nor their result counts */
const isProblem = ({ severity, slug }: Diagnostic): boolean => severity === "error" && slug !== "missing-verify";

export function gradeAver(task: Task, source: string): Grade {
  const missing = missingDownloads();
  if (missing) throw new Error(missing);
  const module = /^module +(\w+)/m.exec(source)?.[1] ?? "Solution";
  const job: AverJob = { folder: FOLDER, source, file: `${module}.av`, checks: hiddenChecks(task, module) };
  const outcome = runIsolated<AverResult>(SANDBOX, job, [`${FOLDER}/`]);
  if ("stopped" in outcome) return { stage: "behavior", problem: outcome.stopped };

  const { crash, own, checks, ran } = outcome.result;
  if (crash) return { stage: "crash", problem: `The Aver compiler failed: ${crash}` };
  const errors = own.filter(isProblem);
  if (errors.length > 0) return { stage: "compile", problem: errors.map(describe).join("\n") };

  const unusable = checks.filter(isProblem).map(({ summary }) => summary);
  if (unusable.length > 0) {
    const what = Object.entries(SIGNATURES[task.id]!).map(([name, signature]) => header(name, signature)).join("\n");
    return { stage: "behavior", problem: `The module does not expose what the task asks for:\n${what}\n${unusable.join("\n")}` };
  }
  if (ran !== task.checks.length) throw new Error(`Aver ran ${ran} checks of ${task.id}, and it has ${task.checks.length}`);
  const wrong = checks.filter(({ severity }) => severity === "fail").map(describeCheck);
  return wrong.length > 0 ? { stage: "behavior", problem: wrong.join("\n") } : { stage: "passed", problem: "" };
}
