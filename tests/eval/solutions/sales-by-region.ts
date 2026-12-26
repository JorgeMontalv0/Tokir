export interface Sale {
  region: string;
  amount: number;
  refunded?: boolean;
}

export function salesByRegion(sales: Sale[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const { region, amount, refunded } of sales) {
    if (!refunded) totals[region] = (totals[region] ?? 0) + amount;
  }
  return totals;
}

export function topRegion(totals: Record<string, number>): string | null {
  let top: string | null = null;
  for (const region of Object.keys(totals).sort()) {
    if (top === null || totals[region] > totals[top]) top = region;
  }
  return top;
}
