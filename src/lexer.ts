import type { TemplatePart } from "./ast.js";
import { TokirError, type SourceLocation } from "./errors.js";

export type TokenType =
  // Structure
  | "NEWLINE"
  | "INDENT"
  | "DEDENT"
  | "EOF"
  // Identifiers & Literals
  | "IDENT"
  | "NUMBER"
  | "STRING"
  | "TEMPLATE_STRING"
  // Tokir symbols & operators
  | "AT" // @
  | "HASH" // #
  | "QUESTION" // ?
  | "COLON_QUESTION" // :?
  | "QUESTION_DOT" // ?.
  | "QUESTION_QUESTION" // ??
  | "STAR" // *
  | "TILDE" // ~
  | "BANG" // !
  | "CARET" // ^
  | "COLON" // :
  | "DOT" // .
  | "DOT_DOT" // ..
  | "ELLIPSIS" // ...
  | "COMMA" // ,
  | "ARROW" // =>
  | "LEFT_ARROW" // <-
  | "EQ" // =
  | "EQ_EQ" // == (or ===)
  | "BANG_EQ" // != (or !==)
  | "LT" // <
  | "LT_EQ" // <=
  | "GT" // >
  | "GT_EQ" // >=
  | "PLUS" // +
  | "MINUS" // -
  | "SLASH" // /
  | "PERCENT" // %
  | "PLUS_EQ" // +=
  | "MINUS_EQ" // -=
  | "STAR_EQ" // *=
  | "SLASH_EQ" // /=
  | "AND_AND" // &&
  | "OR_OR" // ||
  | "PIPE" // |
  // Delimiters
  | "LPAREN" // (
  | "RPAREN" // )
  | "LBRACKET" // [
  | "RBRACKET" // ]
  | "LBRACE" // {
  | "RBRACE"; // }

export interface Token {
  type: TokenType;
  value: string;
  templateParts?: TemplatePart[];
  loc: SourceLocation;
  endOffset: number;
}

function isAlpha(ch: string): boolean {
  return (
    (ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z") ||
    ch === "_"
  );
}

function isAlphaNumeric(ch: string): boolean {
  return isAlpha(ch) || (ch >= "0" && ch <= "9");
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

/** Says how to write a number that JavaScript would read differently, or that is not one at all */
function numberProblem(digits: string, rest: string): string | undefined {
  const suffix = /^(?:e[+-]\d+|\w+)/i.exec(rest)?.[0] ?? "";
  const hasExtraZero = /^0\d/.test(digits);
  if (!suffix && !hasExtraZero) return undefined;

  const raw = digits + suffix;
  const isDecimal = /^[\d._]+$/.test(raw);
  const value = Number(raw.replaceAll("_", ""));
  if (Number.isNaN(value)) {
    return `'${raw}' is not a number; write '${digits} * ${suffix}' to multiply, or '${digits} ${suffix}' for two items`;
  }
  const plain = isDecimal ? raw.replaceAll("_", "").replace(/^0+(?=\d)/, "") : String(value);
  return `'${raw}' is not a number in Tokir; write ${/^[\d.]+$/.test(plain) ? `'${plain}'` : "it with plain digits"}`;
}

export interface TokenizeOptions {
  filePath?: string;
  /** Used when tokenizing inline expressions inside `${...}` */
  expressionMode?: boolean;
  baseLoc?: SourceLocation;
}

// eslint-disable-next-line sonarjs/cognitive-complexity -- one loop with a case per character; splitting it hides the shared state
export function tokenize(source: string, options: TokenizeOptions = {}): Token[] {
  const { filePath, expressionMode = false, baseLoc } = options;
  const tokens: Token[] = [];
  const indentStack: number[] = [0];

  let pos = 0;
  let line = baseLoc ? baseLoc.line : 1;
  let col = baseLoc ? baseLoc.column : 1;
  let atLineStart = !expressionMode;
  let delimiterDepth = 0;

  const loc = (): SourceLocation => ({ line, column: col, offset: pos });

  const err = (msg: string, customLoc?: SourceLocation): never => {
    throw new TokirError(msg, customLoc ?? loc(), source, filePath);
  };

  const peek = (offset = 0): string => source[pos + offset] ?? "";

  const advance = (): string => {
    const ch = source[pos] ?? "";
    pos++;
    if (ch === "\n") {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  const push = (type: TokenType, value: string, tokenLoc: SourceLocation, extra?: Partial<Token>) => {
    tokens.push({ type, value, loc: tokenLoc, endOffset: pos, ...extra });
  };

  const atTopLevelLineStart = (): boolean => {
    const last = tokens[tokens.length - 1]?.type;
    return (
      !expressionMode &&
      delimiterDepth === 0 &&
      indentStack.length === 1 &&
      (last === undefined || last === "NEWLINE" || last === "DEDENT")
    );
  };

  // eslint-disable-next-line sonarjs/cognitive-complexity -- each escape and `$` form has its own error message
  const readString = (): void => {
    const startLoc = loc();
    advance(); // opening "

    const parts: TemplatePart[] = [];
    let currentText = "";
    let hasInterpolation = false;

    while (pos < source.length) {
      const ch = peek();
      if (ch === '"') {
        advance();
        if (!hasInterpolation) {
          push("STRING", currentText, startLoc);
        } else {
          if (currentText.length > 0) {
            parts.push({ kind: "text", value: currentText });
          }
          push("TEMPLATE_STRING", "", startLoc, { templateParts: parts });
        }
        return;
      }

      if (ch === "\n" || ch === "\r") {
        err("Unterminated string literal", startLoc);
      }

      if (ch === "\\") {
        advance(); // consume \
        const esc = peek();
        if (!esc) err("Unterminated escape sequence in string", startLoc);
        advance();
        switch (esc) {
          case "n":
            currentText += "\n";
            break;
          case "t":
            currentText += "\t";
            break;
          case "r":
            currentText += "\r";
            break;
          case '"':
            currentText += '"';
            break;
          case "\\":
            currentText += "\\";
            break;
          case "$":
            currentText += "$";
            break;
          default:
            if (isAlphaNumeric(esc)) {
              err(`Unknown escape '\\${esc}' in string; write the character itself`);
            }
            currentText += esc;
            break;
        }
        continue;
      }

      // Interpolation: $ident or ${expr}
      if (ch === "$") {
        const next = peek(1);
        if (next === "{") {
          hasInterpolation = true;
          if (currentText.length > 0) {
            parts.push({ kind: "text", value: currentText });
            currentText = "";
          }
          advance(); // $
          advance(); // {
          const exprLoc = loc();
          let exprSrc = "";
          let braceDepth = 1;
          while (pos < source.length && braceDepth > 0) {
            const c = peek();
            if (c === "\n" || c === "\r") {
              err("Unterminated ${...} interpolation in string", exprLoc);
            }
            if (c === "{") braceDepth++;
            else if (c === "}") {
              braceDepth--;
              if (braceDepth === 0) {
                advance(); // consume closing }
                break;
              }
            }
            exprSrc += advance();
          }
          if (braceDepth !== 0) {
            err("Unterminated ${...} interpolation in string", exprLoc);
          }
          if (exprSrc.trim().length === 0) {
            err("Empty ${} interpolation in string", exprLoc);
          }
          parts.push({ kind: "expr", exprSource: exprSrc, loc: exprLoc });
          continue;
        } else if (isAlpha(next)) {
          hasInterpolation = true;
          if (currentText.length > 0) {
            parts.push({ kind: "text", value: currentText });
            currentText = "";
          }
          advance(); // $
          const exprLoc = loc();
          let ident = "";
          while (pos < source.length && isAlphaNumeric(peek())) {
            ident += advance();
          }
          const access = /^(?:\??\.[a-zA-Z_]\w*|\[)/.exec(source.slice(pos, pos + 64))?.[0];
          if (access) {
            const full = access === "[" ? `${ident}[...]` : `${ident}${access}`;
            err(
              `"$${full}" is ambiguous; write "\${${full}}" to read the value, or "\${${ident}}" followed by the literal text`,
              exprLoc,
            );
          }
          parts.push({ kind: "expr", exprSource: ident, loc: exprLoc });
          continue;
        }
      }

      currentText += advance();
    }

    err("Unterminated string literal", startLoc);
  };

  while (pos < source.length) {
    // Handle indentation at the start of each logical line
    if (atLineStart && delimiterDepth === 0) {
      let spaces = 0;
      const lineStartLoc = loc();
      while (pos < source.length) {
        const ch = peek();
        if (ch === " ") {
          spaces++;
          advance();
        } else if (ch === "\t") {
          err("Tabs are not allowed for indentation; use strictly 2 spaces", loc());
        } else {
          break;
        }
      }

      const ch = peek();
      // Blank line or CRLF
      if (ch === "\r") {
        advance();
        if (peek() === "\n") advance();
        continue;
      }
      if (ch === "\n") {
        advance();
        continue;
      }
      // Comment-only line
      if (ch === "/" && peek(1) === "/") {
        while (pos < source.length && peek() !== "\n") {
          advance();
        }
        if (peek() === "\n") advance();
        continue;
      }
      // End of file after trailing spaces
      if (ch === "") {
        break;
      }

      atLineStart = false;

      if (spaces % 2 !== 0) {
        err(
          `Invalid indentation of ${spaces} space(s); Tokir requires strictly 2 spaces per block`,
          lineStartLoc,
        );
      }

      const currentIndent = indentStack[indentStack.length - 1] ?? 0;
      if (spaces > currentIndent) {
        if (spaces !== currentIndent + 2) {
          err(
            `Unexpected indentation of ${spaces} spaces (expected ${currentIndent + 2})`,
            lineStartLoc,
          );
        }
        indentStack.push(spaces);
        push("INDENT", "", loc());
      } else if (spaces < currentIndent) {
        while (
          indentStack.length > 1 &&
          (indentStack[indentStack.length - 1] ?? 0) > spaces
        ) {
          indentStack.pop();
          push("DEDENT", "", loc());
        }
        if ((indentStack[indentStack.length - 1] ?? 0) !== spaces) {
          err(`Inconsistent dedent to ${spaces} spaces`, lineStartLoc);
        }
      }
    }

    const ch = peek();
    if (!ch) break;

    // Whitespace within a line
    if (ch === " " || ch === "\t" || ch === "\r") {
      advance();
      continue;
    }

    // Inline comment
    if (ch === "/" && peek(1) === "/") {
      while (pos < source.length && peek() !== "\n") {
        advance();
      }
      continue;
    }

    // Newline
    if (ch === "\n") {
      const nlLoc = loc();
      advance();
      if (delimiterDepth === 0 && !expressionMode) {
        const last = tokens[tokens.length - 1];
        if (last && last.type !== "NEWLINE" && last.type !== "INDENT") {
          push("NEWLINE", "\n", nlLoc);
        }
        atLineStart = true;
      }
      continue;
    }

    // Strings
    if (ch === '"') {
      readString();
      continue;
    }

    // Numbers
    if (isDigit(ch)) {
      const startLoc = loc();
      let numStr = "";
      while (pos < source.length && isDigit(peek())) {
        numStr += advance();
      }
      if (peek() === "." && peek(1) !== "." && isDigit(peek(1))) {
        numStr += advance(); // .
        while (pos < source.length && isDigit(peek())) {
          numStr += advance();
        }
      }
      const problem = numberProblem(numStr, source.slice(pos));
      if (problem) err(problem, startLoc);
      push("NUMBER", numStr, startLoc);
      continue;
    }

    // Identifiers
    if (isAlpha(ch)) {
      const startLoc = loc();
      let id = "";
      while (pos < source.length && isAlphaNumeric(peek())) {
        id += advance();
      }
      push("IDENT", id, startLoc);
      continue;
    }

    // Operators & Punctuation
    const startLoc = loc();
    const two = ch + peek(1);
    const three = two + peek(2);

    if (three === "===") {
      advance();
      advance();
      advance();
      push("EQ_EQ", "===", startLoc);
      continue;
    }
    if (three === "!==") {
      advance();
      advance();
      advance();
      push("BANG_EQ", "!==", startLoc);
      continue;
    }
    if (three === "...") {
      advance();
      advance();
      advance();
      push("ELLIPSIS", "...", startLoc);
      continue;
    }

    switch (two) {
      case ":?":
        advance();
        advance();
        push("COLON_QUESTION", ":?", startLoc);
        continue;
      case "?.":
        advance();
        advance();
        push("QUESTION_DOT", "?.", startLoc);
        continue;
      case "??":
        advance();
        advance();
        push("QUESTION_QUESTION", "??", startLoc);
        continue;
      case "..":
        advance();
        advance();
        push("DOT_DOT", "..", startLoc);
        continue;
      case "=>":
        advance();
        advance();
        push("ARROW", "=>", startLoc);
        continue;
      case "<-":
        // Only an import at the start of a top-level line; elsewhere it is `<` then `-`
        if (!atTopLevelLineStart()) break;
        advance();
        advance();
        push("LEFT_ARROW", "<-", startLoc);
        continue;
      case "==":
        advance();
        advance();
        push("EQ_EQ", "==", startLoc);
        continue;
      case "!=":
        advance();
        advance();
        push("BANG_EQ", "!=", startLoc);
        continue;
      case "<=":
        advance();
        advance();
        push("LT_EQ", "<=", startLoc);
        continue;
      case ">=":
        advance();
        advance();
        push("GT_EQ", ">=", startLoc);
        continue;
      case "+=":
        advance();
        advance();
        push("PLUS_EQ", "+=", startLoc);
        continue;
      case "-=":
        advance();
        advance();
        push("MINUS_EQ", "-=", startLoc);
        continue;
      case "*=":
        advance();
        advance();
        push("STAR_EQ", "*=", startLoc);
        continue;
      case "/=":
        advance();
        advance();
        push("SLASH_EQ", "/=", startLoc);
        continue;
      case "&&":
        advance();
        advance();
        push("AND_AND", "&&", startLoc);
        continue;
      case "||":
        advance();
        advance();
        push("OR_OR", "||", startLoc);
        continue;
    }

    advance();
    switch (ch) {
      case "@":
        push("AT", "@", startLoc);
        break;
      case "#":
        push("HASH", "#", startLoc);
        break;
      case "?":
        push("QUESTION", "?", startLoc);
        break;
      case "*":
        push("STAR", "*", startLoc);
        break;
      case "~":
        push("TILDE", "~", startLoc);
        break;
      case "!":
        push("BANG", "!", startLoc);
        break;
      case "^":
        push("CARET", "^", startLoc);
        break;
      case ":":
        push("COLON", ":", startLoc);
        break;
      case ".":
        push("DOT", ".", startLoc);
        break;
      case ",":
        push("COMMA", ",", startLoc);
        break;
      case "=":
        push("EQ", "=", startLoc);
        break;
      case "<":
        push("LT", "<", startLoc);
        break;
      case ">":
        push("GT", ">", startLoc);
        break;
      case "+":
        push("PLUS", "+", startLoc);
        break;
      case "-":
        push("MINUS", "-", startLoc);
        break;
      case "/":
        push("SLASH", "/", startLoc);
        break;
      case "%":
        push("PERCENT", "%", startLoc);
        break;
      case "|":
        push("PIPE", "|", startLoc);
        break;
      case "(":
        delimiterDepth++;
        push("LPAREN", "(", startLoc);
        break;
      case ")":
        delimiterDepth = Math.max(0, delimiterDepth - 1);
        push("RPAREN", ")", startLoc);
        break;
      case "[":
        delimiterDepth++;
        push("LBRACKET", "[", startLoc);
        break;
      case "]":
        delimiterDepth = Math.max(0, delimiterDepth - 1);
        push("RBRACKET", "]", startLoc);
        break;
      case "{":
        delimiterDepth++;
        push("LBRACE", "{", startLoc);
        break;
      case "}":
        delimiterDepth = Math.max(0, delimiterDepth - 1);
        push("RBRACE", "}", startLoc);
        break;
      default:
        err(`Unexpected character '${ch}'`, startLoc);
    }
  }

  const endLoc = loc();
  if (!expressionMode) {
    const last = tokens[tokens.length - 1];
    if (last && last.type !== "NEWLINE" && last.type !== "DEDENT") {
      push("NEWLINE", "\n", endLoc);
    }
    while (indentStack.length > 1) {
      indentStack.pop();
      push("DEDENT", "", endLoc);
    }
  }
  push("EOF", "", endLoc);
  return tokens;
}
