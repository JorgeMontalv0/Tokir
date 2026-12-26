export interface Item {
  code: string;
  quantity: number;
}

export interface OrderLine {
  code: string;
  quantity: number;
  price: number;
  reservationId: string;
}

export interface Order {
  id: number;
  customerId: number;
  lines: OrderLine[];
  total: number;
  paymentId: string;
  status: string;
  tracking: string;
}

export interface Summary {
  name: string;
  count: number;
  spent: number;
  pending: number[];
  lastStatus: string | null;
}

export interface Notice {
  sent: number[];
  skipped: number[];
}

const round = (value: number) => Math.round(value * 100) / 100;

const findCustomer = (id: number) => customers.find(id).catch(() => undefined);

async function findOrder(id: number) {
  const order = await orders.find(id).catch(() => undefined);
  if (!order) throw new Error("OrderNotFound");
  return order;
}

async function sendMail(to: string, subject: string, body: string) {
  try {
    await mailer.send(to, subject, body);
    return true;
  } catch {
    logger.warn(`Mail not sent: ${to}`);
    return false;
  }
}

async function release(lines: OrderLine[]) {
  for (const { reservationId } of lines) {
    try {
      await stock.release(reservationId);
    } catch {
      logger.warn(`Not released: ${reservationId}`);
    }
  }
}

export async function placeOrder(customerId: number, items: Item[], coupon: string | null): Promise<Order> {
  const customer = await findCustomer(customerId);
  if (!customer) throw new Error("CustomerNotFound");
  if (customer.blocked) throw new Error("CustomerBlocked");
  if (items.length === 0) throw new Error("EmptyOrder");
  if (coupon !== null && coupon !== "TEN" && coupon !== "FIVE") throw new Error("UnknownCoupon");

  const lines: OrderLine[] = [];
  for (const { code, quantity } of items) {
    if (quantity < 1) throw new Error(`InvalidQuantity: ${code}`);
    const product = await products.find(code).catch(() => undefined);
    if (!product) throw new Error(`UnknownProduct: ${code}`);
    lines.push({ code, quantity, price: product.price, reservationId: "" });
  }

  const reserved: OrderLine[] = [];
  for (const line of lines) {
    try {
      line.reservationId = await stock.reserve(line.code, line.quantity);
    } catch {
      await release(reserved.reverse());
      throw new Error(`OutOfStock: ${line.code}`);
    }
    reserved.push(line);
  }

  let total = lines.reduce((sum, { price, quantity }) => sum + price * quantity, 0);
  if (coupon === "TEN") total *= 0.9;
  if (coupon === "FIVE") total = Math.max(total - 5, 0);
  total = round(total);

  let paymentId: string;
  try {
    paymentId = await payments.charge(customerId, total);
  } catch {
    await release(reserved.reverse());
    throw new Error("PaymentFailed");
  }

  const order = await orders.create({ customerId, lines, total, paymentId, status: "paid", tracking: "" });
  await sendMail(customer.email, `Order ${order.id} confirmed`, `Total: $${total.toFixed(2)}`);
  return order;
}

export async function cancelOrder(orderId: number, customerId: number): Promise<Order> {
  const order = await findOrder(orderId);
  if (order.customerId !== customerId) throw new Error("NotAllowed");
  if (order.status === "cancelled") return order;
  if (order.status !== "paid") throw new Error("TooLate");
  try {
    await payments.refund(order.paymentId, order.total);
  } catch {
    throw new Error("RefundFailed");
  }
  await release(order.lines);
  return orders.update(orderId, { status: "cancelled" });
}

export async function shipOrder(orderId: number, carrier: string): Promise<Order> {
  const { status, customerId } = await findOrder(orderId);
  if (status !== "paid") throw new Error(`CannotShip: ${status}`);
  const tracking = await shipping
    .book(carrier, orderId)
    .catch(() => shipping.book("post", orderId))
    .catch(() => {
      throw new Error("NoCarrier");
    });
  const updated = await orders.update(orderId, { status: "shipped", tracking });
  const customer = await findCustomer(customerId);
  if (customer) await sendMail(customer.email, `Order ${orderId} shipped`, `Track it with ${tracking}`);
  return updated;
}

export async function returnItem(orderId: number, code: string, quantity: number): Promise<number> {
  const order = await findOrder(orderId);
  if (order.status !== "delivered") throw new Error("NotDelivered");
  const line = order.lines.find((one) => one.code === code);
  if (!line) throw new Error(`NotInOrder: ${code}`);
  if (quantity < 1 || quantity > line.quantity) throw new Error(`InvalidQuantity: ${code}`);
  const amount = Math.min(round(line.price * quantity), order.total);
  try {
    await payments.refund(order.paymentId, amount);
  } catch {
    throw new Error("RefundFailed");
  }
  const lines = order.lines
    .map((one) => (one === line ? { ...one, quantity: one.quantity - quantity } : one))
    .filter((one) => one.quantity > 0);
  await orders.update(orderId, {
    lines,
    total: round(order.total - amount),
    status: lines.length === 0 ? "returned" : "delivered",
  });
  return amount;
}

export async function customerSummary(customerId: number): Promise<Summary> {
  const customer = await findCustomer(customerId);
  if (!customer) throw new Error("CustomerNotFound");
  const found = await orders.byCustomer(customerId).catch(() => {
    throw new Error("OrdersUnavailable");
  });
  const sorted = [...found].sort((a, b) => a.id - b.id);
  const spent = sorted.reduce((sum, { status, total }) => (status === "cancelled" ? sum : sum + total), 0);
  return {
    name: customer.name,
    count: sorted.length,
    spent: round(spent),
    pending: sorted.filter(({ status }) => status === "paid").map(({ id }) => id),
    lastStatus: sorted.at(-1)?.status ?? null,
  };
}

export async function notifyDelay(orderIds: number[], days: number): Promise<Notice> {
  if (days < 1) throw new Error("InvalidDays");
  const notice: Notice = { sent: [], skipped: [] };
  const body = `It will arrive in ${days} ${days === 1 ? "day" : "days"}`;
  for (const id of orderIds) {
    const order = await orders.find(id).catch(() => undefined);
    const customer = order && (await findCustomer(order.customerId));
    const sent =
      order?.status === "shipped" && customer && (await sendMail(customer.email, `Order ${id} is late`, body));
    (sent ? notice.sent : notice.skipped).push(id);
  }
  return notice;
}
