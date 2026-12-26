export interface Line {
  description: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
}

export interface Invoice {
  subtotal: number;
  tax: number;
  total: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function invoiceTotal(lines: Line[], taxRate: number): Invoice {
  if (lines.length === 0) throw new Error("EmptyInvoice");
  let sum = 0;
  for (const { description, quantity, unitPrice, discount = 0 } of lines) {
    if (quantity < 1) throw new Error(`InvalidQuantity: ${description}`);
    sum += quantity * unitPrice * (1 - discount);
  }
  const subtotal = round(sum);
  const tax = round(subtotal * taxRate);
  return { subtotal, tax, total: round(subtotal + tax) };
}
