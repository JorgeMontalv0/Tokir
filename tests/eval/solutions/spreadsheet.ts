export interface Token {
  kind: string;
  text: string;
}

type Values = Record<string, number | string>;

const CELL = /^([A-Z]+)([1-9]\d*)$/;
const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|([A-Z]+[1-9]\d*)|([A-Z]+(?!\d))|([-+*/(),:<>]))/y;
const KINDS = ["number", "cell", "name", "symbol"];

export function columnName(index: number): string {
  let name = "";
  for (let left = index; left > 0; left = Math.floor((left - 1) / 26)) {
    name = String.fromCharCode(65 + ((left - 1) % 26)) + name;
  }
  return name;
}

export function columnIndex(name: string): number {
  return [...name].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0);
}

function position(cell: string): [column: number, row: number] {
  const match = CELL.exec(cell);
  if (!match) throw new Error(`InvalidCell: ${cell}`);
  return [columnIndex(match[1]!), Number(match[2])];
}

export function expandRange(from: string, to: string): string[] {
  const [column1, row1] = position(from);
  const [column2, row2] = position(to);
  const cells: string[] = [];
  for (let row = Math.min(row1, row2); row <= Math.max(row1, row2); row++) {
    for (let column = Math.min(column1, column2); column <= Math.max(column1, column2); column++) {
      cells.push(columnName(column) + row);
    }
  }
  return cells;
}

export function tokenize(formula: string): Token[] {
  const text = formula.trimEnd();
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  let at = 0;
  while (at < text.length) {
    const match = TOKEN.exec(text);
    if (!match) throw new Error(`UnexpectedCharacter: ${text.slice(at).trimStart()[0]}`);
    const kind = match.slice(1).findIndex((one) => one !== undefined);
    tokens.push({ kind: KINDS[kind]!, text: match[kind + 1]! });
    at = TOKEN.lastIndex;
  }
  return tokens;
}

export function references(formula: string): string[] {
  const tokens = tokenize(formula);
  const cells = tokens.flatMap(({ kind, text }, i) => {
    if (kind !== "cell") return [];
    const end = tokens[i + 2];
    return tokens[i + 1]?.text === ":" && end?.kind === "cell" ? expandRange(text, end.text) : [text];
  });
  return [...new Set(cells)];
}

const LISTS: Record<string, ((numbers: number[]) => number) | undefined> = {
  SUM: (numbers) => numbers.reduce((sum, one) => sum + one, 0),
  MIN: (numbers) => (numbers.length > 0 ? Math.min(...numbers) : 0),
  MAX: (numbers) => (numbers.length > 0 ? Math.max(...numbers) : 0),
  COUNT: (numbers) => numbers.length,
};

export function evaluate(formula: string, values: Values): number {
  const tokens = tokenize(formula);
  let at = 0;

  const next = (...texts: string[]): string | undefined =>
    texts.includes(tokens[at]?.text ?? "") ? tokens[at++]!.text : undefined;
  const expect = (text: string): void => {
    if (!next(text)) throw new Error("InvalidFormula");
  };

  function comparison(): number {
    let left = sum();
    for (let sign = next("<", ">"); sign; sign = next("<", ">")) {
      const right = sum();
      left = Number(sign === "<" ? left < right : left > right);
    }
    return left;
  }

  function sum(): number {
    let left = product();
    for (let sign = next("+", "-"); sign; sign = next("+", "-")) {
      const right = product();
      left = sign === "+" ? left + right : left - right;
    }
    return left;
  }

  function product(): number {
    let left = unary();
    for (let sign = next("*", "/"); sign; sign = next("*", "/")) {
      const right = unary();
      if (sign === "/" && right === 0) throw new Error("DivisionByZero");
      left = sign === "*" ? left * right : left / right;
    }
    return left;
  }

  const unary = (): number => (next("-") ? -unary() : primary());

  function primary(): number {
    if (next("(")) {
      const value = comparison();
      expect(")");
      return value;
    }
    const token = tokens[at++];
    if (token?.kind === "number") return Number(token.text);
    if (token?.kind === "cell") {
      const value = values[token.text] ?? 0;
      if (typeof value === "string") throw new Error(`NotANumber: ${token.text}`);
      return value;
    }
    if (token?.kind !== "name") throw new Error("InvalidFormula");
    expect("(");
    return call(token.text);
  }

  function call(name: string): number {
    const list = LISTS[name];
    if (!list && name !== "IF" && name !== "ROUND") throw new Error(`UnknownFunction: ${name}`);
    const args: number[] = [];
    do {
      const [from, colon, to] = tokens.slice(at, at + 3);
      if (list && from?.kind === "cell" && colon?.text === ":" && to?.kind === "cell") {
        at += 3;
        args.push(...expandRange(from.text, to.text).map((cell) => values[cell]).filter((one) => typeof one === "number"));
      } else {
        args.push(comparison());
      }
    } while (next(","));
    expect(")");
    if (list) return list(args);
    if (args.length !== (name === "IF" ? 3 : 2)) throw new Error("InvalidFormula");
    const [first, second, third] = args as [number, number, number];
    if (name === "IF") return first !== 0 ? second : third;
    return Math.round(first * 10 ** second) / 10 ** second;
  }

  const result = comparison();
  if (at < tokens.length) throw new Error("InvalidFormula");
  return result;
}

export function calculate(sheet: Record<string, string>): Values {
  const values: Values = {};
  const pending = new Set<string>();

  function formulaValue(formula: string): number | string {
    try {
      for (const cell of references(formula)) {
        const value = cell in sheet ? valueOf(cell) : 0;
        if (typeof value === "string" && value.startsWith("#")) return value;
      }
      return evaluate(formula, values);
    } catch (error) {
      return `#${(error as Error).message}`;
    }
  }

  function valueOf(cell: string): number | string {
    const known = values[cell];
    if (known !== undefined) return known;
    if (pending.has(cell)) return "#Cycle";
    pending.add(cell);
    const text = sheet[cell]!;
    let value: number | string = text;
    if (text.startsWith("=")) value = formulaValue(text.slice(1));
    else if (/^-?\d+(\.\d+)?$/.test(text)) value = Number(text);
    values[cell] = value;
    return value;
  }

  for (const cell of Object.keys(sheet)) valueOf(cell);
  return values;
}

export function toTable(values: Values): string {
  const places = Object.keys(values).map(position);
  const lastColumn = Math.max(0, ...places.map(([column]) => column));
  const lastRow = Math.max(0, ...places.map(([, row]) => row));
  const show = (value: number | string | undefined): string =>
    typeof value === "number" && !Number.isInteger(value) ? value.toFixed(2) : String(value ?? "");
  return Array.from({ length: lastRow }, (_, row) =>
    Array.from({ length: lastColumn }, (_, column) => show(values[columnName(column + 1) + (row + 1)])).join("|"),
  ).join("\n");
}
