import { analyze } from "./analyzer.js";
import type { ProgramNode } from "./ast.js";
import { generateTypeScript } from "./codegen.js";
import { parse, type ParseOptions } from "./parser.js";

export * from "./ast.js";
export * from "./errors.js";
export { tokenize, type Token, type TokenType, type TokenizeOptions } from "./lexer.js";
export { parse, type ParseOptions } from "./parser.js";
export { analyze, type AnalyzeOptions } from "./analyzer.js";
export { generateTypeScript, emitType, emitExpr } from "./codegen.js";
export { computeStats, formatStatsTable, type TokenStats } from "./stats.js";

export interface CompileResult {
  code: string;
  ast: ProgramNode;
}

export function compile(source: string, options: ParseOptions = {}): CompileResult {
  const ast = analyze(parse(source, options), { ...options, source });
  const code = generateTypeScript(ast);
  return { code, ast };
}

export function transpile(source: string, options: ParseOptions = {}): string {
  return compile(source, options).code;
}
