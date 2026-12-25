import { describe, expect, it } from "vitest";
import { analyze, parse } from "../src/index.js";

describe("Tokir Parser & Scope/Async Analyzer", () => {
  it("infers async=true only on functions that use ~ (await)", () => {
    const ast = analyze(
      parse(`
@syncFn(x:n):n
  <x * 2

@asyncFn(id:n):User
  u = ~db.find(id)
  <u
`),
    );

    const syncFn = ast.body[0];
    const asyncFn = ast.body[1];
    expect(syncFn?.kind).toBe("FunctionDecl");
    expect(asyncFn?.kind).toBe("FunctionDecl");
    if (syncFn?.kind === "FunctionDecl" && asyncFn?.kind === "FunctionDecl") {
      expect(syncFn.isAsync).toBe(false);
      expect(asyncFn.isAsync).toBe(true);
    }
  });

  it("does not leak ~ from a nested arrow function to the outer function", () => {
    const ast = analyze(
      parse(`
@registerHandler(bus:a)
  bus.on("evt" (id:n) => ~db.find(id))
`),
    );
    const fn = ast.body[0];
    expect(fn?.kind).toBe("FunctionDecl");
    if (fn?.kind === "FunctionDecl") {
      expect(fn.isAsync).toBe(false);
    }
  });

  it("infers const vs let across nested loop and conditional scopes", () => {
    const ast = analyze(
      parse(`
@sumPositive(nums:[n]):n
  factor = 2
  total = 0
  * x : nums
    ? x > 0
      total += x * factor
  <total
`),
    );

    const fn = ast.body[0];
    expect(fn?.kind).toBe("FunctionDecl");
    if (fn?.kind === "FunctionDecl") {
      const factorStmt = fn.body[0];
      const totalStmt = fn.body[1];
      expect(factorStmt?.kind).toBe("VarAssignStmt");
      expect(totalStmt?.kind).toBe("VarAssignStmt");
      if (
        factorStmt?.kind === "VarAssignStmt" &&
        totalStmt?.kind === "VarAssignStmt"
      ) {
        expect(factorStmt.bindingKind).toBe("const");
        expect(totalStmt.bindingKind).toBe("let");
      }
    }
  });

  it("allows single-letter parameter names s, n, b, v, a alongside single-letter types", () => {
    const ast = analyze(
      parse(`
@echo(s:s n:n b:b):s
  <"$s-$n-$b"
`),
    );
    const fn = ast.body[0];
    expect(fn?.kind).toBe("FunctionDecl");
    if (fn?.kind === "FunctionDecl") {
      expect(fn.params.map((p) => p.name)).toEqual(["s", "n", "b"]);
    }
  });
});
