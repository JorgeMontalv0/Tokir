import type {
  BinaryExprNode,
  ExprNode,
  FunctionDeclNode,
  GuardActionNode,
  GuardTemps,
  ImportDeclNode,
  ListItemNode,
  ProgramNode,
  SpreadNode,
  StatementNode,
  StructDeclNode,
  TopLevelNode,
  TypeNode,
} from "./ast.js";
import { isUnaryKeyword } from "./keywords.js";

const INDENT = "  ";

const OP_PRECEDENCE: Record<BinaryExprNode["operator"], number> = {
  "??": 1,
  "||": 2,
  "&&": 3,
  "==": 4,
  "!=": 4,
  "<": 5,
  "<=": 5,
  ">": 5,
  ">=": 5,
  "+": 6,
  "-": 6,
  "*": 7,
  "/": 7,
  "%": 7,
};

export function generateTypeScript(program: ProgramNode): string {
  const chunks: string[] = [];

  for (let i = 0; i < program.body.length; i++) {
    const node = program.body[i]!;
    const prev = i > 0 ? program.body[i - 1] : undefined;

    if (prev && shouldInsertBlankLine(prev, node)) {
      chunks.push("");
    }

    chunks.push(emitTopLevel(node));
  }

  const out = chunks.join("\n").trimEnd();
  return out.length > 0 ? `${out}\n` : "";
}

function shouldInsertBlankLine(prev: TopLevelNode, curr: TopLevelNode): boolean {
  if (prev.kind === "ImportDecl" && curr.kind === "ImportDecl") {
    return false;
  }
  if (
    prev.kind !== "ImportDecl" &&
    prev.kind !== "StructDecl" &&
    prev.kind !== "FunctionDecl" &&
    curr.kind !== "ImportDecl" &&
    curr.kind !== "StructDecl" &&
    curr.kind !== "FunctionDecl"
  ) {
    return false;
  }
  return true;
}

function emitTopLevel(node: TopLevelNode): string {
  switch (node.kind) {
    case "ImportDecl":
      return emitImport(node);
    case "StructDecl":
      return emitStruct(node);
    case "FunctionDecl":
      return emitFunction(node);
    default:
      return emitStatement(node, 0);
  }
}

function emitImport(node: ImportDeclNode): string {
  const parts: string[] = [];
  if (node.defaultImport) {
    parts.push(node.defaultImport);
  }
  if (node.namedImports.length > 0) {
    parts.push(`{ ${node.namedImports.join(", ")} }`);
  }
  return `import ${parts.join(", ")} from ${JSON.stringify(node.source)};`;
}

function emitStruct(node: StructDeclNode): string {
  const prefix = node.exported ? "export interface" : "interface";
  const lines: string[] = [`${prefix} ${node.name} {`];

  for (const field of node.fields) {
    const opt = field.optional ? "?" : "";
    lines.push(`${INDENT}${field.name}${opt}: ${emitType(field.typeAnnotation)};`);
  }

  lines.push("}");
  return lines.join("\n");
}

function emitFunction(node: FunctionDeclNode): string {
  const exportPrefix = node.exported ? "export " : "";
  const asyncPrefix = node.isAsync ? "async " : "";
  const lastRequired = node.params.map((p) => p.optional).lastIndexOf(false);
  const params = node.params
    .map((p, i) => {
      const type = emitType(p.typeAnnotation);
      if (!p.optional) return `${p.name}: ${type}`;
      // TypeScript only allows `?` on trailing parameters
      return i > lastRequired ? `${p.name}?: ${type}` : `${p.name}: ${type} | undefined`;
    })
    .join(", ");

  const retTypeStr = emitReturnType(node.returnType, node.isAsync);

  const lines: string[] = [
    `${exportPrefix}${asyncPrefix}function ${node.name}(${params}): ${retTypeStr} {`,
  ];

  for (const stmt of node.body) {
    lines.push(emitStatement(stmt, 1));
  }

  lines.push("}");
  return lines.join("\n");
}

function emitReturnType(type: TypeNode, isAsync: boolean | undefined): string {
  const typeStr = emitType(type);
  const isPromise = type.kind === "NamedType" && type.name === "Promise";
  return isAsync && !isPromise ? `Promise<${typeStr}>` : typeStr;
}

export function emitType(type: TypeNode): string {
  switch (type.kind) {
    case "PrimitiveType":
      switch (type.name) {
        case "s":
          return "string";
        case "n":
          return "number";
        case "b":
          return "boolean";
        case "v":
          return "void";
        case "a":
          return "any";
      }
      break;

    case "NamedType": {
      if (type.typeArgs && type.typeArgs.length > 0) {
        return `${type.name}<${type.typeArgs.map(emitType).join(", ")}>`;
      }
      return type.name;
    }

    case "ArrayType": {
      const inner = emitType(type.elementType);
      if (
        type.elementType.kind === "NullableType" ||
        type.elementType.kind === "UnionType"
      ) {
        return `(${inner})[]`;
      }
      return `${inner}[]`;
    }

    case "RecordType":
      return `Record<${emitType(type.keyType)}, ${emitType(type.valueType)}>`;

    case "NullableType":
      return `${emitType(type.inner)} | null`;

    case "UnionType":
      return type.types.map(emitType).join(" | ");
  }
}

function emitStatement(stmt: StatementNode, depth: number): string {
  const code = emitStatementBody(stmt, depth);
  if (!("hoisted" in stmt) || !stmt.hoisted) return code;

  const pad = INDENT.repeat(depth);
  const decls = stmt.hoisted.map(({ name, typeAnnotation }) => {
    const typeStr = typeAnnotation ? `: ${emitType(typeAnnotation)}` : "";
    return `${pad}let ${name}${typeStr};`;
  });
  return [...decls, code].join("\n");
}

// eslint-disable-next-line sonarjs/cognitive-complexity -- a switch with one case per kind of statement
function emitStatementBody(stmt: StatementNode, depth: number): string {
  const pad = INDENT.repeat(depth);

  switch (stmt.kind) {
    case "VarAssignStmt": {
      const exportPrefix = stmt.exported ? "export " : "";
      const isDecl = stmt.bindingKind === "const" || stmt.bindingKind === "let";
      const keyword = isDecl ? `${stmt.bindingKind} ` : "";
      const targetStr = emitExpr(stmt.target);
      const typeStr =
        isDecl && stmt.typeAnnotation ? `: ${emitType(stmt.typeAnnotation)}` : "";
      const emitAssign = (value: string) =>
        `${pad}${exportPrefix}${keyword}${targetStr}${typeStr} ${stmt.operator} ${value};`;

      const valStr = emitExpr(stmt.value);
      if (!stmt.guard) return emitAssign(valStr);

      if (stmt.guardTemps) {
        const temp = stmt.guardTemps.value;
        return [
          emitGuardedValue(stmt.guardTemps, "", valStr, stmt.guard, depth),
          emitGuard(`${temp} == null`, stmt.guard, depth),
          emitAssign(temp),
        ].join("\n");
      }
      return [emitAssign(valStr), emitGuard(`${targetStr} == null`, stmt.guard, depth)].join("\n");
    }

    case "ReturnStmt":
      if (!stmt.value) return `${pad}return;`;
      return `${pad}return ${emitExpr(stmt.value)};`;

    case "ThrowStmt":
      return `${pad}${formatThrow(stmt.value)}`;

    case "OutputStmt": {
      const fn = stmt.level === "error" ? "console.error" : "console.log";
      return `${pad}${fn}(${emitExpr(stmt.value)});`;
    }

    case "ExprStmt": {
      const exprStr = emitExpr(stmt.expression);
      if (stmt.guard) {
        // Nothing reads the value, so `undefined` means "returned nothing", not failure
        const temps = stmt.guardTemps ?? { value: "_g1", error: "_e1" };
        const temp = temps.value;
        return [
          emitGuardedValue(temps, ": unknown", exprStr, stmt.guard, depth),
          emitGuard(`${temp} === false || ${temp} === null`, stmt.guard, depth),
        ].join("\n");
      }
      return `${pad}${parenthesizeLeadingBrace(exprStr)};`;
    }

    case "IfStmt": {
      const lines: string[] = [];
      lines.push(`${pad}if (${emitExpr(stmt.condition)}) {`);
      for (const s of stmt.thenBody) {
        lines.push(emitStatement(s, depth + 1));
      }

      for (const branch of stmt.elseIfBranches) {
        lines.push(`${pad}} else if (${emitExpr(branch.condition)}) {`);
        for (const s of branch.body) {
          lines.push(emitStatement(s, depth + 1));
        }
      }

      if (stmt.elseBody) {
        lines.push(`${pad}} else {`);
        for (const s of stmt.elseBody) {
          lines.push(emitStatement(s, depth + 1));
        }
      }

      lines.push(`${pad}}`);
      return lines.join("\n");
    }

    case "ForOfStmt": {
      const lines: string[] = [];
      const iterStr = needsParensForPostfix(stmt.iterable)
        ? `(${emitExpr(stmt.iterable)})`
        : emitExpr(stmt.iterable);

      const keyword = stmt.isReassigned ? "let" : "const";
      if (stmt.indexName) {
        lines.push(
          `${pad}for (${keyword} [${stmt.indexName}, ${stmt.itemName}] of ${iterStr}.entries()) {`,
        );
      } else {
        lines.push(`${pad}for (${keyword} ${stmt.itemName} of ${emitExpr(stmt.iterable)}) {`);
      }

      for (const s of stmt.body) {
        lines.push(emitStatement(s, depth + 1));
      }
      lines.push(`${pad}}`);
      return lines.join("\n");
    }

    case "ForRangeStmt": {
      const v = stmt.varName;
      const lines: string[] = [
        `${pad}for (let ${v} = ${emitExpr(stmt.start)}; ${v} < ${emitOperand(stmt.end, "<", "right")}; ${v}++) {`,
      ];
      for (const s of stmt.body) {
        lines.push(emitStatement(s, depth + 1));
      }
      lines.push(`${pad}}`);
      return lines.join("\n");
    }

    case "WhileStmt": {
      const lines: string[] = [`${pad}while (${emitExpr(stmt.condition)}) {`];
      for (const s of stmt.body) {
        lines.push(emitStatement(s, depth + 1));
      }
      lines.push(`${pad}}`);
      return lines.join("\n");
    }
  }
}

/** Stores the guarded value in its temporary, running the guard action if that throws */
function emitGuardedValue(
  temps: GuardTemps,
  typeStr: string,
  value: string,
  guard: GuardActionNode,
  depth: number,
): string {
  const pad = INDENT.repeat(depth);
  if (!temps.error) return `${pad}const ${temps.value}${typeStr} = ${value};`;

  const catchParam = throwsNewError(guard) ? ` (${temps.error})` : "";
  return [
    `${pad}let ${temps.value}${typeStr};`,
    `${pad}try {`,
    `${pad}${INDENT}${temps.value} = ${value};`,
    `${pad}} catch${catchParam} {`,
    emitGuardAction(guard, depth + 1, temps.error),
    `${pad}}`,
  ].join("\n");
}

/** True if the guard creates its own error, which can then carry the caught one as `cause` */
function throwsNewError(guard: GuardActionNode): boolean {
  return (
    guard.kind === "ThrowStmt" && (isMessage(guard.value) || guard.value.kind === "NewExpr")
  );
}

/** True if the value is certainly text: `+` with a text on either side is text too */
function isMessage(value: ExprNode): boolean {
  if (value.kind === "BinaryExpr") {
    return value.operator === "+" && (isMessage(value.left) || isMessage(value.right));
  }
  return value.kind === "StringLiteral" || value.kind === "TemplateString";
}

function emitGuard(failed: string, guard: GuardActionNode, depth: number): string {
  const pad = INDENT.repeat(depth);
  return [`${pad}if (${failed}) {`, emitGuardAction(guard, depth + 1), `${pad}}`].join("\n");
}

function emitGuardAction(guard: GuardActionNode, depth: number, cause?: string): string {
  const pad = INDENT.repeat(depth);
  if (guard.kind === "ReturnStmt") {
    return guard.value ? `${pad}return ${emitExpr(guard.value)};` : `${pad}return;`;
  }
  return `${pad}${formatThrow(guard.value, cause)}`;
}

function formatThrow(value: ExprNode, cause?: string): string {
  if (isMessage(value)) {
    return `throw new Error(${emitExpr(value)}${cause ? `, { cause: ${cause} }` : ""});`;
  }
  if (cause && value.kind === "NewExpr") {
    return `throw Object.assign(${emitExpr(value)}, { cause: ${cause} });`;
  }
  return `throw ${emitExpr(value)};`;
}

function needsParensForUnary(expr: ExprNode): boolean {
  return (
    expr.kind === "BinaryExpr" ||
    expr.kind === "AwaitExpr" ||
    expr.kind === "ArrowFnExpr"
  );
}

/** A leading `{` would be read as a block instead of an object literal */
function parenthesizeLeadingBrace(code: string): string {
  return code.startsWith("{") ? `(${code})` : code;
}

function isNullish(expr: ExprNode): boolean {
  return (
    expr.kind === "NullLiteral" || (expr.kind === "Identifier" && expr.name === "undefined")
  );
}

function emitOperand(
  expr: ExprNode,
  parentOp: BinaryExprNode["operator"],
  side: "left" | "right",
): string {
  return operandNeedsParens(expr, parentOp, side) ? `(${emitExpr(expr)})` : emitExpr(expr);
}

function operandNeedsParens(
  expr: ExprNode,
  parentOp: BinaryExprNode["operator"],
  side: "left" | "right",
): boolean {
  if (expr.kind === "AwaitExpr" || expr.kind === "ArrowFnExpr") return true;
  if (expr.kind !== "BinaryExpr") return false;

  const childOp = expr.operator;
  const isLogical = (op: string) => op === "||" || op === "&&";
  // JavaScript rejects `??` next to `||` or `&&` without parentheses
  if (parentOp === "??" && isLogical(childOp)) return true;

  const childPrec = OP_PRECEDENCE[childOp];
  const parentPrec = OP_PRECEDENCE[parentOp];
  if (childPrec !== parentPrec) return childPrec < parentPrec;
  // Same precedence groups to the left; only logical operators can regroup freely
  return side === "right" && !isLogical(parentOp) && parentOp !== "??";
}

/** An operation goes in parentheses, so that where it ends is as clear as in Tokir */
function emitSpread({ argument }: SpreadNode): string {
  return argument.kind === "BinaryExpr" ? `...(${emitExpr(argument)})` : `...${emitExpr(argument)}`;
}

function emitList(items: ListItemNode[]): string {
  const parts = items.map((item) => (item.kind === "Spread" ? emitSpread(item) : emitExpr(item)));
  // TypeScript reads `a < b, c > (d)` as a call with type arguments
  const opensAt = parts.findIndex((p) => p.includes(" < "));
  const looksGeneric =
    opensAt >= 0 && parts.slice(opensAt + 1).some((p) => / > [(`]/.test(p));
  return parts
    .map((p, i) => (looksGeneric && items[i]!.kind === "BinaryExpr" ? `(${p})` : p))
    .join(", ");
}

/** `new f().X()` would construct `f`, so a callee that contains a call needs parentheses */
function isPlainCallee(expr: ExprNode): boolean {
  return (
    expr.kind === "Identifier" || (expr.kind === "MemberExpr" && isPlainCallee(expr.object))
  );
}

function needsParensForPostfix(expr: ExprNode): boolean {
  // `typeof(x).y` would be the type of `x.y`
  if (expr.kind === "CallExpr" && expr.callee.kind === "Identifier" && isUnaryKeyword(expr.callee.name)) {
    return true;
  }
  return (
    expr.kind === "NumberLiteral" ||
    expr.kind === "BinaryExpr" ||
    expr.kind === "UnaryExpr" ||
    expr.kind === "AwaitExpr" ||
    expr.kind === "ArrowFnExpr"
  );
}

export function emitExpr(expr: ExprNode): string {
  switch (expr.kind) {
    case "Identifier":
      return expr.name;

    case "NumberLiteral":
      return expr.raw;

    case "BooleanLiteral":
      return expr.value ? "true" : "false";

    case "NullLiteral":
      return "null";

    case "StringLiteral":
      return JSON.stringify(expr.value);

    case "TemplateString": {
      const chunks = expr.parts.map((part) => {
        if (part.kind === "text") {
          return escapeTemplateText(part.value);
        }
        return `\${${part.expr ? emitExpr(part.expr) : part.exprSource}}`;
      });
      return `\`${chunks.join("")}\``;
    }

    case "ArrayLiteral":
      return `[${emitList(expr.elements)}]`;

    case "ObjectLiteral": {
      if (expr.properties.length === 0) return "{}";
      const props = expr.properties.map((p) => {
        if (p.kind === "Spread") return emitSpread(p);
        const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(p.key)
          ? p.key
          : JSON.stringify(p.key);
        if (p.shorthand && safeKey === p.key) {
          return p.key;
        }
        return `${safeKey}: ${emitExpr(p.value)}`;
      });
      return `{ ${props.join(", ")} }`;
    }

    case "UnaryExpr": {
      const isDoubleMinus =
        expr.operator === "-" &&
        expr.argument.kind === "UnaryExpr" &&
        expr.argument.operator === "-";
      const arg = needsParensForUnary(expr.argument) || isDoubleMinus
        ? `(${emitExpr(expr.argument)})`
        : emitExpr(expr.argument);
      return `${expr.operator}${arg}`;
    }

    case "AwaitExpr": {
      const arg =
        expr.argument.kind === "BinaryExpr" || expr.argument.kind === "ArrowFnExpr"
          ? `(${emitExpr(expr.argument)})`
          : emitExpr(expr.argument);
      return `await ${arg}`;
    }

    case "BinaryExpr": {
      const { operator, left, right } = expr;
      let tsOp: string = operator;
      if (operator === "==" || operator === "!=") {
        // `T?` allows both null and undefined, so a null check must match either one
        const isNullCheck = isNullish(left) || isNullish(right);
        tsOp = isNullCheck ? operator : `${operator}=`;
      }
      return `${emitOperand(left, operator, "left")} ${tsOp} ${emitOperand(right, operator, "right")}`;
    }

    case "CallExpr": {
      const calleeStr = needsParensForPostfix(expr.callee)
        ? `(${emitExpr(expr.callee)})`
        : emitExpr(expr.callee);
      return `${calleeStr}(${emitList(expr.args)})`;
    }

    case "NewExpr": {
      const calleeStr = isPlainCallee(expr.callee)
        ? emitExpr(expr.callee)
        : `(${emitExpr(expr.callee)})`;
      return `new ${calleeStr}(${emitList(expr.args)})`;
    }

    case "MemberExpr": {
      const objStr = needsParensForPostfix(expr.object)
        ? `(${emitExpr(expr.object)})`
        : emitExpr(expr.object);
      const accessor = expr.optional ? "?." : ".";
      return `${objStr}${accessor}${expr.property}`;
    }

    case "IndexExpr": {
      const objStr = needsParensForPostfix(expr.object)
        ? `(${emitExpr(expr.object)})`
        : emitExpr(expr.object);
      return `${objStr}[${emitExpr(expr.index)}]`;
    }

    case "ArrowFnExpr": {
      const asyncPrefix = expr.isAsync ? "async " : "";
      const params = expr.params
        .map((p) =>
          p.typeAnnotation ? `${p.name}: ${emitType(p.typeAnnotation)}` : p.name,
        )
        .join(", ");
      const returnType = expr.returnType
        ? `: ${emitReturnType(expr.returnType, expr.isAsync)}`
        : "";
      const bodyStr = parenthesizeLeadingBrace(emitExpr(expr.body));
      return `${asyncPrefix}(${params})${returnType} => ${bodyStr}`;
    }
  }
}

function escapeTemplateText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}
