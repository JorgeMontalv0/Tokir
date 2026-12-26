import type { SourceLocation } from "./errors.js";

// ─── Types ──────────────────────────────────────────────────────────────────

export type TypeNode =
  | PrimitiveTypeNode
  | NamedTypeNode
  | ArrayTypeNode
  | RecordTypeNode
  | NullableTypeNode
  | UnionTypeNode;

export interface PrimitiveTypeNode {
  kind: "PrimitiveType";
  name: "s" | "n" | "b" | "v" | "a";
  loc: SourceLocation;
}

export interface NamedTypeNode {
  kind: "NamedType";
  name: string;
  typeArgs?: TypeNode[];
  loc: SourceLocation;
}

export interface ArrayTypeNode {
  kind: "ArrayType";
  elementType: TypeNode;
  loc: SourceLocation;
}

export interface RecordTypeNode {
  kind: "RecordType";
  keyType: TypeNode;
  valueType: TypeNode;
  loc: SourceLocation;
}

export interface NullableTypeNode {
  kind: "NullableType";
  inner: TypeNode;
  loc: SourceLocation;
}

export interface UnionTypeNode {
  kind: "UnionType";
  types: TypeNode[];
  loc: SourceLocation;
}

// ─── Program & Top-Level Declarations ───────────────────────────────────────

export interface ProgramNode {
  kind: "Program";
  body: TopLevelNode[];
  loc: SourceLocation;
}

export type TopLevelNode =
  | ImportDeclNode
  | StructDeclNode
  | FunctionDeclNode
  | StatementNode;

export interface ImportDeclNode {
  kind: "ImportDecl";
  defaultImport?: string;
  namedImports: string[];
  source: string;
  loc: SourceLocation;
}

export interface StructFieldNode {
  kind: "StructField";
  name: string;
  typeAnnotation: TypeNode;
  optional: boolean;
  loc: SourceLocation;
}

export interface StructDeclNode {
  kind: "StructDecl";
  name: string;
  exported: boolean;
  fields: StructFieldNode[];
  loc: SourceLocation;
}

export interface ParamNode {
  kind: "Param";
  name: string;
  typeAnnotation: TypeNode;
  optional: boolean;
  loc: SourceLocation;
}

export interface FunctionDeclNode {
  kind: "FunctionDecl";
  name: string;
  exported: boolean;
  params: ParamNode[];
  returnType: TypeNode;
  body: StatementNode[];
  /** Computed by analyzer: true if body uses `~` (await) */
  isAsync?: boolean;
  loc: SourceLocation;
}

// ─── Statements ─────────────────────────────────────────────────────────────

/** A variable first assigned inside a statement's blocks but used outside them */
export interface HoistedDecl {
  name: string;
  typeAnnotation?: TypeNode;
}

export interface BlockStatementBase {
  /** Computed by analyzer: variables to declare right before this statement */
  hoisted?: HoistedDecl[];
}

export type GuardActionNode = ReturnStmtNode | ThrowStmtNode;

/** Names of the temporaries a guard needs in the generated code */
export interface GuardTemps {
  /** Holds the value while the guard checks it */
  value: string;
  /** Holds the caught error; set only if evaluating the value can throw */
  error?: string;
}

export type StatementNode =
  | VarAssignStmtNode
  | ReturnStmtNode
  | ThrowStmtNode
  | OutputStmtNode
  | IfStmtNode
  | ForOfStmtNode
  | ForRangeStmtNode
  | WhileStmtNode
  | ExprStmtNode;

export interface VarAssignStmtNode {
  kind: "VarAssignStmt";
  target: AssignTargetNode;
  operator: "=" | "+=" | "-=" | "*=" | "/=";
  typeAnnotation?: TypeNode;
  value: ExprNode;
  guard?: GuardActionNode;
  exported?: boolean;
  /** Computed by analyzer for identifier bindings: 'const' | 'let' | 'reassign' */
  bindingKind?: "const" | "let" | "reassign";
  /** Computed by analyzer; without it, the guard checks the new variable in place */
  guardTemps?: GuardTemps;
  loc: SourceLocation;
}

export type AssignTargetNode =
  | IdentifierExprNode
  | MemberExprNode
  | IndexExprNode;

export interface ReturnStmtNode {
  kind: "ReturnStmt";
  value?: ExprNode;
  loc: SourceLocation;
}

export interface ThrowStmtNode {
  kind: "ThrowStmt";
  value: ExprNode;
  loc: SourceLocation;
}

export interface OutputStmtNode {
  kind: "OutputStmt";
  level: "log" | "error";
  value: ExprNode;
  loc: SourceLocation;
}

export interface ElseIfBranch {
  condition: ExprNode;
  body: StatementNode[];
  loc: SourceLocation;
}

export interface IfStmtNode extends BlockStatementBase {
  kind: "IfStmt";
  condition: ExprNode;
  thenBody: StatementNode[];
  elseIfBranches: ElseIfBranch[];
  elseBody?: StatementNode[];
  loc: SourceLocation;
}

export interface ForOfStmtNode extends BlockStatementBase {
  kind: "ForOfStmt";
  itemName: string;
  indexName?: string;
  iterable: ExprNode;
  body: StatementNode[];
  /** Computed by analyzer: true if the body assigns to the item or index */
  isReassigned?: boolean;
  loc: SourceLocation;
}

export interface ForRangeStmtNode extends BlockStatementBase {
  kind: "ForRangeStmt";
  varName: string;
  start: ExprNode;
  end: ExprNode;
  body: StatementNode[];
  loc: SourceLocation;
}

export interface WhileStmtNode extends BlockStatementBase {
  kind: "WhileStmt";
  condition: ExprNode;
  body: StatementNode[];
  loc: SourceLocation;
}

export interface ExprStmtNode {
  kind: "ExprStmt";
  expression: ExprNode;
  guard?: GuardActionNode;
  /** Computed by analyzer; without it, the guard checks the new variable in place */
  guardTemps?: GuardTemps;
  loc: SourceLocation;
}

// ─── Expressions ────────────────────────────────────────────────────────────

export type ExprNode =
  | IdentifierExprNode
  | NumberLiteralNode
  | BooleanLiteralNode
  | NullLiteralNode
  | StringLiteralNode
  | TemplateStringNode
  | ArrayLiteralNode
  | ObjectLiteralNode
  | UnaryExprNode
  | AwaitExprNode
  | BinaryExprNode
  | CallExprNode
  | MemberExprNode
  | IndexExprNode
  | ArrowFnExprNode
  | NewExprNode;

export interface IdentifierExprNode {
  kind: "Identifier";
  name: string;
  loc: SourceLocation;
}

export interface NumberLiteralNode {
  kind: "NumberLiteral";
  raw: string;
  value: number;
  loc: SourceLocation;
}

export interface BooleanLiteralNode {
  kind: "BooleanLiteral";
  value: boolean;
  loc: SourceLocation;
}

export interface NullLiteralNode {
  kind: "NullLiteral";
  loc: SourceLocation;
}

export interface StringLiteralNode {
  kind: "StringLiteral";
  value: string;
  loc: SourceLocation;
}

export type TemplatePart =
  | { kind: "text"; value: string }
  | { kind: "expr"; exprSource: string; expr?: ExprNode; loc: SourceLocation };

export interface TemplateStringNode {
  kind: "TemplateString";
  parts: TemplatePart[];
  loc: SourceLocation;
}

/** `...value`: the items of a list, or the fields of an object, copied into another one */
export interface SpreadNode {
  kind: "Spread";
  argument: ExprNode;
  loc: SourceLocation;
}

/** What goes between the brackets of a list or the parentheses of a call */
export type ListItemNode = ExprNode | SpreadNode;

export interface ArrayLiteralNode {
  kind: "ArrayLiteral";
  elements: ListItemNode[];
  loc: SourceLocation;
}

export interface ObjectPropertyNode {
  kind: "ObjectProperty";
  key: string;
  value: ExprNode;
  shorthand: boolean;
  loc: SourceLocation;
}

export interface ObjectLiteralNode {
  kind: "ObjectLiteral";
  properties: (ObjectPropertyNode | SpreadNode)[];
  loc: SourceLocation;
}

export interface UnaryExprNode {
  kind: "UnaryExpr";
  operator: "!" | "-" | "+";
  argument: ExprNode;
  loc: SourceLocation;
}

export interface AwaitExprNode {
  kind: "AwaitExpr";
  argument: ExprNode;
  loc: SourceLocation;
}

export interface BinaryExprNode {
  kind: "BinaryExpr";
  operator:
    | "+"
    | "-"
    | "*"
    | "/"
    | "%"
    | "=="
    | "!="
    | "<"
    | "<="
    | ">"
    | ">="
    | "&&"
    | "||"
    | "??";
  left: ExprNode;
  right: ExprNode;
  loc: SourceLocation;
}

export interface CallExprNode {
  kind: "CallExpr";
  callee: ExprNode;
  args: ListItemNode[];
  loc: SourceLocation;
}

export interface MemberExprNode {
  kind: "MemberExpr";
  object: ExprNode;
  property: string;
  optional: boolean;
  loc: SourceLocation;
}

export interface IndexExprNode {
  kind: "IndexExpr";
  object: ExprNode;
  index: ExprNode;
  loc: SourceLocation;
}

export interface ArrowFnExprNode {
  kind: "ArrowFnExpr";
  params: { name: string; typeAnnotation?: TypeNode; loc: SourceLocation }[];
  returnType?: TypeNode;
  body: ExprNode;
  isAsync?: boolean;
  loc: SourceLocation;
}

export interface NewExprNode {
  kind: "NewExpr";
  callee: ExprNode;
  args: ListItemNode[];
  loc: SourceLocation;
}
