import { describe, expect, it } from "vitest";
import { TokirError, tokenize } from "../src/index.js";

describe("Tokir Lexer", () => {
  it("emits INDENT and DEDENT for 2-space blocks and ignores blank/comment lines", () => {
    const src = `
// Header comment
#User
  id:n

  // Nested comment
  name:s
`;
    const types = tokenize(src).map((t) => t.type);
    expect(types).toEqual([
      "HASH",
      "IDENT",
      "NEWLINE",
      "INDENT",
      "IDENT",
      "COLON",
      "IDENT",
      "NEWLINE",
      "IDENT",
      "COLON",
      "IDENT",
      "NEWLINE",
      "DEDENT",
      "EOF",
    ]);
  });

  it("rejects odd-numbered space indentation", () => {
    const src = `#User\n   id:n`;
    expect(() => tokenize(src)).toThrow(TokirError);
    expect(() => tokenize(src)).toThrow(/strictly 2 spaces/);
  });

  it("rejects tab indentation", () => {
    const src = `#User\n\tid:n`;
    expect(() => tokenize(src)).toThrow(TokirError);
    expect(() => tokenize(src)).toThrow(/Tabs are not allowed/);
  });

  it("rejects jumping more than 2 spaces in a single block", () => {
    const src = `#User\n    id:n`;
    expect(() => tokenize(src)).toThrow(TokirError);
  });

  it("distinguishes plain strings from interpolated $var and ${expr} strings", () => {
    const plain = tokenize(`"NotFound"`);
    expect(plain[0]?.type).toBe("STRING");
    expect(plain[0]?.value).toBe("NotFound");

    const escaped = tokenize(`"Cost: \\$100"`);
    expect(escaped[0]?.type).toBe("STRING");
    expect(escaped[0]?.value).toBe("Cost: $100");

    const interp = tokenize(`"Hello $name, sum is \${a + b}"`);
    expect(interp[0]?.type).toBe("TEMPLATE_STRING");
    expect(interp[0]?.templateParts).toHaveLength(4);
  });

  it("tokenizes range 0..10 without swallowing 0. as a decimal float", () => {
    const toks = tokenize(`* i : 0..10\n  >i`);
    const slice = toks.slice(0, 6).map((t) => [t.type, t.value]);
    expect(slice).toEqual([
      ["STAR", "*"],
      ["IDENT", "i"],
      ["COLON", ":"],
      ["NUMBER", "0"],
      ["DOT_DOT", ".."],
      ["NUMBER", "10"],
    ]);
  });
});
