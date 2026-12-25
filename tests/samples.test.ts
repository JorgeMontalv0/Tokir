import fs from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { transpile } from "../src/index.js";
import { runTypeScript } from "./helpers.js";

const AMBIENT = `
interface Row { id: number; title: string; done: boolean; ownerId: number; dueAt?: string }
declare const db: {
  find(id: number): Promise<{ id: number; name: string } | undefined>;
  tasks: {
    find(id: number): Promise<Row | undefined>;
    findMany(where: { ownerId: number }): Promise<Row[]>;
    insert(row: Omit<Row, "id" | "dueAt"> & { dueAt?: string | null }): Promise<Row>;
    update(id: number, changes: Partial<Row>): Promise<Row>;
  };
};
declare const logger: { info(message: string): void };
`;

const task = (id: number) => ({ id, title: "Write", done: id % 2 === 0, ownerId: 5 });
const find = async (id: number) => {
  if (id < 0) throw new Error("connection lost");
  return id === 0 ? undefined : task(id);
};
const item = (qty: number, unitPrice: number) => ({ sku: "A", qty, unitPrice });
const order = (vip: boolean, coupon: string, ...items: unknown[]) => ({ id: "1", vip, coupon, items });

type Call = [name: string, ...args: unknown[]];

const SAMPLES: Record<string, { tokir: string; calls: Call[] }> = {
  "user-service": {
    tokir: "examples/user-service.tkr",
    calls: [["getUser", 1], ["getUser", 0], ["getUser", -1]],
  },
  service: {
    tokir: "tests/samples/service.tkr",
    calls: [
      ...[1, 0, -1].map((id): Call => ["getTask", id]),
      ...[true, false].map((onlyOpen): Call => ["listTasks", 5, onlyOpen]),
      ["createTask", 5, "Test", "2027-01-01"],
      ["createTask", 5, "  "],
      ...[5, 6].map((owner): Call => ["completeTask", 1, owner]),
      ["completeTask", -1, 5],
    ],
  },
  algorithms: {
    tokir: "tests/samples/algorithms.tkr",
    calls: [
      ["groupByLength", ["a", "bb", "c", ""]],
      ...[1, 3, 9, 4, 0, 10].map((target): Call => ["binarySearch", [1, 3, 5, 9], target]),
      ["binarySearch", [], 1],
    ],
  },
  "order-processor": {
    tokir: "examples/order-processor.tkr",
    calls: [
      ["processOrder", order(true, "", item(2, 150))],
      ["processOrder", order(true, "TOKIR10", item(1, 10), item(3, 5.55))],
      ["processOrder", order(false, "TOKIR10", item(1, 10))],
      ["processOrder", order(false, "", item(1, 100))],
      ["processOrder", order(false, "")],
      ["processOrder", order(false, "", item(0, 1))],
    ],
  },
};

afterEach(() => vi.unstubAllGlobals());

/** Everything a version does that can be seen from outside: results, errors with their cause, and output */
async function behavior(code: string, calls: Call[]): Promise<unknown[]> {
  const seen: unknown[] = [];
  vi.stubGlobal("db", {
    find,
    tasks: {
      find,
      findMany: async ({ ownerId }: { ownerId: number }) => [1, 2, 3].map((id) => ({ ...task(id), ownerId })),
      insert: async (row: object) => ({ id: 9, ...row }),
      update: async (id: number, changes: object) => ({ ...task(id), ...changes }),
    },
  });
  vi.stubGlobal("logger", { info: (message: string) => seen.push(message) });

  const names = calls.map(([name]) => name).filter((name) => !code.includes(`export async function ${name}(`));
  const missing = [...new Set(names)].filter((name) => !code.includes(`export function ${name}(`));
  const module = code.replace('import { db, logger } from "./infra";', "") + `\nexport { ${missing.join(", ")} };\n`;
  const { exports, logs } = await runTypeScript(module, AMBIENT);
  seen.push(...logs);
  for (const [name, ...args] of calls) {
    try {
      seen.push([name, await exports[name](...args)]);
    } catch (error) {
      const { message, cause } = error as Error;
      seen.push([name, message, (cause as Error | undefined)?.message]);
    }
  }
  return seen;
}

it.each(Object.entries(SAMPLES))("%s written by hand does the same as in Tokir", async (name, { tokir, calls }) => {
  const byHand = await behavior(fs.readFileSync(`tests/samples/by-hand/${name}.ts`, "utf8"), calls);
  expect(byHand).toEqual(await behavior(transpile(fs.readFileSync(tokir, "utf8")), calls));
  expect(byHand.length).toBeGreaterThanOrEqual(calls.length);
});
