import type {
  CallExprNode,
  ExprNode,
  ExprStmtNode,
  ForOfStmtNode,
  FunctionDeclNode,
  GuardActionNode,
  HoistedDecl,
  IfStmtNode,
  ForRangeStmtNode,
  ListItemNode,
  NewExprNode,
  ObjectPropertyNode,
  ProgramNode,
  StatementNode,
  StructDeclNode,
  TypeNode,
  VarAssignStmtNode,
  WhileStmtNode,
} from "./ast.js";
import { emitType } from "./codegen.js";
import { TokirError, type SourceLocation } from "./errors.js";
import { isBuiltInType, isUnaryKeyword, nameProblem } from "./keywords.js";

type GuardedStatement = VarAssignStmtNode | ExprStmtNode;
type BlockStatement = IfStmtNode | ForOfStmtNode | ForRangeStmtNode | WhileStmtNode;

interface Binding {
  name: string;
  kind: "variable" | "param" | "loop" | "function" | "import";
  scope: Scope;
  /** Assignments to this variable, in source order; the first one declares it unless hoisted */
  writes: VarAssignStmtNode[];
  mutable: boolean;
  loop?: ForOfStmtNode;
  /** Set when the declaration was moved out of the block of the first assignment */
  hoisted?: { owner: BlockStatement; decl: HoistedDecl };
  /** The binding that replaced this one when several were merged */
  mergedInto?: Binding;
}

const KIND_NAMES: Record<Binding["kind"], string> = {
  variable: "a variable",
  param: "a parameter",
  loop: "a loop variable",
  function: "a function",
  import: "an import",
};

/**
 * Variables that certainly have a value at a point of the program, with every
 * binding that value may come from. `null` marks a point that is never reached.
 */
type Flow = Map<string, Set<Binding>>;

/** One block of a function (or of the top level). `owner` is the statement the block belongs to. */
class Scope {
  public readonly bindings = new Map<string, Binding>();

  constructor(
    public readonly unit: Unit,
    public readonly parent?: Scope,
    public readonly owner?: BlockStatement,
  ) {}

  public lookup(name: string): Binding | undefined {
    return this.bindings.get(name) ?? this.parent?.lookup(name);
  }
}

interface PendingRead {
  name: string;
  scope: Scope;
  loc: SourceLocation;
  inArrow: boolean;
}

/** A function body, or the top-level statements of the program */
class Unit {
  public readonly root = new Scope(this);
  public readonly bindings: Binding[] = [];
  /** Reads that matched nothing yet: a later variable, a top-level name, or a global */
  public readonly pending: PendingRead[] = [];

  /** True if this unit has a variable (not just a loop item) with that name in some block */
  public hasVariable(name: string): boolean {
    return this.bindings.some((b) => b.name === name && b.kind !== "loop");
  }

  public hasLoopItem(name: string): boolean {
    return this.bindings.some((b) => b.name === name && b.kind === "loop");
  }
}

export interface AnalyzeOptions {
  /** Original source, used to show the offending line in errors */
  source?: string;
  filePath?: string;
}

export function analyze(program: ProgramNode, options: AnalyzeOptions = {}): ProgramNode {
  new Analyzer(options).analyzeProgram(program);
  return program;
}

const NO_SHADOW: ReadonlySet<string> = new Set();

class Analyzer {
  private readonly top = new Unit();
  private topFlow: Flow = new Map();
  private readonly names = new Set<string>();
  private readonly guarded: { stmt: GuardedStatement; canThrow: boolean }[] = [];
  private readonly units: Unit[] = [this.top];

  constructor(private readonly options: AnalyzeOptions) {}

  public analyzeProgram(program: ProgramNode): void {
    const statements: StatementNode[] = [];
    const functions: FunctionDeclNode[] = [];
    const structs: StructDeclNode[] = [];

    for (const node of program.body) {
      if (node.kind === "ImportDecl") {
        const names = [...(node.defaultImport ? [node.defaultImport] : []), ...node.namedImports];
        for (const name of names) this.declare(this.top.root, name, "import", node.loc);
      } else if (node.kind === "FunctionDecl") {
        this.declare(this.top.root, node.name, "function", node.loc);
        functions.push(node);
      } else if (node.kind === "StructDecl") {
        structs.push(node);
      } else {
        statements.push(node);
      }
    }

    this.checkStructs(structs);

    // Top-level variables first, so functions see all of them regardless of source order
    this.topFlow = this.analyzeBlock(statements, this.top.root, new Map()) ?? new Map<string, Set<Binding>>();
    for (const fn of functions) this.analyzeFunction(fn);
    this.resolvePending(this.top);

    for (const unit of this.units) finalizeBindings(unit);
    this.nameGuardTemps();
  }

  private checkStructs(structs: StructDeclNode[]): void {
    const seen = new Set<string>();
    for (const { name, loc, fields } of structs) {
      const isImport = this.top.root.bindings.get(name)?.kind === "import";
      // TypeScript would silently merge the fields of two interfaces with the same name
      const taken = seen.has(name) ? "a struct" : isBuiltInType(name) ? "a built-in type" : undefined;
      this.checkName(name, loc, isImport ? KIND_NAMES.import : taken, ["type"]);
      seen.add(name);
      this.checkFields(fields);
    }
  }

  /** Fields may use reserved words, but not twice: JavaScript would silently keep the last one */
  private checkFields(fields: { name: string; loc: SourceLocation }[]): void {
    const seen = new Set<string>();
    for (const { name, loc } of fields) {
      if (seen.has(name)) this.fail(`'${name}' is already the name of a field; use another name`, loc);
      seen.add(name);
    }
  }

  private analyzeFunction(fn: FunctionDeclNode): void {
    const unit = new Unit();
    this.units.push(unit);
    for (const p of fn.params) this.declare(unit.root, p.name, "param", p.loc);
    this.analyzeBlock(fn.body, unit.root, new Map());
    this.resolvePending(unit);
    fn.isAsync = fn.body.some(statementContainsAwait);
  }

  // ─── Statements ───────────────────────────────────────────────────────────

  /** Returns what is assigned after the block, or null if the block never completes */
  private analyzeBlock(stmts: StatementNode[], scope: Scope, flow: Flow): Flow | null {
    let current = flow;
    let completes = true;
    for (const stmt of stmts) {
      const after = this.analyzeStatement(stmt, scope, current);
      if (after) current = after;
      else completes = false;
    }
    return completes ? current : null;
  }

  private analyzeStatement(stmt: StatementNode, scope: Scope, flow: Flow): Flow | null {
    const read = (expr: ExprNode) => this.analyzeExpr(expr, scope, flow);

    switch (stmt.kind) {
      case "VarAssignStmt": {
        read(stmt.value);
        // The guard runs before the assignment, so it cannot use the new value
        if (stmt.guard) this.analyzeGuard(stmt.guard, scope, flow);
        let after = flow;
        if (stmt.target.kind === "Identifier") {
          after = this.assign(stmt, stmt.target.name, scope, flow);
        } else {
          read(stmt.target);
        }
        if (stmt.guard) {
          // A new untyped variable can be checked in place if its value cannot throw.
          // Anything else must not be assigned until the guard has accepted the value.
          const canThrow = exprCanThrow(stmt.value);
          const isNewUntyped =
            stmt.target.kind === "Identifier" &&
            stmt.bindingKind !== "reassign" &&
            !stmt.typeAnnotation;
          if (canThrow || !isNewUntyped) this.guarded.push({ stmt, canThrow });
        }
        return after;
      }

      case "ReturnStmt":
        if (stmt.value) read(stmt.value);
        return null;

      case "ThrowStmt":
        read(stmt.value);
        return null;

      case "OutputStmt":
        read(stmt.value);
        return flow;

      case "ExprStmt": {
        const { expression } = stmt;
        if (
          expression.kind === "Identifier" &&
          (expression.name === "break" || expression.name === "continue")
        ) {
          return null;
        }
        read(expression);
        if (stmt.guard) {
          this.analyzeGuard(stmt.guard, scope, flow);
          this.guarded.push({ stmt, canThrow: exprCanThrow(expression) });
        }
        return flow;
      }

      case "IfStmt": {
        const analyzeBranch = (body: StatementNode[]) =>
          this.analyzeBlock(body, new Scope(scope.unit, scope, stmt), new Map(flow));

        read(stmt.condition);
        const branches = [analyzeBranch(stmt.thenBody)];
        for (const branch of stmt.elseIfBranches) {
          read(branch.condition);
          branches.push(analyzeBranch(branch.body));
        }
        branches.push(stmt.elseBody ? analyzeBranch(stmt.elseBody) : flow);
        return joinFlows(branches);
      }

      case "ForOfStmt": {
        read(stmt.iterable);
        const loopScope = new Scope(scope.unit, scope, stmt);
        this.declare(loopScope, stmt.itemName, "loop", stmt.loc).loop = stmt;
        if (stmt.indexName) this.declare(loopScope, stmt.indexName, "loop", stmt.loc).loop = stmt;
        this.analyzeBlock(stmt.body, loopScope, new Map(flow));
        return flow; // the body may run zero times
      }

      case "ForRangeStmt": {
        read(stmt.start);
        const loopScope = new Scope(scope.unit, scope, stmt);
        this.declare(loopScope, stmt.varName, "loop", stmt.loc);
        this.analyzeExpr(stmt.end, loopScope, flow); // evaluated on every iteration
        this.analyzeBlock(stmt.body, loopScope, new Map(flow));
        return flow;
      }

      case "WhileStmt":
        read(stmt.condition);
        this.analyzeBlock(stmt.body, new Scope(scope.unit, scope, stmt), new Map(flow));
        return flow;
    }
  }

  private analyzeGuard(guard: GuardActionNode, scope: Scope, flow: Flow): void {
    if (guard.value) this.analyzeExpr(guard.value, scope, flow);
  }

  // ─── Variables ────────────────────────────────────────────────────────────

  /** Rejects a name that JavaScript reserves, or that already names something in the same place */
  private checkName(
    name: string,
    loc: SourceLocation,
    taken?: string,
    spaces?: Parameters<typeof nameProblem>[1],
  ): void {
    const problem = nameProblem(name, spaces) ?? (taken && `'${name}' is already the name of ${taken}; use another name`);
    if (problem) this.fail(problem, loc);
  }

  private declare(scope: Scope, name: string, kind: Binding["kind"], loc: SourceLocation): Binding {
    const existing = scope.bindings.get(name);
    const spaces = kind === "import" ? (["value", "type"] as const) : undefined;
    this.checkName(name, loc, existing && KIND_NAMES[existing.kind], spaces);
    const binding: Binding = { name, kind, scope, writes: [], mutable: false };
    this.names.add(name);
    scope.bindings.set(name, binding);
    scope.unit.bindings.push(binding);
    return binding;
  }

  private assign(stmt: VarAssignStmtNode, name: string, scope: Scope, flow: Flow): Flow {
    const existing = this.resolve(name, scope, flow) ?? this.resolveSharedVariable(stmt, name, scope);
    if (existing) {
      this.reassign(stmt, existing);
      return flow;
    }

    if (stmt.operator !== "=") {
      this.fail(
        scope.unit.hasVariable(name) || scope.unit.hasLoopItem(name)
          ? mayBeUnassigned(name)
          : `'${name}' has no value to update; assign it with '=' first`,
        stmt.loc,
      );
    }

    const binding = this.declare(scope, name, "variable", stmt.loc);
    binding.writes.push(stmt);
    return new Map(flow).set(name, new Set([binding]));
  }

  private reassign(stmt: VarAssignStmtNode, binding: Binding): void {
    const { name, kind } = binding;
    if (kind === "function" || kind === "import") {
      this.fail(
        `'${name}' is already the name of ${KIND_NAMES[kind]}; use another variable name`,
        stmt.loc,
      );
    }
    if (stmt.typeAnnotation) {
      this.fail(
        `'${name}' already exists here; annotate only its first assignment, or use another name`,
        stmt.loc,
      );
    }
    if (stmt.exported) {
      this.fail(`'${name}' already exists; put the export prefix '+' on its first assignment`, stmt.loc);
    }
    binding.mutable = true;
    binding.writes.push(stmt);
    stmt.bindingKind = "reassign";
  }

  /**
   * Decides what an assignment inside a function means when the name also exists at
   * the top level: `+=` updates it, a typed `=` creates a local, and a plain `=` is an error.
   * A function cannot be reassigned, so a plain `=` to its name can only mean a local.
   */
  private resolveSharedVariable(
    stmt: VarAssignStmtNode,
    name: string,
    scope: Scope,
  ): Binding | undefined {
    if (scope.unit === this.top || stmt.typeAnnotation) return undefined;
    const shared = this.resolve(name, this.top.root, this.topFlow);
    if (shared?.kind === "function" && stmt.operator === "=") return undefined;
    if (shared?.kind === "variable" && stmt.operator === "=") {
      this.fail(
        `'${name}' is already a top-level variable; annotate it to create a local one ('${name}:Type = ...'), use another name, or keep shared state in an object field`,
        stmt.loc,
      );
    }
    return shared;
  }

  /** Finds the variable a name refers to, widening its declaration if it lives in an inner block */
  private resolve(name: string, scope: Scope, flow: Flow): Binding | undefined {
    const visible = scope.lookup(name);
    if (visible) return visible;
    const sources = flow.get(name);
    return sources && this.hoist(name, scope, sources);
  }

  private read(name: string, loc: SourceLocation, scope: Scope, flow: Flow, inArrow: boolean): void {
    this.names.add(name);
    if (this.resolve(name, scope, flow)) return;
    if (!inArrow && scope.unit.hasVariable(name)) this.fail(mayBeUnassigned(name), loc);
    scope.unit.pending.push({ name, scope, loc, inArrow });
  }

  /** Settles reads that matched nothing when they were found, once the whole unit is known */
  private resolvePending(unit: Unit): void {
    for (const { name, scope, loc, inArrow } of unit.pending) {
      // An arrow function may run after the variable is assigned further down. JavaScript
      // reports it if it runs too early, but not for a variable declared ahead of its value.
      const later = inArrow ? scope.lookup(name) : undefined;
      if (later && !later.hoisted) continue;
      if (unit.hasVariable(name)) {
        if (inArrow) this.fail(mayBeUnassigned(name), loc);
        const isFunction = this.top.root.bindings.get(name)?.kind === "function";
        this.fail(
          isFunction
            ? `'${name}' is both a function and a variable here; rename the variable`
            : `'${name}' is used before it is assigned; assign it first`,
          loc,
        );
      }
      if (unit !== this.top) {
        if (this.resolve(name, this.top.root, this.topFlow)) continue;
        if (this.top.hasVariable(name)) this.fail(mayBeUnassigned(name), loc);
      }
      if (unit.hasLoopItem(name)) this.fail(mayBeUnassigned(name), loc);
      // Otherwise it is a global such as `console`
    }
  }

  /** Replaces `sources` with one variable declared in the innermost block that contains them all */
  private hoist(name: string, scope: Scope, sources: Set<Binding>): Binding {
    const merged = [...new Set([...sources].map(currentBinding))];
    let target = scope;
    while (!merged.every((b) => isInside(b.scope, target))) target = target.parent!;

    const hoisted = this.declare(target, name, "variable", merged[0]!.writes[0]!.loc);
    hoisted.mutable = true;
    hoisted.writes = merged.flatMap((b) => b.writes);

    const decl: HoistedDecl = { name, typeAnnotation: this.commonType(name, hoisted.writes) };
    const owner = ownerWithin(merged[0]!.scope, target);
    owner.hoisted ??= [];
    owner.hoisted.push(decl);
    hoisted.hoisted = { owner, decl };

    for (const b of merged) {
      b.mergedInto = hoisted;
      b.scope.bindings.delete(name);
      scope.unit.bindings.splice(scope.unit.bindings.indexOf(b), 1);
      if (b.hoisted) {
        b.hoisted.owner.hoisted = b.hoisted.owner.hoisted?.filter((d) => d !== b.hoisted!.decl);
      }
    }
    return hoisted;
  }

  private commonType(name: string, writes: VarAssignStmtNode[]): TypeNode | undefined {
    const typed = writes.filter((w) => w.typeAnnotation);
    const first = typed[0]?.typeAnnotation;
    const other = typed.find((w) => emitType(w.typeAnnotation!) !== emitType(first!));
    if (other) {
      this.fail(
        `'${name}' is annotated with different types in blocks that share it; use the same type`,
        other.loc,
      );
    }
    return first;
  }

  // ─── Expressions ──────────────────────────────────────────────────────────

  /** `shadow` holds the parameters of the arrow functions around `expr` */
  private analyzeExpr(
    expr: ExprNode,
    scope: Scope,
    flow: Flow,
    shadow: ReadonlySet<string> = NO_SHADOW,
    inArrow = false,
  ): void {
    const visit = (child: ExprNode) => this.analyzeExpr(child, scope, flow, shadow, inArrow);

    switch (expr.kind) {
      case "Identifier":
        if (!shadow.has(expr.name)) this.read(expr.name, expr.loc, scope, flow, inArrow);
        break;
      case "ArrowFnExpr": {
        expr.isAsync = exprContainsAwait(expr.body);
        const params = new Set<string>();
        for (const { name, loc } of expr.params) {
          this.checkName(name, loc, params.has(name) ? KIND_NAMES.param : undefined);
          params.add(name);
          this.names.add(name);
        }
        this.analyzeExpr(expr.body, scope, flow, new Set([...shadow, ...params]), true);
        break;
      }
      case "AwaitExpr":
      case "UnaryExpr":
        visit(expr.argument);
        break;
      case "BinaryExpr":
        visit(expr.left);
        visit(expr.right);
        break;
      case "CallExpr":
      case "NewExpr":
        this.checkKeywordCall(expr);
        visit(expr.callee);
        for (const arg of expr.args) visit(valueOf(arg));
        break;
      case "MemberExpr":
        visit(expr.object);
        break;
      case "IndexExpr":
        visit(expr.object);
        visit(expr.index);
        break;
      case "ArrayLiteral":
        for (const element of expr.elements) visit(valueOf(element));
        break;
      case "ObjectLiteral":
        this.checkFields(
          expr.properties.flatMap((prop) => (prop.kind === "Spread" ? [] : [{ name: prop.key, loc: prop.loc }])),
        );
        for (const prop of expr.properties) visit(valueOf(prop));
        break;
      case "TemplateString":
        for (const part of expr.parts) {
          if (part.kind === "expr" && part.expr) visit(part.expr);
        }
        break;
      default:
        break;
    }
  }

  /** `typeof(x)` and the like are not functions, so they cannot take what a function takes */
  private checkKeywordCall({ callee, args, loc }: CallExprNode | NewExprNode): void {
    if (callee.kind !== "Identifier") return;
    // JavaScript would read `typeof(a, b)` as the type of `b`
    const takesOne = isUnaryKeyword(callee.name) && args.length !== 1;
    const isKeyword = isUnaryKeyword(callee.name) || callee.name === "import";
    if (takesOne || (isKeyword && args.some((arg) => arg.kind === "Spread"))) {
      this.fail(`'${callee.name}' takes one value`, loc);
    }
  }

  // ─── Output ───────────────────────────────────────────────────────────────

  private nameGuardTemps(): void {
    let count = 0;
    for (const { stmt, canThrow } of this.guarded) {
      do count++;
      while (this.names.has(`_g${count}`) || this.names.has(`_e${count}`));
      stmt.guardTemps = { value: `_g${count}`, ...(canThrow && { error: `_e${count}` }) };
    }
  }

  private fail(message: string, loc: SourceLocation): never {
    throw new TokirError(message, loc, this.options.source, this.options.filePath);
  }
}

function mayBeUnassigned(name: string): string {
  return `'${name}' may not have a value here, because it is only assigned inside a block that may not run; assign it before that block`;
}

/** Keeps the variables assigned on every path that completes */
function joinFlows(flows: (Flow | null)[]): Flow | null {
  const [first, ...rest] = flows.filter((f) => f !== null);
  if (!first) return null;

  const joined: Flow = new Map();
  for (const [name, bindings] of first) {
    if (!rest.every((f) => f.has(name))) continue;
    joined.set(name, new Set([...bindings, ...rest.flatMap((f) => [...f.get(name)!])]));
  }
  return joined;
}

function currentBinding(binding: Binding): Binding {
  return binding.mergedInto ? currentBinding(binding.mergedInto) : binding;
}

function isInside(scope: Scope | undefined, ancestor: Scope): boolean {
  return scope !== undefined && (scope === ancestor || isInside(scope.parent, ancestor));
}

/** The statement directly inside `ancestor` whose blocks contain `scope` */
function ownerWithin(scope: Scope, ancestor: Scope): BlockStatement {
  return scope.parent === ancestor ? scope.owner! : ownerWithin(scope.parent!, ancestor);
}

function finalizeBindings(unit: Unit): void {
  for (const binding of unit.bindings) {
    if (binding.loop && binding.mutable) binding.loop.isReassigned = true;
    if (binding.kind !== "variable") continue;
    binding.writes.forEach((stmt, i) => {
      const isDecl = i === 0 && !binding.hoisted;
      stmt.bindingKind = !isDecl ? "reassign" : binding.mutable ? "let" : "const";
    });
  }
}

/** The expression inside an item of a list, a call, or an object */
function valueOf(item: ListItemNode | ObjectPropertyNode): ExprNode {
  if (item.kind === "Spread") return item.argument;
  return item.kind === "ObjectProperty" ? item.value : item;
}

/** False only for expressions that clearly just read or combine plain values */
function exprCanThrow(expr: ExprNode): boolean {
  switch (expr.kind) {
    case "Identifier":
    case "NumberLiteral":
    case "BooleanLiteral":
    case "NullLiteral":
    case "StringLiteral":
    case "ArrowFnExpr":
      return false;
    case "UnaryExpr":
      return exprCanThrow(expr.argument);
    case "BinaryExpr":
      return exprCanThrow(expr.left) || exprCanThrow(expr.right);
    default:
      return true;
  }
}

function statementContainsAwait(stmt: StatementNode): boolean {
  switch (stmt.kind) {
    case "VarAssignStmt":
      return (
        exprContainsAwait(stmt.target) ||
        exprContainsAwait(stmt.value) ||
        (stmt.guard ? guardContainsAwait(stmt.guard) : false)
      );
    case "ReturnStmt":
      return stmt.value ? exprContainsAwait(stmt.value) : false;
    case "ThrowStmt":
    case "OutputStmt":
      return exprContainsAwait(stmt.value);
    case "ExprStmt":
      return (
        exprContainsAwait(stmt.expression) ||
        (stmt.guard ? guardContainsAwait(stmt.guard) : false)
      );
    case "IfStmt":
      return (
        exprContainsAwait(stmt.condition) ||
        stmt.thenBody.some(statementContainsAwait) ||
        stmt.elseIfBranches.some(
          (b) => exprContainsAwait(b.condition) || b.body.some(statementContainsAwait),
        ) ||
        (stmt.elseBody ? stmt.elseBody.some(statementContainsAwait) : false)
      );
    case "ForOfStmt":
      return (
        exprContainsAwait(stmt.iterable) || stmt.body.some(statementContainsAwait)
      );
    case "ForRangeStmt":
      return (
        exprContainsAwait(stmt.start) ||
        exprContainsAwait(stmt.end) ||
        stmt.body.some(statementContainsAwait)
      );
    case "WhileStmt":
      return (
        exprContainsAwait(stmt.condition) || stmt.body.some(statementContainsAwait)
      );
  }
}

function guardContainsAwait(guard: GuardActionNode): boolean {
  if (guard.kind === "ReturnStmt") {
    return guard.value ? exprContainsAwait(guard.value) : false;
  }
  return exprContainsAwait(guard.value);
}

function exprContainsAwait(expr: ExprNode): boolean {
  switch (expr.kind) {
    case "AwaitExpr":
      return true;
    case "ArrowFnExpr":
      // Nested arrow function has its own async boundary
      return false;
    case "UnaryExpr":
      return exprContainsAwait(expr.argument);
    case "BinaryExpr":
      return exprContainsAwait(expr.left) || exprContainsAwait(expr.right);
    case "CallExpr":
    case "NewExpr":
      return (
        exprContainsAwait(expr.callee) || expr.args.some((arg) => exprContainsAwait(valueOf(arg)))
      );
    case "MemberExpr":
      return exprContainsAwait(expr.object);
    case "IndexExpr":
      return exprContainsAwait(expr.object) || exprContainsAwait(expr.index);
    case "ArrayLiteral":
      return expr.elements.some((element) => exprContainsAwait(valueOf(element)));
    case "ObjectLiteral":
      return expr.properties.some((prop) => exprContainsAwait(valueOf(prop)));
    case "TemplateString":
      return expr.parts.some(
        (p) => p.kind === "expr" && p.expr !== undefined && exprContainsAwait(p.expr),
      );
    default:
      return false;
  }
}
