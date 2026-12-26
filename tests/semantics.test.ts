import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { computeStats, TokirError, transpile } from "../src/index.js";
import { run } from "./helpers.js";
import { typeErrors } from "./typecheck.js";

/** Logs printed by a program, after checking that its TypeScript is valid. */
const output = async (tokir: string) => (await run(tokir)).logs;

const expectError = (tokir: string, message: RegExp) => {
  expect(() => transpile(tokir)).toThrow(TokirError);
  expect(() => transpile(tokir)).toThrow(message);
};

describe("expressions keep their meaning", () => {
  it("keeps parentheses around a right operand of equal precedence", async () => {
    expect(
      await output(`@f(a:n b:n c:n):[n] => [a - (b - c), a / (b / c), a - (b + c), a * (b % c)]
>f(100 10 3)
>"n" + (1 + 2)
`),
    ).toEqual([[93, 30, 87, 100], "n3"]);
  });

  it("does not turn a double negation into a decrement", async () => {
    expect(await output(`@f(x:n):n => -(-x)\n>f(5)\n`)).toEqual([5]);
  });

  it("parenthesizes ?? mixed with || and &&", async () => {
    expect(
      await output(`@f(a:n? b:n c:n):[n] => [a ?? (b || c), (a ?? b) || c, a ?? b && c, a ?? b || c]
>f(null 0 5)
`),
    ).toEqual([[5, 5, 0, 5]]);
  });

  it("parenthesizes arrow functions used as operands", async () => {
    expect(
      await output(`@pick(cb:a):n
  chosen = cb ?? (() => 7)
  <chosen()
>pick(null)
`),
    ).toEqual([7]);
    expect(transpile(`f = (() => 1) ?? g\n`)).toBe(`const f = (() => 1) ?? g;\n`);
  });

  it("parenthesizes arrow bodies that start with an object literal", async () => {
    expect(await output(`f = () => { a: 1 }.a\n>f()\n`)).toEqual([1]);
  });

  it("does not let TypeScript read comparisons as type arguments", async () => {
    expect(
      await output(`@f(a:n b:n c:n d:n):[b] => [a < b c > (d - 1)]
>f(1 2 3 4)
`),
    ).toEqual([[true, false]]);
  });

  it("rejects chained comparisons", async () => {
    expectError(`@f(x:n):b => 0 < x < 10\n`, /cannot be chained/);
    expect(await output(`@f(x:n):b => 0 < x && x < 10 == true\n>f(20)\n`)).toEqual([false]);
  });

  it("parenthesizes the end of a range", async () => {
    expect(
      await output(`@f(limit:n):n
  count = 0
  * i : 0..limit || 3
    count += 1
    ? count > 10 => <-1
  <count
>f(0)
`),
    ).toEqual([3]);
  });

  it("calls methods on number literals", async () => {
    expect(await output(`>5.toFixed(1)\n`)).toEqual(["5.0"]);
  });

  it("constructs classes reached through a namespace", async () => {
    expect(await output(`d = new Intl.NumberFormat("en-US")\n>d.format(1234)\n`)).toEqual([
      "1,234",
    ]);
    expect(transpile(`x = new (pick())("k")\n`)).toBe(`const x = new (pick())("k");\n`);
  });

  it("reads <- as import only at the start of a top-level line", async () => {
    expect(
      await output(`@find(x:n):n
  ? x <-5 => <-2
  <-1
@inline():n => <-3
>find(0)
>find(-9)
>inline()
`),
    ).toEqual([-1, -2, -3]);
  });

  it("keeps the declared return type of an arrow function", () => {
    expect(transpile(`f = (i:n):s => i\n`)).toBe(`const f = (i: number): string => i;\n`);
    expect(transpile(`f = (i:n):s => ~load(i)\n`)).toBe(
      `const f = async (i: number): Promise<string> => await load(i);\n`,
    );
  });

  it("compares with null loosely, so a missing optional field counts as null", async () => {
    expect(
      await output(`#User
  email:s?
@f(user:User):[b] => [user.email == null, user.email != null]
>f({})
>f({ email: null })
>f({ email: "" })
`),
    ).toEqual([
      [true, false],
      [true, false],
      [false, true],
    ]);
  });

  it("does not mark a parameter optional when a required one follows", async () => {
    expect(await output(`@f(a:s? b:n):n => b\n>f(null 2)\n`)).toEqual([2]);
    expect(transpile(`@f(a:s b:n?)\n  >a\n`)).toContain("f(a: string, b?: number | null)");
  });
});

describe("spread (...)", () => {
  const SUM = "@sum(a:n b:n c:n):n => a * 100 + b * 10 + c\n";

  it("copies a list among other items, with or without commas", async () => {
    expect(await output("a = [1 2]\nb = [5]\n>[...a 3 ...b]\n>[0, ...a, -1, ...b]\n>[...a]\n")).toEqual([
      [1, 2, 3, 5],
      [0, 1, 2, -1, 5],
      [1, 2],
    ]);
  });

  it("makes a new list, so that the original does not change", async () => {
    expect(await output("a = [3 1 2]\n>[...a].sort((x:n y:n) => x - y)\n>a\n")).toEqual([[1, 2, 3], [3, 1, 2]]);
  });

  it("copies an object, and what comes later wins", async () => {
    expect(
      await output(`#Item
  id:n
  name:s
item:Item = { id: 1 name: "a" }
name = "b"
>{ ...item name }
>{ ...item id: 2 }
>{ extra: true ...item }
>{ ...item, ...{ id: 3 } }
`),
    ).toEqual([
      { id: 1, name: "b" },
      { id: 2, name: "a" },
      { extra: true, id: 1, name: "a" },
      { id: 3, name: "a" },
    ]);
  });

  it("passes a list as arguments", async () => {
    expect(await output("a = [4 9 2]\n>Math.max(...a)\n>Math.max(1 ...a 12)\n>new Set([...a ...a]).size\n")).toEqual([9, 12, 3]);
  });

  it("covers the whole expression after it, as in JavaScript", async () => {
    expect(
      await output(`@f(a:[n]? o:{s:n}?):a => { list: [...a ?? [7] 8] all: { ...o ?? {} z: 1 } }
>f(null null)
>f([1] { y: 2 })
`),
    ).toEqual([
      { list: [7, 8], all: { z: 1 } },
      { list: [1, 8], all: { y: 2, z: 1 } },
    ]);
    expect(transpile("b = [...a ?? [] 1]")).toBe("const b = [...(a ?? []), 1];\n");
  });

  it("separates from what is next to it the way any item does", async () => {
    expect(await output("a = [[1] [2]]\n>[...a [3]]\n>[...a[1] 3]\n")).toEqual([[[1], [2], [3]], [2, 3]]);
    expectError("a = [1]\nb = [...a -1]\n", /ambiguous/);
    expectError("a = 3\nb = [1...a]\n", /Put a space before/);
    expectError("a = [1]\nb = [...a...a]\n", /Put a space before/);
    expectError("a = { x: 1 }\nb = { y: 2...a }\n", /Put a space before/);
  });

  it("can span several lines", async () => {
    expect(await output("a = [1]\nb = [\n  ...a\n  2\n]\nc = {\n  ...{ x: 1 }\n  y: 2\n}\n>b\n>c\n")).toEqual([[1, 2], { x: 1, y: 2 }]);
  });

  it("makes the function async when what it copies is awaited", async () => {
    const { exports } = await run(`@load():[n]
  ~Promise.resolve()
  <[1 2]

+@list():[n] => [...~load() 3]
+@object():a => { ...{ first: ~load() } }
+@call():n => Math.max(...~load())
`);
    expect(await exports["list"]()).toEqual([1, 2, 3]);
    expect(await exports["object"]()).toEqual({ first: [1, 2] });
    expect(await exports["call"]()).toBe(2);
  });

  it("checks the variables inside, and the ones an arrow function reads", async () => {
    expectError("@f(on:b):[n]\n  ? on => a = [1]\n  <[...a 2]\n", /may not have a value/);
    expectError("@f(on:b):a\n  ? on => a = { x: 1 }\n  <{ ...a }\n", /may not have a value/);
    expect(await output("@f():[n]\n  a = [1]\n  a = [...a 2]\n  add = (b:[n]) => [...a ...b]\n  <add([3])\n>f()\n")).toEqual([[1, 2, 3]]);
  });

  it("runs a guard when what it copies fails", async () => {
    expect(await output(`@f(a:a):[n]
  copy = [...a] ! <[0]
  <copy
>f([1])
>f(null)
`)).toEqual([[1], [0]]);
  });

  it("is not read as type arguments", async () => {
    expect(
      await output(`${SUM}@f(a:n b:n c:n d:n):a => [...[a < b, c > (d)] a < b, c > (d)]
xs = [2 3]
>f(1 2 3 4)
>sum(1 ...xs)
`.replace("sum(1 ...xs)", "Math.max(1 ...xs)")),
    ).toEqual([[true, false, true, false], 3]);
  });

  it("works inside a string and in the condition of a block", async () => {
    expect(await output('a = [1 2]\n>"${[...a 3].length}!"\n? [...a].length == 2 => >"two"\n')).toEqual(["3!", "two"]);
  });

  it("is an error where it means nothing", () => {
    expectError("a = ...b\n", /'\.\.\.' goes only inside a list, an object, or a call/);
    expectError("a = (...b)\n", /goes only inside/);
    expectError("a = [1 + ...b]\n", /goes only inside/);
    expectError("a = { x: ...b }\n", /goes only inside/);
    expectError("a = b[...c]\n", /goes only inside/);
    expectError("@f(...a:[n]):n => a.length\n", /a function takes a list, as in/);
    expectError("f = (...a) => a\n", /a function takes a list, as in/);
    expectError("a = typeof(...b)\n", /'typeof' takes one value/);
    expectError("a = ~import(...b)\n", /'import' takes one value/);
    expectError("* i : 0...3 => >i\n", /range has two dots/);
    expectError("a = [...]\n", /Unexpected token RBRACKET/);
    expectError("a = { x: 1 ...b x: 2 }\n", /x/);
  });
});

describe("variable scope", () => {
  it("shares a variable assigned in every branch", async () => {
    const { logs, code } = await run(`@rate(tier:s):n
  ? tier == "gold" => rate = 0.2
  :? tier == "silver" => rate = 0.1
  :
    rate = 0
  <rate
>rate("gold")
>rate("silver")
>rate("none")
`);
    expect(logs).toEqual([0.2, 0.1, 0]);
    expect(code).toContain("  let rate;\n  if (");
  });

  it("ignores branches that leave the function or iteration", async () => {
    expect(
      await output(`@f(x:n):n
  ? x > 0 => y = x * 2
  : => ^"Negative"
  <y
>f(2)
* i : 0..3
  ? i == 1 => continue
  : => label = "n$i"
  >label
`),
    ).toEqual([4, "n0", "n2"]);
  });

  it("keeps type annotations on shared variables", () => {
    const code = transpile(`@f(vip:b):n
  ? vip => rate:n = 0.2
  : => rate:n = 0.1
  <rate
`);
    expect(code).toContain("  let rate: number;\n");
    expect(typeErrors(code)).toEqual([]);
    expectError(
      `@f(vip:b)
  ? vip => rate:n = 0.2
  : => rate:s = "x"
  >rate
`,
      /different types/,
    );
  });

  it("updates a shared variable from later blocks", async () => {
    expect(
      await output(`@f(vip:b):n
  ? vip => x = 1
  : => x = 2
  * i : 5..8
    x = i
  <x
>f(true)
`),
    ).toEqual([7]);
  });

  it("moves a shared variable outward when an outer block reads it", async () => {
    expect(
      await output(`@f(a:b b:b):s
  ? a
    ? b => x = "1"
    : => x = "2"
    >x
  : => x = "3"
  <x
>f(true true)
>f(true false)
>f(false false)
`),
    ).toEqual(["1", "1", "2", "2", "3"]);
  });

  it("shares variables assigned in top-level branches with functions", async () => {
    expect(
      await output(`? 1 > 0 => mode:s = "on"
: => mode:s = "off"
@show():s => mode
>show()
`),
    ).toEqual(["on"]);
  });

  it("keeps separate constants when branches do not share the value", () => {
    const code = transpile(`@f(a:b)
  ? a
    x = 1
    >x
  :
    x = "one"
    >x
`);
    expect(code).toContain("const x = 1;");
    expect(code).toContain(`const x = "one";`);
  });

  it("rejects reading a variable that may not have a value", () => {
    expectError(`@f(vip:b):n\n  ? vip => rate = 0.2\n  <rate\n`, /'rate' may not have a value/);
    expectError(`@f(xs:[n]):n\n  * x : xs\n    last = x\n  <last\n`, /'last' may not have a value/);
    expectError(`@f(xs:[n]):n\n  * x : xs => >x\n  <x\n`, /'x' may not have a value/);
    expectError(`@f(a:b)\n  ? a => n = 1\n  n += 1\n`, /'n' may not have a value/);
    expectError(`@f(a:b):a\n  ? a => n = 1\n  <() => n\n`, /'n' may not have a value/);
    expectError(`? 1 > 0 => n = 1\n@f():n => n\n`, /'n' may not have a value/);
    expectError(
      `@f(a:b):n\n  ? a\n    g = () => n\n    n = 1\n  : => n = 2\n  <n\n`,
      /'n' may not have a value/,
    );
  });

  it("rejects reading a variable before it is assigned", () => {
    expectError(`@f()\n  >x\n  x = 1\n`, /'x' is used before it is assigned/);
    expectError(`@f()\n  x = x + 1\n`, /'x' is used before it is assigned/);
    expectError(`@f()\n  x += 1\n`, /'x' has no value to update/);
  });

  it("allows an arrow function to use a variable assigned later", async () => {
    expect(await output(`f = () => later\nlater = 5\n>f()\n`)).toEqual([5]);
  });

  it("does not confuse arrow parameters with outer variables", async () => {
    expect(
      await output(`@f(xs:[n]):[n]
  ys = xs.map((x) => x + 1)
  x = 10
  <ys.concat(x)
>f([1 2])
`),
    ).toEqual([[2, 3, 10]]);
  });

  it("never overwrites a top-level name from a function by accident", async () => {
    const clobber = /'total' is already a top-level variable/;
    expectError(`total = 100\n@f()\n  total = 0\n  >total\n`, clobber);
    expectError(`@f()\n  total = 0\n  >total\ntotal = 100\n`, clobber);
    expectError(`@total():n => 1\n@f()\n  total = total()\n`, /both a function and a variable/);
    expectError(`@total():n => 1\n@f()\n  total += 1\n`, /already the name of a function/);
    expectError(`@total():n => 1\ntotal = 2\n`, /already the name of a function/);
    expectError(`<- db "./db"\n@f()\n  db = 1\n`, /already the name of an import/);

    expect(
      await output(`@sum(xs:[n]):n
  sum = 0
  * x : xs => sum += x
  <sum
>sum([1 2])
>sum([3])
`),
    ).toEqual([3, 3]);

    expect(
      await output(`total = 100
@f():n
  total:n = 0
  total += 1
  <total
>f()
>total
`),
    ).toEqual([1, 100]);
  });

  it("lets a function update a top-level variable with a compound assignment", async () => {
    const program = (fn: string, decl: string) => `${fn}${decl}bump()\nbump()\n>count\n`;
    const fn = `@bump()\n  count += 1\n`;
    expect(await output(program(fn, `count = 0\n`))).toEqual([2]);
    expect(await output(`count = 0\n${fn}bump()\n>count\n`)).toEqual([1]);
  });

  it("rejects annotating or exporting a variable that already exists", () => {
    expectError(`@f(a:b):n\n  x = 0\n  ? a => x:n = 5\n  <x\n`, /'x' already exists/);
    expectError(`x = 1\n+x = 2\n`, /export/);
  });

  it("allows reassigning a loop variable", async () => {
    expect(await output(`* x : [1, 2]\n  x = x * 10\n  >x\n`)).toEqual([10, 20]);
  });
});

describe("names", () => {
  it("rejects JavaScript keywords, which would not compile as names", async () => {
    expectError(`class = 1\n`, /'class' is reserved by JavaScript/);
    expectError(`undefined = 1\n`, /'undefined' is reserved by JavaScript/);
    expectError(`@delete()\n  >1\n`, /'delete' is reserved by JavaScript/);
    expectError(`@f(a:s default:s):s => a\n`, /line 1, col 8: 'default' is reserved by JavaScript/);
    expectError(`f = (a in) => a\n`, /line 1, col 8: 'in' is reserved by JavaScript/);
    expectError(`* var : [1] => >1\n`, /'var' is reserved by JavaScript/);
    expectError(`* x case : [1] => >x\n`, /'case' is reserved by JavaScript/);
    expectError(`* let : 0..2 => >1\n`, /'let' is reserved by JavaScript/);
    expectError(`<- { enum } "./x"\n`, /'enum' is reserved by JavaScript/);
    expectError(`#class\n  id:n\n`, /'class' is reserved by JavaScript/);

    expect(
      await output(`#T
  class:s
t:T = { class: "a" }
>t.class
`),
    ).toEqual(["a"]);
  });

  it("says what to write when a keyword is used as in JavaScript", () => {
    expectError(`f = [1].map((x) => { return x })\n`, /line 1, col 22: 'return'.*'<value'.*after '=>'/);
    expectError(`@f(x:b)\n  if(x)\n`, /'if'.*'\? condition'/);
    expectError(`@f(x:n):n\n  return(x)\n`, /'return'.*'<value'/);
    expectError(`@f(x:a):a\n  <await(x)\n`, /'await'.*'~promise'/);
    expectError(`@f(x:a):b => [x instanceof Error]\n`, /'instanceof' is reserved/);
    expectError(`xs = [1].map((x) => break)\n`, /'break'.*on its own/);
    expectError(`f = (x) => break\n`, /'break'.*on its own/);
  });

  it.each([
    [`const x = 1\n`, /col 1: 'const'.*'name = value'/],
    [`let x = 1\n`, /'let'.*'name = value'/],
    [`@f(x:n):n\n  return x\n`, /line 2, col 3: 'return'.*'<value'/],
    [`@f(x:n):n\n  if x > 1\n    <1\n  <2\n`, /'if'.*'\? condition'/],
    [`@f(x:n):n\n  if (x > 1)\n    <1\n  <2\n`, /'if'.*'\? condition'/],
    [`@f(x:b):n\n  ? x\n    <1\n  else\n    <2\n`, /line 4, col 3: 'else'.*':'/],
    [`@g():n => 1\n@f():n\n  x = await g()\n  <x\n`, /line 3, col 7: 'await'.*'~promise'/],
    [`@f()\n  throw new Error("x")\n`, /'throw'.*'\^"message"'/],
    [`@f(x:a):b => typeof x == "string"\n`, /'typeof'.*'typeof\(value\)'/],
    [`@f(xs:[n])\n  for (const x of xs)\n    >x\n`, /line 2, col 3: 'for'.*'\* item : list'/],
    [`@f()\n  while (true)\n    >1\n`, /'while'.*'\* condition'/],
    [`function f()\n  >1\n`, /'function'.*'@name/],
    [`import fs from "node:fs"\n`, /'import'.*'<- name "module"'/],
    [`export x = 1\n`, /'export'.*'\+'/],
    [`@f()\n  try\n    >1\n`, /'try'.*! \^"message"/],
    [`class A\n  x:n\n`, /'class'.*'#Name'/],
    [`@f(x:a):b => x instanceof Error\n`, /line 1, col 16: 'instanceof'/],
    [`@f(o:a):b => "k" in o\n`, /'in'.*Object\.hasOwn/],
    [`x = 1\n>"\${typeof x}"\n`, /line 2, col 5: 'typeof'/],
  ])("answers %j with the Tokir form", (source, message) => {
    expectError(source, message);
  });

  it("still reads the reserved words that are values or can be called", async () => {
    expect(await output(`x = [1].at(5)\n>typeof(x)\n>x == undefined\n>typeof(import.meta)\n`)).toEqual([
      "undefined",
      true,
      "object",
    ]);
    expect(await output(`* i : 0..5\n  ? i == 1 => continue\n  ? i == 3\n    break\n  >i\n`)).toEqual([0, 2]);
  });

  it("applies typeof to the value in parentheses, and what follows to its result", async () => {
    expect(
      await output(`name = "Ada"
>typeof(name).length
>typeof(name)[0]
>typeof(name.length).toUpperCase()
>typeof(name) + "!"
>typeof(name) == "string"
`),
    ).toEqual([6, "s", "NUMBER", "string!", true]);
    expectError(`a = 1\nb = "x"\n>typeof(a b)\n`, /line 3, col 2: 'typeof' takes one value/);
    expectError(`>typeof()\n`, /'typeof' takes one value/);
  });

  it("rejects a name declared twice in the same place", () => {
    expectError(`@f():n => 1\n@f():n => 2\n`, /line 2, col 1: 'f' is already the name of a function/);
    expectError(`<- { f } "./x"\n@f():n => 2\n`, /'f' is already the name of an import/);
    expectError(`<- a "./x"\n<- { a } "./y"\n`, /'a' is already the name of an import/);
    expectError(`@f(a:n b:n a:n):n => a\n`, /line 1, col 12: 'a' is already the name of a parameter/);
    expectError(`f = (a a) => a\n`, /line 1, col 8: 'a' is already the name of a parameter/);
    expectError(`* x x : [1] => >x\n`, /'x' is already the name of a loop variable/);
    expectError(`#T\n  a:n\n#T\n  b:n\n`, /line 3, col 1: 'T' is already the name of a struct/);
    expectError(`#T\n  a:n\n<- { T } "./x"\n`, /line 1, col 1: 'T' is already the name of an import/);
    expectError(`#T\n  a:n\n  a:s\n`, /line 3, col 3: 'a' is already the name of a field/);
    expectError(`x = { a: 1 "a": 2 }\n`, /line 1, col 12: 'a' is already the name of a field/);
  });

  it("rejects a struct named like a built-in type, which its uses would mean instead", () => {
    expectError(`#s\n  id:n\n@f(x:s):s => x\n`, /'s' is already the name of a built-in type/);
    expectError(`#string\n  id:n\n`, /'string' is already the name of a built-in type/);
  });

  it("rejects the names that the generated code relies on", async () => {
    expectError(`Error = 1\n^"x"\n`, /'Error' is used by the generated TypeScript/);
    expectError(`@Error(m:s):s => m\n`, /'Error' is used by the generated TypeScript/);
    expectError(`@f(console:a)\n  >1\n`, /'console' is used by the generated TypeScript/);
    expectError(`<- { Promise } "./x"\n`, /'Promise' is used by the generated TypeScript/);
    expectError(`#Record\n  id:n\nx:{s:n} = {}\n`, /'Record' is used by the generated TypeScript/);
    expectError(`#Promise\n  id:n\n`, /'Promise' is used by the generated TypeScript/);
    expect(await output(`#Error\n  code:n\n@f(e:Error):n => e.code\n>f({ code: 3 })\n`)).toEqual([3]);
  });

  it("lets a function, a parameter, and a struct reuse a name from another place", async () => {
    expect(
      await output(`#point
  x:n
@point(point:n):n => point
@twice(xs:[n]):[n] => xs.map((x) => x * 2)
* x : twice([point(1)]) => >x
`),
    ).toEqual([2]);
  });
});

describe("inline guards (!)", () => {
  it("accepts 0, empty strings, and false", async () => {
    expect(
      await output(`@zero():n => 0
@empty():s => ""
@no():b => false
@f():[a]
  a = zero() ! ^"Missing"
  b = empty() ! ^"Missing"
  c = no() ! ^"Missing"
  <[a b c]
>f()
`),
    ).toEqual([[0, "", false]]);
  });

  it("fires on null and undefined", async () => {
    const { exports } = await run(`+@f(xs:[n]):n
  x = xs.find((v) => v > 1) ! ^"Missing"
  <x
+@g(x:n?):s
  y = x ! <"none"
  <"got $y"
`);
    expect(exports.f([1, 2])).toBe(2);
    expect(() => exports.f([1])).toThrow("Missing");
    expect(exports.g(null)).toBe("none");
    expect(exports.g(0)).toBe("got 0");
  });

  it("on a bare call, accepts functions that return nothing", async () => {
    expect(
      await output(`@save(x:n)
  >"saved $x"
@later(x:n)
  ~save(x)
@f():s
  save(1) ! ^"SaveFailed"
  ~later(2) ! ^"SaveFailed"
  <"ok"
>~f()
`),
    ).toEqual(["saved 1", "saved 2", "ok"]);
  });

  it("on a bare call, fires on false and null", async () => {
    const { exports } = await run(`+@f(verify:a):s
  verify() ! ^"Unauthorized"
  <"ok"
`);
    expect(exports.f(() => true)).toBe("ok");
    expect(() => exports.f(() => false)).toThrow("Unauthorized");
    expect(() => exports.f(() => null)).toThrow("Unauthorized");
  });

  it("checks the new value before a typed, compound, or property assignment", async () => {
    const { exports } = await run(`+@typed(xs:[n]):n
  x:n = xs[0] ?? null ! ^"Empty"
  <x
+@sum(price:a):n
  _g1 = 1
  total = 10
  total += price() ! <-1
  <total + _g1
+@slot(next:a value:a):[a]
  slots = ["a" "b"]
  slots[next()] = value ! <slots
  <slots
`);
    expect(exports.typed([4])).toBe(4);
    expect(() => exports.typed([])).toThrow("Empty");
    expect(exports.sum(() => 5)).toBe(16);
    expect(exports.sum(() => undefined)).toBe(-1);
    let calls = 0;
    expect(exports.slot(() => calls++, "z")).toEqual(["z", "b"]);
    expect(calls).toBe(1);
    expect(exports.slot(() => 0, null)).toEqual(["a", "b"]);
  });
});

describe("inline guards (!) catch failures", () => {
  const db = {
    find: async (id: number) => {
      if (id < 0) throw new Error("connection lost");
      return id === 0 ? undefined : { id };
    },
  };

  it("reports a rejected promise as the guard error and keeps the original as cause", async () => {
    const { exports } = await run(`+@getUser(db:a id:n):a
  user = ~db.find(id) ! ^"NotFound"
  <user
`);
    await expect(exports.getUser(db, 7)).resolves.toEqual({ id: 7 });

    const missing = await exports.getUser(db, 0).catch((e: Error) => e);
    expect(missing).toMatchObject({ message: "NotFound" });
    expect(missing.cause).toBeUndefined();

    const failed = await exports.getUser(db, -1).catch((e: Error) => e);
    expect(failed).toMatchObject({ message: "NotFound", cause: { message: "connection lost" } });
  });

  it("catches synchronous exceptions", async () => {
    const { exports } = await run(`+@parse(text:s):a
  data = JSON.parse(text) ! ^"BadJson: $text"
  <data
`);
    expect(exports.parse("[1]")).toEqual([1]);
    expect(() => exports.parse("{")).toThrow("BadJson: {");
  });

  it("returns the fallback when the call fails", async () => {
    const { exports } = await run(`+@load(db:a id:n):a
  user = ~db.find(id) ! <"guest"
  <user
`);
    await expect(exports.load(db, 0)).resolves.toBe("guest");
    await expect(exports.load(db, -1)).resolves.toBe("guest");
  });

  it("on a bare call, fails only if the call fails", async () => {
    const { exports } = await run(`+@store(save:a):s
  ~save() ! ^"SaveFailed"
  <"ok"
`);
    await expect(exports.store(async () => {})).resolves.toBe("ok");
    const failed = await exports
      .store(async () => {
        throw new Error("disk full");
      })
      .catch((e: Error) => e);
    expect(failed).toMatchObject({ message: "SaveFailed", cause: { message: "disk full" } });
  });

  it("keeps the cause on custom errors and throws existing errors unchanged", async () => {
    const { exports } = await run(`+@custom(f:a):a
  x = f() ! ^new RangeError("Custom")
  <x
+@existing(f:a problem:a):a
  x = f() ! ^problem
  <x
`);
    const boom = new Error("boom");
    const fail = () => {
      throw boom;
    };
    const caught = (run: () => unknown) => {
      try {
        return run();
      } catch (error) {
        return error;
      }
    };
    const custom = caught(() => exports.custom(fail)) as Error;
    expect(custom).toBeInstanceOf(RangeError);
    expect(custom).toMatchObject({ message: "Custom", cause: boom });
    expect(caught(() => exports.custom(() => null))).toMatchObject({ message: "Custom" });
    const problem = new Error("known");
    expect(caught(() => exports.existing(fail, problem))).toBe(problem);
  });

  it("treats text joined with + as a message, not as the thrown value", async () => {
    const { exports } = await run(`+@after(id:n)
  ^"Missing user " + id
+@before(id:n)
  ^id + 1 + " is missing"
+@guarded(f:a id:n):a
  x = f() ! ^"Missing user " + id
  <x
`);
    expect(() => exports.after(7)).toThrow(new Error("Missing user 7"));
    expect(() => exports.before(7)).toThrow(new Error("8 is missing"));
    const boom = new Error("boom");
    const caught = () => {
      try {
        return exports.guarded(() => {
          throw boom;
        }, 7);
      } catch (error) {
        return error;
      }
    };
    expect(caught()).toMatchObject({ message: "Missing user 7", cause: boom });
  });

  it("does not catch errors thrown after the guarded value", async () => {
    const { exports } = await run(`+@f(xs:a):n
  first = xs.at(0) ! ^"Empty"
  <first.missing.value
`);
    expect(() => exports.f([1])).toThrow(TypeError);
  });

  it("keeps types when an arrow function uses the guarded variable", async () => {
    expect(
      await output(`@above(xs:[n] limit:n):[n]
  min = xs.find((x) => x > limit) ! <[0]
  <xs.filter((x) => x >= min)
>above([1 5 3 7] 4)
`),
    ).toEqual([[5, 7]]);
  });

  it("keeps the old value when the guard fires, and rejects reading a new one", async () => {
    expect(
      await output(`@next():s
  <JSON.parse("{")
@f():s
  current = "old"
  current = next() ! <"kept $current"
  <current
>f()
`),
    ).toEqual(["kept old"]);
    expectError(`@f():n\n  x = g() ! ^"bad $x"\n  <x\n`, /'x' is used before it is assigned/);
  });

  it("does not reuse names from the program for its temporaries", async () => {
    expect(
      await output(`_e1 = "mine"
_g2 = "too"
x = JSON.parse("1") ! ^"Bad $_e1 $_g2"
>[x _e1 _g2]
`),
    ).toEqual([[1, "mine", "too"]]);
  });

  it("checks a value that cannot fail without try/catch", () => {
    expect(transpile(`@f(x:n?):n\n  y = x ?? null ! <0\n  <y\n`)).not.toContain("try");
  });
});

describe("guards without ?", () => {
  it("compile the original spec example", async () => {
    const spec = `#User
  id:n
  name:s
  email:s?

+@greet(name:s active:b):s
  !active => ^"Inactive"
  <"Hello, $name"

@getUser(id:n):User
  user = ~db.find(id) ! ^"NotFound"
  <user
`;
    expect(
      typeErrors(
        transpile(spec),
        "declare const db: { find(id: number): Promise<{ id: number; name: string } | undefined> };",
      ),
    ).toEqual([]);

    const { exports } = await run(spec.slice(0, spec.indexOf("@getUser")));
    expect(exports.greet("Ada", true)).toBe("Hello, Ada");
    expect(() => exports.greet("Ada", false)).toThrow("Inactive");
  });

  it("accept any condition and any inline action", async () => {
    expect(
      await output(`@f(n:n ready:b xs:[n]):s
  label = "none"
  n < 0 => <"negative"
  (ready) => label = "ready"
  xs.some((x) => x > 1) => label += "+big"
  n == 0 && !ready => >"idle"
  <label
>f(-1 true [])
>f(0 false [])
>f(1 true [2])
* i : 0..3
  i == 1 => continue
  >i
`),
    ).toEqual(["negative", "idle", "none", "ready+big", 0, 2]);
  });

  it("match the ? form exactly", () => {
    const body = (prefix: string) => `@f(a:b)\n  ${prefix}a => >"x"\n`;
    expect(transpile(body(""))).toBe(transpile(body("? ")));
  });

  it("need ? to add an else branch", () => {
    expectError(`@f(a:b)\n  a => >1\n  : => >2\n`, /needs a '\?' conditional/);
    expectError(`@f(a:b)\n  a => >1\n  :? !a => >2\n`, /needs a '\?' conditional/);
  });
});

describe("ambiguous source is rejected", () => {
  it('rejects "$name.prop" and "$name[i]"', async () => {
    expectError(`x = "Hi $user.name"\n`, /\$\{user\.name\}/);
    expectError(`x = "Hi $user?.name"\n`, /ambiguous/);
    expectError(`x = "Hi $users[0]"\n`, /ambiguous/);
    expect(
      await output(`user = { name: "Ada" }
n = 3
>"\${user.name} has $n. Done? [$n] $n..."
`),
    ).toEqual(["Ada has 3. Done? [3] 3..."]);
  });

  it("rejects a minus that could be a subtraction or a negative item", async () => {
    for (const source of [
      `x = add(a -b)\n`,
      `x = [1 -2]\n`,
      `x = [\n  1\n  -2\n]\n`,
      `x = xs.map((n) => n -1)\n`,
    ]) {
      expectError(source, /ambiguous/);
    }
    expect(
      await output(`@add(a:n b:n):n => a + b
a = 5
>[add(a, -2) add(-1 a - 1) add((a -1) 0) a-1]
>a -1
`),
    ).toEqual([[3, 3, 4, 4], 4]);
  });

  it("rejects a number that runs into letters, which would be read as two items", async () => {
    expectError(`n = 3\n>[2n]\n`, /write '2 \* n' to multiply/);
    expectError(`>[1_000 2_000]\n`, /write '1000'/);
    expectError(`@wait(ms:n):n => ms\n>wait(1e3)\n`, /write '1000'/);
    expectError(`x = 2.5e3\n`, /write '2500'/);
    expectError(`x = [1e-3]\n`, /write '0\.001'/);
    expectError(`x10 = 7\n>[0x10]\n`, /write '16'/);
    expectError(`x = 1e400\n`, /not a number/);
    expectError(`x = 007\n`, /write '7'/);
    expectError(`n = 3\n>"\${[2n]}"\n`, /line 2, col 6/);
    expect(await output(`x1 = 2\n>[1 2.5 x1 0]\n* i : 0..2 => >i\n`)).toEqual([[1, 2.5, 2, 0], 0, 1]);
  });

  it("rejects unknown letter escapes in strings", () => {
    expectError(`x = "\\u00e9"\n`, /Unknown escape/);
    expect(transpile(`x = "\\"\\\\\\n\\$a"\n`)).toBe(`const x = "\\"\\\\\\n$a";\n`);
  });

  it("reads a parenthesized condition as a condition, not an arrow function", async () => {
    expect(
      await output(`@say(x:s)
  >x
@f(ready:b)
  ? (ready) => say("go")
  : => say("wait")
f(true)
f(false)
`),
    ).toEqual(["go", "wait"]);
  });
});

describe("token stats", () => {
  it("does not mistake // inside strings for a comment", () => {
    const tokir = `@f(id:n):s => "https://example.com/users/$id/orders" // note\n`;
    const noComment = tokir.replace(" // note", "");
    const ts = transpile(tokir);
    const stats = computeStats(tokir, ts);
    expect(stats.tokirChars).toBe(noComment.trim().length);
    expect(stats.tsChars).toBe(ts.trim().length);

    const nested = `x = "a \${f("http://b.c")} d"\n`;
    expect(computeStats(nested, nested).tokirChars).toBe(nested.trim().length);
  });
});

describe("examples", () => {
  it("compile to TypeScript that passes strict tsc", () => {
    const compile = (name: string) => transpile(fs.readFileSync(`examples/${name}.tkr`, "utf8"));
    expect(typeErrors(compile("order-processor"))).toEqual([]);
    expect(
      typeErrors(
        compile("user-service"),
        "declare const db: { find(id: number): Promise<{ id: number; name: string } | undefined> };",
      ),
    ).toEqual([]);
  });
});
