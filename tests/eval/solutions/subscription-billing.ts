export interface Subscription {
  plan: string;
  seats: number;
  yearly: boolean;
  country: string;
  business: boolean;
  coupon?: string;
  months: number;
}

export interface Usage {
  calls: number;
  storage: number;
}

export interface InvoiceLine {
  label: string;
  amount: number;
}

export interface Invoice {
  lines: InvoiceLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
}

export interface PlanChange {
  credit: number;
  charge: number;
  due: number;
  balance: number;
}

export interface Payment {
  day: number;
  amount: number;
}

interface Plan {
  /** Price of a seat from a number of seats, the highest number first */
  prices: [from: number, price: number][];
  calls: number;
  storage: number;
}

const PLANS: Record<string, Plan | undefined> = {
  solo: { prices: [[1, 12]], calls: 1000, storage: 5 },
  team: { prices: [[50, 15], [10, 18], [1, 20]], calls: 10000, storage: 50 },
  business: { prices: [[100, 28], [25, 32], [1, 35]], calls: 100000, storage: 500 },
};

const EUROPE: Record<string, number | undefined> = { ES: 0.21, FR: 0.2, DE: 0.19 };

const round = (value: number) => Math.round(value * 100) / 100;

function findPlan(name: string): Plan {
  const plan = PLANS[name];
  if (!plan) throw new Error(`UnknownPlan: ${name}`);
  return plan;
}

export function seatPrice(plan: string, seats: number): number {
  const { prices } = findPlan(plan);
  if (seats < 1 || !Number.isInteger(seats)) throw new Error("InvalidSeats");
  if (plan === "solo" && seats > 1) throw new Error("TooManySeats");
  return prices.find(([from]) => seats >= from)![1];
}

export function basePrice({ plan, seats, yearly }: Subscription): number {
  const month = seatPrice(plan, seats) * seats;
  return round(yearly ? month * 12 * 0.8 : month);
}

export function usageLines(plan: string, usage: Usage): InvoiceLine[] {
  const included = findPlan(plan);
  const lines: InvoiceLine[] = [];
  const calls = usage.calls - included.calls;
  if (calls > 0) {
    const amount =
      Math.min(calls, 10000) * 0.002 +
      Math.min(Math.max(calls - 10000, 0), 90000) * 0.001 +
      Math.max(calls - 100000, 0) * 0.0005;
    lines.push({ label: `Extra calls: ${calls}`, amount: round(amount) });
  }
  const storage = Math.ceil(usage.storage - included.storage);
  if (storage > 0) lines.push({ label: `Extra storage: ${storage} GB`, amount: round(storage * 0.15) });
  return lines;
}

function loyalty(months: number): number {
  if (months >= 36) return 0.15;
  if (months >= 24) return 0.1;
  return months >= 12 ? 0.05 : 0;
}

export function discountFor(coupon: string | null | undefined, subtotal: number, months: number): number {
  if (coupon == null) return 0;
  switch (coupon) {
    case "WELCOME":
      return months < 3 ? round(subtotal / 2) : 0;
    case "LOYAL":
      return round(subtotal * loyalty(months));
    case "MINUS30":
      return subtotal >= 100 ? 30 : 0;
    default:
      throw new Error(`UnknownCoupon: ${coupon}`);
  }
}

export function taxRate(country: string, business: boolean): number {
  if (country === "MX") return 0.16;
  return business ? 0 : (EUROPE[country] ?? 0);
}

export function buildInvoice(subscription: Subscription, usage: Usage): Invoice {
  const { plan, seats, yearly, country, business, coupon, months } = subscription;
  const amount = basePrice(subscription);
  const name = plan[0]!.toUpperCase() + plan.slice(1);
  const label = `${name}, ${seats} ${seats === 1 ? "seat" : "seats"}${yearly ? ", yearly" : ""}`;
  const lines = [{ label, amount }, ...usageLines(plan, usage)];
  const subtotal = round(lines.reduce((sum, line) => sum + line.amount, 0));
  const discount = discountFor(coupon, subtotal, months);
  const tax = round((subtotal - discount) * taxRate(country, business));
  return { lines, subtotal, discount, tax, total: round(subtotal - discount + tax) };
}

export function changePlan(from: Subscription, to: Subscription, daysLeft: number, days: number): PlanChange {
  if (from.yearly !== to.yearly) throw new Error("DifferentPeriod");
  if (daysLeft < 0 || daysLeft > days) throw new Error("InvalidDays");
  const credit = round((basePrice(from) * daysLeft) / days);
  const charge = round((basePrice(to) * daysLeft) / days);
  return {
    credit,
    charge,
    due: round(Math.max(charge - credit, 0)),
    balance: round(Math.max(credit - charge, 0)),
  };
}

export function accountStatus(total: number, payments: Payment[], dueDay: number, today: number): string {
  const paid = payments.filter(({ day }) => day <= today).reduce((sum, { amount }) => sum + amount, 0);
  if (round(paid) >= total) return "paid";
  const late = today - dueDay;
  if (late <= 0) return "pending";
  if (late <= 15) return "late";
  return late <= 60 ? "suspended" : "cancelled";
}
