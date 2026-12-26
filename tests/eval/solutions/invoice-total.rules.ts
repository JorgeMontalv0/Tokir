interface Line {
  description: string
  quantity: number
  unitPrice: number
  discount?: number
}

interface Invoice {
  subtotal: number
  tax: number
  total: number
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

function invoiceTotal(lines: Array<Line>, taxRate: number): Invoice {
  if (lines.length === 0) {
    throw new Error('EmptyInvoice')
  }
  let sum = 0
  for (const line of lines) {
    if (line.quantity < 1) {
      throw new Error(`InvalidQuantity: ${line.description}`)
    }
    sum += line.quantity * line.unitPrice * (1 - (line.discount ?? 0))
  }
  const subtotal = round(sum)
  const tax = round(subtotal * taxRate)
  return { subtotal, tax, total: round(subtotal + tax) }
}

export { Line, Invoice, invoiceTotal }
