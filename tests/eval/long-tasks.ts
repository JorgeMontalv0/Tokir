/**
 * Programs about twelve times as long as the ones in `tasks.ts`: they say whether what a model
 * thinks to write Tokir stays the same or grows with the program. The rules of `Task` are the same:
 * the text shows no code, and says everything the checks look at.
 */
import type { Check, Task } from "./tasks.js";

const item = (code: string, quantity: number) => ({ code, quantity });
const PRICES: Record<string, number> = { A1: 10.5, B2: 3.333, C3: 100 };
const orderLine = (code: string, quantity: number) => ({
  code,
  quantity,
  price: PRICES[code],
  reservationId: `r-${code}`,
});
const A1x2 = orderLine("A1", 2);
const B2x1 = orderLine("B2", 1);
const created = (customerId: number, lines: object[], total: number) => ({
  customerId,
  lines,
  paymentId: `p-${customerId}`,
  status: "paid",
  total,
  tracking: "",
});
const order = (id: number, status: string, tracking = "") => ({
  ...created(1, [A1x2, B2x1], 24.33),
  id,
  paymentId: `p-${id}`,
  status,
  tracking,
});

const orderService: Task = {
  id: "order-service",
  kind: "service",
  types: ["Item", "OrderLine", "Order", "Summary", "Notice"],
  prompt: `Export six asynchronous functions that handle the orders of a shop, and the types they use.

## Types to export
- \`Item\`: \`code\` (text) and \`quantity\` (number).
- \`OrderLine\`: \`code\` (text), \`quantity\` (number), \`price\` (number, of one unit), and \`reservationId\` (text).
- \`Order\`: \`id\` (number), \`customerId\` (number), \`lines\` (list of order lines), \`total\` (number), \`paymentId\` (text), \`status\` (text), and \`tracking\` (text, empty until the order ships).
- \`Summary\`: \`name\` (text), \`count\` (number), \`spent\` (number), \`pending\` (list of order ids), and \`lastStatus\` (text, or null).
- \`Notice\`: \`sent\` and \`skipped\`, both lists of order ids.

## What already exists
These are globals; use them without importing or declaring them. All of them give back a promise, except \`logger.warn\`, and any of those promises can reject:
- \`customers.find(id)\`: the customer, with \`id\`, \`name\`, \`email\`, and \`blocked\` (true or false), or undefined when there is none.
- \`products.find(code)\`: the product, with \`code\` and \`price\`, or undefined when there is none.
- \`stock.reserve(code, quantity)\`: the id of the reservation (text). It rejects when there are not enough units.
- \`stock.release(reservationId)\`: nothing.
- \`payments.charge(customerId, amount)\`: the id of the payment (text). It rejects when the card is declined.
- \`payments.refund(paymentId, amount)\`: nothing.
- \`orders.find(id)\`: the order, or undefined when there is none.
- \`orders.byCustomer(customerId)\`: a list of orders, in any order.
- \`orders.create(data)\`: the new order. \`data\` is an order without its \`id\`.
- \`orders.update(id, changes)\`: the updated order. \`changes\` is an object with the fields that change.
- \`shipping.book(carrier, orderId)\`: the tracking code (text). It rejects when the carrier is not available.
- \`mailer.send(to, subject, body)\`: nothing.
- \`logger.warn(message)\`: writes a warning.

## Rules for all the functions
- Here, to fail with \`SomeName\` is to throw an error with exactly that message. After a colon goes the value of the case: \`UnknownProduct: A1\`.
- The steps of a function go in the order they are written, and each call waits for the one before it.
- A search with \`find\` that rejects counts as one that finds nothing.
- Money is rounded to 2 decimals: multiply by 100, use \`Math.round\`, and divide by 100.
- When a mail cannot be sent, write the warning \`Mail not sent: ada@shop.com\`, with the address it was for, and go on.
- When a reservation cannot be released, write the warning \`Not released: r-1\`, with its id, and go on.
- When this does not say what to do with a call that rejects, let its error through.

## Functions
\`placeOrder\` takes a customer id, a list of items, and a coupon (text, or null), and gives back the new order.
1. Find the customer: without one, fail with \`CustomerNotFound\`, and with one that is blocked, with \`CustomerBlocked\`.
2. Without items, fail with \`EmptyOrder\`. With a coupon that is not null, \`TEN\`, or \`FIVE\`, fail with \`UnknownCoupon\`.
3. For each item, check that its quantity is at least 1, or fail with \`InvalidQuantity: A1\`, and find its product, or fail with \`UnknownProduct: A1\`. Do this for all the items before the next step.
4. Reserve each item. If one cannot be reserved, release the reservations already made, the last one first, and fail with \`OutOfStock: A1\`.
5. The total is the sum of price times quantity. \`TEN\` takes 10 % off, and \`FIVE\` takes off 5, but never leaves it below 0. Round only the final total.
6. Charge the total, even when it is 0. If that is not possible, release all the reservations, the last one first, and fail with \`PaymentFailed\`.
7. Create the order with the status \`paid\` and an empty tracking.
8. Send a mail to the customer with the subject \`Order 12 confirmed\` and the body \`Total: $25.50\`, always with 2 decimals.

\`cancelOrder\` takes an order id and a customer id, and gives back the order.
1. Find the order, or fail with \`OrderNotFound\`. If it belongs to another customer, fail with \`NotAllowed\`.
2. If its status is \`cancelled\`, give it back and do nothing else. If it is not \`paid\` either, fail with \`TooLate\`.
3. Refund its total, or fail with \`RefundFailed\`.
4. Release the reservation of each line, the first one first.
5. Change its status to \`cancelled\` and give back the updated order.

\`shipOrder\` takes an order id and a carrier (text), and gives back the order.
1. Find the order, or fail with \`OrderNotFound\`. If its status is not \`paid\`, fail with \`CannotShip: shipped\`, with the status it has.
2. Book the carrier. If that is not possible, book the carrier \`post\`. If that is not possible either, fail with \`NoCarrier\`.
3. Update the order with the status \`shipped\` and the tracking code.
4. Find the customer of the order and, if there is one, send a mail with the subject \`Order 12 shipped\` and the body \`Track it with T-9\`, with the tracking code.
5. Give back the updated order.

\`returnItem\` takes an order id, a product code, and a quantity, and gives back the amount refunded (number).
1. Find the order, or fail with \`OrderNotFound\`. If its status is not \`delivered\`, fail with \`NotDelivered\`.
2. Find the line with that code, or fail with \`NotInOrder: A1\`. No order has two lines with the same code. If the quantity is below 1 or above the one of the line, fail with \`InvalidQuantity: A1\`.
3. The amount is the price times the quantity, rounded, but never more than the total of the order. Refund it, or fail with \`RefundFailed\`.
4. Update the order with its \`lines\`, its \`total\`, and its \`status\`, all three. The line has that quantity less, and it is taken out if nothing is left of it. The total has that amount less, rounded. The status is \`returned\` if there are no lines left, and \`delivered\` if there are.

\`customerSummary\` takes a customer id and gives back a summary.
1. Find the customer, or fail with \`CustomerNotFound\`. Get their orders, or fail with \`OrdersUnavailable\`.
2. \`name\` is the name of the customer, and \`count\` is how many orders they have, of any status.
3. \`spent\` is the sum, rounded, of the totals of the orders that are not \`cancelled\`.
4. \`pending\` has the ids of the orders that are \`paid\`, from lowest to highest.
5. \`lastStatus\` is the status of the order with the highest id, or null when there are no orders.

\`notifyDelay\` takes a list of order ids and a number of days, and gives back a notice.
1. If the days are below 1, fail with \`InvalidDays\`.
2. For each id, find the order and then its customer. If either one is missing, or the status of the order is not \`shipped\`, skip the order.
3. Send the customer a mail with the subject \`Order 12 is late\` and the body \`It will arrive in 3 days\`, or \`It will arrive in 1 day\`. If it cannot be sent, the order counts as skipped too.
4. \`sent\` and \`skipped\` have the ids in the order they came.`,
  ambient: `
interface StoredLine { code: string; quantity: number; price: number; reservationId: string }
interface StoredOrder {
  id: number; customerId: number; lines: StoredLine[]; total: number; paymentId: string; status: string; tracking: string;
}
declare const customers: {
  find(id: number): Promise<{ id: number; name: string; email: string; blocked: boolean } | undefined>;
};
declare const products: { find(code: string): Promise<{ code: string; price: number } | undefined> };
declare const stock: {
  reserve(code: string, quantity: number): Promise<string>;
  release(reservationId: string): Promise<void>;
};
declare const payments: {
  charge(customerId: number, amount: number): Promise<string>;
  refund(paymentId: string, amount: number): Promise<void>;
};
declare const orders: {
  find(id: number): Promise<StoredOrder | undefined>;
  byCustomer(customerId: number): Promise<StoredOrder[]>;
  create(data: Omit<StoredOrder, "id">): Promise<StoredOrder>;
  update(id: number, changes: Partial<StoredOrder>): Promise<StoredOrder>;
};
declare const shipping: { book(carrier: string, orderId: number): Promise<string> };
declare const mailer: { send(to: string, subject: string, body: string): Promise<void> };
declare const logger: { warn(message: string): void };`,
  world: `
const text = (value) => JSON.stringify(value, (_, one) =>
  one && typeof one === "object" && !Array.isArray(one) ? Object.fromEntries(Object.entries(one).sort()) : one);
const people = { 1: "Ada", 2: "Bob", 3: "Eve", 4: "Kim" };
const prices = { A1: 10.5, B2: 3.333, C3: 100 };
const line = (code, quantity) => ({ code, quantity, price: prices[code], reservationId: "r-" + code });
const two = () => [line("A1", 2), line("B2", 1)];
const row = (id, customerId, status, more = {}) =>
  ({ id, customerId, lines: two(), total: 24.33, paymentId: "p-" + id, status, tracking: "", ...more });
const rows = [
  row(12, 1, "cancelled"), row(14, 1, "paid", { paymentId: "p-bad", total: 11.42 }), row(10, 1, "paid"),
  row(13, 1, "delivered"), row(11, 1, "shipped", { tracking: "T-11", total: 10.1 }),
  row(15, 2, "delivered", { lines: [line("C3", 1)], total: 90 }),
  row(16, 2, "paid", { lines: [{ ...line("A1", 1), reservationId: "r-lost" }, line("B2", 1)] }),
  row(18, 2, "shipped"), row(17, 9, "paid"), row(19, 9, "shipped"), row(22, 9, "paid"),
  row(20, 2, "delivered", { paymentId: "p-bad" }),
];
// Answers after a moment, so that a call that is not waited for shows up as missing or out of order
const later = () => new Promise((done) => setTimeout(done, 1));
const search = async (id, found) => { await later(); if (id === -1 || id === "down") throw new Error("connection lost"); return found; };
globalThis.customers = {
  find: async (id) => search(id, people[id] && { id, name: people[id], email: people[id].toLowerCase() + "@shop.com", blocked: id === 3 }),
};
globalThis.products = { find: async (code) => search(code, prices[code] && { code, price: prices[code] }) };
globalThis.stock = {
  reserve: async (code, quantity) => {
    await later();
    if (code === "C3") throw new Error("no units");
    did("reserve " + code + " " + quantity);
    return "r-" + code;
  },
  release: async (id) => { await later(); if (id === "r-lost") throw new Error("timeout"); did("release " + id); },
};
globalThis.payments = {
  charge: async (id, amount) => { await later(); if (id === 4) throw new Error("declined"); did("charge " + id + " " + amount); return "p-" + id; },
  refund: async (id, amount) => { await later(); if (id === "p-bad") throw new Error("expired"); did("refund " + id + " " + amount); },
};
globalThis.orders = {
  find: async (id) => search(id, rows.find((one) => one.id === id)),
  byCustomer: async (id) => { await later(); if (id === 4) throw new Error("timeout"); return rows.filter((one) => one.customerId === id); },
  create: async (data) => { await later(); did("create " + text(data)); return { ...data, id: 30 }; },
  update: async (id, changes) => {
    await later();
    if (id === 22) throw new Error("read only");
    did("update " + id + " " + text(changes));
    return { ...rows.find((one) => one.id === id), ...changes };
  },
};
globalThis.shipping = {
  book: async (carrier, id) => {
    await later();
    if (carrier === "slow" || id === 14) throw new Error("not available");
    did("book " + carrier + " " + id);
    return carrier + "-" + id;
  },
};
globalThis.mailer = {
  send: async (to, subject, body) => { await later(); if (to === "bob@shop.com") throw new Error("bounced"); did("mail " + to + " | " + subject + " | " + body); },
};
globalThis.logger = { warn: (message) => { did("warn " + message); } };`,
  checks: [
    {
      call: ["placeOrder", 1, [item("A1", 2), item("B2", 1)], null],
      returns: { ...created(1, [A1x2, B2x1], 24.33), id: 30 },
      does: [
        "reserve A1 2",
        "reserve B2 1",
        "charge 1 24.33",
        `create ${JSON.stringify({
          customerId: 1,
          lines: [
            { code: "A1", price: 10.5, quantity: 2, reservationId: "r-A1" },
            { code: "B2", price: 3.333, quantity: 1, reservationId: "r-B2" },
          ],
          paymentId: "p-1",
          status: "paid",
          total: 24.33,
          tracking: "",
        })}`,
        "mail ada@shop.com | Order 30 confirmed | Total: $24.33",
      ],
    },
    { call: ["placeOrder", 1, [item("A1", 1)], "TEN"], returns: { ...created(1, [orderLine("A1", 1)], 9.45), id: 30 } },
    { call: ["placeOrder", 1, [item("A1", 1)], "FIVE"], returns: { ...created(1, [orderLine("A1", 1)], 5.5), id: 30 } },
    { call: ["placeOrder", 1, [item("B2", 1)], "FIVE"], returns: { ...created(1, [B2x1], 0), id: 30 } },
    { call: ["placeOrder", 2, [item("B2", 1)], null], returns: { ...created(2, [B2x1], 3.33), id: 30 } },
    { call: ["placeOrder", 9, [], "NO"], throws: "CustomerNotFound", does: [] },
    { call: ["placeOrder", -1, [item("A1", 1)], null], throws: "CustomerNotFound", does: [] },
    { call: ["placeOrder", 3, [], null], throws: "CustomerBlocked", does: [] },
    { call: ["placeOrder", 1, [], "NO"], throws: "EmptyOrder", does: [] },
    { call: ["placeOrder", 1, [item("Z9", 1)], "NO"], throws: "UnknownCoupon", does: [] },
    { call: ["placeOrder", 1, [item("A1", 1), item("B2", 0)], null], throws: "InvalidQuantity: B2", does: [] },
    { call: ["placeOrder", 1, [item("A1", 1), item("Z9", 1)], null], throws: "UnknownProduct: Z9", does: [] },
    { call: ["placeOrder", 1, [item("down", 1)], null], throws: "UnknownProduct: down", does: [] },
    {
      call: ["placeOrder", 1, [item("A1", 1), item("B2", 1), item("C3", 1)], null],
      throws: "OutOfStock: C3",
      does: ["reserve A1 1", "reserve B2 1", "release r-B2", "release r-A1"],
    },
    {
      call: ["placeOrder", 4, [item("A1", 1), item("B2", 1)], null],
      throws: "PaymentFailed",
      does: ["reserve A1 1", "reserve B2 1", "release r-B2", "release r-A1"],
    },
    {
      call: ["cancelOrder", 10, 1],
      returns: order(10, "cancelled"),
      does: ["refund p-10 24.33", "release r-A1", "release r-B2", 'update 10 {"status":"cancelled"}'],
    },
    { call: ["cancelOrder", 12, 1], returns: order(12, "cancelled"), does: [] },
    { call: ["cancelOrder", 99, 1], throws: "OrderNotFound", does: [] },
    { call: ["cancelOrder", -1, 1], throws: "OrderNotFound", does: [] },
    { call: ["cancelOrder", 11, 2], throws: "NotAllowed", does: [] },
    { call: ["cancelOrder", 11, 1], throws: "TooLate", does: [] },
    { call: ["cancelOrder", 14, 1], throws: "RefundFailed", does: [] },
    {
      call: ["shipOrder", 10, "fast"],
      returns: order(10, "shipped", "fast-10"),
      does: [
        "book fast 10",
        'update 10 {"status":"shipped","tracking":"fast-10"}',
        "mail ada@shop.com | Order 10 shipped | Track it with fast-10",
      ],
    },
    {
      call: ["shipOrder", 10, "slow"],
      returns: order(10, "shipped", "post-10"),
      does: [
        "book post 10",
        'update 10 {"status":"shipped","tracking":"post-10"}',
        "mail ada@shop.com | Order 10 shipped | Track it with post-10",
      ],
    },
    {
      call: ["shipOrder", 17, "fast"],
      returns: { ...order(17, "shipped", "fast-17"), customerId: 9 },
      does: ["book fast 17", 'update 17 {"status":"shipped","tracking":"fast-17"}'],
    },
    { call: ["shipOrder", 22, "fast"], throws: "read only", does: ["book fast 22"] },
    { call: ["shipOrder", 99, "fast"], throws: "OrderNotFound", does: [] },
    { call: ["shipOrder", 13, "fast"], throws: "CannotShip: delivered", does: [] },
    { call: ["shipOrder", 14, "fast"], throws: "NoCarrier", does: [] },
    {
      call: ["returnItem", 13, "A1", 1],
      returns: 10.5,
      does: [
        "refund p-13 10.5",
        'update 13 {"lines":[{"code":"A1","price":10.5,"quantity":1,"reservationId":"r-A1"},{"code":"B2","price":3.333,"quantity":1,"reservationId":"r-B2"}],"status":"delivered","total":13.83}',
      ],
    },
    {
      call: ["returnItem", 13, "B2", 1],
      returns: 3.33,
      does: [
        "refund p-13 3.33",
        'update 13 {"lines":[{"code":"A1","price":10.5,"quantity":2,"reservationId":"r-A1"}],"status":"delivered","total":21}',
      ],
    },
    {
      call: ["returnItem", 13, "A1", 2],
      returns: 21,
      does: [
        "refund p-13 21",
        'update 13 {"lines":[{"code":"B2","price":3.333,"quantity":1,"reservationId":"r-B2"}],"status":"delivered","total":3.33}',
      ],
    },
    {
      call: ["returnItem", 15, "C3", 1],
      returns: 90,
      does: ["refund p-15 90", 'update 15 {"lines":[],"status":"returned","total":0}'],
    },
    { call: ["returnItem", -1, "A1", 1], throws: "OrderNotFound", does: [] },
    { call: ["returnItem", 10, "A1", 1], throws: "NotDelivered", does: [] },
    { call: ["returnItem", 13, "C3", 1], throws: "NotInOrder: C3", does: [] },
    { call: ["returnItem", 13, "A1", 0], throws: "InvalidQuantity: A1", does: [] },
    { call: ["returnItem", 13, "A1", 3], throws: "InvalidQuantity: A1", does: [] },
    { call: ["returnItem", 20, "A1", 1], throws: "RefundFailed", does: [] },
    {
      call: ["customerSummary", 1],
      returns: { name: "Ada", count: 5, spent: 70.18, pending: [10, 14], lastStatus: "paid" },
      does: [],
    },
    { call: ["customerSummary", 2], returns: { name: "Bob", count: 4, spent: 162.99, pending: [16], lastStatus: "delivered" } },
    { call: ["customerSummary", 3], returns: { name: "Eve", count: 0, spent: 0, pending: [], lastStatus: null } },
    { call: ["customerSummary", 9], throws: "CustomerNotFound" },
    { call: ["customerSummary", 4], throws: "OrdersUnavailable" },
    {
      call: ["notifyDelay", [18, 11, 10, 19, -1, 99], 3],
      returns: { sent: [11], skipped: [18, 10, 19, -1, 99] },
      does: ["warn Mail not sent: bob@shop.com", "mail ada@shop.com | Order 11 is late | It will arrive in 3 days"],
    },
    { call: ["notifyDelay", [11], 1], returns: { sent: [11], skipped: [] }, does: ["mail ada@shop.com | Order 11 is late | It will arrive in 1 day"] },
    { call: ["notifyDelay", [], 2], returns: { sent: [], skipped: [] }, does: [] },
    { call: ["notifyDelay", [11], 0], throws: "InvalidDays", does: [] },
    {
      call: ["cancelOrder", 16, 2],
      returns: {
        ...created(2, [{ ...orderLine("A1", 1), reservationId: "r-lost" }, B2x1], 24.33),
        id: 16,
        paymentId: "p-16",
        status: "cancelled",
      },
      does: ["refund p-16 24.33", "warn Not released: r-lost", "release r-B2", 'update 16 {"status":"cancelled"}'],
    },
  ],
};

const subscription = (plan: string, seats: number, more: object = {}) => ({
  plan,
  seats,
  yearly: false,
  country: "MX",
  business: false,
  months: 0,
  ...more,
});
const usage = (calls: number, storage: number) => ({ calls, storage });
const billed = (label: string, amount: number) => ({ label, amount });
const paid = (day: number, amount: number) => ({ day, amount });
const invoice = (lines: object[], subtotal: number, discount: number, tax: number, total: number) => ({
  lines,
  subtotal,
  discount,
  tax,
  total,
});

const subscriptionBilling: Task = {
  id: "subscription-billing",
  kind: "rules",
  types: ["Subscription", "Usage", "InvoiceLine", "Invoice", "PlanChange", "Payment"],
  keepsInput: true,
  prompt: `Export eight functions that work out what the customers of an online service pay, and the types they use. None of them may change what it receives.

## Types to export
- \`Subscription\`: \`plan\` (text), \`seats\` (number), \`yearly\` (true or false), \`country\` (text), \`business\` (true or false), \`coupon\` (text, optional), and \`months\` (number, how many whole months ago it started).
- \`Usage\`: \`calls\` and \`storage\`, both numbers; the storage is in gigabytes.
- \`InvoiceLine\`: \`label\` (text) and \`amount\` (number).
- \`Invoice\`: \`lines\` (list of invoice lines), \`subtotal\`, \`discount\`, \`tax\`, and \`total\` (numbers).
- \`PlanChange\`: \`credit\`, \`charge\`, \`due\`, and \`balance\`, all numbers.
- \`Payment\`: \`day\` and \`amount\`, both numbers. Days are counted from any fixed date.

## Rules for all the functions
- Here, to fail with \`SomeName\` is to throw an error with exactly that message. After a colon goes the value of the case: \`UnknownPlan: gold\`.
- The checks of a function go in the order they are written.
- To round is to round to 2 decimals: multiply by 100, use \`Math.round\`, and divide by 100. Round only where it says so.

## Plans
| Plan | Price of a seat for a month | Calls included | Gigabytes included |
|---|---|---|---|
| \`solo\` | 12, and it has 1 seat at most | 1000 | 5 |
| \`team\` | 20 up to 9 seats, 18 from 10 seats, 15 from 50 seats | 10000 | 50 |
| \`business\` | 35 up to 24 seats, 32 from 25 seats, 28 from 100 seats | 100000 | 500 |

The price of a seat depends on how many seats there are, and it is the same for all of them.

## Functions
\`seatPrice\` takes a plan and a number of seats, and gives back the price of one seat for a month. A plan that is not in the table fails with \`UnknownPlan: gold\`, a number of seats that is below 1 or is not whole fails with \`InvalidSeats\`, and more than 1 seat in \`solo\` fails with \`TooManySeats\`.

\`basePrice\` takes a subscription and gives back what its seats cost for one period, rounded. The period is a month, or 12 months with 20 % off when it is yearly.

\`usageLines\` takes a plan and a usage, and gives back a list of invoice lines with what was used above what the plan includes. It has at most two lines, in this order, and a line is there only when something extra was used. A plan that is not in the table fails with \`UnknownPlan: gold\`.
- The calls: the label is \`Extra calls: 12000\`, with how many there were. The first 10000 extra calls cost 0.002 each, the next 90000 cost 0.001 each, and the rest cost 0.0005 each. The amount is rounded.
- The storage: the label is \`Extra storage: 3 GB\`. A gigabyte that has started counts as a whole one, and each one costs 0.15. The amount is rounded.

\`discountFor\` takes a coupon (text, null, or undefined), a subtotal, and the months of the subscription, and gives back what to take off the subtotal, rounded.
- Without a coupon it is 0.
- \`WELCOME\` takes off half while the months are below 3, and nothing after that.
- \`LOYAL\` takes off 5 % from 12 months, 10 % from 24 months, and 15 % from 36 months. Before that it takes off nothing.
- \`MINUS30\` takes off 30 when the subtotal is 100 or more, and nothing when it is less.
- Any other coupon fails with \`UnknownCoupon: NOPE\`.

\`taxRate\` takes a country and whether the customer is a business, and gives back a rate, such as 0.16. It is 0.16 in \`MX\` for everybody. In \`ES\` it is 0.21, in \`FR\` it is 0.2, and in \`DE\` it is 0.19, but a business pays 0 in those three. In any other country it is 0.

\`buildInvoice\` takes a subscription and a usage, and gives back an invoice.
- Its first line is the seats. The label is the plan with its first letter in upper case and the seats, such as \`Team, 12 seats\` or \`Solo, 1 seat\`, and it ends with \`, yearly\` when it is yearly: \`Team, 12 seats, yearly\`. The amount is the base price.
- After it go the lines of the usage.
- \`subtotal\` is the sum of the amounts, rounded, and \`discount\` is what the coupon takes off it.
- \`tax\` is the subtotal minus the discount, times the tax rate, rounded.
- \`total\` is the subtotal minus the discount plus the tax, rounded.

\`changePlan\` takes the subscription as it is, the subscription as it will be, the days left in the period, and the days of the whole period, and gives back a plan change.
- If only one of the two is yearly, it fails with \`DifferentPeriod\`. If the days left are below 0 or above the days of the period, it fails with \`InvalidDays\`.
- \`credit\` is the part of the old base price for the days left, and \`charge\` is the same part of the new one. Both are rounded.
- When the charge is higher than the credit, \`due\` is the difference, rounded, and \`balance\` is 0. When it is not, \`due\` is 0 and \`balance\` is the difference, rounded and not negative.

\`accountStatus\` takes the total of an invoice, a list of payments, the day it is due, and the day of today, and gives back a text. Payments with a day after today do not count.
- \`paid\` when the payments that count add up to the total or more. Round their sum before comparing it.
- If not, \`pending\` when today is not after the day it is due, or \`late\` when it is 1 to 15 days after it, or \`suspended\` when it is 16 to 60 days after it, or \`cancelled\` when it is more.`,
  checks: [
    { call: ["seatPrice", "solo", 1], returns: 12 },
    { call: ["seatPrice", "team", 9], returns: 20 },
    { call: ["seatPrice", "team", 10], returns: 18 },
    { call: ["seatPrice", "team", 50], returns: 15 },
    { call: ["seatPrice", "business", 24], returns: 35 },
    { call: ["seatPrice", "business", 25], returns: 32 },
    { call: ["seatPrice", "business", 99], returns: 32 },
    { call: ["seatPrice", "business", 100], returns: 28 },
    { call: ["seatPrice", "gold", 0], throws: "UnknownPlan: gold" },
    { call: ["seatPrice", "team", 0], throws: "InvalidSeats" },
    { call: ["seatPrice", "solo", 1.5], throws: "InvalidSeats" },
    { call: ["seatPrice", "solo", 2], throws: "TooManySeats" },
    { call: ["basePrice", subscription("team", 12)], returns: 216 },
    { call: ["basePrice", subscription("team", 11, { yearly: true })], returns: 1900.8 },
    { call: ["basePrice", subscription("solo", 3)], throws: "TooManySeats" },
    { call: ["usageLines", "team", usage(10000, 50)], returns: [] },
    { call: ["usageLines", "team", usage(0, 0)], returns: [] },
    { call: ["usageLines", "solo", usage(1001, 5.2)], returns: [billed("Extra calls: 1", 0), billed("Extra storage: 1 GB", 0.15)] },
    { call: ["usageLines", "team", usage(22000, 50)], returns: [billed("Extra calls: 12000", 22)] },
    { call: ["usageLines", "business", usage(350000, 503)], returns: [billed("Extra calls: 250000", 185), billed("Extra storage: 3 GB", 0.45)] },
    { call: ["usageLines", "gold", usage(1, 1)], throws: "UnknownPlan: gold" },
    { call: ["discountFor", null, 100, 0], returns: 0 },
    { call: ["discountFor", "WELCOME", 99.99, 2], returns: 50 },
    { call: ["discountFor", "WELCOME", 100, 3], returns: 0 },
    { call: ["discountFor", "LOYAL", 200, 11], returns: 0 },
    { call: ["discountFor", "LOYAL", 200, 12], returns: 10 },
    { call: ["discountFor", "LOYAL", 33.33, 12], returns: 1.67 },
    { call: ["discountFor", "LOYAL", 200, 35], returns: 20 },
    { call: ["discountFor", "LOYAL", 200, 36], returns: 30 },
    { call: ["discountFor", "MINUS30", 100, 0], returns: 30 },
    { call: ["discountFor", "MINUS30", 99.99, 0], returns: 0 },
    { call: ["discountFor", "NOPE", 10, 0], throws: "UnknownCoupon: NOPE" },
    { call: ["taxRate", "MX", true], returns: 0.16 },
    { call: ["taxRate", "ES", false], returns: 0.21 },
    { call: ["taxRate", "FR", false], returns: 0.2 },
    { call: ["taxRate", "DE", false], returns: 0.19 },
    { call: ["taxRate", "DE", true], returns: 0 },
    { call: ["taxRate", "US", false], returns: 0 },
    {
      call: ["buildInvoice", subscription("solo", 1), usage(10, 1)],
      returns: invoice([billed("Solo, 1 seat", 12)], 12, 0, 1.92, 13.92),
    },
    {
      call: ["buildInvoice", subscription("team", 12, { country: "ES", coupon: "WELCOME", months: 1 }), usage(22000, 51.5)],
      returns: invoice(
        [billed("Team, 12 seats", 216), billed("Extra calls: 12000", 22), billed("Extra storage: 2 GB", 0.3)],
        238.3,
        119.15,
        25.02,
        144.17,
      ),
    },
    {
      call: ["buildInvoice", subscription("business", 100, { yearly: true, country: "FR", business: true, coupon: "LOYAL", months: 24 }), usage(0, 0)],
      returns: invoice([billed("Business, 100 seats, yearly", 26880)], 26880, 2688, 0, 24192),
    },
    {
      call: ["buildInvoice", subscription("team", 1), usage(22300, 51)],
      returns: invoice([billed("Team, 1 seat", 20), billed("Extra calls: 12300", 22.3), billed("Extra storage: 1 GB", 0.15)], 42.45, 0, 6.79, 49.24),
    },
    { call: ["buildInvoice", subscription("team", 1, { coupon: "NOPE" }), usage(0, 0)], throws: "UnknownCoupon: NOPE" },
    { call: ["buildInvoice", subscription("gold", 1), usage(0, 0)], throws: "UnknownPlan: gold" },
    {
      call: ["changePlan", subscription("team", 9), subscription("business", 9), 10, 30],
      returns: { credit: 60, charge: 105, due: 45, balance: 0 },
    },
    {
      call: ["changePlan", subscription("team", 10), subscription("solo", 1), 11, 31],
      returns: { credit: 63.87, charge: 4.26, due: 0, balance: 59.61 },
    },
    {
      call: ["changePlan", subscription("team", 1), subscription("team", 2), 13, 30],
      returns: { credit: 8.67, charge: 17.33, due: 8.66, balance: 0 },
    },
    {
      call: ["changePlan", subscription("team", 2), subscription("team", 1), 13, 30],
      returns: { credit: 17.33, charge: 8.67, due: 0, balance: 8.66 },
    },
    {
      call: ["changePlan", subscription("team", 5), subscription("team", 5), 0, 30],
      returns: { credit: 0, charge: 0, due: 0, balance: 0 },
    },
    {
      call: ["changePlan", subscription("team", 5, { yearly: true }), subscription("team", 6, { yearly: true }), 365, 365],
      returns: { credit: 960, charge: 1152, due: 192, balance: 0 },
    },
    { call: ["changePlan", subscription("team", 5), subscription("team", 5, { yearly: true }), 40, 30], throws: "DifferentPeriod" },
    { call: ["changePlan", subscription("team", 5), subscription("team", 6), 31, 30], throws: "InvalidDays" },
    { call: ["changePlan", subscription("team", 5), subscription("team", 6), -1, 30], throws: "InvalidDays" },
    { call: ["accountStatus", 0.3, [paid(1, 0.1), paid(2, 0.2)], 5, 90], returns: "paid" },
    { call: ["accountStatus", 0.7, [paid(1, 0.1), paid(2, 0.2), paid(3, 0.39)], 5, 6], returns: "late" },
    { call: ["accountStatus", 0.8, [paid(1, 0.7), paid(2, 0.1)], 5, 6], returns: "paid" },
    { call: ["accountStatus", 10, [], 5, 5], returns: "pending" },
    { call: ["accountStatus", 10, [paid(7, 10)], 5, 6], returns: "late" },
    { call: ["accountStatus", 10, [paid(6, 10)], 5, 6], returns: "paid" },
    { call: ["accountStatus", 10, [], 5, 20], returns: "late" },
    { call: ["accountStatus", 10, [], 5, 21], returns: "suspended" },
    { call: ["accountStatus", 10, [], 5, 65], returns: "suspended" },
    { call: ["accountStatus", 10, [], 5, 66], returns: "cancelled" },
  ],
};

const token = (kind: string, text: string) => ({ kind, text });
const evaluates = (formula: string, returns: number, values: object = {}): Check => ({
  call: ["evaluate", formula, values],
  returns,
});
const rejects = (formula: string, throws: string, values: object = {}): Check => ({
  call: ["evaluate", formula, values],
  throws,
});

const spreadsheet: Task = {
  id: "spreadsheet",
  kind: "algorithm",
  types: ["Token"],
  prompt: `Export eight functions that calculate a small spreadsheet, and the type \`Token\`: \`kind\` and \`text\`, both texts.

## What the words mean
- A cell name is one or more capital letters from A to Z, which are its column, followed by a row number from 1, such as \`B12\`. The columns go \`A\` to \`Z\`, then \`AA\` to \`AZ\`, \`BA\`, and so on.
- Values are a plain object with cell names as keys. Each value is a number or a text.
- A sheet is a plain object with cell names as keys. Each value is what somebody typed in that cell, always a text, and never one that starts with \`#\`.
- Here, to fail with \`SomeName\` is to throw an error with exactly that message. After a colon goes the value of the case: \`InvalidCell: a1\`.

## Functions
\`columnName\` takes the position of a column, which is 1 for \`A\`, and gives back its letters: 27 is \`AA\`.

\`columnIndex\` takes the letters of a column and gives back its position. It is the opposite of the one before.

\`expandRange\` takes two cell names, which are opposite corners of a rectangle in any order, and gives back the names of all its cells, row by row from the top, and each row from the left: \`B2\` and \`A1\` give \`A1\`, \`B1\`, \`A2\`, \`B2\`. If one of them is not a cell name, it fails with \`InvalidCell: a1\`.

\`tokenize\` takes a formula, without the \`=\` it starts with, and gives back its tokens in order. Spaces only separate them. The kinds are:
- \`number\`: digits, and optionally a dot and more digits, such as \`12\` or \`0.5\`.
- \`cell\`: a cell name.
- \`name\`: capital letters without digits after them.
- \`symbol\`: one of \`+\`, \`-\`, \`*\`, \`/\`, \`(\`, \`)\`, \`,\`, \`:\`, \`<\`, and \`>\`.
Anything else fails with \`UnexpectedCharacter: $\`, with the first character that does not fit.

\`references\` takes a formula and gives back the names of the cells it uses, in the order they appear and without repeating any. A range, which is two cells with \`:\` between them, stands for all its cells, in the order of \`expandRange\`.

\`evaluate\` takes a formula and the values of the cells, and gives back a number.
- From what is calculated first to what is calculated last: parentheses and functions; a minus sign before a value, which can be repeated; \`*\` and \`/\`; \`+\` and \`-\`; and \`<\` and \`>\`, which give 1 when they are true and 0 when they are not. Those of the same level go from left to right.
- A cell is worth its value. One without a value is worth 0, and one with a text fails with \`NotANumber: A1\`.
- Dividing by 0 fails with \`DivisionByZero\`.
- A function is a name followed by its arguments in parentheses, with commas between them. There is always at least one.
- \`SUM\`, \`MIN\`, \`MAX\`, and \`COUNT\` take any number of arguments, and each one is a range or an expression. A range stands for the numbers in its cells: those with a text or without a value do not count. \`COUNT\` gives how many numbers there are. Without numbers, all four give 0.
- \`IF\` takes three expressions, and gives the second when the first is not 0, or the third when it is 0. The three are always calculated, so an error in any of them is an error of the whole formula.
- \`ROUND\` takes an expression and how many decimals to leave: multiply by 10 to that power, use \`Math.round\`, and divide by the same.
- Any other name before a parenthesis fails with \`UnknownFunction: AVG\`, without looking at its arguments.
- What is not a complete formula written like this, from the first token to the last, fails with \`InvalidFormula\`. That includes an empty one, a range outside of those four functions, and a wrong number of arguments for \`IF\` or \`ROUND\`.

\`calculate\` takes a sheet and gives back its values, with the same cells.
- A text that starts with \`=\` is a formula, and its value is the result. If it fails, its value is \`#\` and the message, such as \`#DivisionByZero\`.
- A text that \`tokenize\` would read as a single \`number\`, also with one minus sign right before it, is that number: \`-2.5\`.
- Any other text stays as it is.
- When a formula uses cells that have an error, also inside a range, its value is the error of the first of them, in the order of \`references\`.
- When cells need each other in a circle, all of them have the value \`#Cycle\`.

\`toTable\` takes values and gives back a text with a line for each row and \`|\` between the columns, without spaces, and without a line break at the end. It goes from \`A1\` to the last row and the last column that have a value. A cell without a value is empty, a whole number is written as it is, and any other number is written with 2 decimals. Without any value, it gives back an empty text.`,
  checks: [
    { call: ["columnName", 1], returns: "A" },
    { call: ["columnName", 26], returns: "Z" },
    { call: ["columnName", 27], returns: "AA" },
    { call: ["columnName", 52], returns: "AZ" },
    { call: ["columnName", 703], returns: "AAA" },
    { call: ["columnIndex", "Z"], returns: 26 },
    { call: ["columnIndex", "BA"], returns: 53 },
    { call: ["columnIndex", "AAA"], returns: 703 },
    { call: ["expandRange", "B2", "A1"], returns: ["A1", "B1", "A2", "B2"] },
    { call: ["expandRange", "A2", "B1"], returns: ["A1", "B1", "A2", "B2"] },
    { call: ["expandRange", "Z9", "AA10"], returns: ["Z9", "AA9", "Z10", "AA10"] },
    { call: ["expandRange", "C3", "C3"], returns: ["C3"] },
    { call: ["expandRange", "A1", "a1"], throws: "InvalidCell: a1" },
    { call: ["expandRange", "A0", "B1"], throws: "InvalidCell: A0" },
    { call: ["tokenize", ""], returns: [] },
    {
      call: ["tokenize", " SUM(A1:B12, 0.5)<-3"],
      returns: [
        token("name", "SUM"), token("symbol", "("), token("cell", "A1"), token("symbol", ":"), token("cell", "B12"),
        token("symbol", ","), token("number", "0.5"), token("symbol", ")"), token("symbol", "<"), token("symbol", "-"),
        token("number", "3"),
      ],
    },
    { call: ["tokenize", "1 + $A1"], throws: "UnexpectedCharacter: $" },
    { call: ["tokenize", "a1"], throws: "UnexpectedCharacter: a" },
    { call: ["references", "B2 + SUM(A1:B2) * B2 - C1"], returns: ["B2", "A1", "B1", "A2", "C1"] },
    { call: ["references", "1 + 2"], returns: [] },
    evaluates("1 + 2 * 3", 7),
    evaluates("(1 + 2) * 3", 9),
    evaluates("10 - 3 - 2", 5),
    evaluates("16 / 4 / 2 * 3", 6),
    evaluates("--2 * -3", -6),
    evaluates("1 + 1 < 3", 1),
    evaluates("3 > 2 > 1", 0),
    evaluates("(2 < 2) + (2 > 2)", 0),
    evaluates("A1 * 2 + B7", 6, { A1: 3 }),
    evaluates("SUM(A1:B2, 10, A1)", 14, { A1: 1, B1: "x", A2: 2 }),
    evaluates("COUNT(A1:B2)", 2, { A1: 1, B1: "x", A2: 0 }),
    evaluates("MIN(4, 2 * 3, A1)", -1, { A1: -1 }),
    evaluates("MAX(A1:A3)", -5, { A1: -7, A3: -5 }),
    evaluates("MAX(A1:A3) + MIN(A1:A3)", 0),
    evaluates("MAX(A1:A3) * MIN(A1:A3)", 9, { A2: -3 }),
    evaluates("IF(A1 > 2, 10, 20)", 20, { A1: 2 }),
    evaluates("IF(-1, SUM(1, 2), 20)", 3),
    evaluates("ROUND(10 / 3, 2)", 3.33),
    evaluates("ROUND(1250, -2)", 1300),
    rejects("A1 + 1", "NotANumber: A1", { A1: "x" }),
    rejects("1 / (2 - 2)", "DivisionByZero"),
    rejects("IF(1, 2, 1 / 0)", "DivisionByZero"),
    rejects("AVG(1, 2)", "UnknownFunction: AVG"),
    rejects("1 + & 2", "UnexpectedCharacter: &"),
    ...["", "1 +", "1 2", "(1", "1)", "A1:B2", "SUM()", "SUM(1,)", "SUM", "IF(1, 2)", "ROUND(1)", "IF(A1:A2, 1, 2)", "* 2", "1 + SUM(1"].map(
      (formula) => rejects(formula, "InvalidFormula"),
    ),
    { call: ["calculate", {}], returns: {} },
    {
      call: ["calculate", { A1: "=B1 * 2", B1: "=C1 + 1", C1: "4", D1: "-2.5", E1: "Total", F1: "", G1: "1 2", H1: "=Z9" }],
      returns: { A1: 10, B1: 5, C1: 4, D1: -2.5, E1: "Total", F1: "", G1: "1 2", H1: 0 },
    },
    {
      call: ["calculate", { A1: "=1 / 0", B1: "=A1 + 1", C1: "=SUM(A1:B1)", D1: "=1 +", E1: "=F1 + 1", F1: "x", G1: "=COUNT(F1:F2)" }],
      returns: {
        A1: "#DivisionByZero", B1: "#DivisionByZero", C1: "#DivisionByZero", D1: "#InvalidFormula",
        E1: "#NotANumber: F1", F1: "x", G1: 0,
      },
    },
    {
      call: ["calculate", { A1: "=B1", B1: "=SUM(C1:C2)", C2: "=A1 + 1", D1: "=D1", E1: "=D1 + 1", F1: "=G1", G1: "7" }],
      returns: { A1: "#Cycle", B1: "#Cycle", C2: "#Cycle", D1: "#Cycle", E1: "#Cycle", F1: 7, G1: 7 },
    },
    { call: ["toTable", {}], returns: "" },
    { call: ["toTable", { A1: "Item", C1: 3, B3: 2.5, A2: -1.239 }], returns: "Item||3\n-1.24||\n|2.50|" },
    { call: ["toTable", { B2: 0 }], returns: "|\n|0" },
  ],
};

export const LONG_TASKS: Task[] = [orderService, subscriptionBilling, spreadsheet];
