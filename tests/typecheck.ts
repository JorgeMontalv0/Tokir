import ts from "typescript";

const CONSOLE_DTS =
  "declare const console: { log(...args: unknown[]): void; error(...args: unknown[]): void };\n";

const libCache = new Map<string, ts.SourceFile | undefined>();

export interface TypeProblem {
  message: string;
  /** 1-indexed line of the code, and its text; missing when the problem is not in one place */
  line?: number;
  text?: string;
}

/** What strict `tsc` says about a module. `ambient` declares names the module expects. */
export function checkTypes(code: string, ambient = ""): { problems: TypeProblem[]; exported: string[] } {
  const files = new Map([
    ["/main.ts", code],
    ["/ambient.d.ts", CONSOLE_DTS + ambient],
  ]);
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleDetection: ts.ModuleDetectionKind.Force,
    lib: ["lib.es2022.d.ts"],
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const readFromDisk = host.getSourceFile.bind(host);
  host.getSourceFile = (name, target) => {
    const text = files.get(name);
    if (text !== undefined) return ts.createSourceFile(name, text, target);
    if (!libCache.has(name)) libCache.set(name, readFromDisk(name, target));
    return libCache.get(name);
  };
  const program = ts.createProgram([...files.keys()], options, host);

  const problems = ts.getPreEmitDiagnostics(program).map(({ code: id, messageText, file, start }) => {
    const message = `TS${id}: ${ts.flattenDiagnosticMessageText(messageText, " ")}`;
    if (file?.fileName !== "/main.ts" || start === undefined) return { message };
    const { line } = file.getLineAndCharacterOfPosition(start);
    return { message, line: line + 1, text: code.split("\n")[line]!.trim() };
  });

  const checker = program.getTypeChecker();
  const main = checker.getSymbolAtLocation(program.getSourceFile("/main.ts")!);
  return { problems, exported: main ? checker.getExportsOfModule(main).map((one) => one.name) : [] };
}

/** Only the messages */
export function typeErrors(code: string, ambient = ""): string[] {
  return checkTypes(code, ambient).problems.map((problem) => problem.message);
}

/** The JavaScript of a module that already passed `checkTypes` */
export function toJavaScript(code: string): string {
  return ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
}
