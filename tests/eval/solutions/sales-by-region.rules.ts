interface Sale {
  region: string
  amount: number
  refunded?: boolean
}

function salesByRegion(sales: Array<Sale>): Record<string, number> {
  const totals: Record<string, number> = {}
  for (const sale of sales) {
    if (!sale.refunded) {
      totals[sale.region] = (totals[sale.region] ?? 0) + sale.amount
    }
  }
  return totals
}

function topRegion(totals: Record<string, number>): string | null {
  let top: string | null = null
  for (const region of Object.keys(totals).sort()) {
    if (top == null || totals[region] > totals[top]) {
      top = region
    }
  }
  return top
}

export { Sale, salesByRegion, topRegion }
