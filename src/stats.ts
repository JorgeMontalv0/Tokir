import { getEncoding, type Tiktoken } from "js-tiktoken";

export interface TokenStats {
  label?: string;
  tokirChars: number;
  tsChars: number;
  charSavingsPct: number;
  tokirLines: number;
  tsLines: number;
  lineSavingsPct: number;
  tokirTokensO200k: number;
  tsTokensO200k: number;
  tokenSavingsO200kPct: number;
  tokirTokensCl100k: number;
  tsTokensCl100k: number;
  tokenSavingsCl100kPct: number;
}

let o200kEncoder: Tiktoken | undefined;
let cl100kEncoder: Tiktoken | undefined;

function getEncoders(): { o200k: Tiktoken; cl100k: Tiktoken } {
  if (!o200kEncoder) o200kEncoder = getEncoding("o200k_base");
  if (!cl100kEncoder) cl100kEncoder = getEncoding("cl100k_base");
  return { o200k: o200kEncoder, cl100k: cl100kEncoder };
}

function countNonEmptyLines(text: string): number {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0).length;
}

function savingsPct(tokirCount: number, tsCount: number): number {
  if (tsCount === 0) return 0;
  return Number((((tsCount - tokirCount) / tsCount) * 100).toFixed(1));
}

/** Removes `//` comments, leaving alone any `//` inside a string or its `${...}` parts */
// eslint-disable-next-line sonarjs/cognitive-complexity -- one loop with a case per character; splitting it hides the shared state
function stripComments(source: string, language: "tokir" | "ts"): string {
  const quotes = language === "tokir" ? ['"'] : ['"', "'", "`"];
  const interpolated = language === "tokir" ? '"' : "`";
  let out = "";
  /** Open strings and `${` parts, innermost last; a number counts the braces open inside a part */
  const nesting: (string | number)[] = [];

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    const inside = nesting.at(-1);

    if (typeof inside === "string") {
      if (ch === "\\") {
        out += ch + (source[++i] ?? "");
        continue;
      }
      if (ch === inside || (ch === "\n" && inside !== "`")) {
        nesting.pop();
      } else if (inside === interpolated && ch === "$" && source[i + 1] === "{") {
        nesting.push(0);
        out += "${";
        i++;
        continue;
      }
    } else if (quotes.includes(ch)) {
      nesting.push(ch);
    } else if (ch === "/" && source[i + 1] === "/") {
      while (i + 1 < source.length && source[i + 1] !== "\n") i++;
      continue;
    } else if (inside !== undefined && (ch === "{" || ch === "}")) {
      if (ch === "}" && inside === 0) nesting.pop();
      else nesting[nesting.length - 1] = inside + (ch === "{" ? 1 : -1);
    }
    out += ch;
  }

  return out
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line, i, lines) => line !== "" || (lines[i - 1] ?? "") !== "")
    .join("\n")
    .trim();
}

export function computeStats(
  tokirSource: string,
  tsOutput: string,
  label?: string,
): TokenStats {
  const { o200k, cl100k } = getEncoders();
  const tokirNorm = stripComments(tokirSource, "tokir");
  const tsNorm = stripComments(tsOutput, "ts");

  const tokirChars = tokirNorm.length;
  const tsChars = tsNorm.length;

  const tokirLines = countNonEmptyLines(tokirNorm);
  const tsLines = countNonEmptyLines(tsNorm);

  const tokirTokensO200k = o200k.encode(tokirNorm).length;
  const tsTokensO200k = o200k.encode(tsNorm).length;

  const tokirTokensCl100k = cl100k.encode(tokirNorm).length;
  const tsTokensCl100k = cl100k.encode(tsNorm).length;

  return {
    label,
    tokirChars,
    tsChars,
    charSavingsPct: savingsPct(tokirChars, tsChars),
    tokirLines,
    tsLines,
    lineSavingsPct: savingsPct(tokirLines, tsLines),
    tokirTokensO200k,
    tsTokensO200k,
    tokenSavingsO200kPct: savingsPct(tokirTokensO200k, tsTokensO200k),
    tokirTokensCl100k,
    tsTokensCl100k,
    tokenSavingsCl100kPct: savingsPct(tokirTokensCl100k, tsTokensCl100k),
  };
}

export function formatStatsTable(stats: TokenStats): string {
  const title = stats.label ? `Tokir Token Density Report — ${stats.label}` : "Tokir Token Density Report";
  const pad = (val: string | number, width: number) => String(val).padStart(width);
  const fmtPct = (pct: number) => `${pct >= 0 ? "-" : "+"}${Math.abs(pct).toFixed(1)}%`;

  const rows = [
    ["Metric", "Tokir (.tkr)", "TypeScript (.ts)", "Reduction"],
    ["──────────────────────", "───────────", "────────────────", "─────────"],
    [
      "Tokens (o200k_base)   ",
      pad(stats.tokirTokensO200k, 11),
      pad(stats.tsTokensO200k, 16),
      pad(fmtPct(stats.tokenSavingsO200kPct), 9),
    ],
    [
      "Tokens (cl100k_base)  ",
      pad(stats.tokirTokensCl100k, 11),
      pad(stats.tsTokensCl100k, 16),
      pad(fmtPct(stats.tokenSavingsCl100kPct), 9),
    ],
    [
      "Characters            ",
      pad(stats.tokirChars, 11),
      pad(stats.tsChars, 16),
      pad(fmtPct(stats.charSavingsPct), 9),
    ],
    [
      "Non-empty Lines       ",
      pad(stats.tokirLines, 11),
      pad(stats.tsLines, 16),
      pad(fmtPct(stats.lineSavingsPct), 9),
    ],
  ];

  const lines = [
    title,
    "═".repeat(title.length),
    ...rows.map((r) => r.join("  ")),
  ];

  return lines.join("\n");
}
