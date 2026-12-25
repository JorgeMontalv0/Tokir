export interface OrderItem {
  sku: string;
  qty: number;
  unitPrice: number;
}

export interface Order {
  id: string;
  customerName: string;
  vip: boolean;
  items: OrderItem[];
  coupon?: string;
}

export interface OrderReceipt {
  orderId: string;
  subtotal: number;
  discount: number;
  total: number;
  tier: string;
}

function calculateSubtotal(items: OrderItem[]) {
  let sum = 0;
  for (const item of items) {
    if (item.qty <= 0) throw new Error(`InvalidQuantity for ${item.sku}`);
    sum += item.qty * item.unitPrice;
  }
  return sum;
}

function resolveTier(subtotal: number, vip: boolean) {
  if (vip && subtotal >= 200) return "platinum";
  if (vip || subtotal >= 100) return "gold";
  return "standard";
}

export function processOrder(order: Order): OrderReceipt {
  if (order.items.length === 0) throw new Error("EmptyOrder");
  const subtotal = calculateSubtotal(order.items);
  const tier = resolveTier(subtotal, order.vip);

  let discountRate = tier === "platinum" ? 0.2 : tier === "gold" ? 0.1 : 0;
  if (order.coupon === "TOKIR10") discountRate += 0.05;

  const discount = Math.round(subtotal * discountRate * 100) / 100;
  const total = Math.round((subtotal - discount) * 100) / 100;
  return { orderId: order.id, subtotal, discount, total, tier };
}

// Demo execution
const sampleOrder: Order = {
  id: "ORD-2026-01",
  customerName: "Ada Lovelace",
  vip: true,
  coupon: "TOKIR10",
  items: [
    { sku: "GPU-H200", qty: 2, unitPrice: 120 },
    { sku: "NVLINK-CABLE", qty: 1, unitPrice: 40 },
  ],
};

const r = processOrder(sampleOrder);
console.log(
  `Order ${r.orderId} [${r.tier}] -> Subtotal: $${r.subtotal}, Discount: $${r.discount}, Total: $${r.total}`,
);
