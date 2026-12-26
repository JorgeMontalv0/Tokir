export function shippingCost(weight: number, country: string, isMember: boolean): number {
  if (weight <= 0) throw new Error("InvalidWeight");
  if (weight > 20) throw new Error("TooHeavy");
  let cost = weight <= 1 ? 5 : weight <= 5 ? 9 : 20;
  if (country !== "MX") cost *= 2;
  if (!isMember) return cost;
  return country === "MX" && weight <= 5 ? 0 : cost / 2;
}
