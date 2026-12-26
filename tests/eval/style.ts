/**
 * Checks what `typescript-rules.md` asks for. Those rules are the control of the measurement: a page as
 * long as Tokir's, which the model also has to obey, about a language it already knows.
 */
import { Linter, type Rule } from "eslint";
import tseslint from "typescript-eslint";
import type { TypeProblem } from "../typecheck.js";

/** What ESLint has no rule for, or has one that does not know the syntax of TypeScript */
const layout: Rule.RuleModule = {
  create: (context) => ({
    "TSInterfaceBody > TSPropertySignature + TSPropertySignature": (field: Rule.Node) => {
      const before = context.sourceCode.getTokenBefore(field)!;
      if (before.loc.start.line === field.loc!.start.line) context.report({ node: field, message: "One field per line." });
    },
    Program: () => {
      const { sourceCode } = context;
      const inText = new Set<number>(); // the lines inside a text are not indented by the program
      for (const { type, loc } of sourceCode.ast.tokens) {
        if (type !== "Template") continue;
        for (let line = loc.start.line + 1; line <= loc.end.line; line++) inText.add(line);
      }
      sourceCode.lines.forEach((text, i) => {
        const indent = text.slice(0, text.length - text.trimStart().length);
        const isWrong = indent.includes("\t") || indent.length % 2 === 1;
        if (isWrong && indent !== text && !inText.has(i + 1)) {
          context.report({ loc: { line: i + 1, column: 0 }, message: "Indent with 2 spaces per block." });
        }
      });
      for (const token of sourceCode.ast.tokens) {
        if (token.value !== ";" || token.type !== "Punctuator") continue;
        const next = sourceCode.getTokenAfter(token);
        if (next?.loc.start.line !== token.loc.end.line) context.report({ loc: token.loc, message: "No `;` at the end of a line." });
      }
      for (const comment of sourceCode.getAllComments()) {
        if (comment.type === "Block" && comment.loc) context.report({ loc: comment.loc, message: "Write comments with `//`." });
      }
    },
  }),
};

const not = (selector: string, message: string): { selector: string; message: string } => ({ selector, message });
const method = (name: string): string => `CallExpression[callee.property.name=${name}]`;

const CONFIG: Linter.Config = {
  files: ["**/*.ts"],
  languageOptions: { parser: tseslint.parser },
  // Otherwise a comment in the program could turn the rules off
  linterOptions: { noInlineConfig: true },
  plugins: { ts: tseslint.plugin as unknown as NonNullable<Linter.Config["plugins"]>[string], own: { rules: { layout } } },
  rules: {
    "own/layout": "error",
    curly: ["error", "all"],
    "no-restricted-syntax": [
      "error",
      not("ExportNamedDeclaration[declaration!=null]", "Export in one list at the end of the file, not in front of a declaration."),
      not("ExportDefaultDeclaration", "Export in one list at the end of the file."),
      not("VariableDeclarator > ArrowFunctionExpression.init", "Write it as `function name() { ... }`: an arrow function is only an argument."),
      not("VariableDeclarator > FunctionExpression.init", "Write it as `function name() { ... }`."),
      not("SwitchStatement", "Write it with `if` and `else if`, not `switch`."),
      not("ForInStatement", "Write it with `for (const item of list)`, not `for ... in`."),
      not(method("'forEach'"), "Write it with `for (const item of list)`, not `.forEach`."),
      not(method("/^(then|catch|finally)$/"), "Write it with `await` and `try`, not `.then`, `.catch`, or `.finally`."),
    ],
    "no-ternary": "error",
    "no-throw-literal": "error",
    "no-else-return": ["error", { allowElseIf: false }],
    "no-var": "error",
    "prefer-const": ["error", { destructuring: "all" }],
    "no-plusplus": "error",
    "one-var": ["error", "never"],
    quotes: ["error", "single", { avoidEscape: true, allowTemplateLiterals: true }],
    "prefer-template": "error",
    eqeqeq: ["error", "always", { null: "ignore" }],
    // The page is about variables, parameters, and functions, not about the `T` of a generic one
    "id-length": ["error", { min: 3, properties: "never", exceptions: ["T", "K", "V"] }],
    "ts/array-type": ["error", { default: "generic" }],
    "ts/consistent-type-definitions": ["error", "interface"],
    "ts/explicit-function-return-type": ["error", { allowExpressions: true }],
    "ts/no-explicit-any": "error",
    "ts/no-non-null-assertion": "error",
    "ts/consistent-type-assertions": ["error", { assertionStyle: "never" }],
  },
};

const linter = new Linter();

/** The rules a program breaks, in order; a program that cannot be read breaks none, and `tsc` says why */
export function styleProblems(code: string): TypeProblem[] {
  const lines = code.split("\n");
  return linter
    .verify(code, [CONFIG], "program.ts")
    .filter(({ fatal, severity }) => !fatal && severity === 2) // a warning is about ESLint, not about the program
    .map(({ message, line }) => ({ message, line, text: lines[line - 1]!.trim() }));
}
