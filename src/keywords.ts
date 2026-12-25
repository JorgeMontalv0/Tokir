/** Words that cannot name anything in the strict modules Tokir generates */
const RESERVED = new Set(
  (
    "arguments await break case catch class const continue debugger default delete do else enum eval " +
    "export extends false finally for function if implements import in instanceof interface let new " +
    "null package private protected public return static super switch this throw true try typeof " +
    "undefined var void while with yield"
  ).split(" "),
);

/** Reserved words that are also values, so an expression may read them */
const VALUES = new Set(["arguments", "eval", "this", "undefined"]);

/** JavaScript operators that Tokir writes as a call: `typeof(x)` */
const UNARY = new Set(["delete", "typeof", "void"]);

const ASSIGN = "write 'name = value'; Tokir picks const or let";
const DECLARE_TYPE = "write '#Name' with its fields below";
const COMPARE = "write '? x == 1' and ':? x == 2'";
const GUARD = "write 'x = call() ! ^\"message\"'";
const ALONE = "use it on its own, as a statement inside a loop";

/** What to write instead. A model learns the language from these messages as much as from its rules. */
const INSTEAD = new Map([
  ["await", "write '~promise'"],
  ["break", ALONE],
  ["case", COMPARE],
  ["catch", GUARD],
  ["class", DECLARE_TYPE],
  ["const", ASSIGN],
  ["continue", ALONE],
  ["delete", "write 'delete(object.key)'"],
  ["else", "write ':'"],
  ["export", "write '+' before what it exports"],
  ["for", "write '* item : list'"],
  ["function", "write '@name(...)', or '(x) => value' inside an expression"],
  ["if", "write '? condition'"],
  ["import", "write '<- name \"module\"'"],
  ["in", "write 'Object.hasOwn(object \"key\")'"],
  ["instanceof", "compare a field, such as 'error.name'"],
  ["interface", DECLARE_TYPE],
  ["let", ASSIGN],
  ["return", "write '<value' in a function, or only the value after '=>'"],
  ["switch", COMPARE],
  ["throw", "write '^\"message\"'"],
  ["try", GUARD],
  ["typeof", "write 'typeof(value)'"],
  ["var", ASSIGN],
  ["while", "write '* condition'"],
]);

/** Tokir's own type names, and the TypeScript ones that no interface can take */
const BUILT_IN_TYPES = new Set(
  "s n b v a any bigint boolean never number object string symbol unknown".split(" "),
);

/** What the generated code refers to: `^` and `>` need the values; `~` and `{K:V}`, the types */
const GENERATED = {
  value: new Set(["Error", "console"]),
  type: new Set(["Promise", "Record"]),
};

export function isBuiltInType(name: string): boolean {
  return BUILT_IN_TYPES.has(name);
}

/** Why `name` cannot be declared as a value or a type (an import may be both), or undefined if it can */
export function nameProblem(name: string, spaces: readonly ("value" | "type")[] = ["value"]): string | undefined {
  if (RESERVED.has(name)) return `'${name}' is reserved by JavaScript; use another name`;
  if (spaces.some((space) => GENERATED[space].has(name))) {
    return `'${name}' is used by the generated TypeScript; use another name`;
  }
  return undefined;
}

/** Why an expression cannot read `name`, or undefined if it can */
export function readProblem(name: string): string | undefined {
  if (!RESERVED.has(name) || VALUES.has(name)) return undefined;
  return `'${name}' is reserved by JavaScript, not a value; ${INSTEAD.get(name) ?? "Tokir has no form for it"}`;
}

export function isUnaryKeyword(name: string): boolean {
  return UNARY.has(name);
}
