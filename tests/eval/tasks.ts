/**
 * What a model is asked to write, once in Tokir and once in TypeScript. The text shows no code in
 * either language, and says everything the checks look at. The checks are not shown. These are short
 * programs; `long-tasks.ts` has the long ones.
 */

/** A call to an exported function, and what has to happen */
export interface Check {
  call: [name: string, ...args: unknown[]];
  /** The value it returns, when it has to return one */
  returns?: unknown;
  /** The message of the error it throws, when it has to throw */
  throws?: string;
  /** What it did to the outside, in order: only what `world` writes down */
  does?: string[];
}

export interface Task {
  id: string;
  /** The functions of a `service` are asynchronous, and the others are not */
  kind: "service" | "rules" | "algorithm" | "data";
  prompt: string;
  /** Types it has to export, besides the functions its checks call */
  types?: string[];
  /** The arguments must be the same after the call */
  keepsInput?: boolean;
  /** TypeScript declarations of the globals in `world` */
  ambient?: string;
  /** JavaScript that creates those globals before each check. `did(text)` writes down an effect */
  world?: string;
  checks: Check[];
}

const booking = (id: number, userId: number, status: string) => ({ id, userId, paymentId: `p${id}`, status });
const line = (description: string, quantity: number, unitPrice: number, discount?: number) => ({
  description,
  quantity,
  unitPrice,
  ...(discount === undefined ? {} : { discount }),
});
const span = (start: number, end: number) => ({ start, end });
const sale = (region: string, amount: number, refunded?: boolean) => ({
  region,
  amount,
  ...(refunded === undefined ? {} : { refunded }),
});

export const TASKS: Task[] = [
  {
    id: "cancel-booking",
    kind: "service",
    types: ["Booking"],
    prompt: `Export an asynchronous function \`cancelBooking\` that takes a booking id and a user id, both numbers, and gives back the updated booking.

Also export the type \`Booking\`: \`id\` (number), \`userId\` (number), \`paymentId\` (text), and \`status\` (text).

These globals already exist; use them without importing or declaring them:
- \`bookings.find(id)\`: a promise of the booking, or of undefined when there is none. It rejects when the database is down.
- \`bookings.update(id, changes)\`: a promise of the updated booking. \`changes\` is an object with the fields that change.
- \`payments.refund(paymentId)\`: a promise of nothing. It rejects when the refund is not possible.

In this order:
1. Find the booking. If there is none, or the search fails, throw an error with the message \`BookingNotFound\`.
2. If the booking belongs to another user, throw an error with the message \`NotAllowed\`.
3. If its status is already \`cancelled\`, throw an error with the message \`AlreadyCancelled\`.
4. Refund its payment. If that fails, throw an error with the message \`RefundFailed\`.
5. Change its status to \`cancelled\` and return the updated booking.`,
    ambient: `
interface StoredBooking { id: number; userId: number; paymentId: string; status: string }
declare const bookings: {
  find(id: number): Promise<StoredBooking | undefined>;
  update(id: number, changes: Partial<StoredBooking>): Promise<StoredBooking>;
};
declare const payments: { refund(paymentId: string): Promise<void> };`,
    world: `
const rows = { 1: ["active", 7], 2: ["cancelled", 7], 3: ["active", 7] };
const row = (id) => rows[id] && { id, userId: rows[id][1], paymentId: "p" + id, status: rows[id][0] };
globalThis.bookings = {
  find: async (id) => { if (id < 0) throw new Error("connection lost"); return row(id); },
  update: async (id, changes) => { did("update " + id + " " + JSON.stringify(changes)); return { ...row(id), ...changes }; },
};
globalThis.payments = {
  refund: async (paymentId) => { if (paymentId === "p3") throw new Error("card expired"); did("refund " + paymentId); },
};`,
    checks: [
      {
        call: ["cancelBooking", 1, 7],
        returns: booking(1, 7, "cancelled"),
        does: ["refund p1", 'update 1 {"status":"cancelled"}'],
      },
      { call: ["cancelBooking", 9, 7], throws: "BookingNotFound", does: [] },
      { call: ["cancelBooking", -1, 7], throws: "BookingNotFound", does: [] },
      { call: ["cancelBooking", 1, 8], throws: "NotAllowed", does: [] },
      { call: ["cancelBooking", 2, 8], throws: "NotAllowed", does: [] },
      { call: ["cancelBooking", 2, 7], throws: "AlreadyCancelled", does: [] },
      { call: ["cancelBooking", 3, 7], throws: "RefundFailed", does: [] },
    ],
  },
  {
    id: "reserve-stock",
    kind: "service",
    prompt: `Export an asynchronous function \`reserveStock\` that takes a product code (text) and a quantity (number), and gives back the id of the reservation (text), or null when nothing was reserved.

These globals already exist; use them without importing or declaring them:
- \`stock.available(code)\`: a promise of how many units are left, or of null when the product does not exist. It rejects when the warehouse does not answer.
- \`stock.reserve(code, quantity)\`: a promise of the id of the new reservation. It rejects when somebody else took the units first.
- \`logger.warn(message)\`: writes a warning. It gives back nothing.

In this order:
1. Ask how many units are left. If the product does not exist, or the warehouse does not answer, throw an error with the message \`UnknownProduct\`.
2. If fewer units are left than the quantity, write the warning \`Low stock for A1: 3 left\`, with the code and the units of this case, and return null.
3. Reserve the quantity and return the id of the reservation. If that fails, return null.`,
    ambient: `
declare const stock: {
  available(code: string): Promise<number | null>;
  reserve(code: string, quantity: number): Promise<string>;
};
declare const logger: { warn(message: string): void };`,
    world: `
const units = { A1: 3, B2: 0, C3: 10 };
globalThis.stock = {
  available: async (code) => { if (code === "down") throw new Error("timeout"); return units[code] ?? null; },
  reserve: async (code, quantity) => {
    if (code === "C3") throw new Error("taken");
    did("reserve " + code + " " + quantity);
    return "r-" + code;
  },
};
globalThis.logger = { warn: (message) => { did("warn " + message); } };`,
    checks: [
      { call: ["reserveStock", "A1", 2], returns: "r-A1", does: ["reserve A1 2"] },
      { call: ["reserveStock", "A1", 3], returns: "r-A1", does: ["reserve A1 3"] },
      { call: ["reserveStock", "A1", 4], returns: null, does: ["warn Low stock for A1: 3 left"] },
      { call: ["reserveStock", "B2", 1], returns: null, does: ["warn Low stock for B2: 0 left"] },
      { call: ["reserveStock", "C3", 1], returns: null, does: [] },
      { call: ["reserveStock", "Z9", 1], throws: "UnknownProduct", does: [] },
      { call: ["reserveStock", "down", 1], throws: "UnknownProduct", does: [] },
    ],
  },
  {
    id: "shipping-cost",
    kind: "rules",
    prompt: `Export a function \`shippingCost\` that takes a weight in kilos (number), a country code (text), and whether the customer is a member (true or false), and gives back the cost (number).

- A weight of 0 or less throws an error with the message \`InvalidWeight\`, and one above 20 throws an error with the message \`TooHeavy\`.
- The base cost is 5 up to 1 kilo, 9 above 1 and up to 5 kilos, and 20 above 5 kilos.
- Outside \`MX\` the cost is double.
- A member pays nothing inside \`MX\` up to 5 kilos, and half of the cost in every other case.`,
    checks: [
      { call: ["shippingCost", 1, "MX", false], returns: 5 },
      { call: ["shippingCost", 1.1, "MX", false], returns: 9 },
      { call: ["shippingCost", 5, "US", false], returns: 18 },
      { call: ["shippingCost", 20, "MX", false], returns: 20 },
      { call: ["shippingCost", 5, "MX", true], returns: 0 },
      { call: ["shippingCost", 5.5, "MX", true], returns: 10 },
      { call: ["shippingCost", 1, "US", true], returns: 5 },
      { call: ["shippingCost", 0, "MX", false], throws: "InvalidWeight" },
      { call: ["shippingCost", 20.1, "US", true], throws: "TooHeavy" },
    ],
  },
  {
    id: "invoice-total",
    kind: "rules",
    types: ["Line", "Invoice"],
    prompt: `Export a function \`invoiceTotal\` that takes a list of lines and a tax rate (number, 0.16 means 16 %), and gives back an invoice.

Also export two types:
- \`Line\`: \`description\` (text), \`quantity\` (number), \`unitPrice\` (number), and \`discount\` (number, optional: 0.1 means 10 % less).
- \`Invoice\`: \`subtotal\`, \`tax\`, and \`total\`, all numbers.

Rules:
- An empty list throws an error with the message \`EmptyInvoice\`.
- A line with a quantity below 1 throws an error with the message \`InvalidQuantity: Paper\`, with the description of that line.
- The amount of a line is its quantity times its unit price, minus its discount if it has one. The subtotal is the sum of the amounts.
- The tax is the rounded subtotal times the tax rate, and the total is the rounded subtotal plus the rounded tax.
- Round the subtotal, the tax, and the total to 2 decimals: multiply by 100, use \`Math.round\`, and divide by 100. Do not round the amount of each line.`,
    checks: [
      { call: ["invoiceTotal", [line("Pen", 2, 10)], 0.16], returns: { subtotal: 20, tax: 3.2, total: 23.2 } },
      {
        call: ["invoiceTotal", [line("Pen", 3, 1.115, 0.1), line("Ink", 1, 4.337)], 0.08],
        returns: { subtotal: 7.35, tax: 0.59, total: 7.94 },
      },
      { call: ["invoiceTotal", [line("Gift", 1, 50, 1)], 0.16], returns: { subtotal: 0, tax: 0, total: 0 } },
      { call: ["invoiceTotal", [line("Pen", 1, 9.99, 0)], 0], returns: { subtotal: 9.99, tax: 0, total: 9.99 } },
      { call: ["invoiceTotal", [], 0.16], throws: "EmptyInvoice" },
      { call: ["invoiceTotal", [line("Pen", 1, 1), line("Paper", 0, 1)], 0.16], throws: "InvalidQuantity: Paper" },
    ],
  },
  {
    id: "merge-intervals",
    kind: "algorithm",
    types: ["Interval"],
    keepsInput: true,
    prompt: `Export a function \`mergeIntervals\` that takes a list of intervals in any order and gives back a new list where the ones that overlap are joined into one, sorted by where they start.

Also export the type \`Interval\`: \`start\` and \`end\`, both numbers.

- Two intervals that only touch, such as 1 to 3 and 3 to 5, are joined too.
- The list that comes in, and the intervals in it, must not change.`,
    checks: [
      { call: ["mergeIntervals", []], returns: [] },
      { call: ["mergeIntervals", [span(1, 3), span(2, 6), span(8, 10)]], returns: [span(1, 6), span(8, 10)] },
      { call: ["mergeIntervals", [span(8, 9), span(1, 3), span(3, 5)]], returns: [span(1, 5), span(8, 9)] },
      { call: ["mergeIntervals", [span(1, 10), span(2, 3), span(4, 5)]], returns: [span(1, 10)] },
      { call: ["mergeIntervals", [span(10, 11), span(-5, -1), span(9, 10)]], returns: [span(-5, -1), span(9, 11)] },
    ],
  },
  {
    id: "is-balanced",
    kind: "algorithm",
    prompt: `Export a function \`isBalanced\` that takes a text and says whether its brackets are balanced: every \`(\`, \`[\`, and \`{\` is closed by its own pair, in the right order. Every other character is ignored, and a text without brackets is balanced.`,
    checks: [
      { call: ["isBalanced", ""], returns: true },
      { call: ["isBalanced", "a(b[c]{d})"], returns: true },
      { call: ["isBalanced", "([)]"], returns: false },
      { call: ["isBalanced", "(("], returns: false },
      { call: ["isBalanced", "())"], returns: false },
      { call: ["isBalanced", "]"], returns: false },
      { call: ["isBalanced", "no brackets"], returns: true },
    ],
  },
  {
    id: "sales-by-region",
    kind: "data",
    types: ["Sale"],
    prompt: `Export two functions and the type \`Sale\`: \`region\` (text), \`amount\` (number), and \`refunded\` (true or false, optional).

- \`salesByRegion\` takes a list of sales and gives back a plain object with the sum of the amounts of each region. A refunded sale does not count, and a region where every sale was refunded does not appear.
- \`topRegion\` takes an object like that one and gives back the name of the region with the highest sum, or null when it is empty. If several are tied, it is the first one in alphabetical order.`,
    checks: [
      { call: ["salesByRegion", []], returns: {} },
      {
        call: ["salesByRegion", [sale("north", 10), sale("south", 5, false), sale("north", 2.5)]],
        returns: { north: 12.5, south: 5 },
      },
      { call: ["salesByRegion", [sale("north", 10, true), sale("south", 0)]], returns: { south: 0 } },
      { call: ["topRegion", { south: 5, north: 12.5 }], returns: "north" },
      { call: ["topRegion", { west: 7, east: 7, north: 1 }], returns: "east" },
      { call: ["topRegion", { south: -3, north: -8 }], returns: "south" },
      { call: ["topRegion", {}], returns: null },
    ],
  },
  {
    id: "describe-people",
    kind: "data",
    types: ["Person"],
    prompt: `Export a function \`describePeople\` that takes a list of people and gives back a text with one line for each, joined by line breaks, without one at the end.

Also export the type \`Person\`: \`name\` (text), \`age\` (number), \`city\` (text, optional), and \`balance\` (number).

- A line is the position starting at 1, the name, the age, and the city, written like this: \`1. Ada (36) - London\`
- Without a city, it says \`unknown\` in its place.
- When the balance is above 0, the line ends with what the person owes, always with 2 decimals: \`1. Ada (36) - London owes $12.50\`
- An empty list gives back an empty text.`,
    checks: [
      { call: ["describePeople", []], returns: "" },
      {
        call: ["describePeople", [{ name: "Ada", age: 36, city: "London", balance: 12.5 }]],
        returns: "1. Ada (36) - London owes $12.50",
      },
      {
        call: [
          "describePeople",
          [
            { name: "Bob", age: 17, balance: 0 },
            { name: "Eve", age: 40, city: "Lima", balance: -3 },
            { name: "Kim", age: 0, balance: 7 },
          ],
        ],
        returns: "1. Bob (17) - unknown\n2. Eve (40) - Lima\n3. Kim (0) - unknown owes $7.00",
      },
    ],
  },
];
