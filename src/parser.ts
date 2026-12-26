import type {
  ArrayLiteralNode,
  ArrowFnExprNode,
  BinaryExprNode,
  ElseIfBranch,
  ExprNode,
  FunctionDeclNode,
  GuardActionNode,
  IfStmtNode,
  ImportDeclNode,
  ListItemNode,
  ObjectLiteralNode,
  OutputStmtNode,
  ParamNode,
  ProgramNode,
  ReturnStmtNode,
  SpreadNode,
  StatementNode,
  StructDeclNode,
  StructFieldNode,
  TemplatePart,
  ThrowStmtNode,
  TopLevelNode,
  TypeNode,
} from "./ast.js";
import { TokirError, type SourceLocation } from "./errors.js";
import { isUnaryKeyword, nameProblem, readProblem } from "./keywords.js";
import { tokenize, type Token, type TokenType } from "./lexer.js";

const ASSIGN_OPS: ReadonlySet<TokenType> = new Set(["EQ", "PLUS_EQ", "MINUS_EQ", "STAR_EQ", "SLASH_EQ"]);

export interface ParseOptions {
  filePath?: string;
}

const SPREAD_USE =
  "'...' goes only inside a list, an object, or a call, as in '[...items 1]'; a function takes a list, as in '(items:[n])'";

const OPENS_ITEM: ReadonlySet<TokenType> = new Set(["LBRACKET", "LPAREN", "LBRACE", "COMMA"]);

const PRIMITIVE_TYPES = new Set(["s", "n", "b", "v", "a"]);

const BINARY_PRECEDENCE: Partial<Record<TokenType, number>> = {
  QUESTION_QUESTION: 1,
  OR_OR: 2,
  AND_AND: 3,
  EQ_EQ: 4,
  BANG_EQ: 4,
  LT: 5,
  LT_EQ: 5,
  GT: 5,
  GT_EQ: 5,
  PLUS: 6,
  MINUS: 6,
  STAR: 7,
  SLASH: 7,
  PERCENT: 7,
};

const ORDER_OPS = new Set<TokenType>(["LT", "LT_EQ", "GT", "GT_EQ"]);

function isComparison(expr: ExprNode): boolean {
  return (
    expr.kind === "BinaryExpr" && ["<", "<=", ">", ">=", "==", "!="].includes(expr.operator)
  );
}

function tokenToBinaryOp(type: TokenType): BinaryExprNode["operator"] {
  switch (type) {
    case "PLUS":
      return "+";
    case "MINUS":
      return "-";
    case "STAR":
      return "*";
    case "SLASH":
      return "/";
    case "PERCENT":
      return "%";
    case "EQ_EQ":
      return "==";
    case "BANG_EQ":
      return "!=";
    case "LT":
      return "<";
    case "LT_EQ":
      return "<=";
    case "GT":
      return ">";
    case "GT_EQ":
      return ">=";
    case "AND_AND":
      return "&&";
    case "OR_OR":
      return "||";
    case "QUESTION_QUESTION":
      return "??";
    default:
      throw new Error(`Internal error: unmapped binary token ${type}`);
  }
}

class Parser {
  private readonly tokens: Token[];
  private readonly source: string;
  private readonly filePath?: string;
  private pos = 0;
  /** False where `(x) =>` is a condition followed by an inline action, as in `?` and `*` */
  private allowArrow = true;
  /** True inside space-separated arguments and array items */
  private inList = false;

  constructor(tokens: Token[], source: string, filePath?: string) {
    this.tokens = tokens;
    this.source = source;
    this.filePath = filePath;
  }

  private peek(offset = 0): Token {
    return (
      this.tokens[this.pos + offset] ??
      this.tokens[this.tokens.length - 1]!
    );
  }

  private prev(): Token {
    return this.tokens[Math.max(0, this.pos - 1)]!;
  }

  private check(type: TokenType, offset = 0): boolean {
    return this.peek(offset).type === type;
  }

  private match(...types: TokenType[]): Token | undefined {
    const cur = this.peek();
    if (types.includes(cur.type)) {
      this.pos++;
      return cur;
    }
    return undefined;
  }

  private expect(type: TokenType, message?: string): Token {
    const cur = this.peek();
    if (cur.type === type) {
      this.pos++;
      return cur;
    }
    throw new TokirError(
      message ?? `Expected ${type}, got ${cur.type}${cur.value ? ` ('${cur.value}')` : ""}`,
      cur.loc,
      this.source,
      this.filePath,
    );
  }

  private err(message: string, loc?: SourceLocation): never {
    throw new TokirError(
      message,
      loc ?? this.peek().loc,
      this.source,
      this.filePath,
    );
  }

  private skipNewlines(): void {
    while (this.check("NEWLINE")) {
      this.pos++;
    }
  }

  private consumeStatementEnd(): void {
    if (this.check("NEWLINE")) {
      this.pos++;
      return;
    }
    if (this.check("DEDENT") || this.check("EOF")) {
      return;
    }
    this.err(
      `Expected end of line, got ${this.peek().type}${this.peek().value ? ` ('${this.peek().value}')` : ""}`,
    );
  }

  /** True if `next` immediately touches `prev` with no whitespace in between */
  private isAdjacent(prevToken: Token, nextToken: Token): boolean {
    return prevToken.endOffset === nextToken.loc.offset;
  }

  private withContext<T>(allowArrow: boolean, inList: boolean, parse: () => T): T {
    const saved = { allowArrow: this.allowArrow, inList: this.inList };
    this.allowArrow = allowArrow;
    this.inList = inList;
    try {
      return parse();
    } finally {
      this.allowArrow = saved.allowArrow;
      this.inList = saved.inList;
    }
  }

  /** Expression that may be followed by `=>` and an inline action */
  private parseHeaderExpr(): ExprNode {
    return this.withContext(false, false, () => this.parseExpression());
  }

  /** Expression enclosed by its own delimiters, such as `(...)` or `[i]` */
  private parseEnclosedExpr(): ExprNode {
    return this.withContext(true, false, () => this.parseExpression());
  }

  // ─── Program & Top-Level ──────────────────────────────────────────────────

  public parseProgram(): ProgramNode {
    const startLoc = this.peek().loc;
    const body: TopLevelNode[] = [];

    this.skipNewlines();
    while (!this.check("EOF")) {
      body.push(this.parseTopLevel());
      this.skipNewlines();
    }

    return {
      kind: "Program",
      body,
      loc: startLoc,
    };
  }

  private parseTopLevel(): TopLevelNode {
    if (this.check("LEFT_ARROW")) {
      return this.parseImportDecl();
    }

    if (this.check("PLUS")) {
      const plusTok = this.peek();
      const next = this.peek(1);
      if (next.type === "HASH") {
        this.pos++; // consume +
        return this.parseStructDecl(true, plusTok.loc);
      }
      if (next.type === "AT") {
        this.pos++; // consume +
        return this.parseFunctionDecl(true, plusTok.loc);
      }
      if (next.type === "IDENT") {
        this.pos++; // consume +
        const stmt = this.parseStatement();
        if (stmt.kind !== "VarAssignStmt") {
          this.err("Expected variable assignment after export prefix '+'", plusTok.loc);
        }
        stmt.exported = true;
        return stmt;
      }
    }

    if (this.check("HASH")) {
      return this.parseStructDecl(false);
    }

    if (this.check("AT")) {
      return this.parseFunctionDecl(false);
    }

    return this.parseStatement();
  }

  // ─── Imports: <- db "./db" | <- { db logger } "./infra" ──────────────────

  private parseImportDecl(): ImportDeclNode {
    const startTok = this.expect("LEFT_ARROW");
    let defaultImport: string | undefined;
    const namedImports: string[] = [];

    if (this.check("IDENT")) {
      defaultImport = this.expect("IDENT").value;
      this.match("COMMA");
    }

    if (this.match("LBRACE")) {
      while (!this.check("RBRACE") && !this.check("EOF")) {
        const id = this.expect("IDENT", "Expected identifier in import list");
        namedImports.push(id.value);
        this.match("COMMA");
      }
      this.expect("RBRACE", "Expected '}' after named imports");
    }

    if (!defaultImport && namedImports.length === 0) {
      this.err("Expected import identifier or '{ ... }' after '<-'", startTok.loc);
    }

    const srcTok = this.expect("STRING", "Expected module path string in import");
    this.consumeStatementEnd();

    return {
      kind: "ImportDecl",
      defaultImport,
      namedImports,
      source: srcTok.value,
      loc: startTok.loc,
    };
  }

  // ─── Structs: #User ───────────────────────────────────────────────────────

  private parseStructDecl(exported: boolean, startLoc?: SourceLocation): StructDeclNode {
    const hashTok = this.expect("HASH");
    const nameTok = this.expect("IDENT", "Expected struct/interface name after '#'");
    this.expect("NEWLINE", "Expected newline after struct header");
    this.expect("INDENT", "Expected indented fields inside struct");

    const fields: StructFieldNode[] = [];
    this.skipNewlines();

    while (!this.check("DEDENT") && !this.check("EOF")) {
      const fieldTok = this.expect("IDENT", "Expected field name in struct");
      let explicitQuestion = false;
      if (this.match("QUESTION")) {
        explicitQuestion = true;
      }
      this.expect("COLON", `Expected ':' after field '${fieldTok.value}'`);
      const fieldType = this.parseType();
      const isOptional = explicitQuestion || fieldType.kind === "NullableType";

      fields.push({
        kind: "StructField",
        name: fieldTok.value,
        typeAnnotation: fieldType,
        optional: isOptional,
        loc: fieldTok.loc,
      });

      this.consumeStatementEnd();
      this.skipNewlines();
    }

    this.expect("DEDENT", "Expected end of struct block");

    return {
      kind: "StructDecl",
      name: nameTok.value,
      exported,
      fields,
      loc: startLoc ?? hashTok.loc,
    };
  }

  // ─── Functions: @getUser(id:n):User ───────────────────────────────────────

  private parseFunctionDecl(exported: boolean, startLoc?: SourceLocation): FunctionDeclNode {
    const atTok = this.expect("AT");
    const nameTok = this.expect("IDENT", "Expected function name after '@'");
    this.expect("LPAREN", `Expected '(' after '@${nameTok.value}'`);

    const params: ParamNode[] = [];
    while (!this.check("RPAREN") && !this.check("EOF")) {
      if (this.check("ELLIPSIS")) this.err(SPREAD_USE, this.peek().loc);
      const pName = this.expect("IDENT", "Expected parameter name");
      let explicitQuestion = false;
      if (this.match("QUESTION")) {
        explicitQuestion = true;
      }
      this.expect("COLON", `Expected ':' and type for parameter '${pName.value}'`);
      const pType = this.parseType();
      params.push({
        kind: "Param",
        name: pName.value,
        typeAnnotation: pType,
        optional: explicitQuestion || pType.kind === "NullableType",
        loc: pName.loc,
      });
      this.match("COMMA");
    }
    const rparen = this.expect("RPAREN", "Expected ')' after parameters");

    let returnType: TypeNode = {
      kind: "PrimitiveType",
      name: "v",
      loc: rparen.loc,
    };

    if (this.match("COLON")) {
      returnType = this.parseType();
    }

    let body: StatementNode[];
    if (this.match("ARROW")) {
      // One-liner: @add(a:n b:n):n => a + b
      if (
        this.check("LT") ||
        this.check("CARET") ||
        this.check("GT")
      ) {
        body = [this.parseInlineAction()];
      } else {
        const expr = this.parseExpression();
        if (returnType.kind === "PrimitiveType" && returnType.name === "v") {
          body = [{ kind: "ExprStmt", expression: expr, loc: expr.loc }];
        } else {
          body = [{ kind: "ReturnStmt", value: expr, loc: expr.loc }];
        }
      }
      this.consumeStatementEnd();
    } else {
      body = this.parseBlock("function body");
    }

    return {
      kind: "FunctionDecl",
      name: nameTok.value,
      exported,
      params,
      returnType,
      body,
      loc: startLoc ?? atTok.loc,
    };
  }

  private parseBlock(contextLabel: string): StatementNode[] {
    this.expect("NEWLINE", `Expected newline before ${contextLabel}`);
    this.expect("INDENT", `Expected 2-space indented block for ${contextLabel}`);
    const stmts: StatementNode[] = [];
    this.skipNewlines();

    while (!this.check("DEDENT") && !this.check("EOF")) {
      stmts.push(this.parseStatement());
      this.skipNewlines();
    }

    this.expect("DEDENT", `Expected dedent after ${contextLabel}`);
    return stmts;
  }

  // ─── Types ────────────────────────────────────────────────────────────────

  public parseType(): TypeNode {
    let left = this.parseNullableType();

    if (this.check("PIPE")) {
      const types: TypeNode[] = [left];
      while (this.match("PIPE")) {
        types.push(this.parseNullableType());
      }
      left = {
        kind: "UnionType",
        types,
        loc: left.loc,
      };
    }

    return left;
  }

  private parseNullableType(): TypeNode {
    let base = this.parsePrimaryType();
    while (this.match("QUESTION")) {
      base = {
        kind: "NullableType",
        inner: base,
        loc: base.loc,
      };
    }
    return base;
  }

  private parsePrimaryType(): TypeNode {
    const cur = this.peek();

    // Array type: [T]
    if (this.match("LBRACKET")) {
      const elementType = this.parseType();
      this.expect("RBRACKET", "Expected ']' in array type");
      return {
        kind: "ArrayType",
        elementType,
        loc: cur.loc,
      };
    }

    // Record type: {K:V}
    if (this.match("LBRACE")) {
      const keyType = this.parseType();
      this.expect("COLON", "Expected ':' in record type '{K:V}'");
      const valueType = this.parseType();
      this.expect("RBRACE", "Expected '}' in record type '{K:V}'");
      return {
        kind: "RecordType",
        keyType,
        valueType,
        loc: cur.loc,
      };
    }

    if (this.check("IDENT")) {
      const idTok = this.expect("IDENT");
      if (PRIMITIVE_TYPES.has(idTok.value) && !this.check("LT")) {
        return {
          kind: "PrimitiveType",
          name: idTok.value as "s" | "n" | "b" | "v" | "a",
          loc: idTok.loc,
        };
      }

      let typeArgs: TypeNode[] | undefined;
      if (this.match("LT")) {
        typeArgs = [];
        while (!this.check("GT") && !this.check("EOF")) {
          typeArgs.push(this.parseType());
          this.match("COMMA");
        }
        this.expect("GT", "Expected '>' to close generic type arguments");
      }

      return {
        kind: "NamedType",
        name: idTok.value,
        typeArgs,
        loc: idTok.loc,
      };
    }

    this.err(`Expected type annotation, got ${cur.type}`);
  }

  // ─── Statements ───────────────────────────────────────────────────────────

  private parseStatement(): StatementNode {
    const cur = this.peek();

    if (cur.type === "LT") {
      const stmt = this.parseReturnStmt();
      this.consumeStatementEnd();
      return stmt;
    }

    if (cur.type === "CARET") {
      const stmt = this.parseThrowStmt();
      this.consumeStatementEnd();
      return stmt;
    }

    if (cur.type === "GT") {
      const stmt = this.parseOutputStmt();
      this.consumeStatementEnd();
      return stmt;
    }

    if (cur.type === "QUESTION") {
      return this.parseIfStmt();
    }

    if (cur.type === "STAR") {
      return this.parseLoopStmt();
    }

    if (cur.type === "COLON" || cur.type === "COLON_QUESTION") {
      this.err(`'${cur.value}' needs a '?' conditional right before it`);
    }

    const stmt = this.parseAssignOrExprStmt();

    // Guard without `?`: !active => ^"Inactive"
    if (stmt.kind === "ExprStmt" && !stmt.guard && this.match("ARROW")) {
      const action = this.parseInlineAction();
      this.consumeStatementEnd();
      return {
        kind: "IfStmt",
        condition: stmt.expression,
        thenBody: [action],
        elseIfBranches: [],
        loc: stmt.loc,
      };
    }

    this.consumeStatementEnd();
    return stmt;
  }

  /** Parses a single inline statement after `=>` (without consuming trailing newline) */
  private parseInlineAction(): StatementNode {
    const cur = this.peek();
    if (cur.type === "LT") return this.parseReturnStmt();
    if (cur.type === "CARET") return this.parseThrowStmt();
    if (cur.type === "GT") return this.parseOutputStmt();
    return this.parseAssignOrExprStmt();
  }

  private parseReturnStmt(): ReturnStmtNode {
    const ltTok = this.expect("LT");
    if (this.check("NEWLINE") || this.check("DEDENT") || this.check("EOF")) {
      return { kind: "ReturnStmt", loc: ltTok.loc };
    }
    const value = this.parseExpression();
    return { kind: "ReturnStmt", value, loc: ltTok.loc };
  }

  private parseThrowStmt(): ThrowStmtNode {
    const caretTok = this.expect("CARET");
    const value = this.parseExpression();
    return { kind: "ThrowStmt", value, loc: caretTok.loc };
  }

  private parseOutputStmt(): OutputStmtNode {
    const gtTok = this.expect("GT");
    let level: "log" | "error" = "log";
    if (this.check("BANG") && this.isAdjacent(gtTok, this.peek())) {
      this.pos++; // consume adjacent !
      level = "error";
    }
    const value = this.parseExpression();
    return { kind: "OutputStmt", level, value, loc: gtTok.loc };
  }

  private parseGuardAction(): GuardActionNode {
    const cur = this.peek();
    if (cur.type === "CARET") {
      return this.parseThrowStmt();
    }
    if (cur.type === "LT") {
      return this.parseReturnStmt();
    }
    this.err(
      "Expected '^' (throw) or '<' (return) after inline error guard '!'",
      cur.loc,
    );
  }

  private parseIfStmt(): IfStmtNode {
    const qTok = this.expect("QUESTION");
    const condition = this.parseHeaderExpr();

    let thenBody: StatementNode[];
    if (this.match("ARROW")) {
      thenBody = [this.parseInlineAction()];
      this.consumeStatementEnd();
    } else {
      thenBody = this.parseBlock("conditional '?'");
    }

    const elseIfBranches: ElseIfBranch[] = [];
    let elseBody: StatementNode[] | undefined;

    this.skipNewlines();
    while (this.check("COLON_QUESTION")) {
      const cqTok = this.expect("COLON_QUESTION");
      const branchCond = this.parseHeaderExpr();
      let branchBody: StatementNode[];
      if (this.match("ARROW")) {
        branchBody = [this.parseInlineAction()];
        this.consumeStatementEnd();
      } else {
        branchBody = this.parseBlock("else-if ':?'");
      }
      elseIfBranches.push({
        condition: branchCond,
        body: branchBody,
        loc: cqTok.loc,
      });
      this.skipNewlines();
    }

    if (this.check("COLON")) {
      this.expect("COLON");
      if (this.match("ARROW")) {
        elseBody = [this.parseInlineAction()];
        this.consumeStatementEnd();
      } else {
        elseBody = this.parseBlock("else ':'");
      }
    }

    return {
      kind: "IfStmt",
      condition,
      thenBody,
      elseIfBranches,
      elseBody,
      loc: qTok.loc,
    };
  }

  private parseLoopStmt(): StatementNode {
    const starTok = this.expect("STAR");

    // Case 1: * item : iterable  OR  * i : 0..10
    if (this.check("IDENT") && this.check("COLON", 1)) {
      const varTok = this.expect("IDENT");
      this.expect("COLON");
      const firstExpr = this.parseHeaderExpr();
      if (this.check("ELLIPSIS")) {
        this.err("A range has two dots, as in '0..10', and does not include the end", this.peek().loc);
      }

      if (this.match("DOT_DOT")) {
        const endExpr = this.parseHeaderExpr();
        const body = this.match("ARROW")
          ? (() => {
              const act = this.parseInlineAction();
              this.consumeStatementEnd();
              return [act];
            })()
          : this.parseBlock("range loop '*'");

        return {
          kind: "ForRangeStmt",
          varName: varTok.value,
          start: firstExpr,
          end: endExpr,
          body,
          loc: starTok.loc,
        };
      }

      const body = this.match("ARROW")
        ? (() => {
            const act = this.parseInlineAction();
            this.consumeStatementEnd();
            return [act];
          })()
        : this.parseBlock("for-of loop '*'");

      return {
        kind: "ForOfStmt",
        itemName: varTok.value,
        iterable: firstExpr,
        body,
        loc: starTok.loc,
      };
    }

    // Case 2: * item idx : iterable
    if (
      this.check("IDENT") &&
      this.check("IDENT", 1) &&
      this.check("COLON", 2)
    ) {
      const itemTok = this.expect("IDENT");
      const idxTok = this.expect("IDENT");
      this.expect("COLON");
      const iterable = this.parseHeaderExpr();
      const body = this.match("ARROW")
        ? (() => {
            const act = this.parseInlineAction();
            this.consumeStatementEnd();
            return [act];
          })()
        : this.parseBlock("for-of loop '*'");

      return {
        kind: "ForOfStmt",
        itemName: itemTok.value,
        indexName: idxTok.value,
        iterable,
        body,
        loc: starTok.loc,
      };
    }

    // Case 3: * condition (while loop)
    const condition = this.parseHeaderExpr();
    const body = this.match("ARROW")
      ? (() => {
          const act = this.parseInlineAction();
          this.consumeStatementEnd();
          return [act];
        })()
      : this.parseBlock("while loop '*'");

    return {
      kind: "WhileStmt",
      condition,
      body,
      loc: starTok.loc,
    };
  }

  private parseAssignOrExprStmt(): StatementNode {
    const first = this.peek();
    const isAlone = this.check("NEWLINE", 1) || this.check("DEDENT", 1) || this.check("EOF", 1);
    if (isAlone && (first.value === "break" || first.value === "continue") && this.match("IDENT")) {
      return {
        kind: "ExprStmt",
        expression: { kind: "Identifier", name: first.value, loc: first.loc },
        loc: first.loc,
      };
    }

    // Typed variable declaration: name:Type = value [! guard]
    if (this.check("IDENT") && this.check("COLON", 1)) {
      const idTok = this.expect("IDENT");
      this.expect("COLON");
      const typeAnnotation = this.parseType();
      this.expect("EQ", `Expected '=' after typed variable '${idTok.value}'`);
      const value = this.parseExpression();
      let guard: GuardActionNode | undefined;
      if (this.match("BANG")) {
        guard = this.parseGuardAction();
      }
      return {
        kind: "VarAssignStmt",
        target: { kind: "Identifier", name: idTok.value, loc: idTok.loc },
        operator: "=",
        typeAnnotation,
        value,
        guard,
        loc: idTok.loc,
      };
    }

    // Read like a header, so `(ready) => start()` is a guard and not an arrow function
    const expr = this.parseHeaderExpr();

    const assignTok = this.match(...ASSIGN_OPS);
    if (assignTok) {
      if (
        expr.kind !== "Identifier" &&
        expr.kind !== "MemberExpr" &&
        expr.kind !== "IndexExpr"
      ) {
        this.err("Invalid assignment target", expr.loc);
      }
      const value = this.parseExpression();
      let guard: GuardActionNode | undefined;
      if (this.match("BANG")) {
        guard = this.parseGuardAction();
      }
      return {
        kind: "VarAssignStmt",
        target: expr,
        operator: assignTok.value as "=" | "+=" | "-=" | "*=" | "/=",
        value,
        guard,
        loc: expr.loc,
      };
    }

    let guard: GuardActionNode | undefined;
    if (this.match("BANG")) {
      guard = this.parseGuardAction();
    }

    return {
      kind: "ExprStmt",
      expression: expr,
      guard,
      loc: expr.loc,
    };
  }

  // ─── Expressions (Precedence Climbing) ────────────────────────────────────

  public parseExpression(minPrec = 1): ExprNode {
    let left = this.parseUnary();

    while (true) {
      const cur = this.peek();
      const prec = BINARY_PRECEDENCE[cur.type];
      // `x in y` and `x instanceof Y`; with a `:` it is the next key of an object
      if (cur.type === "IDENT" && /^in(stanceof)?$/.test(cur.value) && !this.check("COLON", 1)) {
        this.rejectKeyword(cur);
      }
      if (prec === undefined || prec < minPrec) {
        break;
      }
      if (cur.type === "MINUS" && this.inList && this.isAmbiguousMinus()) {
        this.err(
          "This '-' is ambiguous here; write 'a - b' to subtract or 'a, -b' to pass a negative value",
          cur.loc,
        );
      }
      this.pos++; // consume operator
      const right = this.parseExpression(prec + 1);
      if (ORDER_OPS.has(cur.type) && [left, right].some(isComparison)) {
        this.err(
          "Comparisons cannot be chained; write 'a < b && b < c' instead of 'a < b < c'",
          cur.loc,
        );
      }
      left = {
        kind: "BinaryExpr",
        operator: tokenToBinaryOp(cur.type),
        left,
        right,
        loc: left.loc,
      };
    }

    return left;
  }

  /** Stops at a word of JavaScript that is not a value here, and says how Tokir writes it */
  private rejectKeyword(word: Token): void {
    const problem = readProblem(word.value);
    if (problem) this.err(problem, word.loc);
  }

  /** `typeof(x)`, `import("./x")`, and `import.meta` are the only uses of a keyword as a value */
  private startsKeywordValue(word: Token): boolean {
    const next = this.peek(1);
    if (word.value === "import" && next.type === "DOT") return true;
    const isCallable = isUnaryKeyword(word.value) || word.value === "import";
    return isCallable && next.type === "LPAREN" && this.isAdjacent(word, next);
  }

  /** In a list, `a -b` could be one subtraction or two items */
  private isAmbiguousMinus(): boolean {
    const minus = this.peek();
    return !this.isAdjacent(this.prev(), minus) && this.isAdjacent(minus, this.peek(1));
  }

  private parseUnary(): ExprNode {
    const cur = this.peek();

    if (this.match("TILDE")) {
      const argument = this.parseUnary();
      return {
        kind: "AwaitExpr",
        argument,
        loc: cur.loc,
      };
    }

    if (this.match("BANG")) {
      const argument = this.parseUnary();
      return {
        kind: "UnaryExpr",
        operator: "!",
        argument,
        loc: cur.loc,
      };
    }

    if (this.match("MINUS")) {
      const argument = this.parseUnary();
      return {
        kind: "UnaryExpr",
        operator: "-",
        argument,
        loc: cur.loc,
      };
    }

    return this.parsePostfix();
  }

  private parsePostfix(): ExprNode {
    let expr = this.parsePrimary();

    while (true) {
      if (this.match("DOT")) {
        const prop = this.expect("IDENT", "Expected property name after '.'");
        expr = {
          kind: "MemberExpr",
          object: expr,
          property: prop.value,
          optional: false,
          loc: expr.loc,
        };
        continue;
      }

      if (this.match("QUESTION_DOT")) {
        const prop = this.expect("IDENT", "Expected property name after '?.'");
        expr = {
          kind: "MemberExpr",
          object: expr,
          property: prop.value,
          optional: true,
          loc: expr.loc,
        };
        continue;
      }

      // Postfix call `fn(...)` — attached without preceding whitespace
      if (this.check("LPAREN") && this.isAdjacent(this.prev(), this.peek())) {
        this.expect("LPAREN");
        const args = this.parseArgList("RPAREN");
        this.expect("RPAREN", "Expected ')' after arguments");
        expr = {
          kind: "CallExpr",
          callee: expr,
          args,
          loc: expr.loc,
        };
        continue;
      }

      // Postfix index `arr[i]` — attached without preceding whitespace
      if (this.check("LBRACKET") && this.isAdjacent(this.prev(), this.peek())) {
        this.expect("LBRACKET");
        const index = this.parseEnclosedExpr();
        this.expect("RBRACKET", "Expected ']' after index expression");
        expr = {
          kind: "IndexExpr",
          object: expr,
          index,
          loc: expr.loc,
        };
        continue;
      }

      break;
    }

    return expr;
  }

  private parseArgList(closingType: TokenType): ListItemNode[] {
    const args: ListItemNode[] = [];
    const parseItem = () => this.withContext(true, true, () => this.parseExpression());
    while (!this.check(closingType) && !this.check("EOF")) {
      args.push(this.parseSpread(parseItem) ?? parseItem());
      this.match("COMMA");
    }
    return args;
  }

  /** `...value`, or undefined if there are no three dots here */
  private parseSpread(parseValue: () => ExprNode): SpreadNode | undefined {
    const before = this.prev();
    const dots = this.match("ELLIPSIS");
    // `[1...n]` is a range in other languages
    if (dots && this.isAdjacent(before, dots) && !OPENS_ITEM.has(before.type)) {
      this.err("Put a space before '...' to separate it from the item before it", dots.loc);
    }
    return dots && { kind: "Spread", argument: parseValue(), loc: dots.loc };
  }

  private parsePrimary(): ExprNode {
    const cur = this.peek();

    if (cur.type === "NUMBER") {
      this.pos++;
      return {
        kind: "NumberLiteral",
        raw: cur.value,
        value: Number(cur.value),
        loc: cur.loc,
      };
    }

    if (cur.type === "STRING") {
      this.pos++;
      return {
        kind: "StringLiteral",
        value: cur.value,
        loc: cur.loc,
      };
    }

    if (cur.type === "TEMPLATE_STRING") {
      this.pos++;
      const parsedParts: TemplatePart[] = (cur.templateParts ?? []).map((p) => {
        if (p.kind === "text") return p;
        const subTokens = tokenize(p.exprSource, {
          filePath: this.filePath,
          expressionMode: true,
          baseLoc: p.loc,
        });
        const subParser = new Parser(subTokens, this.source, this.filePath);
        const expr = subParser.parseExpression();
        if (!subParser.check("EOF")) {
          throw new TokirError(
            `Unexpected token '${subParser.peek().value}' inside string interpolation`,
            subParser.peek().loc,
            this.source,
            this.filePath,
          );
        }
        return { ...p, expr };
      });
      return {
        kind: "TemplateString",
        parts: parsedParts,
        loc: cur.loc,
      };
    }

    if (cur.type === "IDENT") {
      if (cur.value === "true" || cur.value === "false") {
        this.pos++;
        return {
          kind: "BooleanLiteral",
          value: cur.value === "true",
          loc: cur.loc,
        };
      }
      if (cur.value === "null") {
        this.pos++;
        return { kind: "NullLiteral", loc: cur.loc };
      }
      if (cur.value === "new") {
        this.pos++;
        let callee = this.parsePrimary();
        while (this.match("DOT")) {
          const prop = this.expect("IDENT", "Expected property name after '.'");
          callee = {
            kind: "MemberExpr",
            object: callee,
            property: prop.value,
            optional: false,
            loc: callee.loc,
          };
        }
        let args: ListItemNode[] = [];
        if (this.match("LPAREN")) {
          args = this.parseArgList("RPAREN");
          this.expect("RPAREN", "Expected ')' after constructor arguments");
        }
        return {
          kind: "NewExpr",
          callee,
          args,
          loc: cur.loc,
        };
      }

      if (ASSIGN_OPS.has(this.peek(1).type)) {
        const problem = nameProblem(cur.value);
        if (problem) this.err(problem, cur.loc);
      } else if (!this.startsKeywordValue(cur)) {
        this.rejectKeyword(cur);
      }
      this.pos++;
      return {
        kind: "Identifier",
        name: cur.value,
        loc: cur.loc,
      };
    }

    // Parenthesized expression OR Arrow function `(x:n y:n) => x + y`
    if (cur.type === "LPAREN") {
      const arrow = this.allowArrow ? this.tryParseArrowFunction() : undefined;
      if (arrow) return arrow;

      this.expect("LPAREN");
      const inner = this.parseEnclosedExpr();
      this.expect("RPAREN", "Expected ')'");
      return inner;
    }

    // Array literal: [1 2 3] or [1, 2, 3]
    if (cur.type === "LBRACKET") {
      return this.parseArrayLiteral();
    }

    // Object literal: { id: 1 name: "Ada" }
    if (cur.type === "LBRACE") {
      return this.parseObjectLiteral();
    }

    this.failUnexpected(cur);
  }

  private failUnexpected(token: Token): never {
    if (token.type === "ELLIPSIS") this.err(SPREAD_USE, token.loc);
    this.err(
      `Unexpected token ${token.type}${token.value ? ` ('${token.value}')` : ""} in expression`,
      token.loc,
    );
  }

  private tryParseArrowFunction(): ArrowFnExprNode | undefined {
    const savedPos = this.pos;
    const startLoc = this.peek().loc;

    const signature = this.tryParseArrowSignature();
    if (!signature) {
      this.pos = savedPos;
      return undefined;
    }

    const body = this.parseExpression();
    return { kind: "ArrowFnExpr", ...signature, body, loc: startLoc };
  }

  /** Parses `(x:n y):T =>`, or returns undefined if this is not an arrow function */
  private tryParseArrowSignature():
    | Pick<ArrowFnExprNode, "params" | "returnType">
    | undefined {
    try {
      this.expect("LPAREN");
      const params: ArrowFnExprNode["params"] = [];

      while (!this.check("RPAREN")) {
        const nameTok = this.expect("IDENT");
        const typeAnnotation = this.match("COLON") ? this.parseType() : undefined;
        params.push({ name: nameTok.value, typeAnnotation, loc: nameTok.loc });
        this.match("COMMA");
      }
      this.expect("RPAREN");

      const returnType = this.match("COLON") ? this.parseType() : undefined;
      this.expect("ARROW");
      return { params, returnType };
    } catch (error) {
      if (error instanceof TokirError) return undefined;
      throw error;
    }
  }

  private parseArrayLiteral(): ArrayLiteralNode {
    const startTok = this.expect("LBRACKET");
    const elements = this.parseArgList("RBRACKET");
    this.expect("RBRACKET", "Expected ']' to close array literal");
    return {
      kind: "ArrayLiteral",
      elements,
      loc: startTok.loc,
    };
  }

  private parseObjectLiteral(): ObjectLiteralNode {
    const startTok = this.expect("LBRACE");
    const properties: ObjectLiteralNode["properties"] = [];

    while (!this.check("RBRACE") && !this.check("EOF")) {
      const spread = this.parseSpread(() => this.parseEnclosedExpr());
      if (spread) {
        properties.push(spread);
        this.match("COMMA");
        continue;
      }

      const keyTok = this.peek();
      if (keyTok.type !== "IDENT" && keyTok.type !== "STRING") {
        this.err("Expected property name in object literal", keyTok.loc);
      }
      this.pos++;

      if (this.match("COLON")) {
        const value = this.parseEnclosedExpr();
        properties.push({
          kind: "ObjectProperty",
          key: keyTok.value,
          value,
          shorthand: false,
          loc: keyTok.loc,
        });
      } else {
        if (keyTok.type !== "IDENT") {
          this.err("Expected ':' after string key in object literal", keyTok.loc);
        }
        this.rejectKeyword(keyTok);
        properties.push({
          kind: "ObjectProperty",
          key: keyTok.value,
          value: { kind: "Identifier", name: keyTok.value, loc: keyTok.loc },
          shorthand: true,
          loc: keyTok.loc,
        });
      }

      this.match("COMMA");
    }

    this.expect("RBRACE", "Expected '}' to close object literal");
    return {
      kind: "ObjectLiteral",
      properties,
      loc: startTok.loc,
    };
  }
}

export function parse(source: string, options: ParseOptions = {}): ProgramNode {
  const tokens = tokenize(source, { filePath: options.filePath });
  const parser = new Parser(tokens, source, options.filePath);
  return parser.parseProgram();
}
