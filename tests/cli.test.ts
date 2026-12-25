import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CLI_ENTRY = path.resolve("src/cli.ts");
const TSX_BIN = path.resolve("node_modules/.bin/tsx");

describe("Tokir CLI", () => {
  it("runs order-processor.tkr end-to-end and prints the receipt", () => {
    const out = execFileSync(
      TSX_BIN,
      [CLI_ENTRY, "run", "examples/order-processor.tkr"],
      { encoding: "utf8" },
    );
    expect(out.trim()).toBe(
      "Order ORD-2026-01 [platinum] -> Subtotal: $280, Discount: $70, Total: $210",
    );
  });

  it("validates examples directory with check command", () => {
    const out = execFileSync(TSX_BIN, [CLI_ENTRY, "check", "examples/"], {
      encoding: "utf8",
    });
    expect(out).toContain("OK examples/user-service.tkr");
    expect(out).toContain("OK examples/order-processor.tkr");
  });
});

describe("Tokir CLI with several paths", () => {
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "tokir-cli-"));
    const files = {
      "a.tkr": "a = 1\n",
      "b.tkr": "b = 2\n",
      "broken1.tkr": "x = \n",
      "broken2.tkr": "class = 1\n",
      "sub/c.tkr": "c = 3\n",
      "empty/notes.txt": "",
    };
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true });
  });

  const cli = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(TSX_BIN, [CLI_ENTRY, ...args], { cwd: dir, encoding: "utf8" });
    return { status, stdout, stderr };
  };

  it("checks all of them, and reports every broken one", () => {
    const { status, stdout, stderr } = cli("check", "a.tkr", "broken1.tkr", "b.tkr", "broken2.tkr", "sub");
    expect(status).toBe(1);
    expect(stdout).toBe("OK a.tkr\nOK b.tkr\nOK sub/c.tkr\n");
    expect(stderr).toMatch(/broken1\.tkr:1:5/);
    expect(stderr).toMatch(/broken2\.tkr:1:1/);
  });

  it("handles a file once, even if two paths lead to it", () => {
    expect(cli("check", "sub", "a.tkr", "./sub/c.tkr", "./a.tkr")).toEqual({
      status: 0,
      stdout: "OK sub/c.tkr\nOK a.tkr\n",
      stderr: "",
    });
  });

  it("counts all of them in the stats", () => {
    const { status, stdout } = cli("stats", "a.tkr", "b.tkr");
    expect(status).toBe(0);
    expect(stdout.match(/Token Density Report — .*/g)).toEqual([
      "Token Density Report — a.tkr",
      "Token Density Report — b.tkr",
      "Token Density Report — Total (2 files)",
    ]);
  });

  it("builds all of them", () => {
    expect(cli("build", "a.tkr", "b.tkr", "--stdout").stdout).toBe("const a = 1;\nconst b = 2;\n");
    expect(cli("build", "a.tkr", "b.tkr")).toMatchObject({ status: 0, stderr: "" });
    expect(fs.readFileSync(path.join(dir, "a.ts"), "utf8")).toBe("const a = 1;\n");
    expect(fs.readFileSync(path.join(dir, "b.ts"), "utf8")).toBe("const b = 2;\n");
  });

  it("rejects -o with several files, which cannot share one output", () => {
    const { status, stdout, stderr } = cli("build", "a.tkr", "sub", "-o", "out.ts");
    expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
    expect(stderr).toMatch(/-o takes a single file, and there are 2/);
    expect(fs.existsSync(path.join(dir, "out.ts"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "sub/c.ts"))).toBe(false);
  });

  it("rejects -o without a path", () => {
    for (const rest of [["-o"], ["-o", ""], ["-o", "--stdout"]]) {
      const { status, stdout, stderr } = cli("build", "sub", ...rest);
      expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
      expect(stderr).toMatch(/^Error: .*-o/);
      expect(stderr).toMatch(/Usage: tokir build/);
    }
    expect(fs.existsSync(path.join(dir, "sub/c.ts"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "--stdout"))).toBe(false);
  });

  it("never writes the output over a Tokir file", () => {
    const { status, stderr } = cli("build", "-o", "a.tkr", "b.tkr");
    expect(status).toBe(1);
    expect(stderr).toMatch(/-o would overwrite a\.tkr/);
    expect(fs.readFileSync(path.join(dir, "a.tkr"), "utf8")).toBe("a = 1\n");
  });

  it("rejects an option it does not know", () => {
    for (const args of [["build", "--stdot"], ["check", "--strict"], ["stats", "--json"]]) {
      const { status, stdout, stderr } = cli(...args, "sub");
      expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
      expect(stderr).toMatch(/Unknown option '--/);
    }
    expect(fs.existsSync(path.join(dir, "sub/c.ts"))).toBe(false);
  });

  it("prints everything to a pipe, even if whoever reads it is slow or leaves", () => {
    const line = `"${"a".repeat(60)}"`;
    fs.writeFileSync(path.join(dir, "big.tkr"), Array.from({ length: 3000 }, (_, i) => `x${i} = ${line}\n`).join(""));
    const shell = (command: string) =>
      spawnSync("/bin/sh", ["-c", command, "sh", TSX_BIN, CLI_ENTRY], { cwd: dir, encoding: "utf8" });
    const slow = shell('"$1" "$2" build big.tkr --stdout | (sleep 1; cat)');
    expect(slow.stdout.split("\n").at(-2)).toBe(`const x2999 = ${line};`);
    const gone = shell('"$1" "$2" build big.tkr --stdout | head -1');
    expect(gone).toMatchObject({ stdout: `const x0 = ${line};\n`, stderr: "" });
  });

  it("stops before doing anything if a path has nothing to compile", () => {
    for (const command of ["check", "build", "stats"]) {
      const missing = cli(command, "sub", "missing.tkr");
      expect(missing).toMatchObject({ status: 1, stdout: "" });
      expect(missing.stderr).toMatch(/Path not found: missing\.tkr/);
    }
    const empty = cli("check", "a.tkr", "empty");
    expect(empty).toMatchObject({ status: 1, stdout: "" });
    expect(empty.stderr).toMatch(/No \.tkr files found in empty/);
  });
});
