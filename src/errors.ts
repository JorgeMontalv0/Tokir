export interface SourceLocation {
  line: number; // 1-indexed
  column: number; // 1-indexed
  offset: number; // 0-indexed
}

export class TokirError extends Error {
  public readonly line: number;
  public readonly column: number;
  public readonly sourceLine?: string;
  public readonly filePath?: string;

  constructor(
    message: string,
    loc: { line: number; column: number },
    source?: string,
    filePath?: string,
  ) {
    const lines = source ? source.split(/\r?\n/) : undefined;
    const sourceLine = lines?.[loc.line - 1];
    const locationLabel = filePath
      ? `${filePath}:${loc.line}:${loc.column}`
      : `line ${loc.line}, col ${loc.column}`;

    const caret =
      sourceLine !== undefined
        ? `\n  ${loc.line} | ${sourceLine}\n  ${" ".repeat(String(loc.line).length)} | ${" ".repeat(Math.max(0, loc.column - 1))}^`
        : "";

    super(`TokirError at ${locationLabel}: ${message}${caret}`);
    this.name = "TokirError";
    this.line = loc.line;
    this.column = loc.column;
    this.sourceLine = sourceLine;
    this.filePath = filePath;
  }
}
