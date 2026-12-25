import { describe, expect, it } from "vitest";
import { transpile } from "../src/index.js";

describe("Tokir TypeScript Codegen", () => {
  it("matches the canonical Tokir example character-for-character", () => {
    const tokir = `#User
  id:n
  name:s
  email:s?

@getUser(id:n):User
  u = ~db.find(id) ! ^"NotFound"
  <u
`;

    const expectedTs = `interface User {
  id: number;
  name: string;
  email?: string | null;
}

async function getUser(id: number): Promise<User> {
  let _g1;
  try {
    _g1 = await db.find(id);
  } catch (_e1) {
    throw new Error("NotFound", { cause: _e1 });
  }
  if (_g1 == null) {
    throw new Error("NotFound");
  }
  const u = _g1;
  return u;
}
`;

    expect(transpile(tokir)).toBe(expectedTs);
  });

  it("transpiles imports (<-) and exports (+)", () => {
    const tokir = `<- fs "node:fs"
<- { db cache } "./infra"

+MAX_LIMIT = 50

+#Config
  host:s
  tags:[s]
  meta:{s:a}

+@ping(url:s):b => true
`;

    expect(transpile(tokir)).toBe(`import fs from "node:fs";
import { db, cache } from "./infra";

export const MAX_LIMIT = 50;

export interface Config {
  host: string;
  tags: string[];
  meta: Record<string, any>;
}

export function ping(url: string): boolean {
  return true;
}
`);
  });

  it("transpiles conditionals (?, :?, :) in inline and block forms", () => {
    const tokir = `@grade(score:n):s
  ? score < 0 => ^"Invalid"
  ? score >= 90
    <"A"
  :? score >= 80
    <"B"
  :
    <"C"
`;

    expect(transpile(tokir)).toBe(`function grade(score: number): string {
  if (score < 0) {
    throw new Error("Invalid");
  }
  if (score >= 90) {
    return "A";
  } else if (score >= 80) {
    return "B";
  } else {
    return "C";
  }
}
`);
  });

  it("transpiles all three loop forms (* for-of, * range, * while)", () => {
    const tokir = `@demoLoops(items:[s])
  * item : items
    >item
  * item idx : items
    >"$idx: $item"
  * i : 0..3
    >i
  count = 3
  * count > 0
    count -= 1
`;

    expect(transpile(tokir)).toBe(`function demoLoops(items: string[]): void {
  for (const item of items) {
    console.log(item);
  }
  for (const [idx, item] of items.entries()) {
    console.log(\`\${idx}: \${item}\`);
  }
  for (let i = 0; i < 3; i++) {
    console.log(i);
  }
  let count = 3;
  while (count > 0) {
    count -= 1;
  }
}
`);
  });

  it("transpiles space-separated calls, nested arrays, object shorthand, and stderr output", () => {
    const tokir = `@buildPayload(id:n name:s):a
  matrix = [[1 2] [3 4]]
  res = combine(id name (1 + 2))
  ? res == null => >!"Failed for $name"
  <{ id name matrix res }
`;

    expect(transpile(tokir)).toBe(`function buildPayload(id: number, name: string): any {
  const matrix = [[1, 2], [3, 4]];
  const res = combine(id, name, 1 + 2);
  if (res == null) {
    console.error(\`Failed for \${name}\`);
  }
  return { id, name, matrix, res };
}
`);
  });

  it("transpiles return guards and standalone expression guards", () => {
    const tokir = `@checkAccess(token:s):s?
  ~auth.verify(token) ! ^"Forbidden"
  session = ~cache.get(token) ! <null
  <session.userId
`;

    expect(transpile(tokir)).toBe(`async function checkAccess(token: string): Promise<string | null> {
  let _g1: unknown;
  try {
    _g1 = await auth.verify(token);
  } catch (_e1) {
    throw new Error("Forbidden", { cause: _e1 });
  }
  if (_g1 === false || _g1 === null) {
    throw new Error("Forbidden");
  }
  let _g2;
  try {
    _g2 = await cache.get(token);
  } catch {
    return null;
  }
  if (_g2 == null) {
    return null;
  }
  const session = _g2;
  return session.userId;
}
`);
  });
});
